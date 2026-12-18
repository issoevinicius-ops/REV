import {
  formatBytes,
  formatNumber,
  formatSyncDateTime,
  inspectCsvHeader,
  streamCsvRows,
  waitWithAbort,
} from '../../core/csv.js';

const BATCH_SIZE = 1000;
const MAX_RETRIES = 2;

export function createCompaniesImportModule({ apiFetch, onCompaniesUpdated }) {
  const countBadge = document.getElementById('companies-count-badge');
  const lastSyncEl = document.getElementById('companies-last-sync');
  const dropzone = document.getElementById('csv-dropzone');
  const fileInput = document.getElementById('csv-file-input');
  const validationErrorEl = document.getElementById('csv-validation-error');

  const readyPanel = document.getElementById('csv-ready-state');
  const fileNameEl = document.getElementById('csv-file-name');
  const fileStatsEl = document.getElementById('csv-file-stats');
  const clearBtn = document.getElementById('csv-clear-btn');
  const startBtn = document.getElementById('csv-start-btn');

  const progressPanel = document.getElementById('csv-progress-state');
  const progressLabelEl = document.getElementById('csv-progress-label');
  const progressCounterEl = document.getElementById('csv-progress-counter');
  const progressBarWrap = document.getElementById('csv-progress-bar-wrap');
  const progressFillEl = document.getElementById('csv-progress-fill');
  const batchDetailEl = document.getElementById('csv-batch-detail');
  const cancelBtn = document.getElementById('csv-cancel-btn');

  const resultPanel = document.getElementById('csv-result-state');
  const resultTitleEl = document.getElementById('csv-result-title');
  const resUpsertedEl = document.getElementById('csv-res-upserted');
  const resDedupEl = document.getElementById('csv-res-dedup');
  const resSkippedEl = document.getElementById('csv-res-skipped');
  const resetBtn = document.getElementById('csv-reset-btn');

  let statsLoaded = false;
  let totalCompaniesCount = 0;
  let selectedFile = null;
  let parsedMeta = null;
  let isImporting = false;
  let abortedByReset = false;
  let abortController = null;

  async function apiJson(url, options) {
    const res = await apiFetch(url, options);
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(payload?.error || `Erro HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return payload;
  }

  function showError(message) {
    if (!message) {
      validationErrorEl.textContent = '';
      validationErrorEl.classList.add('is-hidden');
      return;
    }
    validationErrorEl.textContent = message;
    validationErrorEl.classList.remove('is-hidden');
  }

  function setStage(stage) {
    dropzone.classList.toggle('is-hidden', stage !== 'idle');
    readyPanel.classList.toggle('is-hidden', stage !== 'ready');
    progressPanel.classList.toggle('is-hidden', stage !== 'progress');
    resultPanel.classList.toggle('is-hidden', stage !== 'result');
  }

  function handleBeforeUnload(e) {
    if (isImporting) {
      e.preventDefault();
      e.returnValue = '';
    }
  }

  async function loadStats(force = false) {
    if (statsLoaded && !force) return;
    try {
      const data = await apiJson('/api/catalog');
      totalCompaniesCount = Number(data?.total_companies || 0);
      countBadge.textContent = formatNumber(totalCompaniesCount);
      lastSyncEl.textContent = formatSyncDateTime(data?.last_updated_at);
      statsLoaded = true;
    } catch {
      countBadge.textContent = '—';
      lastSyncEl.textContent = '';
    }
  }

  async function selectFile(file) {
    if (!file || isImporting) return;
    showError('');

    if (!file.name.toLowerCase().endsWith('.csv') && file.type !== 'text/csv') {
      showError('Selecione um arquivo no formato .csv.');
      return;
    }

    const inspection = await inspectCsvHeader(file);
    if (inspection.error) {
      showError(inspection.error);
      return;
    }

    selectedFile = file;
    parsedMeta = inspection;
    const encodingLabel = inspection.encoding === 'windows-1252' ? 'Windows-1252' : 'UTF-8';
    fileNameEl.textContent = file.name;
    fileStatsEl.textContent = `${formatBytes(file.size)} · ${encodingLabel} · Separador "${inspection.delimiter}" · 12 colunas validadas`;
    startBtn.textContent = totalCompaniesCount > 0 ? 'Substituir base' : 'Importar base';
    setStage('ready');
  }

  async function sendBatchWithRetry(rows, sessionId, signal) {
    let attempt = 0;
    while (true) {
      try {
        return await apiJson('/api/catalog', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({ action: 'stage', session_id: sessionId, rows }),
        });
      } catch (err) {
        if (err.name === 'AbortError' || signal?.aborted) throw err;
        const isRetryable = !err.status || err.status === 429 || err.status >= 500;
        if (!isRetryable) throw err;
        attempt += 1;
        if (attempt > MAX_RETRIES) throw err;
        await waitWithAbort(450 * attempt, signal);
      }
    }
  }

  async function cancelStagingSession(sessionId) {
    try {
      await apiJson('/api/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({ action: 'cancel', session_id: sessionId }),
      });
    } catch {
      // Best-effort cleanup; staging rows also expire automatically
    }
  }

  async function startImport() {
    if (!selectedFile || !parsedMeta || isImporting) return;

    const sessionId = crypto.randomUUID();
    isImporting = true;
    abortController = new AbortController();
    cancelBtn.disabled = false;
    window.addEventListener('beforeunload', handleBeforeUnload);
    showError('');
    setStage('progress');

    let bytesRead = 0;
    let batchNumber = 0;
    let totalStaged = 0;
    let totalDedup = 0;
    let totalSkipped = 0;
    let totalSent = 0;
    let batch = [];
    let cancelled = false;
    let failed = false;
    let isFinalizing = false;

    const updateProgressUI = () => {
      const pct =
        selectedFile.size > 0
          ? Math.min(99, Math.round((bytesRead / selectedFile.size) * 100))
          : 0;
      progressFillEl.style.width = `${pct}%`;
      progressBarWrap.setAttribute('aria-valuenow', String(pct));
      progressCounterEl.textContent = `${formatNumber(totalSent)} empresas`;
      batchDetailEl.textContent = `Lote ${batchNumber} · ${pct}% lido`;
    };

    try {
      const rowIterator = streamCsvRows(selectedFile, {
        delimiter: parsedMeta.delimiter,
        encoding: parsedMeta.encoding,
        columnIndexMap: parsedMeta.columnIndexMap,
        signal: abortController.signal,
        onProgressBytes: (b) => {
          bytesRead = b;
        },
      });

      for await (const row of rowIterator) {
        if (!row) {
          totalSkipped += 1;
          continue;
        }
        batch.push(row);

        if (batch.length >= BATCH_SIZE) {
          batchNumber += 1;
          progressLabelEl.textContent = `Enviando lote ${batchNumber}…`;
          updateProgressUI();

          const res = await sendBatchWithRetry(batch, sessionId, abortController.signal);
          totalSent += batch.length;
          totalStaged += Number(res?.staged ?? res?.upserted ?? 0);
          totalDedup += Number(res?.deduplicated || 0);
          totalSkipped += Number(res?.skipped || 0);
          batch = [];
          updateProgressUI();
        }
      }

      if (batch.length > 0 && !abortController.signal.aborted) {
        batchNumber += 1;
        progressLabelEl.textContent = `Enviando lote final (${batchNumber})…`;
        updateProgressUI();

        const res = await sendBatchWithRetry(batch, sessionId, abortController.signal);
        totalSent += batch.length;
        totalStaged += Number(res?.staged ?? res?.upserted ?? 0);
        totalDedup += Number(res?.deduplicated || 0);
        totalSkipped += Number(res?.skipped || 0);
      }

      if (!abortController.signal.aborted) {
        if (totalStaged === 0) {
          throw new Error('Nenhuma empresa válida encontrada no arquivo CSV.');
        }

        isFinalizing = true;
        cancelBtn.disabled = true;
        progressLabelEl.textContent = 'Substituindo base de empresas…';
        batchDetailEl.textContent = 'Aplicando troca atômica no banco…';
        progressFillEl.style.width = '100%';
        progressBarWrap.setAttribute('aria-valuenow', '100');

        const finalRes = await apiJson('/api/catalog', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(50_000),
          body: JSON.stringify({ action: 'finalize', session_id: sessionId }),
        });
        totalStaged = Number(finalRes?.replaced ?? totalStaged);
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        cancelled = true;
      } else {
        failed = true;
        const friendlyMsg =
          err.name === 'TimeoutError'
            ? 'A substituição final demorou mais que o esperado. Verifique a contagem da base antes de tentar novamente.'
            : err.message || 'Falha ao enviar lote para a base de empresas.';
        showError(friendlyMsg);
      }
    } finally {
      cancelBtn.disabled = false;
      isImporting = false;
      abortController = null;
      window.removeEventListener('beforeunload', handleBeforeUnload);
    }

    if ((cancelled || failed || abortedByReset) && batchNumber > 0 && !isFinalizing) {
      cancelStagingSession(sessionId);
    }

    if (abortedByReset) {
      abortedByReset = false;
      return;
    }

    resultTitleEl.textContent = cancelled
      ? 'Importação cancelada — base anterior mantida'
      : failed
        ? isFinalizing
          ? 'Falha ou tempo esgotado na troca final — verifique a contagem da base'
          : batchNumber === 0
            ? 'Importação não iniciada — base anterior mantida'
            : `Importação interrompida no lote ${batchNumber} — base anterior mantida`
        : 'Base substituída com sucesso';
    resUpsertedEl.textContent = formatNumber(totalStaged);
    resDedupEl.textContent = formatNumber(totalDedup);
    resSkippedEl.textContent = formatNumber(totalSkipped);
    setStage('result');

    await loadStats(true);
    onCompaniesUpdated?.();
  }

  function resetSelection(force = false) {
    if (isImporting && !force) return;
    selectedFile = null;
    parsedMeta = null;
    fileInput.value = '';
    showError('');
    setStage('idle');
  }

  dropzone.addEventListener('click', () => {
    if (!isImporting) fileInput.click();
  });

  dropzone.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !isImporting) {
      e.preventDefault();
      fileInput.click();
    }
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });

  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('is-dragover');
  });

  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) selectFile(file);
  });

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) selectFile(file);
  });

  clearBtn.addEventListener('click', () => resetSelection(false));
  resetBtn.addEventListener('click', () => resetSelection(false));
  startBtn.addEventListener('click', () => {
    abortedByReset = false;
    startImport();
  });
  cancelBtn.addEventListener('click', () => {
    abortController?.abort();
  });

  return {
    ensureLoaded: () => loadStats(false),
    isImporting: () => isImporting,
    reset: () => {
      statsLoaded = false;
      totalCompaniesCount = 0;
      abortedByReset = isImporting;
      abortController?.abort();
      resetSelection(true);
      countBadge.textContent = '—';
      lastSyncEl.textContent = '';
    },
  };
}
