export const MAX_DPA_PDF_BYTES = 15 * 1024 * 1024; // 15 MB

export interface PdfTextToken {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  pageNumber: number;
}

export interface PdfVisualLine {
  pageNumber: number;
  y: number;
  tokens: PdfTextToken[];
  text: string;
}

export interface ParsedPdfWorkbookResult {
  fileName: string;
  fileSize: number;
  uploadedAt: string;
  sheetNames: string[];
  sheets: Record<string, unknown[][]>;
  sourceType: 'pdf';
  pageCount: number;
  parserNote: string;
}

const STRUCTURED_HEADERS = [
  'Tahun Anggaran',
  'Kode Sumber Dana',
  'Nama Sumber Dana',
  'Kode Program',
  'Nama Program',
  'Kode Kegiatan',
  'Nama Kegiatan',
  'Kode Subkegiatan',
  'Nama Subkegiatan',
  'Kode Rekening',
  'Uraian Rekening',
  'Rincian Objek Belanja',
  'Volume',
  'Satuan',
  'Harga Satuan',
  'Pagu Anggaran',
];

const FUNDING_SOURCE_CODE_PATTERNS: Array<{ pattern: RegExp; code: string }> = [
  { pattern: /\bdak\s*non\s*fisik\b|\bbok\b|\bdak[\s\-_]*nf\b/i, code: 'DAK-NF' },
  { pattern: /\bdak\s*fisik\b|\bdak[\s\-_]*f\b/i, code: 'DAK-F' },
  { pattern: /\bdana\s*alokasi\s*umum\b|\bdau\b/i, code: 'DAU' },
  { pattern: /\bpendapatan\s*asli\s*daerah\b|\bpad\b/i, code: 'PAD' },
  { pattern: /\bblud\b/i, code: 'BLUD' },
  { pattern: /\bdana\s*bagi\s*hasil\b|\bdbh\b/i, code: 'DBH' },
  { pattern: /\bbantuan\s*keuangan\b|\bbankeu\b/i, code: 'BANKEU' },
  { pattern: /\bdana\s*otsus\b|\botsus\b/i, code: 'OTSUS' },
  { pattern: /\bdana\s*desa\b/i, code: 'DD' },
];

const NOISE_LINE_PATTERNS = [
  /^\s*halaman\s+\d+/i,
  /^\s*page\s+\d+/i,
  /^\s*dicetak\s+(oleh|pada|tanggal)/i,
  /^\s*formulir\s+dpa/i,
  /^\s*dokumen\s+pelaksanaan\s+anggaran/i,
  /^\s*kode\s+rekening\s+uraian/i,
  /^\s*jumlah\s*$/i,
  /^\s*total\s*$/i,
  /^\s*mengetahui\b/i,
  /^\s*nip\.\s*\d/i,
  /^\s*pejabat\s+pengelola/i,
  /^\s*pengguna\s+anggaran/i,
  /^\s*kuasa\s+pengguna\s+anggaran/i,
  /^\s*tim\s+anggaran/i,
];

function parseNumericToken(raw: string): number {
  const cleaned = raw
    .replace(/rp\.?/gi, '')
    .replace(/\s+/g, '')
    .trim();
  if (!cleaned) return NaN;

  // Reject negative/parenthesized delta values in structured pagu extraction
  if (/^\(.*\)$/.test(cleaned) || cleaned.startsWith('-')) return NaN;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalized = cleaned;

  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    const afterComma = cleaned.slice(lastComma + 1);
    normalized = afterComma.length <= 2 ? cleaned.replace(',', '.') : cleaned.replace(/,/g, '');
  } else if (lastDot > -1) {
    const parts = cleaned.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      normalized = cleaned.replace(/\./g, '');
    }
  }

  if (!/^\d+(\.\d+)?$/.test(normalized)) return NaN;
  const val = Number(normalized);
  return Number.isFinite(val) ? val : NaN;
}

