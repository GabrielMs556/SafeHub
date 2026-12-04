import { formatBytes, escapeHtml, showToast } from '../utils.js';

export async function renderHardware(container, state) {
  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Peças Instaladas no PC (Inventário Completo)</h2>
        <p>Detecção detalhada de processador, placa-mãe, pentes de RAM, placas de vídeo, SSD/HD, rede, áudio e monitores.</p>
      </div>
      <div class="header-actions">
        <button class="btn btn-secondary" id="btn-export-hw" disabled>Exportar Relatório (.json)</button>
        <button class="btn btn-primary" id="btn-scan-hw">Escanear Hardware</button>
      </div>
    </div>
    <div id="hw-results"></div>
  `;

  const resultsEl = document.getElementById('hw-results');
  const exportBtn = document.getElementById('btn-export-hw');
  const scanBtn = document.getElementById('btn-scan-hw');

  function asArray(v) {
    if (Array.isArray(v)) return v;
    return v && typeof v === 'object' ? [v] : [];
  }

  function renderData(inv) {
    if (!inv) {
      resultsEl.innerHTML = `<div class="card">Clique em <strong>Escanear Hardware</strong> para identificar todas as peças instaladas.</div>`;
      return;
    }

    exportBtn.disabled = false;

    const cpusHtml = asArray(inv.cpus).map((c) => `
      <div class="kv-list">
        <div class="kv-item"><span class="kv-label">Modelo</span><span class="kv-val">${escapeHtml(c.name)}</span></div>
        <div class="kv-item"><span class="kv-label">Núcleos / Threads</span><span class="kv-val">${c.cores} Núcleos / ${c.logicalProcessors} Threads</span></div>
        <div class="kv-item"><span class="kv-label">Clock Atual / Base Máx.</span><span class="kv-val">${c.currentClockMhz} MHz / ${c.maxClockMhz} MHz</span></div>
        <div class="kv-item"><span class="kv-label">Soquete</span><span class="kv-val">${escapeHtml(c.socket || '-')}</span></div>
        <div class="kv-item"><span class="kv-label">Cache L2 / L3</span><span class="kv-val">${c.l2CacheKB || 0} KB / ${c.l3CacheKB || 0} KB</span></div>
        <div class="kv-item"><span class="kv-label">Virtualização</span><span class="kv-val">${c.virtualization ? 'Ativada' : 'Desativada/N/D'}</span></div>
      </div>
    `).join('<hr style="border-color:var(--border);margin:12px 0;" />');

    const mb = inv.motherboard || {};
    const moboHtml = `
      <div class="kv-list">
        <div class="kv-item"><span class="kv-label">Fabricante</span><span class="kv-val">${escapeHtml(mb.manufacturer || '-')}</span></div>
        <div class="kv-item"><span class="kv-label">Modelo da Placa</span><span class="kv-val">${escapeHtml(mb.product || '-')}</span></div>
        <div class="kv-item"><span class="kv-label">Versão / Revisão</span><span class="kv-val">${escapeHtml(mb.version || '-')}</span></div>
        <div class="kv-item"><span class="kv-label">BIOS</span><span class="kv-val">${escapeHtml(mb.biosManufacturer || '')} ${escapeHtml(mb.biosVersion || '-')}</span></div>
        <div class="kv-item"><span class="kv-label">Data da BIOS</span><span class="kv-val">${escapeHtml(mb.biosReleaseDate || '-')}</span></div>
        <div class="kv-item"><span class="kv-label">Modelo do Sistema</span><span class="kv-val">${escapeHtml(mb.systemManufacturer || '')} ${escapeHtml(mb.systemModel || '')}</span></div>
      </div>
    `;

    const ram = inv.ram || { sticks: [] };
    const ramSticksHtml = asArray(ram.sticks).map((s, i) => `
      <div class="target-row" style="margin-top:8px;">
        <div class="target-info">
          <div class="target-name">
            Slot ${escapeHtml(s.slot || `#${i + 1}`)}
            <span class="badge badge-blue">${escapeHtml(s.memoryType)}</span>
            <span class="badge badge-green">${formatBytes(s.capacityBytes)}</span>
          </div>
          <div class="target-desc">
            Fabricante: ${escapeHtml(s.manufacturer)} • Part Number: ${escapeHtml(s.partNumber || '-')} • Velocidade: ${s.configuredSpeedMhz || s.speedMhz || '-'} MT/s (Nominal: ${s.speedMhz || '-'} MT/s)
          </div>
        </div>
      </div>
    `).join('');

    const gpusHtml = asArray(inv.gpus).map((g) => `
      <div class="card" style="background:var(--bg-surface);margin-bottom:10px;">
        <div class="card-title">${escapeHtml(g.name)} <span class="badge ${g.status === 'OK' ? 'badge-green' : 'badge-amber'}">${escapeHtml(g.status || 'OK')}</span></div>
        <div class="kv-list">
          <div class="kv-item"><span class="kv-label">VRAM Dedicada</span><span class="kv-val">${g.vramBytes > 0 ? formatBytes(g.vramBytes) : 'Compartilhada / N/D'}</span></div>
          <div class="kv-item"><span class="kv-label">Versão do Driver</span><span class="kv-val">${escapeHtml(g.driverVersion || '-')} (${escapeHtml(g.driverDate || '-')})</span></div>
          <div class="kv-item"><span class="kv-label">Resolução / Taxa</span><span class="kv-val">${escapeHtml(g.resolution || '-')}</span></div>
        </div>
      </div>
    `).join('');

    const disksHtml = asArray(inv.storage?.physicalDisks).map((d) => {
      const healthBadge = d.healthStatus === 'Healthy' ? 'badge-green' : 'badge-red';
      return `
        <div class="target-row">
          <div class="target-info">
            <div class="target-name">
              ${escapeHtml(d.friendlyName)}
              <span class="badge badge-blue">${escapeHtml(d.mediaType)} • ${escapeHtml(d.busType)}</span>
              <span class="badge ${healthBadge}">${escapeHtml(d.healthStatus)}</span>
            </div>
            <div class="target-desc">
              Capacidade: ${formatBytes(d.sizeBytes)}
              ${d.temperatureC !== null ? ` • Temp: ${d.temperatureC} °C` : ''}
              ${d.wearPercent !== null ? ` • Desgaste: ${d.wearPercent}%` : ''}
              ${d.powerOnHours !== null ? ` • Horas ligado: ${d.powerOnHours}h` : ''}
              • Firmware: ${escapeHtml(d.firmwareVersion || '-')}
            </div>
          </div>
        </div>
      `;
    }).join('');

    const netHtml = asArray(inv.network).map((n) => `
      <div class="kv-item">
        <span class="kv-label">${escapeHtml(n.name)} (${escapeHtml(n.description)})</span>
        <span class="kv-val">${escapeHtml(n.status)} • ${escapeHtml(n.linkSpeed || '-')} • MAC ${escapeHtml(n.macAddress || '-')}</span>
      </div>
    `).join('');

    const audioHtml = asArray(inv.audio).map((a) => `
      <div class="kv-item">
        <span class="kv-label">${escapeHtml(a.name)}</span>
        <span class="kv-val">${escapeHtml(a.manufacturer || '-')} (${escapeHtml(a.status || 'OK')})</span>
      </div>
    `).join('');

    const monHtml = asArray(inv.monitors).map((m) => `
      <div class="kv-item">
        <span class="kv-label">${escapeHtml(m.manufacturer)} ${escapeHtml(m.model)}</span>
        <span class="kv-val">Série: ${escapeHtml(m.serial || '-')} (${m.year || '-'})</span>
      </div>
    `).join('');

    const batList = asArray(inv.batteries);
    const batHtml = batList.length
      ? batList.map((b) => `<div class="kv-item"><span class="kv-label">${escapeHtml(b.name)}</span><span class="kv-val">${b.estimatedChargeRemaining}% • ${escapeHtml(b.status)}</span></div>`).join('')
      : '<div class="stat-sub">Nenhuma bateria detectada (Desktop / PC de mesa).</div>';

    resultsEl.innerHTML = `
      <div class="grid-2" style="margin-bottom:16px;">
        <div class="card">
          <div class="card-title">Processador (CPU)</div>
          ${cpusHtml || '<div class="stat-sub">Não detectado</div>'}
        </div>
        <div class="card">
          <div class="card-title">Placa-Mãe & BIOS</div>
          ${moboHtml}
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:16px;">
        <div class="card">
          <div class="card-title">
            Memória RAM
            <span class="badge badge-blue">${formatBytes(ram.totalBytes)} (${ram.usedSlots}/${ram.totalSlots} slots usados)</span>
          </div>
          ${ramSticksHtml || '<div class="stat-sub">Nenhum pente detectado</div>'}
        </div>
        <div class="card">
          <div class="card-title">Placa(s) de Vídeo (GPU)</div>
          ${gpusHtml || '<div class="stat-sub">Nenhuma GPU detectada</div>'}
        </div>
      </div>

      <div class="card" style="margin-bottom:16px;">
        <div class="card-title">Armazenamento (SSD / NVMe / HDD & Volumes)</div>
        <div class="target-list">${disksHtml || asArray(inv.storage?.volumes).map((v) => `
          <div class="target-row">
            <div class="target-info">
              <div class="target-name">
                Volume ${escapeHtml(v.driveLetter)} ${v.label ? `(${escapeHtml(v.label)})` : ''}
                <span class="badge badge-blue">${escapeHtml(v.fileSystem || 'NTFS')}</span>
                <span class="badge badge-green">${escapeHtml(v.healthStatus || 'OK')}</span>
              </div>
              <div class="target-desc">Livre: ${formatBytes(v.freeBytes)} de ${formatBytes(v.sizeBytes)}</div>
            </div>
          </div>
        `).join('') || '<div class="stat-sub">Nenhum disco físico encontrado</div>'}</div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-title">Adaptadores de Rede</div>
          <div class="kv-list">${netHtml || '<div class="stat-sub">Nenhum adaptador físico</div>'}</div>
        </div>
        <div class="card">
          <div class="card-title">Áudio, Monitores & Bateria</div>
          <div class="kv-list">
            ${audioHtml}
            ${monHtml}
            ${batHtml}
          </div>
        </div>
      </div>
    `;
  }

  async function scan() {
    scanBtn.disabled = true;
    scanBtn.textContent = 'Escaneando...';
    resultsEl.innerHTML = `
      <div class="card" style="display:flex;align-items:center;gap:12px;">
        <div class="spinner-sm"></div>
        <span>Consultando todas as peças via WMI/CIM e Registro do Windows...</span>
      </div>
    `;
    try {
      const inv = await window.apexAPI.hardware.scanAll();
      state.hardwareInventory = inv;
      renderData(inv);
      showToast('Inventário de hardware concluído!', 'success');
    } catch (err) {
      resultsEl.innerHTML = `<div class="alert alert-warn">Erro ao escanear peças: ${escapeHtml(err.message)}</div>`;
    } finally {
      scanBtn.disabled = false;
      scanBtn.textContent = 'Escanear Hardware';
    }
  }

  scanBtn.addEventListener('click', scan);
  exportBtn.addEventListener('click', async () => {
    if (!state.hardwareInventory) return;
    const res = await window.apexAPI.hardware.exportReport(state.hardwareInventory);
    if (res?.saved) {
      showToast(`Relatório salvo em: ${res.filePath}`, 'success');
    }
  });

  if (state.hardwareInventory) {
    renderData(state.hardwareInventory);
  } else if (state.hardwarePromise) {
    scanBtn.disabled = true;
    scanBtn.textContent = 'Escaneando...';
    resultsEl.innerHTML = `
      <div class="card" style="display:flex;align-items:center;gap:12px;">
        <div class="spinner-sm"></div>
        <span>Finalizando leitura de peças iniciada na abertura...</span>
      </div>
    `;
    const inv = await state.hardwarePromise;
    scanBtn.disabled = false;
    scanBtn.textContent = 'Escanear Hardware';
    if (inv) {
      renderData(inv);
    } else {
      await scan();
    }
  } else {
    await scan();
  }
}

