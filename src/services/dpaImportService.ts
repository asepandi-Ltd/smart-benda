import ExcelJS from 'exceljs';
import { supabase } from '../lib/supabase.ts';
import type {
  BudgetAccount,
  BudgetDetail,
  DpaColumnMapping,
  DpaImportBatch,
  DpaImportMode,
  DpaImportRow,
  DpaMappingField,
  DpaRowValidationStatus,
  FiscalYear,
  FundingSource,
  Profile,
  SubActivityItem,
} from '../types/smartbpp.ts';
import { parseDpaPdfFile } from '../lib/dpaPdfParser.ts';
import { recordAuditTrail } from './auditService.ts';

function assertClient() {
  if (!supabase) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }
  return supabase;
}

export const MAX_EXCEL_FILE_BYTES = 15 * 1024 * 1024; // 15 MB

export interface ParsedWorkbookData {
  fileName: string;
  fileSize: number;
  uploadedAt: string;
  sheetNames: string[];
  sheets: Record<string, unknown[][]>;
  sourceType?: 'excel' | 'csv' | 'pdf';
  pageCount?: number;
  parserNote?: string;
}

export interface StagedDpaPreviewRow {
  rowNumber: number;
  fiscalYearValue: number | null;
  fundingSourceCode: string;
  fundingSourceName: string;
  programCode: string;
  programName: string;
  activityCode: string;
  activityName: string;
  subActivityCode: string;
  subActivityName: string;
  accountCode: string;
  accountName: string;
  itemDescription: string;
  volume: number;
  unit: string;
  unitPrice: number;
  paguAmount: number;
  dedupKey: string;
  validationStatus: DpaRowValidationStatus;
  validationErrors: string[];
  existsInDb: boolean;
  dbChangeInfo: string;
  rawData: Record<string, unknown>;
}

export interface DpaValidationSummary {
  totalRows: number;
  validRows: number;
  errorRows: number;
  duplicateRows: number;
  existingDbMatches: number;
  totalValidPagu: number;
}

export const DPA_MAPPING_FIELDS: {
  key: DpaMappingField;
  label: string;
  required: boolean;
  hint: string;
}[] = [
  { key: 'fiscalYear', label: 'Tahun Anggaran', required: false, hint: 'Opsional (diambil dari filter tahun bila kosong)' },
  { key: 'fundingSourceCode', label: 'Kode Sumber Dana', required: true, hint: 'Misal: DAU, DAK-NF, BLUD' },
  { key: 'fundingSourceName', label: 'Nama Sumber Dana', required: false, hint: 'Misal: Dana Alokasi Umum' },
  { key: 'programCode', label: 'Kode Program', required: true, hint: 'Misal: 1.02.02' },
  { key: 'programName', label: 'Nama Program', required: false, hint: 'Uraian nama program' },
  { key: 'activityCode', label: 'Kode Kegiatan', required: true, hint: 'Misal: 1.02.02.2.02' },
  { key: 'activityName', label: 'Nama Kegiatan', required: false, hint: 'Uraian nama kegiatan' },
  { key: 'subActivityCode', label: 'Kode Subkegiatan', required: true, hint: 'Misal: 1.02.02.2.02.0001' },
  { key: 'subActivityName', label: 'Nama Subkegiatan', required: true, hint: 'Wajib diisi agar subkegiatan teridentifikasi' },
  { key: 'accountCode', label: 'Kode Rekening Belanja', required: true, hint: 'Misal: 5.1.02.01.01.0024' },
  { key: 'accountName', label: 'Uraian Rekening Belanja', required: true, hint: 'Nama sub rincian objek belanja' },
  { key: 'itemDescription', label: 'Rincian Objek / Komponen', required: false, hint: 'Jika kosong menggunakan Uraian Rekening' },
  { key: 'volume', label: 'Volume', required: false, hint: 'Default 1 jika kosong' },
  { key: 'unit', label: 'Satuan', required: false, hint: 'Default Paket jika kosong' },
  { key: 'unitPrice', label: 'Harga Satuan', required: false, hint: 'Dihitung otomatis jika hanya Pagu tersedia' },
  { key: 'paguAmount', label: 'Jumlah Anggaran / Pagu (Rp)', required: true, hint: 'Angka nominal DPA' },
];

