import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  Lock,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import { formatDateTimeID, formatRupiah } from '../../lib/format.ts';
import {
  autoDetectDpaColumnMapping,
  buildValidatedDpaPreview,
  commitDpaImportBatch,
  createColumnLetter,
  createDpaStagingBatch,
  downloadDpaExcelTemplate,
  downloadDpaValidationReport,
  DPA_MAPPING_FIELDS,
  EMPTY_COLUMN_MAPPING,
  fetchDpaImportRows,
  parseDpaSpreadsheetFile,
  rejectDpaStagingBatch,
  type DpaValidationSummary,
  type ParsedWorkbookData,
  type StagedDpaPreviewRow,
} from '../../services/dpaImportService.ts';
import type {
  BudgetAccount,
  BudgetDetail,
  DpaColumnMapping,
  DpaImportBatch,
  DpaImportMode,
  DpaImportRow,
  DpaMappingField,
  FiscalYear,
  FundingSource,
  Profile,
  SubActivityItem,
} from '../../types/smartbpp.ts';
import { Pagination } from '../Pagination.tsx';

interface DpaImportTabProps {
  profile: Profile;
  previewMode: boolean;
  fiscalYears: FiscalYear[];
  activeFiscalYear: FiscalYear | null;
  fundingSources: FundingSource[];
  subActivities: SubActivityItem[];
  budgetAccounts: BudgetAccount[];
  budgetDetails: BudgetDetail[];
  dpaImportBatches: DpaImportBatch[];
  onDataChanged: () => Promise<void>;
}

