import { Menu, RefreshCw } from 'lucide-react';
import type {
  AnggaranSubMenuId,
  FiscalYear,
  NavMenuId,
  PembukuanSubMenuId,
  Profile,
} from '../types/smartbpp.ts';
import { PEMBUKUAN_SUBMENUS, SIDEBAR_MENUS } from './Sidebar.tsx';

const ANGGARAN_SUBMENU_LABELS: Record<AnggaranSubMenuId, string> = {
  'dashboard-anggaran': 'Dashboard Anggaran',
  'import-dpa': 'Import DPA',
  'program-kegiatan': 'Data Program & Kegiatan',
  subkegiatan: 'Data Subkegiatan',
  'rekening-belanja': 'Rekening Belanja',
  'rincian-anggaran': 'Rincian Anggaran',
  'distribusi-pptk': 'Distribusi Anggaran PPTK',
  'riwayat-perubahan': 'Riwayat Perubahan Anggaran',
};

const PEMBUKUAN_SUBMENU_LABELS: Record<PembukuanSubMenuId, string> = Object.fromEntries(
  PEMBUKUAN_SUBMENUS.map((s) => [s.id, s.label]),
) as Record<PembukuanSubMenuId, string>;

interface TopBarProps {
  activeMenu: NavMenuId;
  activeAnggaranSubMenu?: AnggaranSubMenuId;
  activePembukuanSubMenu?: PembukuanSubMenuId;
  activeFiscalYear: FiscalYear | null;
  profile: Profile;
  previewMode: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenMobileMenu: () => void;
}

function getInitials(name: string): string {
  const parts = name
    .replaceAll(/,.*$/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'SB';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function TopBar({
  activeMenu,
  activeAnggaranSubMenu,
  activePembukuanSubMenu,
  activeFiscalYear,
  profile,
  refreshing,
  onRefresh,
  onOpenMobileMenu,
}: TopBarProps) {
  const currentMenu = SIDEBAR_MENUS.find((m) => m.id === activeMenu);

  return (
    <header className="no-print sticky top-0 z-20 border-b border-slate-200/80 bg-[#F3F5FA]/90 backdrop-blur-md transition-colors duration-200 dark:border-[#2B3052] dark:bg-[#131629]/90">
      <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Zona Kiri: Drawer Mobile + Judul Halaman & Breadcrumb */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50 lg:hidden dark:border-[#2B3052] dark:bg-[#1D213B] dark:text-slate-200 dark:hover:bg-[#242847]"
            aria-label="Buka menu navigasi"
          >
            <Menu className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
              {currentMenu?.label ?? 'Dashboard'}
            </h1>
            {activeMenu === 'anggaran' && activeAnggaranSubMenu && (
              <>
                <span className="hidden text-slate-300 dark:text-slate-600 md:inline" aria-hidden="true">
                  /
                </span>
                <span className="hidden text-xs font-medium text-[#7C3AED] dark:text-violet-300 md:inline truncate">
                  {ANGGARAN_SUBMENU_LABELS[activeAnggaranSubMenu]}
                </span>
              </>
            )}
            {activeMenu === 'pembukuan' && activePembukuanSubMenu && (
              <>
                <span className="hidden text-slate-300 dark:text-slate-600 md:inline" aria-hidden="true">
                  /
                </span>
                <span className="hidden text-xs font-medium text-[#7C3AED] dark:text-violet-300 md:inline truncate">
                  {PEMBUKUAN_SUBMENU_LABELS[activePembukuanSubMenu]}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Zona Kanan: Tahun Anggaran, Aksi Cepat & Profil Aktif */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="hidden xl:flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs text-slate-600 dark:border-[#2B3052] dark:bg-[#1D213B] dark:text-slate-300 whitespace-nowrap shrink-0">
            <span className="font-semibold text-slate-800 dark:text-white tabular-nums">
              {activeFiscalYear ? `TA ${activeFiscalYear.year}` : 'TA belum aktif'}
            </span>
            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="font-medium text-[#7C3AED] dark:text-violet-300">
              {profile.role}
            </span>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl bg-linear-to-r from-[#7C3AED] to-[#9333EA] px-3.5 py-2 text-xs font-semibold text-white shadow-xs shadow-violet-600/20 transition-opacity hover:opacity-95 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Sinkronkan</span>
          </button>

          {/* Profil Pengguna di Kanan Header */}
          <div className="hidden md:flex items-center gap-2.5 rounded-xl border border-slate-200/90 bg-white py-1.5 pr-3 pl-2 dark:border-[#2B3052] dark:bg-[#1D213B]">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-[#7C3AED] to-[#0EA5E9] font-display text-[11px] font-bold text-white">
              {getInitials(profile.full_name)}
            </div>
            <div className="max-w-[140px] leading-tight">
              <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                {profile.full_name}
              </div>
              <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                {profile.bidang}
              </div>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
