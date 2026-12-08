const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const custom = require('../electron/services/customCommandService');
const guided = require('../electron/services/guidedCommandService');

const originalLaunch = custom.launch;
const fixture = {
  id: 'interactive-test', title: 'Interactive test', command: "Read-Host 'First'\nRead-Host 'Second'",
  steps: [
    { title: 'Step 1', actions: [{ input: 'Y', enter: true }] },
    { title: 'Step 2', actions: [{ input: '1', enter: true }, { input: 'ok', enter: false }] },
  ],
};
guided.commands.push(fixture);
after(() => {
  guided.disconnectAll();
  guided.commands.splice(guided.commands.indexOf(fixture), 1);
  custom.launch = originalLaunch;
});

async function fakeConsole({ autoReply = true, invalidClientFirst = false, preset = fixture, selections = {} } = {}) {
  const received = [];
  let client;
  custom.launch = async (command, options) => {
    assert.equal(command, preset.command);
    assert.equal(options.tracked, true);
    const [, name, token] = options.prefix.match(/::Start\('([^']+)', '([^']+)'\)/);
    if (invalidClientFirst) {
      await new Promise((resolve, reject) => {
        const intruder = net.createConnection(`\\\\.\\pipe\\${name}`, () => intruder.write('wrong-token\nREADY\n'));
        intruder.on('close', resolve);
        intruder.on('error', reject);
      });
    }
    await new Promise((resolve, reject) => {
      client = net.createConnection(`\\\\.\\pipe\\${name}`, () => {
        client.write(`${token}\nREADY\n`);
        resolve();
      });
      client.on('error', reject);
      client.setEncoding('utf8');
      let buffer = '';
      client.on('data', chunk => {
        buffer += chunk;
        let newline;
        while ((newline = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          received.push(Buffer.from(line, 'base64').toString('utf8'));
          if (autoReply) client.write('OK\n');
        }
      });
    });
    return { launched: true };
  };
  const session = await guided.launch(preset.id, selections);
  return { session, received, get client() { return client; } };
}

test('all production presets have unique identifiers and valid steps', () => {
  assert.equal(new Set(guided.commands.map(c => c.id)).size, guided.commands.length);
  for (const preset of guided.commands) assert.equal(guided.getPreset(preset.id), preset);
  assert.throws(() => guided.getPreset('missing'), /encontrado/);
});

test('multiple commands and ordered responses reach only the connected console', async () => {
  const { session, received, client } = await fakeConsole();
  try {
    assert.equal(session.state, 'active');
    assert.equal(session.total, 3);
    await assert.rejects(guided.sendAction(session.sessionId, 1), /ordem/);
    await guided.sendAction(session.sessionId, 0);
    await assert.rejects(guided.sendAction(session.sessionId, 0), /ordem/);
    await guided.sendAction(session.sessionId, 1);
    await guided.sendAction(session.sessionId, 2);
    assert.deepEqual(received, ['Y\r', '1\r', 'ok']);
    assert.equal(guided.snapshot(session.sessionId).next, 3);
    client.write('DONE\n');
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(guided.snapshot(session.sessionId).state, 'finished');
    await assert.rejects(guided.sendAction(session.sessionId, 3), /disponível/);
  } finally { guided.disconnect(session.sessionId); }
});

test('a response cannot be sent twice while delivery is pending', async () => {
  const { session, received, client } = await fakeConsole({ autoReply: false });
  try {
    const pending = guided.sendAction(session.sessionId, 0);
    await assert.rejects(guided.sendAction(session.sessionId, 0), /anterior/);
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.deepEqual(received, ['Y\r']);
    client.write('OK\n');
    await pending;
  } finally { guided.disconnect(session.sessionId); }
});

test('console closure disables further input', async () => {
  const { session, client } = await fakeConsole();
  try {
    client.destroy();
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(guided.snapshot(session.sessionId).state, 'disconnected');
    await assert.rejects(guided.sendAction(session.sessionId, 0), /disponível/);
  } finally { guided.disconnect(session.sessionId); }
});

test('an unauthenticated client cannot take over the session', async () => {
  const { session, received } = await fakeConsole({ invalidClientFirst: true });
  try {
    assert.equal(session.state, 'active');
    await guided.sendAction(session.sessionId, 0);
    assert.deepEqual(received, ['Y\r']);
  } finally { guided.disconnect(session.sessionId); }
});

test('uncertain native input delivery disconnects instead of enabling retry', async () => {
  const { session, client } = await fakeConsole({ autoReply: false });
  try {
    const pending = guided.sendAction(session.sessionId, 0);
    client.write('ERROR\n');
    await assert.rejects(pending, /console/);
    assert.equal(guided.snapshot(session.sessionId).state, 'disconnected');
    await assert.rejects(guided.sendAction(session.sessionId, 0), /disponível/);
  } finally { guided.disconnect(session.sessionId); }
});

test('UAC cancellation cleans up the session', async () => {
  custom.launch = async () => ({ cancelled: true });
  assert.deepEqual(await guided.launch(fixture.id), { cancelled: true });
});

test('invalid answers are rejected before PowerShell launch', () => {
  const action = fixture.steps[0].actions[0];
  const previous = action.input;
  action.input = 'Y\nGet-Date';
  try { assert.throws(() => guided.getPreset(fixture.id), /uma linha/); }
  finally { action.input = previous; }
});

const automaticFixture = {
  id: 'automatic-test', title: 'Automatic test', command: fixture.command,
  steps: [
    { id: 'type', title: 'Type', waitFor: 'Choose type [1/2]', options: [
      { id: 'quick', label: 'Quick', input: '1', enter: true },
      { id: 'full', label: 'Full', input: '2', enter: true },
    ] },
    { id: 'confirm', title: 'Confirm', waitFor: 'Confirm [Y/N]', input: 'Y', enter: true },
  ],
};
guided.commands.push(automaticFixture);
after(() => guided.commands.splice(guided.commands.indexOf(automaticFixture), 1));
const screen = (client, text) => client.write('SCREEN:' + Buffer.from(text, 'utf8').toString('base64') + '\n');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('choice planning requires valid selections and preserves only chosen answers', () => {
  assert.throws(() => guided.preparePreset(automaticFixture.id), /Selecione/);
  assert.throws(() => guided.preparePreset(automaticFixture.id, { type: 'invalid' }), /Selecione/);
  assert.throws(() => guided.preparePreset(automaticFixture.id, { wrong: 'full' }), /desconhecido/);
  const plan = guided.preparePreset(automaticFixture.id, { type: 'full' });
  assert.deepEqual(plan.steps.map(s => s.actions[0].input), ['2', 'Y']);
  assert.equal(plan.steps[0].actions[0].waitFor, 'Choose type [1/2]');
});

test('selected answers are sent automatically only after their prompts appear', async () => {
  const { session, client, received } = await fakeConsole({ preset: automaticFixture, selections: { type: 'full' } });
  try {
    await assert.rejects(guided.sendAction(session.sessionId, 0), /automaticamente/);
    screen(client, 'Loading...');
    await delay(400);
    assert.deepEqual(received, []);
    screen(client, 'Loading...\nCHOOSE   TYPE [1/2]:');
    await delay(450);
    assert.deepEqual(received, ['2\r']);
    screen(client, 'Loading...\nCHOOSE   TYPE [1/2]:');
    await delay(400);
    assert.deepEqual(received, ['2\r']);
    screen(client, 'Loading...\nCHOOSE   TYPE [1/2]: 2\nConfirm [Y/N]:');
    await delay(450);
    assert.deepEqual(received, ['2\r', 'Y\r']);
    assert.equal(guided.snapshot(session.sessionId).next, 2);
  } finally { guided.disconnect(session.sessionId); }
});

test('automatic matching is sequential, not based on future prompts in a menu', async () => {
  const { session, client, received } = await fakeConsole({ preset: automaticFixture, selections: { type: 'quick' } });
  try {
    screen(client, 'Confirm [Y/N]\nChoose type [1/2]');
    await delay(450);
    assert.deepEqual(received, ['1\r']);
    screen(client, 'Confirm [Y/N]\nChoose type [1/2]: 1');
    await delay(450);
    assert.deepEqual(received, ['1\r']);
  } finally { guided.disconnect(session.sessionId); }
});

test('capture failure pauses automation without sending any guesses', async () => {
  const { session, client, received } = await fakeConsole({ preset: automaticFixture, selections: { type: 'quick' } });
  try {
    client.write('CAPTURE_ERROR\n');
    screen(client, 'Choose type [1/2]');
    await delay(450);
    assert.equal(guided.snapshot(session.sessionId).autoPaused, true);
    assert.deepEqual(received, []);
  } finally { guided.disconnect(session.sessionId); }
});

test('prompt timeout pauses automation and allows an explicit manual fallback', async () => {
  const step = automaticFixture.steps[0];
  step.timeoutMs = 1000;
  const { session, client, received } = await fakeConsole({ preset: automaticFixture, selections: { type: 'quick' } });
  try {
    await delay(1100);
    const state = guided.snapshot(session.sessionId);
    assert.equal(state.autoPaused, true);
    screen(client, 'Choose type [1/2]');
    await delay(450);
    assert.deepEqual(received, []);
    await guided.sendAction(session.sessionId, 0);
    assert.deepEqual(received, ['1\r']);
  } finally { delete step.timeoutMs; guided.disconnect(session.sessionId); }
});