function isLikelyCurrencyToken(raw: string): boolean {
  const t = raw.trim().replace(/^rp\.?\s*/i, '');
  if (!t || /%$/.test(t)) return false;
  // Must have thousand separator, decimal ",00", or be preceded by Rp
  const hasRp = /^rp\.?/i.test(raw.trim());
  const hasGrouping = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t);
  const hasUsGrouping = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t);
  const hasDecimalZero = /^\d+(,\d{2})$/.test(t);
  if (hasRp && /^\d[\d.,]*$/.test(t)) return true;
  if (hasGrouping || hasUsGrouping || hasDecimalZero) return true;
  // Plain large integer (exclude 4-digit years)
  if (/^\d{5,}$/.test(t)) return true;
  return false;
}

function deriveFundingSourceInfo(rawText: string): { code: string; name: string } {
  const cleaned = rawText
    .replace(/\s+/g, ' ')
    .replace(/^[|\-:–—\s]+|[|\-:–—\s]+$/g, '')
    .trim();
  if (!cleaned) return { code: '', name: '' };

  for (const entry of FUNDING_SOURCE_CODE_PATTERNS) {
    if (entry.pattern.test(cleaned)) {
      return { code: entry.code, name: cleaned };
    }
  }

  // Extract explicit short code prefix like "DAU - Dana Alokasi Umum"
  const prefixMatch = cleaned.match(/^([A-Z0-9][A-Z0-9\-_]{1,10})\s*[-–—:/]\s*(.+)$/);
  if (prefixMatch) {
    return {
      code: prefixMatch[1].toUpperCase(),
      name: prefixMatch[2].trim(),
    };
  }

  // Derive concise acronym/code
  const words = cleaned.split(/\s+/).filter((w) => w.length > 0 && !/^(dan|atau|di|ke|dari)$/i.test(w));
  const derivedCode =
    words.length === 1
      ? words[0].replace(/[^a-zA-Z0-9\-]/g, '').toUpperCase().slice(0, 10)
      : words
          .slice(0, 5)
          .map((w) => w[0])
          .join('')
          .replace(/[^a-zA-Z0-9]/g, '')
          .toUpperCase();

  return { code: derivedCode || 'SUMBER', name: cleaned };
}

function joinLineTokens(tokens: PdfTextToken[]): string {
  if (tokens.length === 0) return '';
  let out = '';
  let prevEnd = tokens[0].x;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const piece = tok.str.replace(/\s+/g, ' ');
    if (!piece.trim()) continue;
    if (i === 0) {
      out = piece.trim();
    } else {
      const gap = tok.x - prevEnd;
      if (gap > 1.2 || (!out.endsWith(' ') && !piece.startsWith(' '))) {
        out += gap > 14 ? '  ' : ' ';
      }
      out += piece.trim();
    }
    prevEnd = tok.x + Math.max(tok.width, piece.length * 3);
  }
  return out.replace(/\s{3,}/g, '  ').trim();
}

export function reconstructPdfLines(tokens: PdfTextToken[]): PdfVisualLine[] {
  const cleanTokens = tokens.filter((t) => t.str && t.str.trim().length > 0);
  if (cleanTokens.length === 0) return [];

  const byPage = new Map<number, PdfTextToken[]>();
  for (const tok of cleanTokens) {
    const list = byPage.get(tok.pageNumber) ?? [];
    list.push(tok);
    byPage.set(tok.pageNumber, list);
  }

  const pageNumbers = Array.from(byPage.keys()).sort((a, b) => a - b);
  const lines: PdfVisualLine[] = [];

  for (const pageNumber of pageNumbers) {
    const pageTokens = (byPage.get(pageNumber) ?? []).slice().sort((a, b) => {
      if (Math.abs(a.y - b.y) > 2) return b.y - a.y;
      return a.x - b.x;
    });

    const groups: Array<{ y: number; avgH: number; tokens: PdfTextToken[] }> = [];
    for (const tok of pageTokens) {
      const h = tok.height > 0 ? tok.height : 10;
      const hit = groups.find((g) => Math.abs(g.y - tok.y) <= Math.max(3, Math.min(g.avgH, h) * 0.45));
      if (hit) {
        const count = hit.tokens.length;
        hit.y = (hit.y * count + tok.y) / (count + 1);
        hit.avgH = (hit.avgH * count + h) / (count + 1);
        hit.tokens.push(tok);
      } else {
        groups.push({ y: tok.y, avgH: h, tokens: [tok] });
      }
    }

    groups.sort((a, b) => b.y - a.y);
    for (const group of groups) {
      group.tokens.sort((a, b) => a.x - b.x);
      const text = joinLineTokens(group.tokens);
      if (text) {
        lines.push({
          pageNumber,
          y: group.y,
          tokens: group.tokens,
          text,
        });
      }
    }
  }

  return lines;
}

