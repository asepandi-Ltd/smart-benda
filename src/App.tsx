/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, LogOut } from 'lucide-react';
import { LoginScreen } from './components/LoginScreen.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { SqlSetupModal } from './components/SqlSetupModal.tsx';
import { TopBar } from './components/TopBar.tsx';
import { BkuView } from './components/workflow/BkuView.tsx';
import { KuitansiView } from './components/workflow/KuitansiView.tsx';
import { LraView } from './components/workflow/LraView.tsx';
import { MasterKegiatanView } from './components/workflow/MasterKegiatanView.tsx';
import { WorkflowDashboardView } from './components/workflow/WorkflowDashboardView.tsx';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import { ThemeProvider } from './contexts/ThemeContext.tsx';
import { supabase } from './lib/supabase.ts';
import { fetchWorkspaceSnapshot, type WorkspaceSnapshot } from './services/masterService.ts';
import { getPreviewSnapshot } from './services/previewStore.ts';
import {
  clearLocalWorkflowData,
  exportWorkflowToExcel,
  fetchWorkflowSnapshot,
  resetDemoWorkflowData,
} from './services/workflowService.ts';
import type { NavMenuId } from './types/smartbpp.ts';
import type { WorkflowSnapshot } from './types/workflow.ts';

const EMPTY_SNAPSHOT: WorkspaceSnapshot = {
  fiscalYears: [],
  fundingSources: [],
  programs: [],
  activities: [],
  subActivities: [],
  profiles: [],
  auditLogs: [],
  userAssignments: [],
  budgetAccounts: [],
  budgetDetails: [],
  fundReceipts: [],
  transactions: [],
  documents: [],
  taxRecords: [],
  dpaImportBatches: [],
  budgetRevisions: [],
  pptkAllocations: [],
  expenseCategories: [],
  taxRates: [],
  documentTypes: [],
  spjChecklists: [],
  expenseProposals: [],
  expenseProposalItems: [],
  expenseProposalLogs: [],
  transactionPayments: [],
  bankAccounts: [],
  cashAccounts: [],
  bookkeepingPeriods: [],
  cashExaminations: [],
  cashTransfers: [],
  advanceRecords: [],
  advanceAccountabilities: [],
  bookkeepingPostingBatches: [],
  bookkeepingEntries: [],
};

const EMPTY_WORKFLOW: WorkflowSnapshot = {
  masterKegiatan: [],
  lraItems: [],
  bkuItems: [],
};

