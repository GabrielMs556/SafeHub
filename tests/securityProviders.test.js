const { test } = require('node:test');
const assert = require('node:assert/strict');
const { identifyProviders } = require('../electron/services/securityProviders');

test('any product registered by Windows is retained, including unrecognized brands', () => {
  for (const name of ['Kaspersky Plus', 'Kaspersky Premium', 'Bitdefender', 'ESET Security', 'Avast', 'Unrecognized Endpoint Security']) {
    const result = identifyProviders({ products: [name], productsRead: true }, false);
    assert.equal(result.mode, 'third-party');
    assert.equal(result.providers[0].name, name);
    assert.equal(result.providers[0].registered, true);
    assert.equal(result.providers[0].scanIntegration, 'not-configured');
  }
});

test('registry fallback distinguishes installed software from a confirmed provider', () => {
  const result = identifyProviders({ installedProducts: [{ name: 'Kaspersky Premium', version: '21.0' }] }, false);
  assert.equal(result.providers[0].registered, false);
  assert.equal(result.providers[0].version, '21.0');
  assert.equal(result.productsRead, false);
  assert.equal(result.health, 'unknown');
});

test('password managers and VPN packages alone are not considered antivirus providers', () => {
  const result = identifyProviders({ installedProducts: ['Kaspersky Password Manager', 'Kaspersky VPN', 'Avast Cleanup'] }, false);
  assert.equal(result.providers.length, 0);
});

test('Defender capability is independent from Windows registration and aggregate health', () => {
  const defender = identifyProviders({ products: ['Microsoft Defender'], productsRead: true }, true);
  assert.equal(defender.mode, 'defender');
  const unavailable = identifyProviders({}, false);
  assert.equal(unavailable.mode, 'unknown');
  const stoppedWsc = identifyProviders({ securityHealth: { result: 1, health: 2 } }, false);
  assert.equal(stoppedWsc.health, 'unknown');
});

test('only successful Windows API responses define aggregate protection health', () => {
  for (const [code, expected] of [[0, 'good'], [1, 'unmonitored'], [2, 'attention'], [3, 'snoozed'], [4, 'unknown']]) {
    const result = identifyProviders({ securityHealth: { result: 0, health: code } }, false);
    assert.equal(result.health, expected);
  }
});

test('duplicate registry entries enrich versions without losing registered status', () => {
  const result = identifyProviders({ products: ['Kaspersky'], installedProducts: [{ name: 'Kaspersky Premium', version: '21.18' }] }, false);
  assert.equal(result.providers.length, 1);
  assert.equal(result.providers[0].registered, true);
  assert.equal(result.providers[0].version, '21.18');
});

test('a registered but paused third-party product does not hide active Defender', () => {
  const result = identifyProviders({
    products: ['Kaspersky', 'Microsoft Defender'], productsRead: true,
    productStates: [{ name: 'Kaspersky', state: 2 }, { name: 'Microsoft Defender', state: 0 }],
    status: { serviceEnabled: true, antivirusEnabled: true, realtimeEnabled: true, runningMode: 'Normal' },
  }, true);
  assert.equal(result.mode, 'defender');
  assert.equal(result.providers.find(p => p.vendor === 'kaspersky').protectionState, 'snoozed');
  assert.equal(result.providers.find(p => p.vendor === 'defender').protectionState, 'on');
});

test('individual states never derive from registration or aggregate health', () => {
  const result = identifyProviders({ products: ['Kaspersky'], securityHealth: { result: 0, health: 0 } }, false);
  assert.equal(result.providers[0].protectionState, 'unknown');
  for (const [state, expected] of [[0, 'on'], [1, 'off'], [2, 'snoozed'], [3, 'expired'], [-1, 'unknown'], [100, 'unknown']]) {
    assert.equal(identifyProviders({ productStates: [{ name: 'Test AV', state }] }, false).providers[0].protectionState, expected);
  }
});