/**
 * Mengelompokkan token menjadi sel tabel berdasarkan klaster posisi X lintas baris
 * sehingga PDF tabel (misal ekspor Excel -> PDF) tetap rapi saat dipetakan manual.
 */
export function extractRawTableRowsFromLines(lines: PdfVisualLine[]): unknown[][] {
  if (lines.length === 0) return [];

  // Kumpulkan batas awal X dari seluruh baris tabel
  const startPositions: number[] = [];
  for (const line of lines) {
    let prevEnd = -999;
    for (const tok of line.tokens) {
      const piece = tok.str.trim();
      if (!piece) continue;
      if (prevEnd === -999 || tok.x - prevEnd > 8) {
        startPositions.push(tok.x);
      }
      prevEnd = tok.x + Math.max(tok.width, piece.length * 3);
    }
  }

  if (startPositions.length === 0) {
    return lines.map((l) => [l.text]);
  }

  startPositions.sort((a, b) => a - b);

  // Klasterkan posisi X yang berdekatan (toleransi 14 PDF unit)
  const anchors: number[] = [];
  const counts: number[] = [];
  for (const x of startPositions) {
    const lastIdx = anchors.length - 1;
    if (lastIdx >= 0 && Math.abs(x - anchors[lastIdx]) <= 14) {
      anchors[lastIdx] = (anchors[lastIdx] * counts[lastIdx] + x) / (counts[lastIdx] + 1);
      counts[lastIdx] += 1;
    } else {
      anchors.push(x);
      counts.push(1);
    }
  }

  // Batasi jumlah kolom ekstrem agar PDF naratif tetap terbaca
  const useAnchors = anchors.length > 24 ? anchors.slice(0, 24) : anchors;

  const grid: unknown[][] = [];
  for (const line of lines) {
    const rowCells = Array.from({ length: useAnchors.length }, () => '');

    let prevEnd = -999;
    let currentChunk = '';
    let chunkX = 0;

    const flushChunk = () => {
      const val = currentChunk.trim();
      if (!val) return;
      let bestCol = 0;
      let bestDist = Infinity;
      for (let c = 0; c < useAnchors.length; c++) {
        const dist = Math.abs(chunkX - useAnchors[c]);
        if (dist < bestDist) {
          bestDist = dist;
          bestCol = c;
        }
      }
      rowCells[bestCol] = rowCells[bestCol] ? `${rowCells[bestCol]} ${val}` : val;
    };

    for (const tok of line.tokens) {
      const piece = tok.str.trim();
      if (!piece) continue;
      if (prevEnd === -999) {
        currentChunk = piece;
        chunkX = tok.x;
      } else if (tok.x - prevEnd > 8) {
        flushChunk();
        currentChunk = piece;
        chunkX = tok.x;
      } else {
        currentChunk += tok.x - prevEnd > 1.2 ? ` ${piece}` : piece;
      }
      prevEnd = tok.x + Math.max(tok.width, piece.length * 3);
    }
    flushChunk();

    if (rowCells.some((c) => c !== '')) {
      grid.push(rowCells);
    }
  }

  // Hapus kolom yang benar-benar kosong di seluruh baris
  const activeColIndices: number[] = [];
  const totalCols = useAnchors.length;
  for (let c = 0; c < totalCols; c++) {
    if (grid.some((r) => String(r[c] ?? '').trim() !== '')) {
      activeColIndices.push(c);
    }
  }

  return grid.map((r) => activeColIndices.map((idx) => r[idx] ?? ''));
}

