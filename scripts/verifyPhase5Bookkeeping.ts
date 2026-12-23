import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  computeAdvanceRemaining,
  computeBookkeepingBalances,
  computeClosingDiagnostics,
  computeLedgerWithFilters,
  isPeriodLockedForDate,
  simCashShift,
  simClosePeriod,
  simDepositTax,
  simGiveAdvance,
  simPostFundReceipt,
  simPostTaxCollection,
  simPostTransaction,
  simReopenPeriod,
  simReverseBatch,
  simVerifyAdvanceSettlement,
  type SimulationBookkeepingState,
} from '../src/lib/bookkeepingEngine.ts';
import type { Profile, SubActivityItem } from '../src/types/smartbpp.ts';

const bppProfile: Profile = {
  id: 'bpp-test-1',
  email: 'bpp.dinkes@pemda.go.id',
  full_name: 'Rina Kusuma, S.E.',
  nip: '198604122010012014',
  role: 'BPP',
  bidang: 'Bidang Pelayanan Kesehatan',
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const pptkProfile: Profile = {
  id: 'pptk-test-1',
  email: 'pptk.yankes@pemda.go.id',
  full_name: 'dr. Hendra Wijaya',
  nip: '198209182009021005',
  role: 'PPTK',
  bidang: 'Bidang Pelayanan Kesehatan',
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const fyId = 'fy-2026';
const fsApbdId = 'fs-apbd';
const subId = 'sub-1';
const accAtkId = 'acc-atk';
const accJasaId = 'acc-jasa';
const accPerjadinId = 'acc-perjadin';
const accModalId = 'acc-modal';

const subActivities: SubActivityItem[] = [
  {
    id: subId,
    activity_id: 'act-1',
    funding_source_id: fsApbdId,
    pptk_id: pptkProfile.id,
    code: '1.02.02.2.01.0001',
    name: 'Pelayanan Kesehatan Rujukan & Operasional Puskesmas',
    pagu_anggaran: 500_000_000,
    is_active: true,
    created_by: bppProfile.id,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

const state: SimulationBookkeepingState = {
  bankAccounts: [
    {
      id: 'bank-1',
      fiscal_year_id: fyId,
      funding_source_id: fsApbdId,
      bidang: bppProfile.bidang,
      account_code: 'BNK-01',
      bank_name: 'Bank BPD Daerah',
      account_number: '001-2026-000881',
      account_holder: 'BPP Bidang Pelayanan Kesehatan',
      opening_balance: 0,
      is_default: true,
      is_active: true,
      notes: 'Rekening Giro Utama BPP',
      created_by: bppProfile.id,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  ],
  cashAccounts: [
    {
      id: 'cash-1',
      fiscal_year_id: fyId,
      bidang: bppProfile.bidang,
      code: 'KAS-01',
      name: 'Kas Tunai Brankas BPP',
      custodian_id: bppProfile.id,
      opening_balance: 0,
      is_default: true,
      is_active: true,
      notes: 'Kas Tunai Utama',
      created_by: bppProfile.id,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  ],
  periods: [],
  batches: [],
  entries: [],
  cashTransfers: [],
  advanceRecords: [],
  advanceAccountabilities: [],
  fundReceipts: [
    {
      id: 'fr-up',
      fiscal_year_id: fyId,
      funding_source_id: fsApbdId,
      mechanism: 'UP',
      receipt_date: '2026-03-02',
      sp2d_number: '0011/SP2D-UP/III/2026',
      bank_account: '001-2026-000881',
      bank_account_id: 'bank-1',
      amount: 100_000_000,
      description: 'Pelimpahan UP Awal Tahun',
      status: 'TERCATAT',
      bookkeeping_status: 'BELUM_DIBUKUKAN',
      created_by: bppProfile.id,
      created_at: '2026-03-02T08:00:00Z',
      updated_at: '2026-03-02T08:00:00Z',
    },
    {
      id: 'fr-gu',
      fiscal_year_id: fyId,
      funding_source_id: fsApbdId,
      mechanism: 'GU',
      receipt_date: '2026-03-10',
      sp2d_number: '0024/SP2D-GU/III/2026',
      bank_account: '001-2026-000881',
      bank_account_id: 'bank-1',
      amount: 40_000_000,
      description: 'Pengisian Kembali Ganti Uang (GU-1)',
      status: 'TERCATAT',
      bookkeeping_status: 'BELUM_DIBUKUKAN',
      created_by: bppProfile.id,
      created_at: '2026-03-10T08:00:00Z',
      updated_at: '2026-03-10T08:00:00Z',
    },
    {
      id: 'fr-tu',
      fiscal_year_id: fyId,
      funding_source_id: fsApbdId,
      mechanism: 'TU',
      receipt_date: '2026-03-12',
      sp2d_number: '0031/SP2D-TU/III/2026',
      bank_account: '001-2026-000881',
      bank_account_id: 'bank-1',
      amount: 30_000_000,
      description: 'Tambahan Uang Kegiatan Akreditasi FKTP',
      status: 'TERCATAT',
      bookkeeping_status: 'BELUM_DIBUKUKAN',
      created_by: bppProfile.id,
      created_at: '2026-03-12T08:00:00Z',
      updated_at: '2026-03-12T08:00:00Z',
    },
  ],
  transactions: [
    {
      id: 'tx-up-cash',
      tx_number: 'TRX-2026-0301',
      fiscal_year_id: fyId,
      sub_activity_id: subId,
      budget_detail_id: null,
      account_id: accAtkId,
      funding_source_id: fsApbdId,
      pptk_id: pptkProfile.id,
      tx_date: '2026-03-06',
      expense_type: 'ATK dan Bahan Habis Pakai',
      mechanism: 'UP/GU',
      description: 'Pembelian ATK & Kertas Operasional',
      recipient_name: 'Toko Sinar Medika',
      gross_amount: 5_000_000,
      tax_amount: 0,
      net_amount: 5_000_000,
      payment_method: 'Kas Tunai',
      status: 'DIBAYAR',
      payment_status: 'DIBAYAR',
      paid_at: '2026-03-06T10:00:00Z',
      verifier_note: '',
      verified_by: bppProfile.id,
      verified_at: '2026-03-06T09:00:00Z',
      created_by: pptkProfile.id,
      created_at: '2026-03-06T08:00:00Z',
      updated_at: '2026-03-06T10:00:00Z',
    },
    {
      id: 'tx-up-bank-tax',
      tx_number: 'TRX-2026-0302',
      fiscal_year_id: fyId,
      sub_activity_id: subId,
      budget_detail_id: null,
      account_id: accJasaId,
      funding_source_id: fsApbdId,
      pptk_id: pptkProfile.id,
      tx_date: '2026-03-14',
      expense_type: 'Makan/Minum Rapat',
      mechanism: 'UP/GU',
      description: 'Jasa Katering Rapat Koordinasi Dinas Kesehatan',
      recipient_name: 'CV Boga Sehat',
      gross_amount: 10_000_000,
      tax_type: 'PPh 23',
      tax_base: 10_000_000,
      tax_rate: 2,
      tax_amount: 200_000,
      net_amount: 9_800_000,
      payment_method: 'Transfer Bank',
      status: 'DIBAYAR',
      payment_status: 'DIBAYAR',
      paid_at: '2026-03-14T11:00:00Z',
      verifier_note: '',
      verified_by: bppProfile.id,
      verified_at: '2026-03-14T09:30:00Z',
      created_by: pptkProfile.id,
      created_at: '2026-03-14T08:00:00Z',
      updated_at: '2026-03-14T11:00:00Z',
    },
    {
      id: 'tx-ls-modal',
      tx_number: 'TRX-2026-0303',
      fiscal_year_id: fyId,
      sub_activity_id: subId,
      budget_detail_id: null,
      account_id: accModalId,
      funding_source_id: fsApbdId,
      pptk_id: pptkProfile.id,
      tx_date: '2026-03-18',
      expense_type: 'Belanja Modal',
      mechanism: 'LS',
      description: 'Pengadaan Alat Kesehatan Cold Chain Puskesmas',
      recipient_name: 'PT Medika Nusantara',
      gross_amount: 120_000_000,
      tax_amount: 0,
      net_amount: 120_000_000,
      payment_method: 'LS BUD',
      status: 'DIBAYAR',
      payment_status: 'DIBAYAR',
      paid_at: '2026-03-18T14:00:00Z',
      verifier_note: '',
      verified_by: bppProfile.id,
      verified_at: '2026-03-18T10:00:00Z',
      created_by: pptkProfile.id,
      created_at: '2026-03-18T08:00:00Z',
      updated_at: '2026-03-18T14:00:00Z',
    },
    {
      id: 'tx-up-tax-later',
      tx_number: 'TRX-2026-0304',
      fiscal_year_id: fyId,
      sub_activity_id: subId,
      budget_detail_id: null,
      account_id: accJasaId,
      funding_source_id: fsApbdId,
      pptk_id: pptkProfile.id,
      tx_date: '2026-03-19',
      expense_type: 'Jasa dan Lainnya',
      mechanism: 'TU',
      description: 'Belanja TU Jasa Akreditasi (pajak dipungut terpisah)',
      recipient_name: 'CV Prima Jasa',
      gross_amount: 6_000_000,
      tax_amount: 0,
      net_amount: 5_500_000,
      payment_method: 'Transfer Bank',
      status: 'DIBAYAR',
      payment_status: 'DIBAYAR',
      paid_at: '2026-03-19T11:00:00Z',
      verifier_note: '',
      verified_by: bppProfile.id,
      verified_at: '2026-03-19T10:00:00Z',
      created_by: pptkProfile.id,
      created_at: '2026-03-19T08:00:00Z',
      updated_at: '2026-03-19T11:00:00Z',
    },
    {
      id: 'tx-apr-open',
      tx_number: 'TRX-2026-0401',
      fiscal_year_id: fyId,
      sub_activity_id: subId,
      budget_detail_id: null,
      account_id: accAtkId,
      funding_source_id: fsApbdId,
      pptk_id: pptkProfile.id,
      tx_date: '2026-04-04',
      expense_type: 'ATK dan Bahan Habis Pakai',
      mechanism: 'UP/GU',
      description: 'Belanja April untuk uji jurnal pembalikan koreksi',
      recipient_name: 'Toko Jaya Abadi',
      gross_amount: 2_000_000,
      tax_amount: 0,
      net_amount: 2_000_000,
      payment_method: 'Kas Tunai',
      status: 'DIBAYAR',
      payment_status: 'DIBAYAR',
      paid_at: '2026-04-04T09:00:00Z',
      verifier_note: '',
      verified_by: bppProfile.id,
      verified_at: '2026-04-04T08:30:00Z',
      created_by: pptkProfile.id,
      created_at: '2026-04-04T08:00:00Z',
      updated_at: '2026-04-04T09:00:00Z',
    },
  ],
  transactionPayments: [],
  taxRecords: [
    // Pajak atas belanja TU untuk menguji Skenario 11 standalone simPostTaxCollection
    {
      id: 'tax-standalone',
      transaction_id: 'tx-up-tax-later',
      fiscal_year_id: fyId,
      tax_type: 'PPN 11%',
      tax_base: 5_500_000,
      tax_rate: 11,
      tax_amount: 500_000,
      withholding_number: 'BPP-PJK-0099',
      collected_at: '2026-03-19',
      deposited_at: null,
      ntpn: '',
      status: 'BELUM_DISETOR',
      collection_bookkeeping_status: 'BELUM_DIBUKUKAN',
      deposit_bookkeeping_status: 'BELUM_DIBUKUKAN',
      created_by: bppProfile.id,
      created_at: '2026-03-19T08:00:00Z',
      updated_at: '2026-03-19T08:00:00Z',
    },
  ],
};

const bal = () =>
  computeBookkeepingBalances({
    entries: state.entries,
    bankAccounts: state.bankAccounts,
    cashAccounts: state.cashAccounts,
    fiscalYearId: fyId,
  });

const results: string[] = [];
function pass(no: number, title: string, detail: string) {
  results.push(`[PASS ${String(no).padStart(2, '0')}] ${title} -> ${detail}`);
}

// 1. Penerimaan UP
simPostFundReceipt(state, bppProfile, 'fr-up', 'bank-1');
assert.equal(bal().bkuBalance, 100_000_000);
assert.equal(bal().bankBalance, 100_000_000);
pass(1, 'Penerimaan UP', `BKU=${bal().bkuBalance}, Bank=${bal().bankBalance}`);

// 2. Penerimaan GU
simPostFundReceipt(state, bppProfile, 'fr-gu', 'bank-1');
assert.equal(bal().bkuBalance, 140_000_000);
assert.equal(bal().bankBalance, 140_000_000);
pass(2, 'Penerimaan GU', `BKU=${bal().bkuBalance}, Bank=${bal().bankBalance}`);

// 3. Penerimaan TU
simPostFundReceipt(state, bppProfile, 'fr-tu', 'bank-1');
assert.equal(bal().bkuBalance, 170_000_000);
assert.equal(bal().bankBalance, 170_000_000);
pass(3, 'Penerimaan TU', `BKU=${bal().bkuBalance}, Bank=${bal().bankBalance}`);

// 4. Pergeseran uang Bank -> Kas Tunai
simCashShift(state, bppProfile, {
  fiscalYearId: fyId,
  transferDate: '2026-03-04',
  direction: 'BANK_TO_CASH',
  bankAccountId: 'bank-1',
  cashAccountId: 'cash-1',
  fundingSourceId: fsApbdId,
  amount: 25_000_000,
  proofNumber: 'CEK-001',
  description: 'Pengisian brankas kas tunai BPP',
});
assert.equal(bal().bkuBalance, 170_000_000);
assert.equal(bal().bankBalance, 145_000_000);
assert.equal(bal().cashBalance, 25_000_000);
pass(4, 'Pergeseran Uang Bank -> Kas Tunai', `BKU=${bal().bkuBalance}, Bank=${bal().bankBalance}, Kas=${bal().cashBalance}`);

// 5. Belanja UP/GU Tunai
simPostTransaction(state, bppProfile, 'tx-up-cash');
assert.equal(bal().bkuBalance, 165_000_000);
assert.equal(bal().cashBalance, 20_000_000);
assert.equal(bal().totalSroUpGuTu, 5_000_000);
pass(5, 'Belanja UP/GU Tunai', `BKU=${bal().bkuBalance}, Kas=${bal().cashBalance}, SRO=${bal().totalSroUpGuTu}`);

// 6. Belanja UP/GU Transfer Bank (dengan pajak Rp200.000 terpotong)
simPostTransaction(state, bppProfile, 'tx-up-bank-tax');
// BKU: 165jt - 10jt (bruto) + 200rb (pungut pajak) = 155.200.000
// Bank: 145jt - 9.800.000 (netto) = 135.200.000; Kas = 20.000.000 -> Bank+Kas = 155.200.000!
assert.equal(bal().bkuBalance, 155_200_000);
assert.equal(bal().bankBalance, 135_200_000);
assert.equal(bal().bkuBalance, bal().bankBalance + bal().cashBalance);
assert.equal(bal().taxBalance, 200_000);
assert.equal(bal().totalSroUpGuTu, 15_000_000);
pass(6, 'Belanja UP/GU Transfer Bank + Pajak', `BKU=${bal().bkuBalance} == Bank+Kas=${bal().bankBalance + bal().cashBalance}`);

// 7. Pemberian Panjar
const adv = simGiveAdvance(state, bppProfile, {
  fiscalYearId: fyId,
  fundingSourceId: fsApbdId,
  subActivityId: subId,
  accountId: accPerjadinId,
  pptkId: pptkProfile.id,
  pptkName: pptkProfile.full_name,
  givenDate: '2026-03-15',
  proofNumber: 'SPPD-010',
  purpose: 'Panjar Perjalanan Dinas Supervisi Puskesmas',
  paymentMethod: 'Kas Tunai',
  cashAccountId: 'cash-1',
  amount: 8_000_000,
});
assert.equal(bal().bkuBalance, 147_200_000);
assert.equal(bal().cashBalance, 12_000_000);
assert.equal(bal().advanceBalance, 8_000_000);
pass(7, 'Pemberian Panjar', `BKU=${bal().bkuBalance}, Kas=${bal().cashBalance}, Panjar=${bal().advanceBalance}`);

// 8. Pertanggungjawaban Panjar (Rp6.500.000)
state.advanceAccountabilities.push({
  id: 'acct-spj-1',
  advance_id: adv.id,
  entry_kind: 'PERTANGGUNGJAWABAN',
  record_date: '2026-03-16',
  proof_number: 'SPJ-PJR-01',
  sub_activity_id: subId,
  account_id: accPerjadinId,
  payment_method: null,
  bank_account_id: null,
  cash_account_id: null,
  amount: 6_500_000,
  description: 'Realisasi SPJ perjalanan dinas 3 puskesmas',
  document_id: null,
  verification_status: 'MENUNGGU',
  verifier_note: '',
  verified_by: null,
  verified_at: null,
  bookkeeping_posted: false,
  submitted_by: pptkProfile.id,
  created_at: '2026-03-16T09:00:00Z',
  updated_at: '2026-03-16T09:00:00Z',
});
simVerifyAdvanceSettlement(state, bppProfile, 'acct-spj-1', 'DISETUJUI', 'SPJ sesuai bukti');
assert.equal(bal().advanceBalance, 1_500_000);
assert.equal(bal().totalSroUpGuTu, 21_500_000);
pass(8, 'Pertanggungjawaban Panjar', `Sisa Panjar=${bal().advanceBalance}, SRO=${bal().totalSroUpGuTu}`);

// 9. Pengembalian Sisa Panjar (Rp1.500.000)
state.advanceAccountabilities.push({
  id: 'acct-ref-1',
  advance_id: adv.id,
  entry_kind: 'PENGEMBALIAN_SISA',
  record_date: '2026-03-17',
  proof_number: 'STS-PJR-01',
  sub_activity_id: subId,
  account_id: null,
  payment_method: 'Kas Tunai',
  bank_account_id: null,
  cash_account_id: 'cash-1',
  amount: 1_500_000,
  description: 'Pengembalian sisa panjar tunai ke brankas BPP',
  document_id: null,
  verification_status: 'MENUNGGU',
  verifier_note: '',
  verified_by: null,
  verified_at: null,
  bookkeeping_posted: false,
  submitted_by: pptkProfile.id,
  created_at: '2026-03-17T09:00:00Z',
  updated_at: '2026-03-17T09:00:00Z',
});
simVerifyAdvanceSettlement(state, bppProfile, 'acct-ref-1', 'DISETUJUI', 'Sisa diterima di kas');
assert.equal(bal().advanceBalance, 0);
assert.equal(computeAdvanceRemaining(adv), 0);
assert.equal(bal().cashBalance, 13_500_000);
assert.equal(bal().bkuBalance, 148_700_000);
pass(9, 'Pengembalian Sisa Panjar', `Sisa Panjar=${bal().advanceBalance}, Kas=${bal().cashBalance}`);

// 10. Pembayaran Belanja LS (TIDAK boleh menambah/mengurangi kas maupun bank BPP)
const beforeLs = bal();
simPostTransaction(state, bppProfile, 'tx-ls-modal');
const afterLs = bal();
assert.equal(afterLs.bankBalance, beforeLs.bankBalance, 'LS tidak boleh mengubah saldo Bank BPP');
assert.equal(afterLs.cashBalance, beforeLs.cashBalance, 'LS tidak boleh mengubah saldo Kas Tunai BPP');
assert.equal(afterLs.bkuBalance, beforeLs.bkuBalance, 'LS pada BKU harus seimbang net 0');
assert.equal(afterLs.totalSroLs, 120_000_000);
pass(10, 'Pembayaran Belanja LS Non-Kas', `Bank delta=0, Kas delta=0, SRO LS=${afterLs.totalSroLs}`);

// 11. Pemungutan/Pemotongan Pajak pada belanja (belanja TU + pemungutan pajak PPN)
simPostTransaction(state, bppProfile, 'tx-up-tax-later');
simPostTaxCollection(state, bppProfile, 'tax-standalone');
assert.equal(bal().taxBalance, 700_000);
assert.equal(bal().bkuBalance, bal().bankBalance + bal().cashBalance);
pass(11, 'Pemungutan Pajak Belanja', `Saldo Buku Pajak=${bal().taxBalance}, BKU==Bank+Kas (${bal().bkuBalance})`);

// 12. Penyetoran Pajak (NTPN)
const txPph23Tax = state.taxRecords.find((t) => t.transaction_id === 'tx-up-bank-tax')!;
simDepositTax(state, bppProfile, {
  taxId: txPph23Tax.id,
  depositedAt: '2026-03-25',
  ntpn: 'NTPN-9988776655',
  depositMethod: 'Transfer Bank',
  bankAccountId: 'bank-1',
});
assert.equal(txPph23Tax.status, 'DISETOR');
assert.equal(bal().taxBalance, 500_000);
assert.equal(bal().bkuBalance, bal().bankBalance + bal().cashBalance);
pass(12, 'Penyetoran Pajak (NTPN)', `Status=${txPph23Tax.status}, Sisa Pajak=${bal().taxBalance}, BKU==Bank+Kas`);

// 13. Penutupan Buku Bulanan Maret 2026 (DITUTUP)
const marchClose = simClosePeriod(state, bppProfile, {
  fiscalYearId: fyId,
  year: 2026,
  month: 3,
  bankStatementBalance: bal().bankBalance,
  physicalCashCount: bal().cashBalance,
  reconciliationNotes: 'Rekonsiliasi Maret 2026 klop',
  discrepancyNotes: '',
  lockNow: true,
});
assert.equal(marchClose.status, 'DITUTUP');
assert.equal(marchClose.closing_bku_balance, bal().bkuBalance);
assert.equal(marchClose.closing_bank_balance, bal().bankBalance);
assert.equal(marchClose.closing_cash_balance, bal().cashBalance);
pass(13, 'Penutupan Buku Bulanan', `Status=${marchClose.status}, Closing BKU=${marchClose.closing_bku_balance}`);

// 14. Koreksi Pembukuan (Reversal Batch pada bulan April yang masih terbuka)
const aprilBatch = simPostTransaction(state, bppProfile, 'tx-apr-open');
const preRevCash = bal().cashBalance;
const revBatch = simReverseBatch(state, bppProfile, aprilBatch.id, 'Salah nominal kode rekening ATK');
assert.equal(revBatch.event_type, 'KOREKSI_PEMBALIKAN');
assert.equal(aprilBatch.bookkeeping_status, 'DIKOREKSI');
assert.equal(bal().cashBalance, preRevCash + 2_000_000);
pass(14, 'Koreksi Pembukuan (Reversal)', `Batch ${aprilBatch.batch_number} -> DIKOREKSI, saldo pulih=${bal().cashBalance}`);

// 15. Pencegahan Pembukuan Ganda
assert.throws(
  () => simPostFundReceipt(state, bppProfile, 'fr-up', 'bank-1'),
  /sudah pernah dibukukan/,
);
assert.throws(
  () => simPostTransaction(state, bppProfile, 'tx-up-cash'),
  /sudah dibukukan sebelumnya/,
);
pass(15, 'Pencegahan Pembukuan Ganda', 'Posting ulang SP2D & transaksi diblokir idempoten');

// 16. Penguncian Periode & Pembukaan Kembali
const marchBatch = state.batches.find((b) => b.posting_date.startsWith('2026-03'))!;
assert.ok(isPeriodLockedForDate(state.periods, fyId, '2026-03-15'));
assert.throws(
  () => simReverseBatch(state, bppProfile, marchBatch.id, 'Uji blokir periode terkunci'),
  /sudah ditutup dan dikunci/,
);
assert.throws(
  () =>
    simCashShift(state, bppProfile, {
      fiscalYearId: fyId,
      transferDate: '2026-03-28',
      direction: 'BANK_TO_CASH',
      bankAccountId: 'bank-1',
      cashAccountId: 'cash-1',
      amount: 100_000,
      proofNumber: 'TEST-LOCK',
      description: 'Uji periode terkunci',
    }),
  /sudah ditutup dan dikunci/,
);
const reopened = simReopenPeriod(
  state,
  bppProfile,
  marchClose.id,
  'Audit Inspektorat memerlukan penyesuaian akhir bulan',
);
assert.equal(reopened.status, 'DIBUKA_KEMBALI');
pass(16, 'Penguncian Periode & Reopen', 'Mutasi pada Maret DITUTUP ditolak; buka kembali audit sukses');

// 17. Pembentukan Laporan & Ekspor Excel
const bkuLedger = computeLedgerWithFilters({
  allEntries: state.entries,
  bookType: 'BKU',
  fiscalYearId: fyId,
  month: 3,
  year: 2026,
});
const diag = computeClosingDiagnostics({
  fiscalYearId: fyId,
  year: 2026,
  month: 3,
  fundReceipts: state.fundReceipts,
  transactions: state.transactions,
  transactionPayments: state.transactionPayments,
  taxRecords: state.taxRecords,
  advanceAccountabilities: state.advanceAccountabilities,
  batches: state.batches,
  entries: state.entries,
  subActivities,
  bankAccounts: state.bankAccounts,
  cashAccounts: state.cashAccounts,
});
assert.ok(bkuLedger.rows.length > 0);
assert.equal(diag.bkuVsActualCashGap, 0);

const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('BKU');
ws.addRow(['SMART BPP — BUKU KAS UMUM MARET 2026']);
ws.addRow(['No. Entry', 'Tanggal', 'Uraian', 'Penerimaan', 'Pengeluaran', 'Saldo']);
for (const r of bkuLedger.rows) {
  ws.addRow([
    r.entry.entry_code,
    r.entry.entry_date,
    r.entry.description,
    r.entry.receipt_amount,
    r.entry.expense_amount,
    r.runningBalance,
  ]);
}
const xlsxBytes = await wb.xlsx.writeBuffer();
assert.ok(xlsxBytes.byteLength > 1000);
pass(17, 'Laporan & Ekspor Excel', `BKU rows=${bkuLedger.rows.length}, gap=${diag.bkuVsActualCashGap}, xlsx=${xlsxBytes.byteLength} bytes`);

console.log('=== HASIL VERIFIKASI 17 SKENARIO FASE 5 SMART BPP ===');
for (const line of results) console.log(line);
console.log(`TOTAL LULUS: ${results.length}/17`);