export const EMPTY_COLUMN_MAPPING: DpaColumnMapping = {
  fiscalYear: '',
  fundingSourceCode: '',
  fundingSourceName: '',
  programCode: '',
  programName: '',
  activityCode: '',
  activityName: '',
  subActivityCode: '',
  subActivityName: '',
  accountCode: '',
  accountName: '',
  itemDescription: '',
  volume: '',
  unit: '',
  unitPrice: '',
  paguAmount: '',
};

export function createColumnLetter(index: number): string {
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

function unwrapExcelCellValue(value: ExcelJS.CellValue): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('text' in value && typeof value.text === 'string') return value.text;
    if ('result' in value && value.result !== undefined) {
      return unwrapExcelCellValue(value.result as ExcelJS.CellValue);
    }
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join('');
    }
  }
  return String(value);
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function downloadWorkbookBuffer(buffer: ArrayBuffer | Uint8Array, fileName: string): void {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const blob = new Blob([bytes as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function parseDpaSpreadsheetFile(file: File): Promise<ParsedWorkbookData> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.xls')) {
    throw new Error(
      'Format Excel lama (.xls) tidak lagi didukung demi keamanan. Silakan simpan ulang file sebagai .xlsx, .csv, atau .pdf.',
    );
  }
  if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv') && !lower.endsWith('.pdf')) {
    throw new Error(
      'Format file tidak didukung. Gunakan file Excel (.xlsx), CSV (.csv), atau PDF (.pdf).',
    );
  }
  if (file.size === 0) {
    throw new Error('File yang dipilih kosong.');
  }
  if (file.size > MAX_EXCEL_FILE_BYTES) {
    throw new Error('Ukuran file melebihi batas maksimal 15 MB.');
  }

  if (lower.endsWith('.pdf')) {
    return parseDpaPdfFile(file);
  }

  if (lower.endsWith('.csv')) {
    const text = await file.text();
    const lines = text
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) {
      throw new Error('Tidak ada baris data yang dapat dibaca pada file CSV tersebut.');
    }
    const header = lines[0];
    const delimiter = header.split(';').length > header.split(',').length ? ';' : ',';
    const grid = lines.map((line) => parseCsvLine(line, delimiter));
    return {
      fileName: file.name,
      fileSize: file.size,
      uploadedAt: new Date().toISOString(),
      sheetNames: ['CSV'],
      sheets: { CSV: grid },
      sourceType: 'csv',
    };
  }

  const buffer = await file.arrayBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  if (!workbook.worksheets || workbook.worksheets.length === 0) {
    throw new Error('Tidak ada sheet yang dapat dibaca pada file tersebut.');
  }

  const sheetNames: string[] = [];
  const sheets: Record<string, unknown[][]> = {};
  for (const ws of workbook.worksheets) {
    const grid: unknown[][] = [];
    let maxCols = 0;
    ws.eachRow({ includeEmpty: false }, (row) => {
      const colCount = row.cellCount;
      if (colCount > maxCols) maxCols = colCount;
    });
    ws.eachRow({ includeEmpty: false }, (row) => {
      const rowArr: unknown[] = [];
      for (let c = 1; c <= maxCols; c++) {
        rowArr.push(unwrapExcelCellValue(row.getCell(c).value));
      }
      if (rowArr.some((cell) => String(cell ?? '').trim() !== '')) {
        grid.push(rowArr);
      }
    });
    sheetNames.push(ws.name);
    sheets[ws.name] = grid;
  }

  return {
    fileName: file.name,
    fileSize: file.size,
    uploadedAt: new Date().toISOString(),
    sheetNames,
    sheets,
    sourceType: 'excel',
  };
}

