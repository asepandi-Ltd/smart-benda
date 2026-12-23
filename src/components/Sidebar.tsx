import {
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Database,
  FileCode2,
  LayoutDashboard,
  LogOut,
  Moon,
  Printer,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useTheme } from '../contexts/ThemeContext.tsx';
import type {
  AnggaranSubMenuId,
  NavMenuId,
  PembukuanSubMenuId,
  Profile,
} from '../types/smartbpp.ts';

export interface MenuDefinition {
  id: NavMenuId;
  label: string;
  stepBadge?: string;
  icon: typeof LayoutDashboard;
  bppOnly?: boolean;
}

export const SIDEBAR_MENUS: MenuDefinition[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  {
    id: 'database-master',
    label: 'Database Master',
    stepBadge: '1',
    icon: Database,
  },
  {
    id: 'lra',
    label: 'Laporan Realisasi (LRA)',
    stepBadge: '2',
    icon: BarChart3,
  },
  {
    id: 'bku',
    label: 'Buku Kas Umum (BKU)',
    stepBadge: '3',
    icon: BookOpen,
  },
  {
    id: 'kuitansi',
    label: 'Cetak Kuitansi',
    stepBadge: '4',
    icon: Printer,
  },
  { id: 'pengaturan', label: 'Pengaturan', icon: Settings },
];

export const PEMBUKUAN_SUBMENUS: { id: PembukuanSubMenuId; label: string }[] = [];

interface SidebarProps {
  activeMenu: NavMenuId;
  activeAnggaranSubMenu?: AnggaranSubMenuId;
  activePembukuanSubMenu?: PembukuanSubMenuId;
  onSelectMenu: (menu: NavMenuId) => void;
  onSelectAnggaranSubMenu?: (subMenu: AnggaranSubMenuId) => void;
  onSelectPembukuanSubMenu?: (subMenu: PembukuanSubMenuId) => void;
  profile: Profile;
  onSignOut: () => void;
  onOpenSqlModal: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeMenu,
  onSelectMenu,
  onSignOut,
  onOpenSqlModal,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { isDark, setTheme } = useTheme();
  const [pengaturanExpanded, setPengaturanExpanded] = useState(false);

  const navContent = (
    <div className="flex h-full w-64 flex-col border-r border-slate-200/80 bg-white text-slate-700 transition-colors duration-200 dark:border-[#2B3052] dark:bg-[#1D213B] dark:text-slate-300">
      {/* Brand Header */}
      <div className="flex items-center justify-between px-6 pt-6 pb-5">
        <div className="min-w-0">
          <div className="flex items-baseline gap-1.5 font-display text-lg font-extrabold tracking-tight">
            <span className="text-[#EF4444]">SMART</span>
            <span className="text-slate-900 dark:text-white">BENDA</span>
          </div>
          <div className="mt-0.5 truncate text-[10px] font-semibold tracking-[0.2em] text-slate-400 uppercase dark:text-slate-400">
            DINAS KESEHATAN
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden dark:hover:bg-white/10 dark:hover:text-white"
          aria-label="Tutup menu navigasi"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Label Alur Utama */}
      <div className="px-6 pb-2 text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:text-slate-500">
        Alur Realisasi &amp; Kuitansi
      </div>

      {/* Daftar Menu Navigasi Sederhana Sesuai Alur 1-4 */}
      <nav className="flex-1 space-y-1.5 overflow-y-auto px-3.5 py-1" aria-label="Menu Utama">
        {SIDEBAR_MENUS.map((item) => {
          const Icon = item.icon;
          const isActive = activeMenu === item.id;

          if (item.id === 'pengaturan') {
            return (
              <div key={item.id} className="space-y-1 pt-3">
                <div className="px-2.5 pb-1 text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                  Sistem
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (activeMenu === 'pengaturan') {
                      setPengaturanExpanded((prev) => !prev);
                    } else {
                      onSelectMenu('pengaturan');
                      setPengaturanExpanded(true);
                    }
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-[13px] font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? 'bg-linear-to-r from-[#7C3AED] to-[#9333EA] text-white shadow-sm shadow-violet-600/25'
                      : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/6 dark:hover:text-white'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-white' : 'text-slate-400 dark:text-slate-400'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {pengaturanExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-80" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-80" />
                  )}
                </button>

                {pengaturanExpanded && (
                  <div className="ml-4 space-y-0.5 border-l border-slate-200 pl-3 dark:border-white/10">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectMenu('pengaturan');
                        onCloseMobile();
                      }}
                      className={`block w-full truncate rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                        activeMenu === 'pengaturan'
                          ? 'bg-violet-50 font-semibold text-[#7C3AED] dark:bg-violet-500/20 dark:text-violet-200'
                          : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/6 dark:hover:text-white'
                      }`}
                    >
                      Tahun Anggaran &amp; Pengguna
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenSqlModal();
                        onCloseMobile();
                      }}
                      className="flex w-full items-center gap-2 truncate rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-600 transition-colors hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/6 dark:hover:text-white"
                    >
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-80" />
                      <span className="truncate">Skrip SQL Supabase</span>
                    </button>
                  </div>
                )}
              </div>
            );
          }

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectMenu(item.id);
                onCloseMobile();
              }}
              className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-[13px] font-medium whitespace-nowrap transition-colors ${
                isActive
                  ? 'bg-linear-to-r from-[#7C3AED] to-[#9333EA] text-white shadow-sm shadow-violet-600/25'
                  : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/6 dark:hover:text-white'
              }`}
            >
              <span className="flex min-w-0 items-center gap-3">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-white' : 'text-slate-400 dark:text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.stepBadge && (
                <span
                  className={`ml-2 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-500 dark:bg-[#252A4B] dark:text-slate-400'
                  }`}
                >
                  {item.stepBadge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer Sidebar: Keluar + Switch Dark / Light Theme */}
      <div className="border-t border-slate-200/80 px-4 py-4 dark:border-[#2B3052]">
        <button
          type="button"
          onClick={onSignOut}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:text-slate-300 dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>Keluar / Ganti Akun</span>
        </button>

        <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-100/80 px-3 py-2 dark:bg-[#15182D]">
          <button
            type="button"
            onClick={() => setTheme('dark')}
            aria-label="Tema Gelap"
            className={`rounded-lg p-1.5 transition-colors ${
              isDark ? 'bg-[#2B3052] text-amber-400' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            <Moon className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={!isDark}
            aria-label={isDark ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
              isDark ? 'bg-[#333A63]' : 'bg-orange-400'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform duration-150 ${
                isDark ? 'translate-x-1' : 'translate-x-5.5'
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => setTheme('light')}
            aria-label="Tema Terang"
            className={`rounded-lg p-1.5 transition-colors ${
              !isDark ? 'bg-white text-amber-500 shadow-xs' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sun className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="no-print hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {navContent}
      </aside>

      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full">{navContent}</div>
        </div>
      )}
    </>
  );
}