type ImportStep = 'upload' | 'mapping' | 'preview';
const PREVIEW_PAGE_SIZE = 10;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DpaImportTab({
  profile,
  previewMode,
  fiscalYears,
  activeFiscalYear,
  fundingSources,
  subActivities,
  budgetAccounts,
  budgetDetails,
  dpaImportBatches,
  onDataChanged,
}: DpaImportTabProps) {
  const isBpp = profile.role === 'BPP';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<ImportStep>('upload');
  const [targetYearId, setTargetYearId] = useState<string>(
    activeFiscalYear?.id ?? fiscalYears[0]?.id ?? '',
  );
  const [importMode, setImportMode] = useState<DpaImportMode>('REVISION_UPSERT');
  const [revisionNote, setRevisionNote] = useState('');

  const [parsedWorkbook, setParsedWorkbook] = useState<ParsedWorkbookData | null>(null);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [headerRowNumber, setHeaderRowNumber] = useState<number>(1);
  const [dataStartRowNumber, setDataStartRowNumber] = useState<number>(2);
  const [columnMapping, setColumnMapping] = useState<DpaColumnMapping>(EMPTY_COLUMN_MAPPING);

  const [previewRows, setPreviewRows] = useState<StagedDpaPreviewRow[]>([]);
  const [previewSummary, setPreviewSummary] = useState<DpaValidationSummary | null>(null);
  const [previewFilter, setPreviewFilter] = useState<'ALL' | 'VALID' | 'ERROR' | 'DUPLIKAT'>('ALL');
  const [previewPage, setPreviewPage] = useState(1);

  const [loadingFile, setLoadingFile] = useState(false);
  const [savingBatch, setSavingBatch] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Modal Detail Staging Batch Riwayat
  const [inspectBatch, setInspectBatch] = useState<DpaImportBatch | null>(null);
  const [inspectRows, setInspectRows] = useState<DpaImportRow[]>([]);
  const [loadingInspect, setLoadingInspect] = useState(false);

  const targetFiscalYear = useMemo(
    () => fiscalYears.find((y) => y.id === targetYearId) ?? activeFiscalYear ?? fiscalYears[0] ?? null,
    [fiscalYears, targetYearId, activeFiscalYear],
  );

  const sheetRows = useMemo(() => {
    if (!parsedWorkbook || !selectedSheet) return [];
    return parsedWorkbook.sheets[selectedSheet] ?? [];
  }, [parsedWorkbook, selectedSheet]);

  const headerOptions = useMemo(() => {
    const idx = Math.max(0, headerRowNumber - 1);
    const row = sheetRows[idx] ?? [];
    const maxCols = Math.max(row.length, ...(sheetRows.slice(0, 10).map((r) => r.length)));
    return Array.from({ length: maxCols }, (_, i) => {
      const headerLabel = String(row[i] ?? '').trim();
      return {
        colIndex: String(i),
        label: headerLabel
          ? `Kolom ${createColumnLetter(i)} — ${headerLabel}`
          : `Kolom ${createColumnLetter(i)} (Kosong)`,
      };
    });
  }, [sheetRows, headerRowNumber]);

  const filteredPreviewRows = useMemo(() => {
    if (previewFilter === 'ALL') return previewRows;
    return previewRows.filter((r) => r.validationStatus === previewFilter);
  }, [previewRows, previewFilter]);

  const paginatedPreview = useMemo(
    () =>
      filteredPreviewRows.slice(
        (previewPage - 1) * PREVIEW_PAGE_SIZE,
        previewPage * PREVIEW_PAGE_SIZE,
      ),
    [filteredPreviewRows, previewPage],
  );

  const yearMap = useMemo(() => new Map(fiscalYears.map((y) => [y.id, y])), [fiscalYears]);

  if (!isBpp) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-8 text-center">
        <Lock className="mx-auto h-8 w-8 text-slate-400" />
        <h3 className="mt-3 font-display text-base font-bold text-slate-900 dark:text-white">
          Akses Import DPA Terbatas untuk BPP
        </h3>
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
          Hanya Bendahara Pengeluaran Pembantu (BPP) yang berwenang mengunggah, memvalidasi, dan
          menyetujui import dokumen DPA ke database Supabase.
        </p>
      </div>
    );
  }

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    setLoadingFile(true);

    try {
      const parsed = await parseDpaSpreadsheetFile(file);
      const firstSheet = parsed.sheetNames[0];
      const rows = parsed.sheets[firstSheet] ?? [];
      const detected = autoDetectDpaColumnMapping(rows[0] ?? []);

      setParsedWorkbook(parsed);
      setSelectedSheet(firstSheet);
      setHeaderRowNumber(1);
      setDataStartRowNumber(rows.length > 1 ? 2 : 1);
      setColumnMapping(detected);
      setPreviewRows([]);
      setPreviewSummary(null);
      setStep('mapping');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membaca file Excel, CSV, atau PDF.',
      });
    } finally {
      setLoadingFile(false);
    }
  };

  const handleSheetChange = (nextSheet: string) => {
    setSelectedSheet(nextSheet);
    if (!parsedWorkbook) return;
    const rows = parsedWorkbook.sheets[nextSheet] ?? [];
    setHeaderRowNumber(1);
    setDataStartRowNumber(rows.length > 1 ? 2 : 1);
    setColumnMapping(autoDetectDpaColumnMapping(rows[0] ?? []));
  };

  const handleAutoDetectMapping = () => {
    const idx = Math.max(0, headerRowNumber - 1);
    const detected = autoDetectDpaColumnMapping(sheetRows[idx] ?? []);
    setColumnMapping(detected);
    setFeedback({
      type: 'success',
      text: `Deteksi kolom otomatis dijalankan menggunakan baris header ke-${headerRowNumber}.`,
    });
  };

  const updateMappingField = (field: DpaMappingField, colIdx: string) => {
    setColumnMapping((prev) => ({ ...prev, [field]: colIdx }));
  };

  const handleRunValidationPreview = () => {
    setFeedback(null);
    if (!targetFiscalYear) {
      setFeedback({
        type: 'error',
        text: 'Pilih Tahun Anggaran target terlebih dahulu sebelum validasi.',
      });
      return;
    }
    if (!columnMapping.accountCode || !columnMapping.paguAmount) {
      setFeedback({
        type: 'error',
        text: 'Kolom Kode Rekening Belanja dan Jumlah Anggaran/Pagu wajib dipetakan terlebih dahulu.',
      });
      return;
    }
    if (dataStartRowNumber <= headerRowNumber && sheetRows.length > 1) {
      setFeedback({
        type: 'error',
        text: 'Baris awal data harus lebih besar dari baris header.',
      });
      return;
    }

    const { rows, summary } = buildValidatedDpaPreview({
      sheetRows,
      headerRowIndex: Math.max(0, headerRowNumber - 1),
      dataStartRowIndex: Math.max(0, dataStartRowNumber - 1),
      mapping: columnMapping,
      targetFiscalYear,
      existingBudgetDetails: budgetDetails,
      existingSubActivities: subActivities,
      existingAccounts: budgetAccounts,
      existingFundingSources: fundingSources,
    });

    if (rows.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Tidak ada baris data terbaca mulai dari baris awal yang ditentukan.',
      });
      return;
    }

    setPreviewRows(rows);
    setPreviewSummary(summary);
    setPreviewFilter('ALL');
    setPreviewPage(1);
    setStep('preview');
  };

  const handleCommitDpaToDatabase = async () => {
    setFeedback(null);
    if (previewMode) {
      setFeedback({
        type: 'error',
        text: 'Mode Pratinjau UI aktif: hubungkan VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY dan jalankan migrasi SQL Fase 3 untuk menyimpan Import DPA ke PostgreSQL.',
      });
      return;
    }
    if (!parsedWorkbook || !targetFiscalYear || !previewSummary) return;
    if (targetFiscalYear.is_locked) {
      setFeedback({
        type: 'error',
        text: `Tahun Anggaran ${targetFiscalYear.year} sedang terkunci.`,
      });
      return;
    }
    if (previewSummary.validRows === 0) {
      setFeedback({
        type: 'error',
        text: 'Tidak ada baris valid yang dapat disimpan. Perbaiki file atau mapping kolom terlebih dahulu.',
      });
      return;
    }

    setSavingBatch(true);
    try {
      const stagedBatch = await createDpaStagingBatch(profile, {
        fiscalYearId: targetFiscalYear.id,
        fileName: parsedWorkbook.fileName,
        fileSize: parsedWorkbook.fileSize,
        sheetName: selectedSheet,
        importMode,
        columnMapping,
        previewRows,
        summary: previewSummary,
      });

      const commitRes = await commitDpaImportBatch(
        stagedBatch.id,
        importMode,
        revisionNote || `Import DPA TA ${targetFiscalYear.year} (${parsedWorkbook.fileName})`,
      );

      await onDataChanged();
      setStep('upload');
      setParsedWorkbook(null);
      setPreviewRows([]);
      setPreviewSummary(null);
      if (fileInputRef.current) fileInputRef.current.value = '';

      setFeedback({
        type: 'success',
        text: `Import DPA berhasil disetujui & disimpan secara atomik: ${commitRes.inserted} rincian baru, ${commitRes.updated} revisi pagu, ${commitRes.skipped} baris identik/dilewati.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan data import DPA ke Supabase.',
      });
    } finally {
      setSavingBatch(false);
    }
  };

  const handleInspectBatch = async (batch: DpaImportBatch) => {
    setInspectBatch(batch);
    setInspectRows([]);
    if (previewMode) return;
    setLoadingInspect(true);
    try {
      const rows = await fetchDpaImportRows(batch.id);
      setInspectRows(rows);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat baris staging batch.',
      });
    } finally {
      setLoadingInspect(false);
    }
  };

  const handleCommitPendingBatch = async (batch: DpaImportBatch) => {
    setSavingBatch(true);
    setFeedback(null);
    try {
      const res = await commitDpaImportBatch(
        batch.id,
        batch.import_mode,
        `Persetujuan batch staging ${batch.file_name}`,
      );
      await onDataChanged();
      setInspectBatch(null);
      setFeedback({
        type: 'success',
        text: `Batch ${batch.file_name} disetujui (${res.inserted} baru, ${res.updated} revisi, ${res.skipped} dilewati).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses batch staging.',
      });
    } finally {
      setSavingBatch(false);
    }
  };

  const handleRejectPendingBatch = async (batch: DpaImportBatch) => {
    setSavingBatch(true);
    setFeedback(null);
    try {
      await rejectDpaStagingBatch(profile, batch, 'Dibatalkan BPP dari panel riwayat staging.');
      await onDataChanged();
      setInspectBatch(null);
      setFeedback({ type: 'success', text: `Batch ${batch.file_name} ditandai DITOLAK.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menolak batch staging.',
      });
    } finally {
      setSavingBatch(false);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
            feedback.type === 'success'
              ? 'border-teal-200 dark:border-teal-500/30 bg-teal-50 dark:bg-teal-500/10 text-teal-900 dark:text-teal-200'
              : 'border-red-200 dark:border-rose-500/30 bg-red-50 dark:bg-rose-500/10 text-red-800 dark:text-rose-200'
          }`}
          role="status"
        >
          <div className="flex items-start gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488] dark:text-teal-400" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-rose-400" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-400">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Indikator Tahapan Wizard */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-4">
        <div className="flex flex-wrap items-center gap-6 text-xs">
          <div className={step === 'upload' ? 'font-bold text-[#0F2544] dark:text-violet-300' : 'text-slate-500 dark:text-slate-400'}>
            1. Unggah File Excel / CSV / PDF
          </div>
          <span className="text-slate-300">/</span>
          <div className={step === 'mapping' ? 'font-bold text-[#0F2544] dark:text-violet-300' : 'text-slate-500 dark:text-slate-400'}>
            2. Pilih Sheet & Pemetaan Kolom
          </div>
          <span className="text-slate-300">/</span>
          <div className={step === 'preview' ? 'font-bold text-[#0F2544] dark:text-violet-300' : 'text-slate-500 dark:text-slate-400'}>
            3. Validasi, Preview & Simpan Final
          </div>
        </div>

        <button
          type="button"
          onClick={() => downloadDpaExcelTemplate(targetFiscalYear?.year ?? new Date().getFullYear())}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847] whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5 text-[#0284C7] dark:text-sky-400" />
          <span>Download Template Excel DPA</span>
        </button>
      </div>

      {/* LANGKAH 1: UPLOAD FILE */}
      {step === 'upload' && (
        <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-5">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Pengaturan Import Dokumen DPA
              </h3>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Tahun Anggaran Target
                </label>
                <select
                  value={targetYearId}
                  onChange={(e) => setTargetYearId(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                >
                  {fiscalYears.length === 0 ? (
                    <option value="">Belum ada Tahun Anggaran</option>
                  ) : (
                    fiscalYears.map((fy) => (
                      <option key={fy.id} value={fy.id}>
                        TA {fy.year} {fy.is_active ? '(Aktif)' : ''}{' '}
                        {fy.is_locked ? '· Terkunci' : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Kebijakan Duplikasi & Revisi DPA
                </label>
                <select
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as DpaImportMode)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                >
                  <option value="REVISION_UPSERT">
                    Tambah Baru & Catat Revisi Perubahan Pagu (Tanpa Duplikasi)
                  </option>
                  <option value="INSERT_ONLY">
                    Hanya Tambah Rincian Baru (Lewati Data yang Sudah Ada)
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Catatan Batch / Nomor SK DPA (Opsional)
                </label>
                <input
                  type="text"
                  value={revisionNote}
                  onChange={(e) => setRevisionNote(e.target.value)}
                  placeholder="Misal: DPA Induk TA 2026 / Pergeseran APBD-P"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                />
              </div>

              <div className="rounded-lg bg-slate-50 dark:bg-[#171A30] p-3.5 text-xs text-slate-600 dark:text-slate-300">
                <div className="font-semibold text-slate-800 dark:text-slate-100">Format File yang Didukung</div>
                <ul className="mt-1.5 space-y-1">
                  <li>• Microsoft Excel (.xlsx) dan Comma-Separated Values (.csv).</li>
                  <li>• Dokumen PDF (.pdf) berbasis teks (ekspor SIPD/SIMDA atau tabel DPA).</li>
                  <li>• Mendukung multi-sheet dan baris header bertingkat (bukan PDF hasil scan).</li>
                  <li>• Maksimal ukuran file 15 MB, diproses melalui mekanisme staging aman.</li>
                </ul>
              </div>
            </div>

            <div className="flex flex-col justify-center lg:col-span-7">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 dark:border-[#373E6B] bg-slate-50/60 dark:bg-[#171A30]/80 px-6 py-12 text-center transition-colors hover:border-[#0284C7] hover:bg-sky-50/30 dark:hover:bg-sky-500/10">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] text-white">
                  <UploadCloud className="h-6 w-6" />
                </div>
                <div className="mt-4 text-sm font-semibold text-slate-900 dark:text-white">
                  {loadingFile
                    ? 'Membaca & mengekstrak struktur file...'
                    : 'Pilih File DPA (.xlsx, .csv, .pdf)'}
                </div>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  Data tidak langsung disimpan ke tabel utama sebelum Anda melakukan pemetaan kolom
                  dan menyetujui hasil preview validasi.
                </p>
                <span className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white">
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Telusuri Komputer (.xlsx, .csv, .pdf)</span>
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.csv,.pdf"
                  onChange={(e) => void handleFileSelected(e)}
                  disabled={loadingFile || fiscalYears.length === 0}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* LANGKAH 2: PEMILIHAN SHEET & PEMETAAN KOLOM */}
      {step === 'mapping' && parsedWorkbook && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-[#272D4F] pb-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Metadata File & Pengaturan Sheet
                </h3>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    File: <strong className="text-slate-800 dark:text-slate-100">{parsedWorkbook.fileName}</strong>
                  </span>
                  <span>·</span>
                  <span>Ukuran: {formatFileSize(parsedWorkbook.fileSize)}</span>
                  <span>·</span>
                  <span>Diunggah: {formatDateTimeID(parsedWorkbook.uploadedAt)}</span>
                  <span>·</span>
                  <span>Total Baris Sheet: {sheetRows.length}</span>
                  {parsedWorkbook.sourceType === 'pdf' && parsedWorkbook.pageCount && (
                    <>
                      <span>·</span>
                      <span>Halaman PDF: {parsedWorkbook.pageCount}</span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setStep('upload')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Ganti File</span>
              </button>
            </div>

            {parsedWorkbook.sourceType === 'pdf' && parsedWorkbook.parserNote && (
              <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-sky-200 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 px-4 py-3 text-xs text-sky-900 dark:text-sky-200">
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#0284C7] dark:text-sky-400" />
                <span>{parsedWorkbook.parserNote}</span>
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Pilih Sheet ({parsedWorkbook.sheetNames.length} tersedia)
                </label>
                <select
                  value={selectedSheet}
                  onChange={(e) => handleSheetChange(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-sm text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                >
                  {parsedWorkbook.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name} ({(parsedWorkbook.sheets[name] ?? []).length} baris)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Baris Judul Kolom (Header)
                </label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, sheetRows.length)}
                  value={headerRowNumber}
                  onChange={(e) => {
                    const val = Math.max(1, Number(e.target.value || 1));
                    setHeaderRowNumber(val);
                    if (dataStartRowNumber <= val) setDataStartRowNumber(val + 1);
                  }}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-sm text-slate-900 dark:text-white tabular-nums outline-hidden focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Baris Awal Data Tabel
                </label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, sheetRows.length)}
                  value={dataStartRowNumber}
                  onChange={(e) => setDataStartRowNumber(Math.max(1, Number(e.target.value || 1)))}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-sm text-slate-900 dark:text-white tabular-nums outline-hidden focus:border-[#0284C7]"
                />
              </div>
            </div>

            {/* Cuplikan Baris Mentah */}
            {sheetRows.length > 0 && (
              <div className="mt-5 overflow-hidden rounded-lg border border-slate-200 dark:border-[#2B3052]">
                <div className="bg-slate-50 dark:bg-[#171A30] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Cuplikan Isi Sheet (Baris ke-1 s.d. ke-{Math.min(5, sheetRows.length)})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                      {sheetRows.slice(0, 5).map((row, rIdx) => (
                        <tr
                          key={rIdx}
                          className={
                            rIdx + 1 === headerRowNumber
                              ? 'bg-sky-50 dark:bg-sky-500/10 font-semibold text-[#0F2544] dark:text-violet-300'
                              : rIdx + 1 >= dataStartRowNumber
                                ? 'bg-white dark:bg-[#1D213B] text-slate-700 dark:text-slate-200'
                                : 'bg-slate-50 dark:bg-[#171A30] text-slate-400'
                          }
                        >
                          <td className="px-3 py-1.5 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            Baris {rIdx + 1}
                          </td>
                          {row.slice(0, 8).map((cell, cIdx) => (
                            <td key={cIdx} className="max-w-44 truncate px-3 py-1.5">
                              {String(cell ?? '') || '-'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Pemetaan Kolom Excel ke Field Database */}
          <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-[#272D4F] pb-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Pemetaan Kolom File DPA ke Struktur Database SMART BENDA
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Sesuaikan setiap field apabila format ekspor DPA dari SIPD/SIMDA memiliki urutan
                  atau nama kolom berbeda.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAutoDetectMapping}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#0284C7] dark:text-sky-400" />
                <span>Deteksi Kolom Otomatis</span>
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {DPA_MAPPING_FIELDS.map((field) => (
                <div key={field.key}>
                  <label className="block text-xs font-medium text-slate-800 dark:text-slate-100">
                    {field.label}{' '}
                    {field.required && <span className="text-[#D97706] dark:text-amber-400">*</span>}
                  </label>
                  <select
                    value={columnMapping[field.key]}
                    onChange={(e) => updateMappingField(field.key, e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-2.5 py-2 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7]"
                  >
                    <option value="">-- Tidak Dipetakan --</option>
                    {headerOptions.map((opt) => (
                      <option key={opt.colIndex} value={opt.colIndex}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{field.hint}</div>
                </div>
              ))}
            </div>

            <div className="mt-6 flex flex-wrap justify-end gap-3 border-t border-slate-100 dark:border-[#272D4F] pt-4">
              <button
                type="button"
                onClick={() => setStep('upload')}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
              >
                Kembali
              </button>
              <button
                type="button"
                onClick={handleRunValidationPreview}
                className="rounded-lg bg-[#0284C7] px-5 py-2 text-xs font-medium text-white hover:bg-[#0369A1]"
              >
                Validasi & Lihat Preview Data
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LANGKAH 3: PREVIEW HASIL VALIDASI & PERSETUJUAN FINAL */}
      {step === 'preview' && parsedWorkbook && previewSummary && (
        <div className="space-y-6">
          {/* Ringkasan Validasi */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Jumlah Baris Terbaca</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                {previewSummary.totalRows}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Baris Valid Siap Simpan</div>
              <div className="mt-1 font-mono text-xl font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
                {previewSummary.validRows}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Baris Bermasalah (Error)</div>
              <div className="mt-1 font-mono text-xl font-bold text-red-600 dark:text-rose-400 tabular-nums">
                {previewSummary.errorRows}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Jumlah Duplikasi</div>
              <div className="mt-1 font-mono text-xl font-bold text-[#D97706] dark:text-amber-400 tabular-nums">
                {previewSummary.duplicateRows}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Total Pagu Anggaran Valid</div>
              <div className="mt-1 font-mono text-lg font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
                {formatRupiah(previewSummary.totalValidPagu)}
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Preview Hasil Validasi — {parsedWorkbook.fileName} ({selectedSheet})
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  TA {targetFiscalYear?.year} · Mode:{' '}
                  {importMode === 'REVISION_UPSERT'
                    ? 'Tambah & Catat Revisi Pagu'
                    : 'Hanya Baris Baru (Tolak Duplikasi)'}{' '}
                  · Kecocokan DB: {previewSummary.existingDbMatches} baris
                </p>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#252A4B] p-1">
                {(['ALL', 'VALID', 'ERROR', 'DUPLIKAT'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => {
                      setPreviewFilter(status);
                      setPreviewPage(1);
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      previewFilter === status
                        ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {status === 'ALL' ? 'Semua' : status}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="px-4 py-3">No</th>
                    <th className="px-3 py-3">Program</th>
                    <th className="px-3 py-3">Kegiatan</th>
                    <th className="px-3 py-3">Subkegiatan</th>
                    <th className="px-3 py-3">Kode Rekening</th>
                    <th className="px-3 py-3">Uraian Belanja</th>
                    <th className="px-3 py-3">Sumber Dana</th>
                    <th className="px-3 py-3 text-right">Pagu Anggaran</th>
                    <th className="px-4 py-3">Status Validasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                  {paginatedPreview.map((row) => (
                    <tr key={row.rowNumber} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                      <td className="px-4 py-3 align-top font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {row.rowNumber}
                      </td>
                      <td className="px-3 py-3 align-top text-xs text-slate-700 dark:text-slate-200">
                        <div className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">
                          {row.programCode || '-'}
                        </div>
                        <div className="max-w-36 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {row.programName}
                        </div>
                      </td>
                      <td className="px-3 py-3 align-top text-xs text-slate-700 dark:text-slate-200">
                        <div className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">
                          {row.activityCode || '-'}
                        </div>
                        <div className="max-w-36 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {row.activityName}
                        </div>
                      </td>
                      <td className="px-3 py-3 align-top text-xs text-slate-700 dark:text-slate-200">
                        <div className="font-mono font-semibold text-[#0F2544] dark:text-violet-300">
                          {row.subActivityCode || '-'}
                        </div>
                        <div className="max-w-44 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {row.subActivityName}
                        </div>
                      </td>
                      <td className="px-3 py-3 align-top font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300 tabular-nums whitespace-nowrap">
                        {row.accountCode || '-'}
                      </td>
                      <td className="px-3 py-3 align-top text-xs text-slate-800 dark:text-slate-100">
                        <div className="font-medium">{row.itemDescription || '-'}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{row.accountName}</div>
                      </td>
                      <td className="px-3 py-3 align-top text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {row.fundingSourceCode || '-'}
                      </td>
                      <td className="px-3 py-3 align-top text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                        {formatRupiah(row.paguAmount)}
                      </td>
                      <td className="px-4 py-3 align-top text-xs">
                        <div
                          className={`font-semibold ${
                            row.validationStatus === 'VALID'
                              ? 'text-[#0D9488] dark:text-teal-400'
                              : row.validationStatus === 'DUPLIKAT'
                                ? 'text-[#D97706] dark:text-amber-400'
                                : 'text-red-600 dark:text-rose-400'
                          }`}
                        >
                          {row.validationStatus}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {row.validationErrors.length > 0
                            ? row.validationErrors.join(' ')
                            : row.dbChangeInfo}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Pagination
              currentPage={previewPage}
              totalItems={filteredPreviewRows.length}
              pageSize={PREVIEW_PAGE_SIZE}
              onPageChange={setPreviewPage}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] px-6 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep('upload')}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Kembali
                </button>
                <button
                  type="button"
                  onClick={() => setStep('mapping')}
                  className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  Perbaiki Mapping
                </button>
                <button
                  type="button"
                  onClick={() => downloadDpaValidationReport(previewRows, parsedWorkbook.fileName)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
                >
                  <Download className="h-3.5 w-3.5 text-[#0284C7] dark:text-sky-400" />
                  <span>Download Hasil Validasi</span>
                </button>
              </div>

              <button
                type="button"
                disabled={savingBatch || previewSummary.validRows === 0}
                onClick={() => void handleCommitDpaToDatabase()}
                className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9] disabled:opacity-50"
              >
                {savingBatch
                  ? 'Menyimpan Staging & Commit Atomik...'
                  : `Simpan Data Anggaran (${previewSummary.validRows} Baris Valid)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RIWAYAT BATCH IMPORT DPA */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Riwayat Staging & Persetujuan Import DPA
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Mencatat identitas pengunggah, waktu upload, jumlah baris, total pagu, dan status
              persetujuan final.
            </p>
          </div>
          <History className="h-4 w-4 text-slate-400" />
        </div>

        {dpaImportBatches.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada riwayat batch import DPA tersimpan di Supabase.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="px-6 py-3">Waktu Upload & File</th>
                  <th className="px-4 py-3">TA / Sheet</th>
                  <th className="px-4 py-3">Pengunggah</th>
                  <th className="px-4 py-3">Baris (Valid/Total)</th>
                  <th className="px-4 py-3 text-right">Total Pagu</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {dpaImportBatches.map((b) => {
                  const fy = yearMap.get(b.fiscal_year_id);
                  return (
                    <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                      <td className="px-6 py-3.5 align-top">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">{b.file_name}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatDateTimeID(b.uploaded_at)} · {formatFileSize(b.file_size)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200">
                        <div>{fy ? `TA ${fy.year}` : '-'}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{b.sheet_name || '-'}</div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-200">
                        {b.uploaded_by_name}
                      </td>
                      <td className="px-4 py-3.5 align-top font-mono text-xs text-slate-700 dark:text-slate-200 tabular-nums">
                        {b.valid_rows} / {b.total_rows}
                        {b.duplicate_rows > 0 && ` (${b.duplicate_rows} dup)`}
                      </td>
                      <td className="px-4 py-3.5 align-top text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
                        {formatRupiah(b.total_pagu)}
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs">
                        <span
                          className={`font-semibold ${
                            b.status === 'DISETUJUI'
                              ? 'text-[#0D9488] dark:text-teal-400'
                              : b.status === 'DITOLAK'
                                ? 'text-red-600 dark:text-rose-400'
                                : 'text-[#D97706] dark:text-amber-400'
                          }`}
                        >
                          {b.status}
                        </span>
                        {b.approved_at && (
                          <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                            {formatDateTimeID(b.approved_at)}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-3.5 align-top text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleInspectBatch(b)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
                        >
                          <Eye className="h-3 w-3" />
                          <span>Detail</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Detail Batch Staging */}
      {inspectBatch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Detail Batch Import: {inspectBatch.file_name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Status: {inspectBatch.status} · Total Pagu:{' '}
                  {formatRupiah(inspectBatch.total_pagu)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectBatch(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-6">
              {loadingInspect ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Memuat baris staging dari Supabase...
                </div>
              ) : inspectRows.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Tidak ada rincian baris staging tercatat.
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-slate-600 dark:text-slate-300">
                      <th className="px-3 py-2">Baris</th>
                      <th className="px-3 py-2">Subkegiatan</th>
                      <th className="px-3 py-2">Rekening</th>
                      <th className="px-3 py-2">Uraian Rincian</th>
                      <th className="px-3 py-2 text-right">Pagu</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                    {inspectRows.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2 font-mono">{r.row_number}</td>
                        <td className="px-3 py-2 font-mono">{r.sub_activity_code}</td>
                        <td className="px-3 py-2 font-mono">{r.account_code}</td>
                        <td className="px-3 py-2">{r.item_description}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatRupiah(r.pagu_amount)}
                        </td>
                        <td className="px-3 py-2 font-semibold">{r.validation_status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {inspectBatch.status === 'STAGING' && (
              <div className="flex justify-end gap-2 border-t border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] px-6 py-4">
                <button
                  type="button"
                  disabled={savingBatch}
                  onClick={() => void handleRejectPendingBatch(inspectBatch)}
                  className="rounded-lg border border-red-200 dark:border-rose-500/30 bg-white dark:bg-[#1D213B] px-4 py-2 text-xs font-medium text-red-700 dark:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                >
                  Tolak Batch
                </button>
                <button
                  type="button"
                  disabled={savingBatch}
                  onClick={() => void handleCommitPendingBatch(inspectBatch)}
                  className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
                >
                  Setujui & Simpan Atomik
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