interface ParsedAccountEntry {
  accountCode: string;
  segmentCount: number;
  accountName: string;
  amount: number;
  fiscalYear: string;
  fundingSourceCode: string;
  fundingSourceName: string;
  programCode: string;
  programName: string;
  activityCode: string;
  activityName: string;
  subActivityCode: string;
  subActivityName: string;
  children: Array<{
    description: string;
    volume: number;
    unit: string;
    unitPrice: number;
    amount: number;
  }>;
}

function isNoiseLine(text: string): boolean {
  return NOISE_LINE_PATTERNS.some((p) => p.test(text));
}

function extractTrailingAmount(text: string): { description: string; amount: number; amountCount: number } {
  const tokens = text.split(/\s+/).filter(Boolean);
  const amounts: Array<{ index: number; value: number }> = [];

  for (let i = tokens.length - 1; i >= 0; i--) {
    const tok = tokens[i];
    if (tok === 'Rp' || tok === 'Rp.') continue;
    // Handle standalone "-" or "(...)" delta column in DPA perubahan
    if (tok === '-' || /^\([\d.,]+\)$/.test(tok)) {
      if (amounts.length > 0) continue;
      continue;
    }
    if (isLikelyCurrencyToken(tok)) {
      const val = parseNumericToken(tok);
      if (Number.isFinite(val) && val >= 0) {
        amounts.push({ index: i, value: val });
        // Stop once we've walked past contiguous trailing numeric columns (max 3: sebelum, sesudah, selisih)
        if (amounts.length >= 3) break;
        continue;
      }
    }
    if (amounts.length > 0) break;
  }

  if (amounts.length === 0) {
    return { description: text.trim(), amount: NaN, amountCount: 0 };
  }

  // amounts is reversed (rightmost first)
  const ordered = amounts.slice().reverse();
  const firstAmountIdx = ordered[0].index;

  // Strip trailing "Rp" right before the first numeric column
  let descEnd = firstAmountIdx;
  while (descEnd > 0 && /^rp\.?$/i.test(tokens[descEnd - 1])) {
    descEnd -= 1;
  }

  const description = tokens.slice(0, descEnd).join(' ').replace(/[\-:–—\s]+$/, '').trim();
  const nonZero = ordered.filter((a) => a.value > 0);

  // For standard 1-column DPA take it; for 2-3 column perubahan (sebelum | sesudah | selisih)
  // pick the "sesudah" (index 1) when 3 numeric cols exist and sesudah > 0, else last positive.
  let chosen = ordered[ordered.length - 1].value;
  if (ordered.length === 3 && ordered[1].value > 0) {
    chosen = ordered[1].value;
  } else if (ordered.length === 2 && ordered[1].value > 0) {
    chosen = ordered[1].value;
  } else if (nonZero.length > 0) {
    chosen = nonZero[nonZero.length - 1].value;
  }

  return { description, amount: chosen, amountCount: ordered.length };
}

