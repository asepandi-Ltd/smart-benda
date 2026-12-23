import { useMemo, useState } from 'react';
import { History, Search } from 'lucide-react';
import { formatDateTimeID, formatRupiah } from '../lib/format.ts';
import type {
  AuditLog,
  ExpenseProposal,
  ExpenseProposalLog,
  TransactionPayment,
} from '../types/smartbpp.ts';
import { Pagination } from './Pagination.tsx';

interface RiwayatTransaksiViewProps {
  auditLogs: AuditLog[];
  proposalLogs: ExpenseProposalLog[];
  proposals: ExpenseProposal[];
  transactionPayments: TransactionPayment[];
}

const PAGE_SIZE = 12;

interface TimelineRow {
  id: string;
  timestamp: string;
  module: string;
  actor: string;
  role: string;
  action: string;
  summary: string;
  detail: string | null;
}

export function RiwayatTransaksiView({
  auditLogs,
  proposalLogs,
  proposals,
  transactionPayments,
}: RiwayatTransaksiViewProps) {
  const [search, setSearch] = useState('');
  const [filterModule, setFilterModule] = useState('all');
  const [page, setPage] = useState(1);

  const proposalMap = useMemo(() => new Map(proposals.map((p) => [p.id, p])), [proposals]);

  const timeline = useMemo<TimelineRow[]>(() => {
    const rows: TimelineRow[] = [];

    for (const log of auditLogs) {
      rows.push({
        id: `audit-${log.id}`,
        timestamp: log.created_at,
        module: log.module || log.entity_type,
        actor: log.actor_email || '-',
        role: log.actor_role || '-',
        action: log.action,
        summary: log.summary,
        detail: log.after_data ? JSON.stringify(log.after_data) : null,
      });
    }

    for (const pl of proposalLogs) {
      const prop = proposalMap.get(pl.proposal_id);
      rows.push({
        id: `plog-${pl.id}`,
        timestamp: pl.created_at,
        module: 'Verifikasi Pengajuan',
        actor: pl.actor_name || '-',
        role: pl.actor_role || '-',
        action: `${pl.from_status || '-'} -> ${pl.to_status}`,
        summary: `${prop ? prop.proposal_number : 'Pengajuan'}: ${pl.note || 'Pembaruan status pengajuan'}`,
        detail: pl.checklist_snapshot ? JSON.stringify(pl.checklist_snapshot) : null,
      });
    }

    for (const pay of transactionPayments) {
      rows.push({
        id: `pay-${pay.id}`,
        timestamp: pay.created_at,
        module: 'Pembayaran',
        actor: pay.recipient_name || '-',
        role: pay.mechanism,
        action: pay.payment_type,
        summary: `${pay.payment_number} · ${pay.payment_method} · Netto ${formatRupiah(pay.net_amount)}`,
        detail: pay.reference_number ? `Ref: ${pay.reference_number}` : null,
      });
    }

    return rows.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [auditLogs, proposalLogs, proposalMap, transactionPayments]);

  const availableModules = useMemo(
    () => Array.from(new Set(timeline.map((r) => r.module))).sort(),
    [timeline],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return timeline.filter((row) => {
      if (filterModule !== 'all' && row.module !== filterModule) return false;
      if (!q) return true;
      return (
        row.summary.toLowerCase().includes(q) ||
        row.actor.toLowerCase().includes(q) ||
        row.action.toLowerCase().includes(q) ||
        row.module.toLowerCase().includes(q)
      );
    });
  }, [timeline, filterModule, search]);

  const paginated = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page],
  );

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 dark:border-[#2B3052] pb-5">
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          Riwayat Transaksi & Jejak Audit
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Catatan kronologis seluruh pengajuan, pemeriksaan BPP, transaksi belanja, pencatatan
          pembayaran, unggah/revisi dokumen SPJ, dan perubahan master operasional.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari aktivitas, aktor, nomor transaksi..."
            className="w-72 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] py-2 pr-3 pl-9 text-xs text-slate-900 dark:text-white outline-hidden focus:border-[#0284C7] focus:bg-white"
          />
        </div>

        <select
          value={filterModule}
          onChange={(e) => {
            setFilterModule(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-hidden"
        >
          <option value="all">Semua Modul</option>
          {availableModules.map((mod) => (
            <option key={mod} value={mod}>
              {mod}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            <History className="h-8 w-8 text-slate-300" />
            <p className="mt-2">Belum ada riwayat aktivitas sesuai filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-600 dark:text-slate-300">
                  <th className="px-6 py-3">Waktu</th>
                  <th className="px-4 py-3">Modul & Aksi</th>
                  <th className="px-4 py-3">Pelaku</th>
                  <th className="px-6 py-3">Ringkasan Perubahan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {paginated.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242847]/70">
                    <td className="px-6 py-3 align-top font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatDateTimeID(row.timestamp)}
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      <div className="font-semibold text-[#0F2544] dark:text-violet-300">{row.module}</div>
                      <div className="font-mono text-[11px] text-[#0284C7] dark:text-sky-400">{row.action}</div>
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      <div className="font-medium text-slate-800 dark:text-slate-100">{row.actor}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{row.role}</div>
                    </td>
                    <td className="px-6 py-3 align-top text-slate-800 dark:text-slate-100">
                      <div>{row.summary}</div>
                      {row.detail && (
                        <div className="mt-1 max-w-xl truncate font-mono text-[10px] text-slate-400">
                          {row.detail}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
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
    </div>
  );
}
