export function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(num) / Math.log(1024)));
  const val = num / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(2)} ${units[idx]}`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 4200);
}

export function adminBannerHtml(isAdmin) {
  if (isAdmin) return '';
  return `
    <div class="alert alert-warn">
      <div>
        <strong>Modo Usuário Padrão:</strong> Algumas ações avançadas (SFC, DISM, Cache do Windows Update e varreduras do Defender) exigem privilégios de Administrador.
      </div>
      <button class="btn btn-sm btn-secondary" data-action="elevate-admin">Reiniciar como Admin</button>
    </div>
  `;
}