function tryParseChildItemLine(
  text: string,
): { description: string; volume: number; unit: string; unitPrice: number; amount: number } | null {
  // Ignore lines that start with hierarchy or account numbers
  if (/^\d+\.\d+/.test(text.trim())) return null;
  if (/^(jumlah|total|subtotal|sebelum|sesudah|perubahan|selisih|keterangan|sumber\s+dana)\b/i.test(text.trim())) {
    return null;
  }
  if (isNoiseLine(text)) return null;

  // Pattern: "[marker] Uraian  [Volume] [Satuan] [Harga Satuan] [Total]"
  const cleaned = text.replace(/^\s*(?:\[\-\]|\[\+\]|[\-•\*])\s*/, '').trim();
  const match = cleaned.match(
    /^(.+?)\s+(\d+(?:[.,]\d+)?)\s+([A-Za-z][A-Za-z0-9\/\.\-]{0,18})\s+(?:Rp\.?\s*)?([\d.,]+)\s+(?:Rp\.?\s*)?([\d.,]+)\s*$/i,
  );
  if (!match) return null;

  const description = match[1].trim();
  const volume = parseNumericToken(match[2]);
  const unit = match[3].trim();
  const unitPrice = parseNumericToken(match[4]);
  const amount = parseNumericToken(match[5]);

  if (
    !description ||
    !Number.isFinite(volume) ||
    volume <= 0 ||
    !Number.isFinite(unitPrice) ||
    unitPrice <= 0 ||
    !Number.isFinite(amount) ||
    amount <= 0
  ) {
    return null;
  }

  // Only treat as a genuine budget detail row if volume * unitPrice closely matches total
  if (Math.abs(volume * unitPrice - amount) > Math.max(1, amount * 0.01)) {
    return null;
  }

  return { description, volume, unit, unitPrice, amount };
}