function normalizeHeaderText(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function autoDetectDpaColumnMapping(headerRow: unknown[]): DpaColumnMapping {
  const mapping: DpaColumnMapping = { ...EMPTY_COLUMN_MAPPING };
  const headers = headerRow.map((cell, idx) => ({
    colIndex: String(idx),
    text: normalizeHeaderText(cell),
  }));

  const findMatch = (patterns: RegExp[]): string => {
    for (const pat of patterns) {
      const hit = headers.find((h) => h.text && pat.test(h.text));
      if (hit) return hit.colIndex;
    }
    return '';
  };

  mapping.fiscalYear = findMatch([/^tahun( anggaran)?$/, /tahun_anggaran/, /\bta\b/]);
  mapping.fundingSourceCode = findMatch([/kode sumber dana/, /kd.?sumber/, /^sumber dana$/]);
  mapping.fundingSourceName = findMatch([/nama sumber dana/, /uraian sumber dana/, /sumber dana/]);
  mapping.programCode = findMatch([/kode program/, /kd.?prog/]);
  mapping.programName = findMatch([/nama program/, /uraian program/, /^program$/]);
  mapping.activityCode = findMatch([/kode kegiatan/, /kd.?keg/]);
  mapping.activityName = findMatch([/nama kegiatan/, /uraian kegiatan/, /^kegiatan$/]);
  mapping.subActivityCode = findMatch([/kode sub.?kegiatan/, /kd.?sub/]);
  mapping.subActivityName = findMatch([/nama sub.?kegiatan/, /uraian sub.?kegiatan/, /^sub.?kegiatan$/]);
  mapping.accountCode = findMatch([/kode rekening/, /kd.?rek/, /kode akun/]);
  mapping.accountName = findMatch([/uraian rekening/, /nama rekening/, /nama akun/, /uraian belanja/]);
  mapping.itemDescription = findMatch([/rincian objek/, /rincian belanja/, /komponen/, /uraian rincian/, /spesifikasi/]);
  mapping.volume = findMatch([/^volume$/, /^vol$/, /kuantitas/, /qty/]);
  mapping.unit = findMatch([/^satuan$/, /^unit$/]);
  mapping.unitPrice = findMatch([/harga satuan/, /tarif/, /unit.?price/]);
  mapping.paguAmount = findMatch([/jumlah anggaran/, /^pagu/, /total pagu/, /pagu anggaran/, /^jumlah$/, /^nominal$/]);

  return mapping;
}

export function parseIndonesianCurrencyNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  const str = String(raw ?? '')
    .replace(/rp/gi, '')
    .replace(/\s+/g, '')
    .trim();
  if (!str) return NaN;

  // Format Indonesia: "1.250.000,50" vs format US: "1,250,000.50"
  const lastComma = str.lastIndexOf(',');
  const lastDot = str.lastIndexOf('.');

  let normalized = str;
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      normalized = str.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = str.replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    const afterComma = str.slice(lastComma + 1);
    normalized = afterComma.length <= 2 ? str.replace(',', '.') : str.replace(/,/g, '');
  } else if (lastDot > -1) {
    const parts = str.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      normalized = str.replace(/\./g, '');
    }
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function readCell(row: unknown[], colIdxStr: string): string {
  if (!colIdxStr) return '';
  const idx = Number(colIdxStr);
  if (!Number.isInteger(idx) || idx < 0 || idx >= row.length) return '';
  return String(row[idx] ?? '').trim();
}

