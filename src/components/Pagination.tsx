import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}

export function Pagination({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const start = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-[#2B3052] bg-slate-50/50 dark:bg-[#171A30]/70 px-6 py-3 text-xs text-slate-600 dark:text-slate-300">
      <div className="tabular-nums">
        Menampilkan <span className="font-semibold text-slate-900 dark:text-white">{start}</span>–
        <span className="font-semibold text-slate-900 dark:text-white">{end}</span> dari{' '}
        <span className="font-semibold text-slate-900 dark:text-white">{totalItems}</span> data
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-200 transition-colors hover:bg-slate-100 dark:hover:bg-[#2A2F54] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          <span>Sebelumnya</span>
        </button>
        <span className="px-2 font-mono text-xs text-slate-700 dark:text-slate-200 tabular-nums">
          {safePage} / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= totalPages}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-200 transition-colors hover:bg-slate-100 dark:hover:bg-[#2A2F54] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <span>Berikutnya</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