export function extractStructuredDpaRowsFromLines(lines: PdfVisualLine[]): {
  rows: unknown[][];
  extractedCount: number;
  hasFlatTableHeader: boolean;
} {
  let fiscalYear = '';
  let programCode = '';
  let programName = '';
  let activityCode = '';
  let activityName = '';
  let subActivityCode = '';
  let subActivityName = '';
  let fundingSourceCode = '';
  let fundingSourceName = '';
  let hasFlatTableHeader = false;

  const accountEntries: ParsedAccountEntry[] = [];
  let currentLeafAccount: ParsedAccountEntry | null = null;

  for (const line of lines) {
    const text = line.text.trim();
    if (!text) continue;

    // Detect flat tabular Excel->PDF header (e.g. "Kode Sumber Dana | Kode Program | ... | Kode Rekening | Pagu")
    if (
      /kode\s+rekening/i.test(text) &&
      /(kode\s+sub|sub\s*kegiatan)/i.test(text) &&
      /(pagu|jumlah)/i.test(text)
    ) {
      hasFlatTableHeader = true;
    }

    // Fiscal year detection
    if (!fiscalYear) {
      const fyMatch =
        text.match(/tahun\s+anggaran\s*[:\-]?\s*(20\d{2})/i) ??
        text.match(/\bTA\.?\s*(20\d{2})\b/i);
      if (fyMatch) fiscalYear = fyMatch[1];
    }

    // Program context
    const progMatch = text.match(/^\s*program\s*[:\-]?\s*(\d+(?:\.\d+){1,3})\s*[\-–—:]?\s*(.*)$/i);
    if (progMatch && !/^program\s+dan\s+kegiatan/i.test(text)) {
      programCode = progMatch[1].trim();
      programName = progMatch[2].trim();
      currentLeafAccount = null;
      continue;
    }

    // Sub Kegiatan context (check BEFORE Kegiatan!)
    const subMatch = text.match(/^\s*sub\s*kegiatan\s*[:\-]?\s*(\d+(?:\.\d+){3,6})\s*[\-–—:]?\s*(.*)$/i);
    if (subMatch) {
      subActivityCode = subMatch[1].trim();
      subActivityName = subMatch[2].trim();
      currentLeafAccount = null;
      continue;
    }

    // Kegiatan context
    const kegMatch = text.match(/^\s*kegiatan\s*[:\-]?\s*(\d+(?:\.\d+){2,5})\s*[\-–—:]?\s*(.*)$/i);
    if (kegMatch && !/^sub\s*kegiatan/i.test(text)) {
      activityCode = kegMatch[1].trim();
      activityName = kegMatch[2].trim();
      currentLeafAccount = null;
      continue;
    }

    // Sumber Dana context
    const fsMatch = text.match(/^\s*sumber\s*(?:pendanaan|dana)\s*[:\-]\s*(.+)$/i);
    if (fsMatch) {
      const parsed = deriveFundingSourceInfo(fsMatch[1]);
      if (parsed.code) {
        fundingSourceCode = parsed.code;
        fundingSourceName = parsed.name;
      }
      continue;
    }

    // Expense account row: starts with "5." (Permendagri 90/2019 Belanja)
    const accMatch = text.match(/^(5(?:\.\d+){1,6})\s+(.+)$/);
    if (accMatch) {
      const accountCode = accMatch[1].trim();
      const segmentCount = accountCode.split('.').length;
      const rest = accMatch[2].trim();
      const { description, amount } = extractTrailingAmount(rest);

      const entry: ParsedAccountEntry = {
        accountCode,
        segmentCount,
        accountName: description || `Rekening ${accountCode}`,
        amount: Number.isFinite(amount) ? amount : 0,
        fiscalYear,
        fundingSourceCode,
        fundingSourceName,
        programCode,
        programName,
        activityCode,
        activityName,
        subActivityCode,
        subActivityName,
        children: [],
      };
      accountEntries.push(entry);
      if (segmentCount >= 5) {
        currentLeafAccount = entry;
      } else {
        currentLeafAccount = null;
      }
      continue;
    }

    // Potential detail/component row under current leaf account
    if (currentLeafAccount) {
      const child = tryParseChildItemLine(text);
      if (child) {
        currentLeafAccount.children.push(child);
      }
    }
  }

  if (accountEntries.length === 0) {
    return { rows: [], extractedCount: 0, hasFlatTableHeader };
  }

  // Filter out parent subtotal accounts so pagu is never double-counted
  const codes = accountEntries.map((e) => e.accountCode);
  const leafEntries = accountEntries.filter((entry) => {
    const prefix = `${entry.accountCode}.`;
    const hasChildAccount = codes.some((other) => other.startsWith(prefix));
    return !hasChildAccount && entry.segmentCount >= 4;
  });

  const rows: unknown[][] = [STRUCTURED_HEADERS];
  for (const entry of leafEntries) {
    if (entry.children.length > 0) {
      for (const child of entry.children) {
        rows.push([
          entry.fiscalYear,
          entry.fundingSourceCode,
          entry.fundingSourceName,
          entry.programCode,
          entry.programName,
          entry.activityCode,
          entry.activityName,
          entry.subActivityCode,
          entry.subActivityName,
          entry.accountCode,
          entry.accountName,
          child.description,
          child.volume,
          child.unit,
          child.unitPrice,
          child.amount,
        ]);
      }
    } else if (entry.amount > 0) {
      rows.push([
        entry.fiscalYear,
        entry.fundingSourceCode,
        entry.fundingSourceName,
        entry.programCode,
        entry.programName,
        entry.activityCode,
        entry.activityName,
        entry.subActivityCode,
        entry.subActivityName,
        entry.accountCode,
        entry.accountName,
        entry.accountName,
        1,
        'Paket',
        entry.amount,
        entry.amount,
      ]);
    }
  }

  return {
    rows: rows.length > 1 ? rows : [],
    extractedCount: Math.max(0, rows.length - 1),
    hasFlatTableHeader,
  };
}