export function buildValidatedDpaPreview(params: {
  sheetRows: unknown[][];
  headerRowIndex: number;
  dataStartRowIndex: number;
  mapping: DpaColumnMapping;
  targetFiscalYear: FiscalYear;
  existingBudgetDetails: BudgetDetail[];
  existingSubActivities: SubActivityItem[];
  existingAccounts: BudgetAccount[];
  existingFundingSources: FundingSource[];
}): { rows: StagedDpaPreviewRow[]; summary: DpaValidationSummary } {
  const {
    sheetRows,
    headerRowIndex,
    dataStartRowIndex,
    mapping,
    targetFiscalYear,
    existingBudgetDetails,
    existingSubActivities,
    existingAccounts,
    existingFundingSources,
  } = params;

  const headerRow = sheetRows[headerRowIndex] ?? [];
  const subById = new Map(existingSubActivities.map((s) => [s.id, s]));
  const accById = new Map(existingAccounts.map((a) => [a.id, a]));
  const fsById = new Map(existingFundingSources.map((f) => [f.id, f]));

  const existingDetailMap = new Map<string, BudgetDetail>();
  for (const d of existingBudgetDetails) {
    if (d.fiscal_year_id !== targetFiscalYear.id) continue;
    const sub = subById.get(d.sub_activity_id);
    const acc = accById.get(d.account_id);
    const fs = fsById.get(d.funding_source_id);
    if (!sub || !acc || !fs) continue;
    const key = [
      targetFiscalYear.year,
      fs.code.toUpperCase(),
      sub.code.trim(),
      acc.code.trim(),
      d.description.trim().toLowerCase(),
    ].join('|');
    existingDetailMap.set(key, d);
  }

  // Peta deteksi inkonsistensi kode rekening -> nama rekening dalam file
  const accountNameByCode = new Map<string, string>();
  const seenKeys = new Set<string>();
  const resultRows: StagedDpaPreviewRow[] = [];

  for (let i = dataStartRowIndex; i < sheetRows.length; i++) {
    const rawRow = sheetRows[i] ?? [];
    const hasAnyValue = rawRow.some((cell) => String(cell ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    const rawYearText = readCell(rawRow, mapping.fiscalYear);
    const fiscalYearValue = rawYearText ? Number(rawYearText) : targetFiscalYear.year;

    const fundingSourceCode = readCell(rawRow, mapping.fundingSourceCode).toUpperCase();
    const fundingSourceName = readCell(rawRow, mapping.fundingSourceName) || fundingSourceCode;
    const programCode = readCell(rawRow, mapping.programCode);
    const programName = readCell(rawRow, mapping.programName);
    const activityCode = readCell(rawRow, mapping.activityCode);
    const activityName = readCell(rawRow, mapping.activityName);
    const subActivityCode = readCell(rawRow, mapping.subActivityCode);
    const subActivityName = readCell(rawRow, mapping.subActivityName);
    const accountCode = readCell(rawRow, mapping.accountCode);
    const accountName = readCell(rawRow, mapping.accountName);
    const itemDescription = readCell(rawRow, mapping.itemDescription) || accountName;

    const rawVol = readCell(rawRow, mapping.volume);
    const parsedVol = rawVol ? parseIndonesianCurrencyNumber(rawVol) : 1;
    let volume = Number.isFinite(parsedVol) && parsedVol > 0 ? parsedVol : 1;

    const unit = readCell(rawRow, mapping.unit) || 'Paket';

    const rawPrice = readCell(rawRow, mapping.unitPrice);
    const parsedPrice = rawPrice ? parseIndonesianCurrencyNumber(rawPrice) : NaN;
    const hasExplicitPrice = Number.isFinite(parsedPrice) && parsedPrice > 0;

    const rawPagu = readCell(rawRow, mapping.paguAmount);
    const hasExplicitPagu = Boolean(rawPagu);
    const rawParsedPagu = hasExplicitPagu ? parseIndonesianCurrencyNumber(rawPagu) : NaN;
    const parsedPagu = hasExplicitPagu
      ? rawParsedPagu
      : hasExplicitPrice
        ? Math.round(volume * parsedPrice * 100) / 100
        : NaN;

    const paguAmount = Number.isFinite(parsedPagu) && parsedPagu > 0 ? parsedPagu : 0;
    let unitPrice = 0;

    const errors: string[] = [];

    if (hasExplicitPrice) {
      unitPrice = parsedPrice;
      if (hasExplicitPagu && paguAmount > 0 && Math.abs(volume * parsedPrice - paguAmount) > 0.05) {
        errors.push(
          `Perkalian volume × harga satuan (${(volume * parsedPrice).toLocaleString('id-ID')}) tidak sesuai pagu (${paguAmount.toLocaleString('id-ID')}).`,
        );
      }
    } else if (paguAmount > 0) {
      const derivedPrice = Math.round((paguAmount / volume) * 100) / 100;
      if (volume > 0 && Math.abs(volume * derivedPrice - paguAmount) <= 0.05) {
        unitPrice = derivedPrice;
      } else {
        volume = 1;
        unitPrice = paguAmount;
      }
    }

    if (!accountCode) {
      errors.push('Kode rekening belanja kosong.');
    }
    if (!subActivityCode && !subActivityName) {
      errors.push('Subkegiatan tidak dapat diidentifikasi.');
    } else if (!subActivityCode) {
      errors.push('Kode subkegiatan wajib diisi.');
    }
    if (!programCode) {
      errors.push('Kode program wajib diisi.');
    }
    if (!activityCode) {
      errors.push('Kode kegiatan wajib diisi.');
    }
    if (!fundingSourceCode) {
      errors.push('Sumber dana belum teridentifikasi.');
    }
    if (!Number.isFinite(parsedPagu) || parsedPagu <= 0) {
      errors.push('Pagu anggaran harus berupa angka lebih dari 0.');
    }
    if (rawYearText && (!Number.isInteger(fiscalYearValue) || fiscalYearValue !== targetFiscalYear.year)) {
      errors.push(`Tahun anggaran baris (${rawYearText}) tidak sesuai TA target (${targetFiscalYear.year}).`);
    }

    if (accountCode && accountName) {
      const normalizedAccName = accountName.trim().toLowerCase();
      const prevName = accountNameByCode.get(accountCode);
      if (prevName && prevName !== normalizedAccName) {
        errors.push(`Kode rekening ${accountCode} memiliki uraian tidak konsisten pada file.`);
      } else if (!prevName) {
        accountNameByCode.set(accountCode, normalizedAccName);
      }
    }

    const dedupKey = [
      targetFiscalYear.year,
      fundingSourceCode,
      subActivityCode.trim(),
      accountCode.trim(),
      itemDescription.trim().toLowerCase(),
    ].join('|');

    let isDuplicate = false;
    if (accountCode && subActivityCode && fundingSourceCode) {
      if (seenKeys.has(dedupKey)) {
        isDuplicate = true;
        errors.push('Baris duplikat di dalam file (tahun, sumber dana, subkegiatan, rekening & rincian sama).');
      } else {
        seenKeys.add(dedupKey);
      }
    }

    const existingDb = existingDetailMap.get(dedupKey);
    const existsInDb = Boolean(existingDb);
    let dbChangeInfo = 'Data baru';
    if (existingDb) {
      if (Math.abs(existingDb.total_amount - paguAmount) > 0.01) {
        dbChangeInfo = `Revisi pagu (${existingDb.total_amount.toLocaleString('id-ID')} -> ${paguAmount.toLocaleString('id-ID')})`;
      } else {
        dbChangeInfo = 'Sudah ada di database (nilai sama)';
      }
    }

    const validationStatus: DpaRowValidationStatus =
      isDuplicate ? 'DUPLIKAT' : errors.length > 0 ? 'ERROR' : 'VALID';

    const rawRecord: Record<string, unknown> = {};
    rawRow.forEach((cell, idx) => {
      const label = String(headerRow[idx] ?? `Kolom_${createColumnLetter(idx)}`).trim() || `Kolom_${createColumnLetter(idx)}`;
      rawRecord[label] = cell;
    });

    resultRows.push({
      rowNumber: i + 1,
      fiscalYearValue: Number.isInteger(fiscalYearValue) ? fiscalYearValue : null,
      fundingSourceCode,
      fundingSourceName,
      programCode,
      programName: programName || `Program ${programCode}`,
      activityCode,
      activityName: activityName || `Kegiatan ${activityCode}`,
      subActivityCode,
      subActivityName: subActivityName || `Subkegiatan ${subActivityCode}`,
      accountCode,
      accountName: accountName || `Rekening ${accountCode}`,
      itemDescription: itemDescription || accountName || `Rincian ${accountCode}`,
      volume,
      unit,
      unitPrice,
      paguAmount,
      dedupKey,
      validationStatus,
      validationErrors: errors,
      existsInDb,
      dbChangeInfo,
      rawData: rawRecord,
    });
  }

  const summary: DpaValidationSummary = {
    totalRows: resultRows.length,
    validRows: resultRows.filter((r) => r.validationStatus === 'VALID').length,
    errorRows: resultRows.filter((r) => r.validationStatus === 'ERROR').length,
    duplicateRows: resultRows.filter((r) => r.validationStatus === 'DUPLIKAT').length,
    existingDbMatches: resultRows.filter((r) => r.existsInDb).length,
    totalValidPagu: resultRows
      .filter((r) => r.validationStatus === 'VALID')
      .reduce((sum, r) => sum + r.paguAmount, 0),
  };

  return { rows: resultRows, summary };
}

export async function downloadDpaExcelTemplate(targetYear: number): Promise<void> {
  const sampleRows = [
    [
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
    ],
    [
      targetYear,
      'DAU',
      'Dana Alokasi Umum',
      '1.02.02',
      'Program Pemenuhan Upaya Kesehatan Perorangan dan Upaya Kesehatan Masyarakat',
      '1.02.02.2.02',
      'Penyediaan Layanan Kesehatan untuk UKM dan UKP Rujukan',
      '1.02.02.2.02.0001',
      'Pengelolaan Pelayanan Kesehatan Ibu Hamil dan Neonatal',
      '5.1.02.01.01.0024',
      'Belanja Alat/Bahan untuk Kegiatan Kantor - Alat Tulis Kantor',
      'Kertas HVS A4 & ATK Posyandu Ibu Hamil',
      12,
      'Paket',
      1250000,
      15000000,
    ],
    [
      targetYear,
      'DAK-NF',
      'Dana Alokasi Khusus Nonfisik (BOK)',
      '1.02.02',
      'Program Pemenuhan Upaya Kesehatan Perorangan dan Upaya Kesehatan Masyarakat',
      '1.02.02.2.02',
      'Penyediaan Layanan Kesehatan untuk UKM dan UKP Rujukan',
      '1.02.02.2.02.0004',
      'Operasional Pelayanan Rujukan Kesehatan Primer',
      '5.1.02.04.01.0003',
      'Belanja Perjalanan Dinas Dalam Kota',
      'Transport Petugas Monitoring Puskesmas',
      100,
      'OH',
      150000,
      15000000,
    ],
  ];

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`DPA_${targetYear}`);
  for (const row of sampleRows) {
    ws.addRow(row);
  }
  ws.getRow(1).font = { bold: true };
  const buffer = await wb.xlsx.writeBuffer();
  downloadWorkbookBuffer(buffer, `Template_DPA_SMART_BENDA_${targetYear}.xlsx`);
}

export async function downloadDpaValidationReport(
  rows: StagedDpaPreviewRow[],
  fileName: string,
): Promise<void> {
  const reportRows = [
    [
      'Baris Excel',
      'Status Validasi',
      'Keterangan / Error',
      'Status Database',
      'Kode Sumber Dana',
      'Kode Program',
      'Kode Kegiatan',
      'Kode Subkegiatan',
      'Nama Subkegiatan',
      'Kode Rekening',
      'Uraian Rekening',
      'Rincian Objek',
      'Volume',
      'Satuan',
      'Harga Satuan',
      'Pagu Anggaran',
    ],
    ...rows.map((r) => [
      r.rowNumber,
      r.validationStatus,
      r.validationErrors.join(' | ') || 'OK',
      r.dbChangeInfo,
      r.fundingSourceCode,
      r.programCode,
      r.activityCode,
      r.subActivityCode,
      r.subActivityName,
      r.accountCode,
      r.accountName,
      r.itemDescription,
      r.volume,
      r.unit,
      r.unitPrice,
      r.paguAmount,
    ]),
  ];

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Hasil_Validasi_DPA');
  for (const row of reportRows) {
    ws.addRow(row);
  }
  ws.getRow(1).font = { bold: true };
  const safeName = fileName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const buffer = await wb.xlsx.writeBuffer();
  downloadWorkbookBuffer(buffer, `Validasi_${safeName}.xlsx`);
}

export async function fetchDpaImportBatches(): Promise<DpaImportBatch[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('dpa_import_batches')
    .select('*')
    .order('uploaded_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return ((data ?? []) as DpaImportBatch[]).map((b) => ({
    ...b,
    file_size: Number(b.file_size ?? 0),
    total_rows: Number(b.total_rows ?? 0),
    valid_rows: Number(b.valid_rows ?? 0),
    invalid_rows: Number(b.invalid_rows ?? 0),
    duplicate_rows: Number(b.duplicate_rows ?? 0),
    total_pagu: Number(b.total_pagu ?? 0),
  }));
}