function SmartBppWorkspace() {
  const { configured, previewMode, user, profile, loading, schemaMissing, signOut } = useAuth();

  const [activeMenu, setActiveMenu] = useState<NavMenuId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sqlModalOpen, setSqlModalOpen] = useState(false);

  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot>(EMPTY_SNAPSHOT);
  const [workflow, setWorkflow] = useState<WorkflowSnapshot>(EMPTY_WORKFLOW);
  const [usingLocalWorkflow, setUsingLocalWorkflow] = useState<boolean>(true);
  const [fetchingData, setFetchingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // State konektor antar-langkah alur (Master -> LRA -> BKU -> Kuitansi)
  const [selectedMasterForLra, setSelectedMasterForLra] = useState<string | null>(null);
  const [selectedMasterForBku, setSelectedMasterForBku] = useState<string | null>(null);
  const [selectedLraForBku, setSelectedLraForBku] = useState<string | null>(null);
  const [selectedBkuForKuitansi, setSelectedBkuForKuitansi] = useState<string | null>(null);

  const loadAllData = useCallback(async () => {
    if (!profile || !profile.is_active) return;

    setFetchingData(true);
    setDataError(null);
    try {
      const wfResult = await fetchWorkflowSnapshot(previewMode);
      setWorkflow(wfResult.snapshot);
      setUsingLocalWorkflow(wfResult.usingLocalFallback);

      if (previewMode) {
        const preview = getPreviewSnapshot(profile);
        setSnapshot({
          ...EMPTY_SNAPSHOT,
          ...preview,
        });
      } else if (configured && user) {
        const next = await fetchWorkspaceSnapshot(profile);
        setSnapshot(next);
      }
    } catch (err) {
      setDataError(
        err instanceof Error ? err.message : 'Gagal memuat data aplikasi.',
      );
    } finally {
      setFetchingData(false);
    }
  }, [configured, previewMode, user, profile]);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  // Langganan Supabase Realtime untuk tabel alur baru & pengaturan
  useEffect(() => {
    const client = supabase;
    if (previewMode || !client || !user || !profile || !profile.is_active) return;

    const tables = [
      'master_kegiatan_dpa',
      'lra_rekening',
      'bku_transaksi',
      'fiscal_years',
      'funding_sources',
      'profiles',
    ];

    let reloadTimer: number | null = null;
    const scheduleReload = () => {
      if (reloadTimer !== null) {
        window.clearTimeout(reloadTimer);
      }
      reloadTimer = window.setTimeout(() => {
        reloadTimer = null;
        void loadAllData();
      }, 350);
    };

    let channel = client.channel('smart-benda-workflow-realtime');
    for (const table of tables) {
      channel = channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        scheduleReload,
      );
    }
    channel.subscribe();

    return () => {
      if (reloadTimer !== null) {
        window.clearTimeout(reloadTimer);
      }
      void client.removeChannel(channel);
    };
  }, [previewMode, user, profile, loadAllData]);

  const activeFiscalYear = useMemo(
    () => snapshot.fiscalYears.find((fy) => fy.is_active) ?? null,
    [snapshot.fiscalYears],
  );
  const fiscalYearNumber = activeFiscalYear?.year ?? 2026;

  // Filter data alur kerja berdasarkan Tahun Anggaran aktif agar lintas-tahun tetap terisolasi rapi
  const filteredWorkflow = useMemo<WorkflowSnapshot>(
    () => ({
      masterKegiatan: workflow.masterKegiatan.filter((m) => m.fiscal_year === fiscalYearNumber),
      lraItems: workflow.lraItems.filter((l) => l.fiscal_year === fiscalYearNumber),
      bkuItems: workflow.bkuItems.filter((b) => b.fiscal_year === fiscalYearNumber),
    }),
    [workflow, fiscalYearNumber],
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F5FA] dark:bg-[#131629]">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#7C3AED] border-t-transparent" />
          <p className="mt-3 text-xs font-medium text-slate-600 dark:text-slate-300">
            Memuat sesi SMART BENDA...
          </p>
        </div>
      </div>
    );
  }

  if (!profile || (!previewMode && (!configured || !user || schemaMissing))) {
    return <LoginScreen />;
  }

  if (!profile.is_active) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F5FA] px-6 dark:bg-[#131629]">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-amber-50 text-[#D97706] dark:bg-amber-500/15">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h1 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-white">
            Akun Belum Aktif
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Akun{' '}
            <span className="font-medium text-slate-900 dark:text-white">{profile.email}</span>{' '}
            saat ini dinonaktifkan oleh BPP. Silakan hubungi BPP bidang Anda untuk mengaktifkan
            akses.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white hover:bg-[#6D28D9]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </div>
    );
  }

  const handleProceedToLra = (masterId?: string) => {
    setSelectedMasterForLra(masterId ?? null);
    setActiveMenu('lra');
  };

  const handleProceedToBku = (masterId?: string, lraId?: string) => {
    setSelectedMasterForBku(masterId ?? null);
    setSelectedLraForBku(lraId ?? null);
    setActiveMenu('bku');
  };

  const handleOpenKuitansi = (bkuId: string) => {
    setSelectedBkuForKuitansi(bkuId);
    setActiveMenu('kuitansi');
  };

  const handleClearLocal = () => {
    const ok = window.confirm(
      'Kosongkan seluruh data Master, LRA, dan BKU pada penyimpanan lokal browser ini?',
    );
    if (!ok) return;
    setWorkflow(clearLocalWorkflowData());
  };

  const handleResetDemo = () => {
    const ok = window.confirm('Muat ulang contoh data simulasi (Master, LRA, BKU)?');
    if (!ok) return;
    setWorkflow(resetDemoWorkflowData());
  };

  return (
    <div className="min-h-screen bg-[#F3F5FA] text-slate-900 transition-colors duration-200 dark:bg-[#131629] dark:text-slate-100">
      <Sidebar
        activeMenu={activeMenu}
        onSelectMenu={setActiveMenu}
        profile={profile}
        onSignOut={() => void signOut()}
        onOpenSqlModal={() => setSqlModalOpen(true)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div id="app-main-wrapper" className="lg:pl-64">
        <TopBar
          activeMenu={activeMenu}
          activeFiscalYear={activeFiscalYear}
          profile={profile}
          previewMode={previewMode}
          refreshing={fetchingData}
          onRefresh={() => void loadAllData()}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main
          id="app-main-container"
          className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-7"
        >
          {usingLocalWorkflow && (
            <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/60 bg-amber-50/80 px-4 py-2.5 text-xs text-slate-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
              <span>
                {previewMode ? (
                  <>
                    <strong>Mode Cepat Aktif</strong> ({profile.role} · {profile.bidang}) — Data
                    Database Master, LRA, dan BKU tersimpan otomatis di penyimpanan lokal browser.
                  </>
                ) : (
                  <>
                    Tabel migrasi <strong>010 · Alur Master-LRA-BKU</strong> belum dijalankan di
                    Supabase — data saat ini tersimpan aman di penyimpanan lokal browser.
                  </>
                )}
              </span>
              <button
                type="button"
                onClick={() => setSqlModalOpen(true)}
                className="font-semibold text-[#7C3AED] underline hover:opacity-80 dark:text-amber-200"
              >
                Lihat Skrip SQL 010
              </button>
            </div>
          )}

          {dataError && (
            <div
              className="no-print mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
              role="alert"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <span>Gagal memuat data: {dataError}</span>
            </div>
          )}

          {activeMenu === 'dashboard' && (
            <WorkflowDashboardView
              profile={profile}
              fiscalYear={fiscalYearNumber}
              useLocal={usingLocalWorkflow}
              masterKegiatan={filteredWorkflow.masterKegiatan}
              lraItems={filteredWorkflow.lraItems}
              bkuItems={filteredWorkflow.bkuItems}
              onNavigate={setActiveMenu}
              onOpenKuitansi={handleOpenKuitansi}
              onExportExcel={() => exportWorkflowToExcel(filteredWorkflow, fiscalYearNumber)}
              onClearLocalData={handleClearLocal}
              onResetDemoData={handleResetDemo}
            />
          )}

          {activeMenu === 'database-master' && (
            <MasterKegiatanView
              profile={profile}
              fiscalYear={fiscalYearNumber}
              useLocal={usingLocalWorkflow}
              masterKegiatan={filteredWorkflow.masterKegiatan}
              lraItems={filteredWorkflow.lraItems}
              bkuItems={filteredWorkflow.bkuItems}
              onDataChanged={loadAllData}
              onProceedToLra={handleProceedToLra}
            />
          )}

          {activeMenu === 'lra' && (
            <LraView
              profile={profile}
              fiscalYear={fiscalYearNumber}
              useLocal={usingLocalWorkflow}
              selectedMasterIdFromNav={selectedMasterForLra}
              masterKegiatan={filteredWorkflow.masterKegiatan}
              lraItems={filteredWorkflow.lraItems}
              bkuItems={filteredWorkflow.bkuItems}
              onDataChanged={loadAllData}
              onNavigateToMaster={() => setActiveMenu('database-master')}
              onProceedToBku={handleProceedToBku}
            />
          )}

          {activeMenu === 'bku' && (
            <BkuView
              profile={profile}
              fiscalYear={fiscalYearNumber}
              useLocal={usingLocalWorkflow}
              preselectedMasterId={selectedMasterForBku}
              preselectedLraId={selectedLraForBku}
              masterKegiatan={filteredWorkflow.masterKegiatan}
              lraItems={filteredWorkflow.lraItems}
              bkuItems={filteredWorkflow.bkuItems}
              onDataChanged={loadAllData}
              onNavigateToLra={() => setActiveMenu('lra')}
              onOpenKuitansi={handleOpenKuitansi}
            />
          )}

          {activeMenu === 'kuitansi' && (
            <KuitansiView
              selectedBkuId={selectedBkuForKuitansi}
              masterKegiatan={filteredWorkflow.masterKegiatan}
              lraItems={filteredWorkflow.lraItems}
              bkuItems={filteredWorkflow.bkuItems}
              onSelectBkuId={setSelectedBkuForKuitansi}
              onBackToBku={() => setActiveMenu('bku')}
            />
          )}

          {activeMenu === 'pengaturan' && (
            <SettingsView
              profile={profile}
              previewMode={previewMode}
              fiscalYears={snapshot.fiscalYears}
              fundingSources={snapshot.fundingSources}
              subActivities={snapshot.subActivities}
              profiles={snapshot.profiles}
              userAssignments={snapshot.userAssignments}
              auditLogs={snapshot.auditLogs}
              onDataChanged={loadAllData}
              onOpenSqlModal={() => setSqlModalOpen(true)}
            />
          )}
        </main>
      </div>

      <SqlSetupModal open={sqlModalOpen} onClose={() => setSqlModalOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SmartBppWorkspace />
      </AuthProvider>
    </ThemeProvider>
  );
}
