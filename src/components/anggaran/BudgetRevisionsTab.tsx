import { useMemo, useState } from 'react';
import { Eye, History, Search, X } from 'lucide-react';
import { formatDateTimeID, formatRupiah } from '../../lib/format.ts';
import type {
  BudgetAccount,
  BudgetRevision,
  BudgetRevisionType,
  FiscalYear,
  SubActivityItem,
} from '../../types/smartbpp.ts';
import { Pagination } from '../Pagination.tsx';

interface BudgetRevisionsTabProps {
  fiscalYears: FiscalYear[];
  subActivities: SubActivityItem[];
  budgetAccounts: BudgetAccount[];
  budgetRevisions: BudgetRevision[];
}

const PAGE_SIZE = 10;

const REVISION_LABELS: Record<BudgetRevisionType, string> = {
  IMPORT_AWAL: 'Import DPA Awal',
  PERUBAHAN_DPA: 'Perubahan DPA',
  PERGESERAN_PAGU: 'Pergeseran Pagu',
  PENAMBAHAN: 'Penambahan Rincian',
  KOREKSI_MANUAL: 'Koreksi Manual',
};

export function BudgetRevisionsTab({
  fiscalYears,
  subActivities,
  budgetAccounts,
  budgetRevisions,
}: BudgetRevisionsTabProps) {
  const [search, setSearch] = useState('');
  const [filterYearId, setFilterYearId] = useState('all');
  const [filterType, setFilterType] = useState<'all' | BudgetRevisionType>('all');
  const [page, setPage] = useState(1);
  const [selectedRevision, setSelectedRevision] = useState<BudgetRevision | null>(null);

  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);
  const accMap = useMemo(() => new Map(budgetAccounts.map((a) => [a.id, a])), [budgetAccounts]);
  const yearMap = useMemo(() => new Map(fiscalYears.map((y) => [y.id, y])), [fiscalYears]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return budgetRevisions.filter((rev) => {
      if (filterYearId !== 'all' && rev.fiscal_year_id !== filterYearId) return false;
      if (filterType !== 'all' && rev.change_type !== filterType) return false;
      if (!q) return true;

      const sub = rev.sub_activity_id ? subMap.get(rev.sub_activity_id) : undefined;
      const acc = rev.account_id ? accMap.get(rev.account_id) : undefined;

      return (
        rev.reason.toLowerCase().includes(q) ||
        rev.changed_by_name.toLowerCase().includes(q) ||
        (sub?.code.toLowerCase().includes(q) ?? false) ||
        (sub?.name.toLowerCase().includes(q) ?? false) ||
        (acc?.code.toLowerCase().includes(q) ?? false)
      );
    });
  }, [budgetRevisions, filterYearId, filterType, search, subMap, accMap]);

  const paginated = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page],
  );

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari alasan revisi, subkegiatan, rekening..."
              className="w-72 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-2 pr-3 pl-9 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white"
            />
          </div>

          <select
            aria-label="Filter Tahun Anggaran"
            value={filterYearId}
            onChange={(e) => {
              setFilterYearId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden focus:border-[#0284C7]"
          >
            <option value="all">Semua Tahun Anggaran</option>
            {fiscalYears.map((fy) => (
              <option key={fy.id} value={fy.id}>
                TA {fy.year}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Jenis Perubahan"
            value={filterType}
            onChange={(e) => {
              setFilterType(e.target.value as 'all' | BudgetRevisionType);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden focus:border-[#0284C7]"
          >
            <option value="all">Semua Jenis Perubahan</option>
            {Object.entries(REVISION_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <History className="h-3.5 w-3.5 text-[#0F2544] dark:text-violet-300" />
          <span>Riwayat versi anggaran bersifat append-only (tidak menimpa riwayat lama)</span>
        </div>
      </div>

      {/* Tabel Riwayat Perubahan */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        <div className="border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Riwayat Perubahan & Pergeseran Anggaran DPA
          </h3>
        </div>

        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada riwayat perubahan atau import DPA tercatat.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="px-6 py-3">Waktu & Versi</th>
                  <th className="px-4 py-3">Jenis Perubahan</th>
                  <th className="px-4 py-3">Subkegiatan & Rekening</th>
                  <th className="px-4 py-3 text-right">Pagu Sebelum</th>
                  <th className="px-4 py-3 text-right">Pagu Sesudah</th>
                  <th className="px-4 py-3 text-right">Selisih</th>
                  <th className="px-4 py-3">Keterangan & Pengguna</th>
                  <th className="px-6 py-3 text-right">Snapshot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {paginated.map((rev) => {
                  const sub = rev.sub_activity_id ? subMap.get(rev.sub_activity_id) : undefined;
                  const acc = rev.account_id ? accMap.get(rev.account_id) : undefined;
                  const fy = yearMap.get(rev.fiscal_year_id);

                  return (
                    <tr key={rev.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                      <td className="px-6 py-3.5 align-top whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-[#0F2544] dark:text-violet-300 tabular-nums">
                          Versi v{rev.revision_number}
                          {fy ? ` · TA ${fy.year}` : ''}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatDateTimeID(rev.created_at)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap">
                        {REVISION_LABELS[rev.change_type] ?? rev.change_type}
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {sub ? `${sub.code} · ${sub.name}` : '-'}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {acc ? `${acc.code} · ${acc.name}` : '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-right font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {formatRupiah(rev.previous_pagu)}
                      </td>
                      <td className="px-4 py-3.5 align-top text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                        {formatRupiah(rev.new_pagu)}
                      </td>
                      <td
                        className={`px-4 py-3.5 align-top text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                          rev.delta_pagu > 0
                            ? 'text-[#0D9488] dark:text-teal-400'
                            : rev.delta_pagu < 0
                              ? 'text-[#D97706] dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {rev.delta_pagu > 0 ? `+${formatRupiah(rev.delta_pagu)}` : formatRupiah(rev.delta_pagu)}
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs">
                        <div className="text-slate-800 dark:text-slate-100">{rev.reason || '-'}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          Oleh: {rev.changed_by_name || '-'}
                        </div>
                      </td>
                      <td className="px-6 py-3.5 align-top text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedRevision(rev)}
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

        <Pagination
          currentPage={page}
          totalItems={filtered.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </div>

      {/* Modal Detail Snapshot */}
      {selectedRevision && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Snapshot Revisi Versi v{selectedRevision.revision_number}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedRevision(null)}
                className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-4 text-xs">
              <div className="text-slate-700 dark:text-slate-200">
                <strong>Alasan:</strong> {selectedRevision.reason || '-'}
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <div className="mb-1.5 font-semibold text-slate-700 dark:text-slate-200">Data Sebelum</div>
                  <pre className="overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
                    {JSON.stringify(selectedRevision.before_snapshot ?? {}, null, 2)}
                  </pre>
                </div>
                <div>
                  <div className="mb-1.5 font-semibold text-slate-700 dark:text-slate-200">Data Sesudah</div>
                  <pre className="overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
                    {JSON.stringify(selectedRevision.after_snapshot ?? {}, null, 2)}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