export async function fetchDpaImportRows(batchId: string): Promise<DpaImportRow[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('dpa_import_rows')
    .select('*')
    .eq('batch_id', batchId)
    .order('row_number', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as DpaImportRow[]).map((r) => ({
    ...r,
    volume: Number(r.volume ?? 1),
    unit_price: Number(r.unit_price ?? 0),
    pagu_amount: Number(r.pagu_amount ?? 0),
    validation_errors: Array.isArray(r.validation_errors) ? r.validation_errors : [],
  }));
}

export async function createDpaStagingBatch(
  actor: Profile,
  payload: {
    fiscalYearId: string;
    fileName: string;
    fileSize: number;
    sheetName: string;
    importMode: DpaImportMode;
    columnMapping: DpaColumnMapping;
    previewRows: StagedDpaPreviewRow[];
    summary: DpaValidationSummary;
  },
): Promise<DpaImportBatch> {
  const client = assertClient();
  const errorNotes = payload.previewRows
    .filter((r) => r.validationStatus !== 'VALID')
    .slice(0, 10)
    .map((r) => `Baris ${r.rowNumber}: ${r.validationErrors.join(', ')}`)
    .join('; ');

  const { data: batchData, error: batchError } = await client
    .from('dpa_import_batches')
    .insert({
      fiscal_year_id: payload.fiscalYearId,
      file_name: payload.fileName,
      file_size: payload.fileSize,
      sheet_name: payload.sheetName,
      uploaded_by: actor.id,
      uploaded_by_name: actor.full_name || actor.email,
      total_rows: payload.summary.totalRows,
      valid_rows: payload.summary.validRows,
      invalid_rows: payload.summary.errorRows,
      duplicate_rows: payload.summary.duplicateRows,
      total_pagu: payload.summary.totalValidPagu,
      import_mode: payload.importMode,
      status: 'STAGING',
      error_notes: errorNotes,
      column_mapping: payload.columnMapping,
    })
    .select('*')
    .single();

  if (batchError) throw new Error(batchError.message);
  const batch = batchData as DpaImportBatch;

  const rowInserts = payload.previewRows.map((r) => ({
    batch_id: batch.id,
    row_number: r.rowNumber,
    fiscal_year_value: r.fiscalYearValue,
    funding_source_code: r.fundingSourceCode,
    funding_source_name: r.fundingSourceName,
    program_code: r.programCode,
    program_name: r.programName,
    activity_code: r.activityCode,
    activity_name: r.activityName,
    sub_activity_code: r.subActivityCode,
    sub_activity_name: r.subActivityName,
    account_code: r.accountCode,
    account_name: r.accountName,
    item_description: r.itemDescription,
    volume: r.volume,
    unit: r.unit,
    unit_price: r.unitPrice,
    pagu_amount: r.paguAmount,
    dedup_key: r.dedupKey,
    validation_status: r.validationStatus,
    validation_errors: r.validationErrors,
    raw_data: r.rawData,
  }));

  // Sisipkan bertahap per 200 baris untuk stabilitas payload
  for (let i = 0; i < rowInserts.length; i += 200) {
    const chunk = rowInserts.slice(i, i + 200);
    const { error: rowErr } = await client.from('dpa_import_rows').insert(chunk);
    if (rowErr) {
      await client
        .from('dpa_import_batches')
        .update({ status: 'DITOLAK', error_notes: rowErr.message })
        .eq('id', batch.id);
      throw new Error(rowErr.message);
    }
  }

  await recordAuditTrail({
    actor,
    module: 'Import DPA',
    action: 'STAGE_DPA_BATCH',
    entityType: 'dpa_import_batches',
    entityId: batch.id,
    summary: `Mengunggah staging DPA "${batch.file_name}" (${batch.valid_rows}/${batch.total_rows} valid)`,
    beforeData: null,
    afterData: {
      file_name: batch.file_name,
      sheet_name: batch.sheet_name,
      total_rows: batch.total_rows,
      valid_rows: batch.valid_rows,
      total_pagu: Number(batch.total_pagu),
    },
  });

  return {
    ...batch,
    file_size: Number(batch.file_size ?? 0),
    total_rows: Number(batch.total_rows ?? 0),
    valid_rows: Number(batch.valid_rows ?? 0),
    invalid_rows: Number(batch.invalid_rows ?? 0),
    duplicate_rows: Number(batch.duplicate_rows ?? 0),
    total_pagu: Number(batch.total_pagu ?? 0),
  };
}

