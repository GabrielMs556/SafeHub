const { test } = require('node:test');
const assert = require('node:assert/strict');
const { prepare } = require('../electron/services/commandPlan');
const PromptMatcher = require('../electron/services/promptMatcher');

const preset = {
  steps: [
    { id: 'mode', waitFor: 'Mode?', options: [
      { id: 'quick', label: 'Quick', input: '1', enter: true },
      { id: 'full', label: 'Full', input: '2', enter: true },
    ] },
    { id: 'details', when: { step: 'mode', equals: 'full' }, waitFor: 'Details?', options: [
      { id: 'yes', label: 'Yes', input: 'Y', enter: true },
      { id: 'no', label: 'No', input: 'N', enter: true },
    ] },
  ],
};

test('conditional questions are omitted unless their parent choice applies', () => {
  const quick = prepare(preset, { mode: 'quick', details: 'yes' });
  assert.equal(quick.steps.length, 1);
  const full = prepare(preset, { mode: 'full', details: 'no' });
  assert.deepEqual(full.steps.map(s => s.actions[0].input), ['2', 'N']);
  assert.throws(() => prepare(preset, { mode: 'full' }), /Selecione/);
});

test('matching ignores case and whitespace but requires a fresh prompt occurrence', () => {
  const matcher = new PromptMatcher();
  matcher.observe('First?');
  assert.equal(matcher.match('FIRST?'), true);
  matcher.consumed();
  assert.equal(matcher.match('First?'), false);
  matcher.observe('First? Y\nSecond   question?');
  assert.equal(matcher.match('First?'), false);
  assert.equal(matcher.match('Second question?'), true);
  matcher.consumed();
  matcher.observe('First? Y\nSecond   question? Y\nSecond question?');
  assert.equal(matcher.match('Second question?'), true);
});

test('redrawn screens can expose the next prompt', () => {
  const matcher = new PromptMatcher();
  matcher.observe('Choose mode?'); matcher.consumed();
  matcher.observe('Confirm choice?');
  assert.equal(matcher.match('Confirm choice?'), true);
});
