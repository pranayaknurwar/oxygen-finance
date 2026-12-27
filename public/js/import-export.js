/* OXYGEN CSV Import / Export & Import History Controller */
(function () {
  'use strict';

  const app = window.OxygenApp;
  const api = window.OxygenAPI;

  const MAPPING_FIELDS = [
    { key: 'date', label: 'Date *', required: true },
    { key: 'title', label: 'Title *', required: true },
    { key: 'amount', label: 'Amount', required: false },
    { key: 'type', label: 'Type (income/expense)', required: false },
    { key: 'category', label: 'Category', required: false },
    { key: 'debit', label: 'Debit (optional)', required: false },
    { key: 'credit', label: 'Credit (optional)', required: false },
    { key: 'description', label: 'Description', required: false },
    { key: 'notes', label: 'Notes', required: false }
  ];

  const SUPPORTED_EXTS = ['.pdf', '.xlsx', '.xls', '.ods', '.csv', '.tsv', '.txt'];

  let activePreviewId = null;
  let activeHeaders = [];
  let activeMapping = {};
  let pendingFile = null;

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function setProgress(pct, label) {
    const wrap = document.getElementById('upload-progress-wrap');
    const bar = document.getElementById('upload-progress-bar');
    const text = document.getElementById('upload-progress-text');
    wrap.classList.remove('hidden');
    bar.style.width = `${pct}%`;
    text.textContent = label;
  }

  function hideProgress() {
    document.getElementById('upload-progress-wrap').classList.add('hidden');
  }

  function resetWizard() {
    activePreviewId = null;
    activeHeaders = [];
    activeMapping = {};
    pendingFile = null;
    document.getElementById('csv-file-input').value = '';
    document.getElementById('pdf-password-input').value = '';
    document.getElementById('pdf-password-box').classList.add('hidden');
    document.getElementById('selected-file-info').classList.add('hidden');
    document.getElementById('csv-wizard-steps').classList.add('hidden');
    document.getElementById('csv-import-result').classList.add('hidden');
    hideProgress();
  }

  function renderMappingControls() {
    const grid = document.getElementById('mapping-grid');
    grid.innerHTML = MAPPING_FIELDS.map((field) => {
      const opts = ['<option value="">-- Not mapped --</option>']
        .concat(activeHeaders.map((h) => `<option value="${app.escapeHtml(h)}" ${activeMapping[field.key] === h ? 'selected' : ''}>${app.escapeHtml(h)}</option>`))
        .join('');
      return `
        <div>
          <label for="map-${field.key}" class="oxy-label">${field.label}</label>
          <select id="map-${field.key}" data-map-field="${field.key}" class="oxy-input py-2">
            ${opts}
          </select>
        </div>
      `;
    }).join('');
  }

  function readCurrentMappingFromUI() {
    const mapping = {};
    document.querySelectorAll('[data-map-field]').forEach((el) => {
      mapping[el.dataset.mapField] = el.value || null;
    });
    return mapping;
  }

  function renderPreview(data) {
    activePreviewId = data.previewId;
    activeHeaders = data.headers || [];
    activeMapping = data.activeMapping || {};

    document.getElementById('csv-wizard-steps').classList.remove('hidden');
    document.getElementById('csv-import-result').classList.add('hidden');

    // File / statement metadata
    const info = document.getElementById('selected-file-info');
    info.classList.remove('hidden');
    document.getElementById('file-name-display').textContent = data.filename;
    document.getElementById('file-size-display').textContent = `${formatBytes(data.sizeBytes)} • ${data.totalRows} data row${data.totalRows === 1 ? '' : 's'}`;

    const badgeEl = document.getElementById('detected-source-badge');
    if (badgeEl) {
      const label = [data.detectedApp, data.sourceFormat ? data.sourceFormat.toUpperCase() : ''].filter(Boolean).join(' • ');
      if (label) {
        badgeEl.textContent = label;
        badgeEl.classList.remove('hidden');
      } else {
        badgeEl.classList.add('hidden');
      }
    }

    const noteEl = document.getElementById('parser-note-display');
    if (noteEl) {
      if (data.parserNote) {
        noteEl.textContent = data.parserNote;
        noteEl.classList.remove('hidden');
      } else {
        noteEl.classList.add('hidden');
      }
    }

    document.getElementById('pdf-password-box')?.classList.add('hidden');
    document.getElementById('csv-date-format').value = data.dateFormat || 'AUTO';
    renderMappingControls();

    // Raw preview table
    const rawHead = document.getElementById('raw-preview-head');
    const rawBody = document.getElementById('raw-preview-body');
    rawHead.innerHTML = '<tr>' + activeHeaders.map((h) => `<th class="px-3 py-2 text-left text-xs font-semibold text-slate-500 uppercase whitespace-nowrap">${app.escapeHtml(h)}</th>`).join('') + '</tr>';
    rawBody.innerHTML = (data.rawPreview || []).map((row) =>
      '<tr class="border-t border-slate-200/70 dark:border-slate-800/70">' +
      activeHeaders.map((_, idx) => `<td class="px-3 py-2 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap max-w-[200px] truncate">${app.escapeHtml(row[idx] ?? '')}</td>`).join('') +
      '</tr>'
    ).join('');

    // Validation results
    const mapErrEl = document.getElementById('mapping-error-box');
    const summaryWrap = document.getElementById('validation-summary-wrap');
    const confirmBtn = document.getElementById('btn-confirm-import');

    if (data.mappingError) {
      mapErrEl.classList.remove('hidden');
      mapErrEl.textContent = data.mappingError;
      summaryWrap.classList.add('hidden');
      confirmBtn.disabled = true;
      return;
    }

    mapErrEl.classList.add('hidden');
    summaryWrap.classList.remove('hidden');

    const s = data.summary;
    document.getElementById('val-total').textContent = s.totalRows;
    document.getElementById('val-valid').textContent = s.validCount;
    document.getElementById('val-dup').textContent = s.duplicateCount;
    document.getElementById('val-invalid').textContent = s.invalidCount;

    // Render valid sample
    const validBody = document.getElementById('valid-preview-body');
    validBody.innerHTML = (data.validSample || []).length === 0
      ? '<tr><td colspan="5" class="py-4 text-center text-xs text-slate-500">No new valid rows to import.</td></tr>'
      : data.validSample.map((r) => `
          <tr class="border-t border-slate-100 dark:border-slate-800/60">
            <td class="px-3 py-2 text-xs whitespace-nowrap">${app.escapeHtml(r.transaction_date)}</td>
            <td class="px-3 py-2 text-xs font-medium text-slate-900 dark:text-white">${app.escapeHtml(r.title)}</td>
            <td class="px-3 py-2 text-xs"><span class="${r.type === 'income' ? 'oxy-badge-income' : 'oxy-badge-expense'}">${r.type}</span></td>
            <td class="px-3 py-2 text-xs">${app.escapeHtml(r.category_name)}${r.createCategory ? ' <span class="text-emerald-500 font-semibold">(new)</span>' : ''}</td>
            <td class="px-3 py-2 text-xs text-right font-semibold">${app.formatMoney(r.amount)}</td>
          </tr>
        `).join('');

    // Render duplicates sample
    const dupSection = document.getElementById('dup-preview-section');
    const dupBody = document.getElementById('dup-preview-body');
    if (s.duplicateCount > 0) {
      dupSection.classList.remove('hidden');
      dupBody.innerHTML = (data.duplicateSample || []).map((r) => `
        <tr class="border-t border-amber-500/20">
          <td class="px-3 py-2 text-xs">${r.rowNumber}</td>
          <td class="px-3 py-2 text-xs">${app.escapeHtml(r.transaction_date)}</td>
          <td class="px-3 py-2 text-xs font-medium">${app.escapeHtml(r.title)}</td>
          <td class="px-3 py-2 text-xs text-right">${app.formatMoney(r.amount)}</td>
          <td class="px-3 py-2 text-xs text-amber-500">${app.escapeHtml(r.duplicateReason || 'Duplicate')}</td>
        </tr>
      `).join('');
    } else {
      dupSection.classList.add('hidden');
    }

    // Render invalid sample
    const invSection = document.getElementById('invalid-preview-section');
    const invBody = document.getElementById('invalid-preview-body');
    if (s.invalidCount > 0) {
      invSection.classList.remove('hidden');
      invBody.innerHTML = (data.invalidSample || []).map((r) => `
        <tr class="border-t border-rose-500/20">
          <td class="px-3 py-2 text-xs font-semibold">${r.rowNumber}</td>
          <td class="px-3 py-2 text-xs">${app.escapeHtml(r.raw?.date || '—')}</td>
          <td class="px-3 py-2 text-xs">${app.escapeHtml(r.raw?.title || '—')}</td>
          <td class="px-3 py-2 text-xs text-rose-500">${app.escapeHtml((r.errors || []).join('; '))}</td>
        </tr>
      `).join('');
    } else {
      invSection.classList.add('hidden');
    }

    const skipDups = document.getElementById('skip-duplicates-toggle').checked;
    const importableCount = s.validCount + (skipDups ? 0 : s.duplicateCount);
    confirmBtn.disabled = importableCount === 0 && s.invalidCount === 0;
    confirmBtn.textContent = importableCount > 0
      ? `Confirm & Import ${importableCount} Row${importableCount === 1 ? '' : 's'}`
      : 'Save Import Log (0 Valid Rows)';
  }

  async function handleFileSelected(file, pdfPassword = '') {
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    if (!SUPPORTED_EXTS.some((ext) => lowerName.endsWith(ext))) {
      app.showToast('Supported formats: PDF, Excel (.xlsx, .xls, .ods), CSV, TSV, and TXT.', 'error');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      app.showToast('File exceeds the 10 MB limit.', 'error');
      return;
    }

    pendingFile = file;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('dateFormat', document.getElementById('csv-date-format').value || 'AUTO');
    if (pdfPassword) fd.append('pdfPassword', pdfPassword);

    setProgress(40, lowerName.endsWith('.pdf') ? 'Reading & extracting PDF transactions...' : 'Parsing statement...');
    try {
      const res = await api.upload('/api/import/statement/preview', fd);
      setProgress(100, 'Statement parsed and validated.');
      setTimeout(hideProgress, 600);
      renderPreview(res);
      app.showToast(res.parserNote || 'Preview ready. Review mapping and confirm import.', 'success');
    } catch (err) {
      hideProgress();
      if (err.code === 'PDF_PASSWORD_REQUIRED' || err.code === 'PDF_WRONG_PASSWORD') {
        const box = document.getElementById('pdf-password-box');
        box.classList.remove('hidden');
        document.getElementById('pdf-password-input').focus();
      }
      app.showToast(err.message || 'Failed to parse statement file.', 'error');
    }
  }

  async function handlePastedText() {
    const rawText = document.getElementById('paste-statement-input').value.trim();
    if (!rawText) {
      app.showToast('Please paste UPI statement text, SMS alerts, or CSV lines first.', 'warning');
      return;
    }
    setProgress(45, 'Detecting transactions from pasted text...');
    try {
      const res = await api.post('/api/import/statement/preview', {
        rawText,
        dateFormat: document.getElementById('csv-date-format').value || 'AUTO'
      });
      setProgress(100, 'Transactions extracted!');
      setTimeout(hideProgress, 500);
      renderPreview(res);
      app.showToast(res.parserNote || 'Preview ready!', 'success');
    } catch (err) {
      hideProgress();
      app.showToast(err.message || 'Could not parse pasted text.', 'error');
    }
  }

  async function revalidatePreview() {
    if (!activePreviewId) return;
    const mapping = readCurrentMappingFromUI();
    const dateFormat = document.getElementById('csv-date-format').value;
    try {
      const res = await api.post('/api/import/csv/preview', {
        previewId: activePreviewId,
        mapping,
        dateFormat
      });
      renderPreview(res);
    } catch (err) {
      app.showToast(err.message || 'Failed to re-validate CSV.', 'error');
    }
  }

  async function loadImportHistory() {
    const tbody = document.getElementById('import-history-body');
    try {
      const res = await api.get('/api/import/history');
      const rows = res.data || [];
      if (rows.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center text-sm text-slate-500">No CSV imports yet.</td></tr>';
        return;
      }

      tbody.innerHTML = rows.map((r) => {
        const badge =
          r.status === 'completed' ? 'bg-emerald-500/15 text-emerald-500'
          : r.status === 'partial' ? 'bg-amber-500/15 text-amber-500'
          : 'bg-rose-500/15 text-rose-500';
        return `
          <tr class="border-b border-slate-100 dark:border-slate-800/70 hover:bg-slate-50 dark:hover:bg-navy-800/40 transition">
            <td class="py-3 px-4 text-sm font-medium text-slate-900 dark:text-white truncate max-w-[200px]">${app.escapeHtml(r.filename)}</td>
            <td class="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">${app.escapeHtml(r.created_at)}</td>
            <td class="py-3 px-4 text-xs text-right">${r.total_rows}</td>
            <td class="py-3 px-4 text-xs text-right font-semibold text-emerald-500">${r.imported_rows}</td>
            <td class="py-3 px-4 text-xs text-right ${r.failed_rows > 0 ? 'font-semibold text-rose-500' : 'text-slate-500'}">${r.failed_rows}</td>
            <td class="py-3 px-4"><span class="text-xs font-semibold capitalize px-2.5 py-0.5 rounded-full ${badge}">${app.escapeHtml(r.status)}</span></td>
            <td class="py-3 px-4 text-right">
              ${r.failed_rows > 0
                ? `<a href="/api/import/${r.id}/errors" class="text-xs font-semibold text-rose-500 hover:underline inline-flex items-center gap-1"><i data-lucide="download" class="w-3.5 h-3.5"></i>Errors CSV</a>`
                : '<span class="text-xs text-slate-400">—</span>'}
            </td>
          </tr>
        `;
      }).join('');
      app.refreshIcons();
    } catch (_) {
      tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center text-sm text-rose-500">Failed to load import history.</td></tr>';
    }
  }

  function populateExportFilters() {
    const catSel = document.getElementById('exp-category');
    catSel.innerHTML = '<option value="">All Categories</option>' +
      app.state.categories.map((c) => `<option value="${c.id}">${app.escapeHtml(c.name)} (${c.type})</option>`).join('');

    const monthSel = document.getElementById('exp-month');
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    monthSel.innerHTML = '<option value="">Any Month</option>' +
      months.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');

    const yearSel = document.getElementById('exp-year');
    const nowY = new Date().getFullYear();
    yearSel.innerHTML = '<option value="">Any Year</option>' +
      [nowY, nowY - 1, nowY - 2, nowY - 3].map((y) => `<option value="${y}">${y}</option>`).join('');
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const user = await app.bootstrapPage({
      pageId: 'import-export',
      title: 'Import / Export',
      subtitle: 'Bulk import bank CSV files or export your transaction history'
    });
    if (!user) return;

    document.getElementById('csv-date-format').value = 'AUTO';
    populateExportFilters();

    // Mode tabs (Upload File vs Paste Text)
    const tabUpload = document.getElementById('tab-upload-file');
    const tabPaste = document.getElementById('tab-paste-text');
    const panelUpload = document.getElementById('panel-upload-file');
    const panelPaste = document.getElementById('panel-paste-text');

    const activateTab = (mode) => {
      const isUpload = mode === 'upload';
      panelUpload.classList.toggle('hidden', !isUpload);
      panelPaste.classList.toggle('hidden', isUpload);
      tabUpload.className = isUpload
        ? 'px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 text-emerald-950 transition'
        : 'px-4 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition';
      tabPaste.className = !isUpload
        ? 'px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 text-emerald-950 transition'
        : 'px-4 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition';
    };

    tabUpload.addEventListener('click', () => activateTab('upload'));
    tabPaste.addEventListener('click', () => activateTab('paste'));
    document.getElementById('btn-parse-text').addEventListener('click', handlePastedText);
    document.getElementById('btn-unlock-pdf').addEventListener('click', () => {
      const pw = document.getElementById('pdf-password-input').value;
      if (pendingFile) handleFileSelected(pendingFile, pw);
    });
    document.getElementById('pdf-password-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (pendingFile) handleFileSelected(pendingFile, e.target.value);
      }
    });

    // Drag & Drop handlers
    const dropzone = document.getElementById('csv-dropzone');
    const fileInput = document.getElementById('csv-file-input');

    dropzone.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      fileInput.click();
    });
    document.getElementById('btn-browse-csv').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => handleFileSelected(e.target.files[0]));

    ['dragenter', 'dragover'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.add('border-emerald-500', 'bg-emerald-500/5');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.remove('border-emerald-500', 'bg-emerald-500/5');
      });
    });
    dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file) handleFileSelected(file);
    });

    document.getElementById('btn-clear-csv').addEventListener('click', resetWizard);
    document.getElementById('btn-revalidate').addEventListener('click', revalidatePreview);
    document.getElementById('csv-date-format').addEventListener('change', revalidatePreview);
    document.getElementById('mapping-grid').addEventListener('change', revalidatePreview);
    document.getElementById('skip-duplicates-toggle').addEventListener('change', () => {
      const valid = Number(document.getElementById('val-valid').textContent) || 0;
      const dups = Number(document.getElementById('val-dup').textContent) || 0;
      const skip = document.getElementById('skip-duplicates-toggle').checked;
      const totalToImport = valid + (skip ? 0 : dups);
      const btn = document.getElementById('btn-confirm-import');
      btn.textContent = totalToImport > 0
        ? `Confirm & Import ${totalToImport} Row${totalToImport === 1 ? '' : 's'}`
        : 'Save Import Log (0 Valid Rows)';
    });

    // Confirm import
    document.getElementById('btn-confirm-import').addEventListener('click', async () => {
      if (!activePreviewId) return;
      const btn = document.getElementById('btn-confirm-import');
      btn.disabled = true;
      btn.textContent = 'Importing into database...';

      try {
        const res = await api.post('/api/import/csv/confirm', {
          previewId: activePreviewId,
          mapping: readCurrentMappingFromUI(),
          dateFormat: document.getElementById('csv-date-format').value,
          skipDuplicates: document.getElementById('skip-duplicates-toggle').checked
        });

        const s = res.summary;
        document.getElementById('csv-wizard-steps').classList.add('hidden');
        const resultEl = document.getElementById('csv-import-result');
        resultEl.classList.remove('hidden');
        resultEl.innerHTML = `
          <div class="p-6 rounded-2xl border border-emerald-500/30 bg-emerald-500/10">
            <div class="flex items-center gap-3 mb-4">
              <div class="w-10 h-10 rounded-xl bg-emerald-500 text-emerald-950 flex items-center justify-center">
                <i data-lucide="check-circle-2" class="w-6 h-6"></i>
              </div>
              <div>
                <h3 class="text-base font-bold text-slate-900 dark:text-white">Import Complete</h3>
                <p class="text-xs text-slate-600 dark:text-slate-300">Your transactions and analytics have been updated in SQLite.</p>
              </div>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-5">
              <div class="p-3 rounded-xl bg-white/70 dark:bg-navy-900/70"><p class="text-xs text-slate-500">Total Rows</p><p class="text-lg font-bold">${s.totalRows}</p></div>
              <div class="p-3 rounded-xl bg-white/70 dark:bg-navy-900/70"><p class="text-xs text-emerald-500">Imported</p><p class="text-lg font-bold text-emerald-500">${s.importedRows}</p></div>
              <div class="p-3 rounded-xl bg-white/70 dark:bg-navy-900/70"><p class="text-xs text-amber-500">Duplicates</p><p class="text-lg font-bold text-amber-500">${s.duplicateRows}</p></div>
              <div class="p-3 rounded-xl bg-white/70 dark:bg-navy-900/70"><p class="text-xs text-rose-500">Invalid</p><p class="text-lg font-bold text-rose-500">${s.invalidRows}</p></div>
              <div class="p-3 rounded-xl bg-white/70 dark:bg-navy-900/70"><p class="text-xs text-slate-500">Skipped</p><p class="text-lg font-bold">${s.skippedRows}</p></div>
            </div>
            <div class="flex flex-wrap items-center gap-3">
              <a href="/transactions.html" class="oxy-btn-primary">View Transactions</a>
              <a href="/dashboard.html" class="oxy-btn-secondary">Go to Dashboard</a>
              ${s.failedRows > 0 ? `<a href="/api/import/${s.importId}/errors" class="oxy-btn-danger"><i data-lucide="download" class="w-4 h-4"></i>Download Error Report CSV</a>` : ''}
            </div>
          </div>
        `;
        activePreviewId = null;
        app.refreshIcons();
        app.showToast(res.message, 'success');
        await loadImportHistory();
        app.loadNotifications();
      } catch (err) {
        app.showToast(err.message || 'CSV import failed.', 'error');
        btn.disabled = false;
      }
    });

    // Export CSV
    document.getElementById('btn-export-csv').addEventListener('click', () => {
      const qs = new URLSearchParams();
      const type = document.getElementById('exp-type').value;
      const cat = document.getElementById('exp-category').value;
      const start = document.getElementById('exp-start').value;
      const end = document.getElementById('exp-end').value;
      const month = document.getElementById('exp-month').value;
      const year = document.getElementById('exp-year').value;

      if (type) qs.set('type', type);
      if (cat) qs.set('category_id', cat);
      if (month && year) {
        qs.set('month', month);
        qs.set('year', year);
      } else {
        if (start) qs.set('start_date', start);
        if (end) qs.set('end_date', end);
      }
      api.downloadUrl(`/api/export/csv?${qs.toString()}`);
    });

    document.getElementById('btn-export-all').addEventListener('click', () => {
      api.downloadUrl('/api/export/csv');
    });

    await loadImportHistory();
  });
})();
