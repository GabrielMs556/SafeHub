const list = value => Array.isArray(value) ? value : value ? [value] : [];
function identifyProviders({ products = [], installedProducts = [], productStates = [], status = null, productsRead = false, securityHealth = null }, defenderCanScan) {
  const known = [
    ['kaspersky', /kaspersky/i], ['bitdefender', /bitdefender/i],
    ['eset', /\beset\b|nod32/i], ['avast', /avast/i], ['avg', /\bavg\b/i],
    ['norton', /norton/i], ['mcafee', /mcafee/i], ['malwarebytes', /malwarebytes/i],
    ['trend-micro', /trend micro/i], ['sophos', /sophos/i], ['f-secure', /f-secure/i],
    ['avira', /avira/i], ['panda', /panda/i], ['webroot', /webroot/i],
    ['defender', /(?:microsoft|windows) defender|windows antivirus/i],
  ];
  const providers = [];
  for (const [items, registered] of [[list(productStates), true], [list(products), true], [list(installedProducts), false]]) {
    for (const item of items) {
      const name = typeof item === 'string' ? item : item?.name || '';
      if (!name) continue;
      if (!registered && /password|vpn|safe kids|secure connection|secure browser|webadvisor|cleanup|driver updater|tuneup/i.test(name)) continue;
      const vendor = known.find(([, rx]) => rx.test(name))?.[0] || 'other';
      const existing = providers.find(provider => provider.name.toLowerCase() === name.toLowerCase() || (vendor !== 'other' && provider.vendor === vendor));
      if (existing) { if (!existing.version && item?.version) existing.version = item.version; continue; }
      providers.push({ name, vendor, registered, version: item?.version || null,
        protectionState: ['on', 'off', 'snoozed', 'expired'][item?.state] || 'unknown',
        stateSource: Number.isInteger(item?.state) && item.state >= 0 && item.state <= 3 ? 'windows-security-center' : null,
        scanIntegration: vendor === 'defender' ? 'defender' : 'not-configured' });
    }
  }
  let defender = providers.find(provider => provider.vendor === 'defender');
  if (!defender && status) {
    defender = { name: 'Microsoft Defender', vendor: 'defender', registered: false, version: null, scanIntegration: 'defender', protectionState: 'unknown', stateSource: null };
    providers.push(defender);
  }
  if (defender && status) {
    if (status.serviceEnabled === true && status.antivirusEnabled === true && status.realtimeEnabled === true && !/passive|disabled/i.test(status.runningMode || '')) {
      defender.protectionState = 'on'; defender.stateSource = 'defender-status';
    } else if (status.antivirusEnabled === false || status.realtimeEnabled === false || /passive|disabled/i.test(status.runningMode || '')) {
      defender.protectionState = 'off'; defender.stateSource = 'defender-status';
    }
  }
  const external = providers.filter(provider => provider.vendor !== 'defender');
  const healthStates = ['good', 'unmonitored', 'attention', 'snoozed'];
  const health = securityHealth?.result === 0 && Number.isInteger(securityHealth.health) ? healthStates[securityHealth.health] || 'unknown' : 'unknown';
  return {
    productsRead: productsRead === true, providers, external,
    mode: defender?.protectionState === 'on' ? 'defender' : external.some(p => p.protectionState === 'on') ? 'third-party' : defenderCanScan ? 'defender' : external.some(p => p.protectionState === 'unknown') ? 'third-party' : 'unknown',
    // Aggregate Windows status, not proof of health of every listed product.
    health,
  };
}
module.exports = { identifyProviders };
