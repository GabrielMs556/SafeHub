function createTaskNotifier({ Notification, getWindow, onOpen }) {
  const active = new Set();
  return function notify(payload) {
    if (!payload || typeof payload.task !== 'string' || typeof payload.result !== 'string') return { shown: false };
    if (!Notification.isSupported()) return { shown: false };
    try {
      const notice = new Notification({
        title: `SafeHub — ${payload.task.slice(0, 100)}`,
        body: `${payload.result.slice(0, 180)}\nClique para voltar ao SafeHub.`,
        silent: false,
      });
      active.add(notice);
      const release = () => active.delete(notice);
      notice.on('close', release);
      notice.on('failed', release);
      notice.on('click', () => {
        release();
        const window = getWindow();
        if (!window || window.isDestroyed()) return;
        if (window.isMinimized()) window.restore();
        window.show(); window.focus();
        onOpen(typeof payload.sessionId === 'string' ? payload.sessionId.slice(0, 100) : null);
      });
      notice.show();
      return { shown: true };
    } catch { return { shown: false }; }
  };
}
module.exports = { createTaskNotifier };
