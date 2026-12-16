const REQUIRED_COLUMNS = [
  'empresa_id',
  'empresa_cnpj',
  'empresa_nome',
  'empresa_cidade',
  'empresa_email',
  'email_usuario_admin',
  'empresa_fone',
  'empresa_celular',
  'empresa_celular_inscricao',
  'empresa_plano',
  'lojas_utilizadas',
  'plataformas_logisticas_utilizadas',
];

const BATCH_SIZE = 1000;
const MAX_RETRIES = 2;

function formatNumber(val) {
  return Number(val || 0).toLocaleString('pt-BR');
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDateTime(iso) {
  if (!iso) return 'Nenhuma importação registrada';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `Atualizada em ${date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function detectDelimiter(headerLine) {
  let commas = 0;
  let semis = 0;
  let inQuotes = false;

  for (let i = 0; i < headerLine.length; i += 1) {
    const ch = headerLine[i];
    if (ch === '"') {
      if (inQuotes && headerLine[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === ',') commas += 1;
      if (ch === ';') semis += 1;
    }
  }

  return semis > commas ? ';' : ',';
}

function parseSingleCsvLine(line, delimiter) {
  const fields = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      fields.push(field);
      field = '';
    } else {
      field += ch;
    }
  }
  fields.push(field);
  return fields;
}

function decodeSampleBuffer(buffer) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return { encoding: 'utf-8', text };
  } catch {
    const text = new TextDecoder('windows-1252').decode(buffer);
    return { encoding: 'windows-1252', text };
  }
}

async function inspectCsvHeader(file) {
  const buffer = await file.slice(0, 65536).arrayBuffer();
  const { encoding, text } = decodeSampleBuffer(buffer);
  const headText = text.replace(/^\uFEFF/, '');
  const firstNewline = headText.search(/\r\n|\r|\n/);
  const firstLine = firstNewline === -1 ? headText : headText.slice(0, firstNewline);

  if (!firstLine.trim()) {
    return { error: 'O arquivo CSV está vazio.' };
  }

  const delimiter = detectDelimiter(firstLine);
  const headers = parseSingleCsvLine(firstLine, delimiter).map((h) =>
    h.trim().toLowerCase()
  );

  const columnIndexMap = new Map();
  headers.forEach((col, idx) => {
    if (col && !columnIndexMap.has(col)) {
      columnIndexMap.set(col, idx);
    }
  });

  const missing = REQUIRED_COLUMNS.filter((col) => !columnIndexMap.has(col));
  if (missing.length > 0) {
    return {
      error: `Colunas obrigatórias ausentes no CSV: ${missing.join(', ')}`,
    };
  }

  return { delimiter, encoding, columnIndexMap };
}

async function* streamCsvRows(file, { delimiter, encoding, columnIndexMap, onProgressBytes, signal }) {
  const reader = file.stream().getReader();
  const decoder = new TextDecoder(encoding || 'utf-8');

  let bytesRead = 0;
  let isFirstRow = true;
  let rowNumber = 0;
  let inQuotes = false;
  let field = '';
  let currentRow = [];
  let pendingQuoteCheck = false;
  let skipNextLf = false;

  const mapRow = (fields) => {
    const hasAnyValue = fields.some((v) => String(v || '').trim() !== '');
    if (!hasAnyValue) return null;

    const record = { source_row_number: rowNumber };
    for (const col of REQUIRED_COLUMNS) {
      const idx = columnIndexMap.get(col);
      record[col] = idx !== undefined ? (fields[idx] ?? '').trim() : '';
    }
    return record;
  };

  try {
    while (true) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const { value, done } = await reader.read();
      if (done) break;

      bytesRead += value.byteLength;
      onProgressBytes?.(bytesRead);

      let chunk = decoder.decode(value, { stream: true });
      if (rowNumber === 0 && isFirstRow && chunk.startsWith('\uFEFF')) {
        chunk = chunk.slice(1);
      }

      for (let i = 0; i < chunk.length; i += 1) {
        const ch = chunk[i];

        if (skipNextLf) {
          skipNextLf = false;
          if (ch === '\n') continue;
        }

        if (pendingQuoteCheck) {
          pendingQuoteCheck = false;
          if (ch === '"') {
            field += '"';
            continue;
          }
          inQuotes = false;
        }

        if (inQuotes) {
          if (ch === '"') {
            if (i + 1 < chunk.length) {
              if (chunk[i + 1] === '"') {
                field += '"';
                i += 1;
              } else {
                inQuotes = false;
              }
            } else {
              pendingQuoteCheck = true;
            }
          } else {
            field += ch;
          }
        } else if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          currentRow.push(field);
          field = '';
        } else if (ch === '\r' || ch === '\n') {
          if (ch === '\r') {
            skipNextLf = true;
          }
          currentRow.push(field);
          field = '';
          rowNumber += 1;

          if (isFirstRow) {
            isFirstRow = false;
          } else {
            yield mapRow(currentRow);
          }
          currentRow = [];
        } else {
          field += ch;
        }
      }
    }

    const tail = decoder.decode();
    if (tail) field += tail;

    if (field.length > 0 || currentRow.length > 0) {
      currentRow.push(field);
      rowNumber += 1;
      if (!isFirstRow) {
        yield mapRow(currentRow);
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancel errors
    }
  }
}

function waitWithAbort(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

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
  let selectedFile = null;
  let parsedMeta = null;
  let isImporting = false;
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
      const data = await apiJson('/api/catalog/stats');
      countBadge.textContent = formatNumber(data?.total_companies || 0);
      lastSyncEl.textContent = formatDateTime(data?.last_updated_at);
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
    setStage('ready');
  }

  async function sendBatchWithRetry(rows, signal) {
    let attempt = 0;
    while (true) {
      try {
        return await apiJson('/api/catalog/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({ rows }),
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
    let totalUpserted = 0;
    let totalDedup = 0;
    let totalSkipped = 0;
    let totalSent = 0;
    let batch = [];
    let cancelled = false;
    let failed = false;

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

          const res = await sendBatchWithRetry(batch, abortController.signal);
          totalSent += batch.length;
          totalUpserted += Number(res?.upserted || 0);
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

        const res = await sendBatchWithRetry(batch, abortController.signal);
        totalSent += batch.length;
        totalUpserted += Number(res?.upserted || 0);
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
        showError(err.message || 'Falha ao enviar lote para a base de empresas.');
      }
    } finally {
      isImporting = false;
      abortController = null;
      window.removeEventListener('beforeunload', handleBeforeUnload);
    }

    resultTitleEl.textContent = cancelled
      ? 'Importação cancelada pelo usuário'
      : failed
        ? `Importação interrompida no lote ${batchNumber}`
        : 'Importação concluída';
    resUpsertedEl.textContent = formatNumber(totalUpserted);
    resDedupEl.textContent = formatNumber(totalDedup);
    resSkippedEl.textContent = formatNumber(totalSkipped);
    setStage('result');

    await loadStats(true);
    onCompaniesUpdated?.();
  }

  function resetSelection() {
    if (isImporting) return;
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

  clearBtn.addEventListener('click', resetSelection);
  resetBtn.addEventListener('click', resetSelection);
  startBtn.addEventListener('click', startImport);
  cancelBtn.addEventListener('click', () => {
    abortController?.abort();
  });

  return {
    ensureLoaded: () => loadStats(false),
    isImporting: () => isImporting,
    reset: () => {
      statsLoaded = false;
      abortController?.abort();
      resetSelection();
      countBadge.textContent = '—';
      lastSyncEl.textContent = '';
    },
  };
}
