export const REQUIRED_CSV_COLUMNS = [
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

export function formatNumber(val) {
  return Number(val || 0).toLocaleString('pt-BR');
}

export function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatSyncDateTime(iso, emptyLabel = 'Nenhuma importação registrada') {
  if (!iso) return emptyLabel;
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

export async function inspectCsvHeader(file) {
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

  const missing = REQUIRED_CSV_COLUMNS.filter((col) => !columnIndexMap.has(col));
  if (missing.length > 0) {
    return {
      error: `Colunas obrigatórias ausentes no CSV: ${missing.join(', ')}`,
    };
  }

  return { delimiter, encoding, columnIndexMap };
}

export async function* streamCsvRows(
  file,
  { delimiter, encoding, columnIndexMap, onProgressBytes, signal }
) {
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
    for (const col of REQUIRED_CSV_COLUMNS) {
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

export function waitWithAbort(ms, signal) {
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
