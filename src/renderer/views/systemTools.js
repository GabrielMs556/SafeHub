import { escapeHtml, showToast, adminBannerHtml } from '../utils.js';

export async function renderSystemTools(container, state) {
  let activeTab = 'users';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Sistema, Usuários Locais & Formatação</h2>
        <p>Crie contas locais no Windows com senha/permissões ou acesse opções oficiais de formatação e restauração do computador.</p>
      </div>
    </div>
    ${adminBannerHtml(state.isAdmin)}

    <div class="tabs">
      <button class="tab-btn active" data-tab="users">1. Criar Usuário Local</button>
      <button class="tab-btn" data-tab="reset">2. Formatar / Restaurar Computador</button>
    </div>

    <div id="systools-body"></div>
  `;

  const body = document.getElementById('systools-body');

  container.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeTab = btn.dataset.tab;
      renderTab();
    });
  });

  async function renderUsersTab() {
    body.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-title">Novo Usuário Local do Windows</div>
          <form id="form-create-user" class="form-stack">
            <div class="form-field">
              <label for="u-name">Nome de Usuário (login) *</label>
              <input id="u-name" type="text" maxlength="20" placeholder="Ex.: suporte ou Gabriel" required />
            </div>

            <div class="form-field">
              <label for="u-fullname">Nome Completo (opcional)</label>
              <input id="u-fullname" type="text" maxlength="60" placeholder="Ex.: Gabriel Silva" />
            </div>

            <div class="form-field">
              <label for="u-desc">Descrição (opcional)</label>
              <input id="u-desc" type="text" maxlength="100" placeholder="Ex.: Conta administrativa de manutenção" />
            </div>

            <div class="form-row-2">
              <div class="form-field">
                <label for="u-pass">Senha (deixe vazio para sem senha)</label>
                <input id="u-pass" type="password" placeholder="Digite a senha" />
              </div>
              <div class="form-field">
                <label for="u-pass2">Confirmar Senha</label>
                <input id="u-pass2" type="password" placeholder="Repita a senha" />
              </div>
            </div>

            <div class="form-field">
              <label for="u-role">Tipo de Conta</label>
              <select id="u-role">
                <option value="standard">Usuário Padrão (Uso comum)</option>
                <option value="admin">Administrador (Acesso total ao sistema)</option>
              </select>
            </div>

            <div class="form-checks">
              <label><input type="checkbox" id="u-show-pass" /> Mostrar senhas</label>
              <label><input type="checkbox" id="u-never-exp" checked /> Senha nunca expira</label>
              <label><input type="checkbox" id="u-no-change" /> Usuário não pode alterar a senha</label>
            </div>

            <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:6px;">
              <button type="reset" class="btn btn-ghost btn-sm">Limpar Campos</button>
              <button type="submit" id="btn-submit-user" class="btn btn-primary">Criar Usuário Local</button>
            </div>
          </form>
        </div>

        <div class="card">
          <div class="card-title">
            Contas Locais Existentes
            <button type="button" id="btn-refresh-users" class="btn btn-secondary btn-sm">Atualizar Lista</button>
          </div>
          <div id="users-filter-bar" class="users-filter-bar hidden">
            <button type="button" class="btn btn-sm user-filter-btn active" data-filter="active">Contas Ativas (0)</button>
            <button type="button" class="btn btn-sm user-filter-btn" data-filter="disabled">Contas Desativadas (0)</button>
          </div>
          <div id="users-list" class="users-groups">
            <div style="display:flex;align-items:center;gap:8px;"><div class="spinner-sm"></div><span>Carregando contas...</span></div>
          </div>
        </div>
      </div>
    `;

    const pass1 = document.getElementById('u-pass');
    const pass2 = document.getElementById('u-pass2');
    const chkShow = document.getElementById('u-show-pass');
    const form = document.getElementById('form-create-user');
    const submitBtn = document.getElementById('btn-submit-user');
    const usersListEl = document.getElementById('users-list');
    const filterBarEl = document.getElementById('users-filter-bar');
    let cachedUsers = [];
    let currentUserFilter = 'active';

    chkShow.addEventListener('change', () => {
      const t = chkShow.checked ? 'text' : 'password';
      pass1.type = t;
      pass2.type = t;
    });

    function renderUserRow(u) {
      return `
        <div class="target-row">
          <div class="target-info">
            <div class="target-name">
              ${escapeHtml(u.name)}
              ${u.isCurrent ? '<span class="badge badge-blue">Atual</span>' : ''}
              ${u.isAdmin ? '<span class="badge badge-amber">Administrador</span>' : '<span class="badge badge-gray">Padrão</span>'}
              <span class="badge ${u.enabled ? 'badge-green' : 'badge-red'}">${u.enabled ? 'Ativa' : 'Desativada'}</span>
            </div>
            <div class="target-desc">
              ${u.fullName ? `${escapeHtml(u.fullName)} • ` : ''}Último logon: ${escapeHtml(u.lastLogon || 'Nunca')}
            </div>
          </div>
          ${!u.isCurrent ? `
            <button type="button" class="btn btn-ghost btn-sm btn-toggle-user" data-user="${escapeHtml(u.name)}" data-enabled="${u.enabled ? '1' : '0'}">
              ${u.enabled ? 'Desativar' : 'Ativar'}
            </button>
          ` : ''}
        </div>
      `;
    }

    function drawUsers() {
      if (!cachedUsers.length) {
        filterBarEl.classList.add('hidden');
        usersListEl.innerHTML = `<div class="stat-sub">Nenhuma conta local retornada.</div>`;
        return;
      }

      const activeUsers = cachedUsers
        .filter((u) => u.enabled)
        .sort((a, b) => (a.isCurrent === b.isCurrent ? a.name.localeCompare(b.name) : a.isCurrent ? -1 : 1));
      const disabledUsers = cachedUsers
        .filter((u) => !u.enabled)
        .sort((a, b) => a.name.localeCompare(b.name));

      filterBarEl.classList.remove('hidden');
      const fBtns = filterBarEl.querySelectorAll('.user-filter-btn');
      fBtns.forEach((b) => {
        const key = b.dataset.filter;
        b.classList.toggle('active', key === currentUserFilter);
        if (key === 'active') b.textContent = `Contas Ativas (${activeUsers.length})`;
        else if (key === 'disabled') b.textContent = `Contas Desativadas (${disabledUsers.length})`;
      });

      const sections = [];
      if (currentUserFilter === 'active') {
        sections.push(`
          <div class="user-group">
            <div class="user-group-header">
              <span class="user-group-title">Contas Ativas</span>
              <span class="badge badge-green">${activeUsers.length}</span>
            </div>
            <div class="target-list">
              ${activeUsers.length ? activeUsers.map(renderUserRow).join('') : '<div class="stat-sub">Nenhuma conta ativa.</div>'}
            </div>
          </div>
        `);
      }
      if (currentUserFilter === 'disabled') {
        sections.push(`
          <div class="user-group">
            <div class="user-group-header">
              <span class="user-group-title">Contas Desativadas</span>
              <span class="badge badge-red">${disabledUsers.length}</span>
            </div>
            <div class="target-list">
              ${disabledUsers.length ? disabledUsers.map(renderUserRow).join('') : '<div class="stat-sub">Nenhuma conta desativada.</div>'}
            </div>
          </div>
        `);
      }

      usersListEl.innerHTML = sections.join('');

      usersListEl.querySelectorAll('.btn-toggle-user').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const uname = btn.dataset.user;
          const nextEnabled = btn.dataset.enabled !== '1';
          btn.disabled = true;
          try {
            await window.apexAPI.sysTools.toggleUser(uname, nextEnabled);
            showToast(`Usuário "${uname}" ${nextEnabled ? 'ativado' : 'desativado'}!`, 'success');
            await loadUsers();
          } catch (err) {
            showToast(err.message, 'error');
            btn.disabled = false;
          }
        });
      });
    }

    filterBarEl.querySelectorAll('.user-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentUserFilter = btn.dataset.filter;
        drawUsers();
      });
    });

    async function loadUsers() {
      usersListEl.innerHTML = `<div style="display:flex;align-items:center;gap:8px;"><div class="spinner-sm"></div><span>Consultando contas locais...</span></div>`;
      try {
        cachedUsers = await window.apexAPI.sysTools.listUsers();
        drawUsers();
      } catch (err) {
        filterBarEl.classList.add('hidden');
        usersListEl.innerHTML = `<div class="alert alert-warn">Erro ao listar usuários: ${escapeHtml(err.message)}</div>`;
      }
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('u-name').value.trim();
      const fullName = document.getElementById('u-fullname').value.trim();
      const description = document.getElementById('u-desc').value.trim();
      const password = pass1.value;
      const confirmPass = pass2.value;
      const isAdmin = document.getElementById('u-role').value === 'admin';
      const passwordNeverExpires = document.getElementById('u-never-exp').checked;
      const userCannotChangePassword = document.getElementById('u-no-change').checked;

      if (password !== confirmPass) {
        showToast('As senhas digitadas não conferem.', 'error');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Criando...';
      try {
        await window.apexAPI.sysTools.createUser({
          username,
          fullName,
          description,
          password,
          isAdmin,
          passwordNeverExpires,
          userCannotChangePassword,
        });
        showToast(`Usuário local "${username}" criado com sucesso!`, 'success');
        form.reset();
        document.getElementById('u-never-exp').checked = true;
        pass1.type = 'password';
        pass2.type = 'password';
        await loadUsers();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Criar Usuário Local';
      }
    });

    document.getElementById('btn-refresh-users').addEventListener('click', loadUsers);
    await loadUsers();
  }

  function renderResetTab() {
    body.innerHTML = `
      <div class="alert alert-warn">
        <div>
          <strong>Dica antes de formatar:</strong> Salve documentos e fotos importantes em um pendrive ou nuvem. Nenhuma opção abaixo apaga nada imediatamente sem você confirmar antes.
        </div>
      </div>

      <div class="grid-3" style="margin-bottom:16px;">
        <div class="card card-interactive reset-card" data-mode="systemreset">
          <div style="width:100%;">
            <div class="card-title">
              1. Formatar Mantendo Arquivos
              <span class="badge badge-green">Mais Segura</span>
            </div>
            <p class="stat-sub" style="margin-bottom:12px;">
              Reinstala o Windows do zero para corrigir lentidão e erros, mas <strong>mantém suas fotos, documentos e pastas</strong>.
            </p>
            <div class="kv-list" style="margin-bottom:14px;">
              <div class="kv-item"><span class="kv-label">Seus arquivos</span><span class="kv-val" style="color:var(--green);">Mantidos</span></div>
              <div class="kv-item"><span class="kv-label">Programas instalados</span><span class="kv-val">Removidos</span></div>
              <div class="kv-item"><span class="kv-label">Ideal quando</span><span class="kv-val">PC lento ou travando</span></div>
            </div>
          </div>
          <span class="btn btn-primary btn-sm repair-pill-btn">Restaurar Mantendo Arquivos</span>
        </div>

        <div class="card card-interactive reset-card" data-mode="cleanpc">
          <div style="width:100%;">
            <div class="card-title">
              2. Formatar Tudo (Do Zero)
              <span class="badge badge-amber">Apaga Tudo</span>
            </div>
            <p class="stat-sub" style="margin-bottom:12px;">
              Zera o computador por completo, removendo arquivos, contas e programas, deixando o Windows limpo como de fábrica.
            </p>
            <div class="kv-list" style="margin-bottom:14px;">
              <div class="kv-item"><span class="kv-label">Seus arquivos</span><span class="kv-val" style="color:var(--red);">Apagados</span></div>
              <div class="kv-item"><span class="kv-label">Programas e ajustes</span><span class="kv-val" style="color:var(--red);">Apagados</span></div>
              <div class="kv-item"><span class="kv-label">Ideal quando</span><span class="kv-val">Vender ou zerar o PC</span></div>
            </div>
          </div>
          <span class="btn btn-secondary btn-sm repair-pill-btn">Iniciar Limpeza Completa</span>
        </div>

        <div class="card card-interactive reset-card" data-mode="winre">
          <div style="width:100%;">
            <div class="card-title">
              3. Formatar por Pendrive / Menu Azul
              <span class="badge badge-red">Reinicia o PC</span>
            </div>
            <p class="stat-sub" style="margin-bottom:12px;">
              Reinicia o computador direto na tela azul avançada do Windows para dar boot em um pendrive ou reparar a inicialização.
            </p>
            <div class="kv-list" style="margin-bottom:14px;">
              <div class="kv-item"><span class="kv-label">O que faz</span><span class="kv-val">Reinicia na tela azul</span></div>
              <div class="kv-item"><span class="kv-label">Pendrive bootável</span><span class="kv-val">Usar dispositivo</span></div>
              <div class="kv-item"><span class="kv-label">Ideal quando</span><span class="kv-val">Formatação técnica ISO</span></div>
            </div>
          </div>
          <span class="btn btn-danger btn-sm repair-pill-btn">Reiniciar para Tela Azul</span>
        </div>
      </div>

      <div id="reset-confirm-box" class="card hidden">
        <div class="card-title" style="color:var(--amber);">Confirmação de Segurança Obrigatória</div>
        <p class="stat-sub" id="reset-confirm-desc" style="margin-bottom:10px;"></p>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <input id="reset-confirm-input" type="text" placeholder="Digite FORMATAR para confirmar" style="max-width:260px;" />
          <button type="button" id="btn-confirm-reset" class="btn btn-danger btn-sm">Confirmar e Prosseguir</button>
          <button type="button" id="btn-cancel-reset" class="btn btn-ghost btn-sm">Cancelar</button>
        </div>
      </div>
    `;

    const confirmBox = document.getElementById('reset-confirm-box');
    const confirmDesc = document.getElementById('reset-confirm-desc');
    const confirmInput = document.getElementById('reset-confirm-input');
    let pendingMode = null;

    async function triggerReset(mode) {
      try {
        const res = await window.apexAPI.sysTools.resetPc(mode);
        showToast(res?.message || 'Assistente iniciado.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    body.querySelectorAll('.reset-card').forEach((card) => {
      card.addEventListener('click', () => {
        const mode = card.dataset.mode;
        if (mode === 'systemreset') {
          triggerReset(mode);
          return;
        }
        pendingMode = mode;
        confirmInput.value = '';
        confirmDesc.textContent = mode === 'winre'
          ? 'Isso solicita ao Windows uma REINICIALIZAÇÃO agora para a tela azul avançada ("Usar um dispositivo" ou "Solução de Problemas"). Salve tudo antes. O SafeHub não forçará o fechamento dos programas. Digite FORMATAR abaixo.'
          : 'Isso abrirá o assistente do Windows para formatar e apagar tudo do computador. Faça backup dos seus arquivos antes e digite FORMATAR abaixo para prosseguir.';
        confirmBox.classList.remove('hidden');
        confirmInput.focus();
      });
    });

    document.getElementById('btn-cancel-reset').addEventListener('click', () => {
      pendingMode = null;
      confirmBox.classList.add('hidden');
    });

    document.getElementById('btn-confirm-reset').addEventListener('click', async () => {
      if (confirmInput.value.trim().toUpperCase() !== 'FORMATAR') {
        showToast('Digite FORMATAR exatamente para confirmar.', 'error');
        return;
      }
      const mode = pendingMode;
      pendingMode = null;
      confirmBox.classList.add('hidden');
      if (mode) await triggerReset(mode);
    });
  }

  function renderTab() {
    if (activeTab === 'users') renderUsersTab();
    else renderResetTab();
  }


  renderTab();
}

