const EXCLUSIVE_TASKS = new Set([
  'cleaner:run', 'repair:run', 'security:scan', 'security:scan-independent-batch',
  'security:prepare-independent', 'security:update-independent', 'security:scan-independent',
  'security:import-definitions', 'drivers:install-online', 'drivers:install-offline',
  'drivers:backup-all', 'apps:uninstall', 'apps:upgrade-one', 'installer:install-winget',
  'installer:install-offline', 'scheduler:run-now', 'scheduler:save-config', 'history:import-backup',
  'sysTools:reset-pc', 'sysTools:create-restore-point', 'health:set-power-plan', 'updater:install', 'system:relaunch-admin',
]);

function createIpcPolicy({ assertSender, onRelease = () => {} }) {
  let busy = false;
  return {
    isBusy: () => busy,
    wrap(channel, handler) {
      return async (event, ...args) => {
        assertSender(event);
        if (!EXCLUSIVE_TASKS.has(channel)) return handler(event, ...args);
        if (busy) throw new Error('Já existe uma tarefa em andamento. Aguarde a conclusão antes de iniciar outra.');
        busy = true;
        try { return await handler(event, ...args); }
        finally { busy = false; onRelease(); }
      };
    },
  };
}
module.exports = { createIpcPolicy };
