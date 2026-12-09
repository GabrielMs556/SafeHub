function createAdminRelaunch({ app, launch, prepareExit = () => {}, schedule = setTimeout }) {
  let restarting = false;
  return async function relaunchAdmin() {
    if (restarting) throw new Error('O SafeHub já está reiniciando. Aguarde a solicitação do Windows.');
    restarting = true;
    // The elevated replacement must be able to acquire the single-instance lock.
    app.releaseSingleInstanceLock();
    try {
      const launched = await launch(app.getAppPath(), app.isPackaged, process.execPath);
      if (launched !== true) throw new Error('Não foi possível confirmar a abertura do SafeHub como administrador.');
    } catch (error) {
      app.requestSingleInstanceLock();
      restarting = false;
      throw error;
    }
    schedule(() => {
      try { prepareExit(); } finally { app.exit(0); }
    }, 120);
    return true;
  };
}
module.exports = { createAdminRelaunch };