export async function commitDpaImportBatch(
  batchId: string,
  importMode: DpaImportMode,
  revisionNote: string,
): Promise<{ inserted: number; updated: number; skipped: number }> {
  const client = assertClient();
  const { data, error } = await client.rpc('commit_dpa_import_batch', {
    target_batch_id: batchId,
    commit_mode: importMode,
    revision_note: revisionNote.trim(),
  });
  if (error) throw new Error(error.message);

  const res = (data ?? {}) as { inserted?: number; updated?: number; skipped?: number };
  return {
    inserted: Number(res.inserted ?? 0),
    updated: Number(res.updated ?? 0),
    skipped: Number(res.skipped ?? 0),
  };
}

export async function rejectDpaStagingBatch(
  actor: Profile,
  batch: DpaImportBatch,
  reason: string,
): Promise<void> {
  const client = assertClient();
  const { error } = await client
    .from('dpa_import_batches')
    .update({
      status: 'DITOLAK',
      error_notes: reason.trim() || 'Dibatalkan oleh BPP sebelum penyimpanan final.',
    })
    .eq('id', batch.id);
  if (error) throw new Error(error.message);

  await recordAuditTrail({
    actor,
    module: 'Import DPA',
    action: 'REJECT_DPA_BATCH',
    entityType: 'dpa_import_batches',
    entityId: batch.id,
    summary: `Membatalkan staging import DPA "${batch.file_name}"`,
    beforeData: { status: batch.status },
    afterData: { status: 'DITOLAK', reason: reason.trim() },
  });
}
