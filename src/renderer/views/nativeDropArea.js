// Windows' legacy shell file-drop control can receive Explorer drops into an
// elevated app. Keep its native child exactly over the visible DOM drop area.
export function visibleDropBounds(element, width, height) {
  const rect = element.getBoundingClientRect();
  let left = Math.max(0, rect.left), top = Math.max(0, rect.top);
  let right = Math.min(width, rect.right), bottom = Math.min(height, rect.bottom);
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const styles = getComputedStyle(parent);
    const bounds = parent.getBoundingClientRect();
    if (/auto|scroll|hidden|clip/.test(styles.overflowX)) { left = Math.max(left, bounds.left); right = Math.min(right, bounds.right); }
    if (/auto|scroll|hidden|clip/.test(styles.overflowY)) { top = Math.max(top, bounds.top); bottom = Math.min(bottom, bounds.bottom); }
  }
  if (right - left < 8 || bottom - top < 8 || element.closest('details:not([open])')) return null;
  // Rounded corners belong to the card behind the zone, not to the drop zone.
  // Sample its interior cross instead of its transparent corner pixels.
  const middleX = (left + right) / 2, middleY = (top + bottom) / 2;
  const uncovered = [[middleX, middleY], [left + (right - left) * .25, middleY], [left + (right - left) * .75, middleY],
    [middleX, top + (bottom - top) * .25], [middleX, top + (bottom - top) * .75]].every(([x, y]) => {
    const hit = document.elementFromPoint(x, y);
    return hit === element || element.contains(hit);
  });
  return uncovered ? { left, top, width: right - left, height: bottom - top } : null;
}

export function mountNativeDropArea({ element, enabled, onFiles, onStatus }) {
  const api = window.apexAPI.security;
  if (!api.updateNativeDropArea || !api.onNativeDrop) {
    onStatus({ type: 'error', message: 'O suporte a arrastar não foi carregado nesta sessão. Feche todas as janelas do SafeHub e abra novamente para carregar a atualização.' });
    return { refresh() {} };
  }
  onStatus({ type: 'initializing' });
  let disposed = false, frame = null, last = '', cleanup, resetting = false, retryTimer = null, blockedAttempts = 0, recoveryTimer = null, recoveryAttempts = 0;
  const unsubscribe = api.onNativeDrop(event => {
    if (disposed || resetting) return;
    if (event.type === 'wheel' && enabled()) {
      const scroller = element.closest('.view-container');
      scroller?.scrollBy({ top: event.deltaY, left: event.deltaX, behavior: 'instant' });
    }
    else if (event.type === 'error' || event.type === 'unavailable') {
      last = '';
      if (enabled() && recoveryAttempts++ < 2) {
        onStatus({ type: 'reconnecting' });
        if (recoveryTimer !== null) clearTimeout(recoveryTimer);
        recoveryTimer = setTimeout(() => { recoveryTimer = null; return reset(); }, 500);
      } else onStatus(event);
    }
    else if (event.type === 'files' && enabled()) { recoveryAttempts = 0; onFiles(event.files); }
    else onStatus(event);
  });
  const color = value => {
    const parts = value.match(/\d+/g);
    return parts?.length >= 3 ? `#${parts.slice(0, 3).map(n => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}` : '#161e2e';
  };
  function update() {
    frame = null;
    if (disposed || resetting) return;
    if (!element.isConnected) { cleanup(); return; }
    const rect = enabled() ? visibleDropBounds(element, window.innerWidth, window.innerHeight) : null;
    const scale = window.devicePixelRatio || 1;
    const styles = getComputedStyle(element.closest('.card') || element);
    const value = rect ? {
      enabled: true, x: Math.round(rect.left * scale), y: Math.round(rect.top * scale),
      width: Math.round(rect.width * scale), height: Math.round(rect.height * scale),
      background: color(styles.backgroundColor), foreground: color(styles.color),
    } : { enabled: false };
    const serialized = JSON.stringify(value);
    if (serialized === last) return;
    last = serialized;
    api.updateNativeDropArea(value).then(result => {
      if (result?.blocked && value.enabled) {
        last = '';
        onStatus({ type: 'waiting' });
        if (!disposed && blockedAttempts++ < 8) { clearTimeout(retryTimer); retryTimer = setTimeout(refresh, 250); }
        return;
      }
      blockedAttempts = 0;
      if (result?.supported === false) onStatus({ type: 'error', message: 'A recepção nativa de arquivos está disponível apenas no Windows.' });
      else if (!value.enabled) onStatus({ type: 'hidden' });
    }).catch(error => onStatus({ type: 'error', message: `Não foi possível posicionar a área de arquivos: ${error.message}` }));
  }
  function refresh() { if (!disposed && frame === null) frame = requestAnimationFrame(update); }
  function resume() { if (disposed) return; last = ''; blockedAttempts = 0; recoveryAttempts = 0; refresh(); }
  async function reset() {
    if (disposed || resetting) return;
    resetting = true;
    try { await api.updateNativeDropArea({ enabled: false, dispose: true }); }
    catch (error) { onStatus({ type: 'error', message: `Não foi possível reiniciar a recepção de arquivos: ${error.message}` }); }
    finally { resetting = false; last = ''; refresh(); }
  }
  const resize = new ResizeObserver(refresh);
  resize.observe(element);
  const changes = new MutationObserver(refresh);
  changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'open', 'style'] });
  changes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  window.addEventListener('resize', refresh);
  document.addEventListener('scroll', refresh, true);
  cleanup = () => {
    disposed = true;
    if (retryTimer !== null) clearTimeout(retryTimer);
    if (recoveryTimer !== null) clearTimeout(recoveryTimer);
    if (frame !== null) cancelAnimationFrame(frame);
    resize.disconnect(); changes.disconnect(); unsubscribe();
    window.removeEventListener('resize', refresh);
    document.removeEventListener('scroll', refresh, true);
    api.updateNativeDropArea({ enabled: false, dispose: true }).catch(() => {});
  };
  refresh();
  return { refresh, resume, reset, dispose: cleanup };
}
