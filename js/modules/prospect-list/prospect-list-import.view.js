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

function onlyDigits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

export function createProspectListImportModule({ apiFetch, onQueueUpdated }) {
  const pendingBadge = document.getElementById('queue-pending-badge');
  const pulledBadge = document.getElementById('queue-pulled-badge');
  const lastSyncEl = document.getElementById('queue-last-sync');
  const dropzone = document.getElementById('queue-csv-dropzone');
  const fileInput = document.getElementById('queue-csv-file-input');
  const validationErrorEl = document.getElementById('queue-csv-validation-error');

  const readyPanel = document.getElementById('queue-csv-ready-state');
  const fileNameEl = document.getElementById('queue-csv-file-name');
  const fileStatsEl = document.getElementById('queue-csv-file-stats');
  const clearBtn = document.getElementById('queue-csv-clear-btn');
  const startBtn = document.getElementById('queue-csv-start-btn');

  const progressPanel = document.getElementById('queue-csv-progress-state');
  const progressLabelEl = document.getElementById('queue-csv-progress-label');
  const progressCounterEl = document.getElementById('queue-csv-progress-counter');
  const progressBarWrap = document.getElementById('queue-csv-progress-bar-wrap');
  const progressFillEl = document.getElementById('queue-csv-progress-fill');
  const batchDetailEl = document.getElementById('queue-csv-batch-detail');
  const cancelBtn = document.getElementById('queue-csv-cancel-btn');

  const resultPanel = document.getElementById('queue-csv-result-state');
  const resultTitleEl = document.getElementById('queue-csv-result-title');
  const resInsertedEl = document.getElementById('queue-csv-res-inserted');
  const resDedupEl = document.getElementById('queue-csv-res-dedup');
  const resSkippedEl = document.getElementById('queue-csv-res-skipped');
  const resetBtn = document.getElementById('queue-csv-reset-btn');

  let statsLoaded = false;
  let pendingCount = 0;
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

  function renderStats({ pending = 0, pulled = 0, lastImportedAt = null }) {
    pendingCount = Number(pending || 0);
    const pulledCount = Number(pulled || 0);

    pendingBadge.textContent = `${formatNumber(pendingCount)} ${pendingCount === 1 ? 'pendente' : 'pendentes'}`;
    pendingBadge.classList.toggle('is-tonal', pendingCount > 0);
    pulledBadge.textContent = `${formatNumber(pulledCount)} ${pulledCount === 1 ? 'já puxada' : 'já puxadas'}`;
    lastSyncEl.textContent = formatSyncDateTime(lastImportedAt);
  }

  async function loadStats(force = false) {
    if (statsLoaded && !force) return true;
    try {
      const data = await apiJson('/api/prospect-queue');
      renderStats({
        pending: data?.pending_count ?? 0,
        pulled: data?.pulled_count ?? 0,
        lastImportedAt: data?.last_imported_at ?? null,
      });
      statsLoaded = true;
      return true;
    } catch {
      pendingBadge.textContent = '— pendentes';
      pendingBadge.classList.remove('is-tonal');
      pulledBadge.textContent = '— já puxadas';
      lastSyncEl.textContent = '';
      return false;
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
    startBtn.textContent = pendingCount > 0 ? 'Substituir fila' : 'Importar lista';
    setStage('ready');
  }

  async function sendBatchWithRetry(rows, replacePending, signal) {
    let attempt = 0;
    while (true) {
      try {
        return await apiJson('/api/prospect-queue', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({ rows, replace_pending: replacePending }),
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

  async function startImport() {
    if (!selectedFile || !parsedMeta || isImporting) return;

    isImporting = true;
    abortController = new AbortController();
    window.addEventListener('beforeunload', handleBeforeUnload);
    showError('');
    setStage('progress');

    let bytesRead = 0;
    let batchNumber = 0;
    let totalInserted = 0;
    let totalDedup = 0;
    let totalSkipped = 0;
    let totalSent = 0;
    let batch = [];
    let cancelled = false;
    let failed = false;
    const seenIds = new Set();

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

        const idDigits = onlyDigits(row.empresa_id);
        if (!idDigits || idDigits.length > 20 || !row.empresa_nome) {
          totalSkipped += 1;
          continue;
        }

        if (seenIds.has(idDigits)) {
          totalDedup += 1;
          continue;
        }
        seenIds.add(idDigits);
        batch.push(row);

        if (batch.length >= BATCH_SIZE) {
          batchNumber += 1;
          progressLabelEl.textContent =
            batchNumber === 1 && pendingCount > 0
              ? 'Substituindo fila e enviando lote 1…'
              : `Enviando lote ${batchNumber}…`;
          updateProgressUI();

          const res = await sendBatchWithRetry(
            batch,
            batchNumber === 1,
            abortController.signal
          );
          totalSent += batch.length;
          totalInserted += Number(res?.inserted || 0);
          totalDedup += Number(res?.deduplicated || 0);
          totalSkipped += Number(res?.skipped || 0);
          batch = [];
          updateProgressUI();
        }
      }

      if (batch.length > 0 && !abortController.signal.aborted) {
        batchNumber += 1;
        progressLabelEl.textContent =
          batchNumber === 1 && pendingCount > 0
            ? 'Substituindo fila e enviando lote único…'
            : `Enviando lote final (${batchNumber})…`;
        updateProgressUI();

        const res = await sendBatchWithRetry(
          batch,
          batchNumber === 1,
          abortController.signal
        );
        totalSent += batch.length;
        totalInserted += Number(res?.inserted || 0);
        totalDedup += Number(res?.deduplicated || 0);
        totalSkipped += Number(res?.skipped || 0);
      }

      progressFillEl.style.width = '100%';
      progressBarWrap.setAttribute('aria-valuenow', '100');
    } catch (err) {
      if (err.name === 'AbortError') {
        cancelled = true;
      } else {
        failed = true;
        showError(err.message || 'Falha ao enviar lote para a lista de prospecção.');
      }
    } finally {
      isImporting = false;
      abortController = null;
      window.removeEventListener('beforeunload', handleBeforeUnload);
    }

    if (abortedByReset) {
      abortedByReset = false;
      return;
    }

    resultTitleEl.textContent = cancelled
      ? 'Importação cancelada pelo usuário'
      : failed
        ? `Importação interrompida no lote ${batchNumber}`
        : batchNumber === 0
          ? 'Nenhuma empresa válida encontrada no arquivo'
          : 'Lista de prospecção atualizada';
    resInsertedEl.textContent = formatNumber(totalInserted);
    resDedupEl.textContent = formatNumber(totalDedup);
    resSkippedEl.textContent = formatNumber(totalSkipped);
    setStage('result');

    const ok = await loadStats(true);
    if (ok) {
      onQueueUpdated?.(pendingCount);
    }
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
    refreshStats: () => loadStats(true),
    isImporting: () => isImporting,
    reset: () => {
      statsLoaded = false;
      pendingCount = 0;
      abortedByReset = isImporting;
      abortController?.abort();
      resetSelection(true);
      pendingBadge.textContent = '— pendentes';
      pendingBadge.classList.remove('is-tonal');
      pulledBadge.textContent = '— já puxadas';
      lastSyncEl.textContent = '';
    },
  };
}