export async function parseDpaPdfFile(file: File): Promise<ParsedPdfWorkbookResult> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.pdf')) {
    throw new Error('File bukan dokumen PDF (.pdf).');
  }
  if (file.size === 0) {
    throw new Error('File PDF yang dipilih kosong.');
  }
  if (file.size > MAX_DPA_PDF_BYTES) {
    throw new Error('Ukuran file PDF melebihi batas maksimal 15 MB.');
  }

  const [pdfjsLib, workerModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);

  pdfjsLib.GlobalWorkerOptions.workerSrc = workerModule.default;

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  });
  let pdfDoc: import('pdfjs-dist').PDFDocumentProxy;
  try {
    pdfDoc = await loadingTask.promise;
  } catch (err) {
    await loadingTask.destroy().catch(() => {});
    const errObj = err as { name?: string; message?: string };
    if (errObj?.name === 'PasswordException') {
      throw new Error(
        'File PDF terproteksi kata sandi. Buka proteksi PDF terlebih dahulu lalu unggah ulang.',
      );
    }
    throw new Error(
      `Gagal membuka dokumen PDF (${errObj?.message || 'format PDF tidak valid atau rusak'}).`,
    );
  }

  try {
    const pageCount = pdfDoc.numPages;
    const allTokens: PdfTextToken[] = [];
    let totalCharCount = 0;

    for (let p = 1; p <= pageCount; p++) {
      const page = await pdfDoc.getPage(p);
      const content = await page.getTextContent();
      for (const rawItem of content.items) {
        if (!('str' in rawItem)) continue;
        const text = rawItem.str;
        if (!text || !text.trim()) continue;
        totalCharCount += text.trim().length;
        const transform = Array.isArray(rawItem.transform) ? rawItem.transform : [1, 0, 0, 1, 0, 0];
        allTokens.push({
          str: text,
          x: Number(transform[4] ?? 0),
          y: Number(transform[5] ?? 0),
          width: Number(rawItem.width ?? 0),
          height: Number(rawItem.height ?? Math.abs(Number(transform[3] ?? 10)) ?? 10),
          pageNumber: p,
        });
      }
    }

    if (totalCharCount < 20) {
      throw new Error(
        'PDF tidak memuat teks yang dapat diekstrak (kemungkinan berupa hasil scan/gambar). Gunakan PDF berbasis teks (ekspor SIPD/SIMDA/Excel) atau konversi ke .xlsx/.csv.',
      );
    }

    const lines = reconstructPdfLines(allTokens);
    const structured = extractStructuredDpaRowsFromLines(lines);
    const rawTable = extractRawTableRowsFromLines(lines);

    const sheetNames: string[] = [];
    const sheets: Record<string, unknown[][]> = {};
    let parserNote = '';

    const preferRawTable = structured.hasFlatTableHeader && rawTable.length >= 2;

    if (preferRawTable) {
      sheetNames.push('PDF_TABEL_MENTAH');
      sheets.PDF_TABEL_MENTAH = rawTable;
      if (structured.extractedCount > 0) {
        sheetNames.push('PDF_DPA_TERSTRUKTUR');
        sheets.PDF_DPA_TERSTRUKTUR = structured.rows;
      }
      parserNote = `Terdeteksi PDF tabel datar (${pageCount} halaman, ${rawTable.length} baris). Sesuaikan baris header & pemetaan kolom sebelum validasi.`;
    } else if (structured.extractedCount > 0) {
      sheetNames.push('PDF_DPA_TERSTRUKTUR');
      sheets.PDF_DPA_TERSTRUKTUR = structured.rows;
      if (rawTable.length > 0) {
        sheetNames.push('PDF_TABEL_MENTAH');
        sheets.PDF_TABEL_MENTAH = rawTable;
      }
      parserNote = `Berhasil mengekstrak ${structured.extractedCount} baris rincian belanja dari ${pageCount} halaman PDF DPA. Periksa kembali Program, Kegiatan, Subkegiatan, Sumber Dana, dan Pagu sebelum menyimpan.`;
    } else {
      sheetNames.push('PDF_TABEL_MENTAH');
      sheets.PDF_TABEL_MENTAH = rawTable;
      parserNote = `Format SIPD/SIMDA otomatis tidak terdeteksi penuh pada ${pageCount} halaman PDF ini. Menampilkan hasil tabel mentah (${rawTable.length} baris) agar dapat dipetakan secara manual, atau gunakan sheet/file .xlsx.`;
    }

    return {
      fileName: file.name,
      fileSize: file.size,
      uploadedAt: new Date().toISOString(),
      sheetNames,
      sheets,
      sourceType: 'pdf',
      pageCount,
      parserNote,
    };
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}
