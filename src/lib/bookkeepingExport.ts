import ExcelJS from 'exceljs';
import { formatDateTimeID, formatRupiah } from './format.ts';

export interface ReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
  isCurrency?: boolean;
}

export interface TabularReportPayload {
  title: string;
  subtitle: string;
  periodLabel: string;
  unitName?: string;
  printedBy: string;
  columns: ReportColumn[];
  rows: Record<string, string | number>[];
  summaryItems?: { label: string; value: string | number; isCurrency?: boolean }[];
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function triggerExcelDownload(buffer: ArrayBuffer | Uint8Array, fileName: string): void {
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

/**
 * Ekspor laporan ke file Excel (.xlsx) menggunakan ExcelJS dengan header identitas periode
 * dan waktu pencetakan serta struktur kolom yang konsisten dengan tampilan layar.
 */
export async function exportReportToExcel(
  payload: TabularReportPayload,
  fileNameBase: string,
): Promise<void> {
  const printedAt = formatDateTimeID(new Date().toISOString());
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Laporan');

  worksheet.addRow(['PEMERINTAH DAERAH · DINAS KESEHATAN']);
  worksheet.addRow([payload.unitName || 'Bidang Pelayanan Kesehatan · SMART BENDA']);
  worksheet.addRow([payload.title]);
  worksheet.addRow(['Subjudul', payload.subtitle]);
  worksheet.addRow(['Periode', payload.periodLabel]);
  worksheet.addRow(['Dicetak Oleh', payload.printedBy]);
  worksheet.addRow(['Waktu Cetak', printedAt]);
  worksheet.addRow([]);

  const headerRow = worksheet.addRow(payload.columns.map((c) => c.label));
  headerRow.font = { bold: true };

  for (const row of payload.rows) {
    worksheet.addRow(payload.columns.map((col) => row[col.key] ?? ''));
  }

  if (payload.summaryItems && payload.summaryItems.length > 0) {
    worksheet.addRow([]);
    const sumHeader = worksheet.addRow(['RINGKASAN LAPORAN', 'NILAI']);
    sumHeader.font = { bold: true };
    for (const item of payload.summaryItems) {
      worksheet.addRow([item.label, item.value]);
    }
  }

  worksheet.columns = payload.columns.map((col) => ({
    width: Math.max(col.label.length + 4, col.isCurrency ? 20 : 24),
  }));

  const buffer = await workbook.xlsx.writeBuffer();
  const safeBase = fileNameBase.replaceAll(/[^a-zA-Z0-9_-]+/g, '_');
  triggerExcelDownload(buffer, `${safeBase}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * Cetak / Ekspor PDF resmi melalui iframe tersembunyi (tanpa window.open/popup yang diblokir iframe sandbox)
 */
export function printReportToPdf(payload: TabularReportPayload): void {
  const printedAt = formatDateTimeID(new Date().toISOString());

  const headerCells = payload.columns
    .map(
      (col) =>
        `<th style="text-align:${col.align === 'right' ? 'right' : 'left'};">${escapeHtml(col.label)}</th>`,
    )
    .join('');

  const bodyRows = payload.rows
    .map(
      (row) =>
        `<tr>${payload.columns
          .map((col) => {
            const raw = row[col.key];
            const formatted =
              col.isCurrency && typeof raw === 'number' ? formatRupiah(raw) : String(raw ?? '-');
            return `<td style="text-align:${col.align === 'right' ? 'right' : 'left'};font-variant-numeric:tabular-nums;">${escapeHtml(formatted)}</td>`;
          })
          .join('')}</tr>`,
    )
    .join('');

  const summaryHtml =
    payload.summaryItems && payload.summaryItems.length > 0
      ? `<table class="summary-table">
          <tbody>
            ${payload.summaryItems
              .map((item) => {
                const val =
                  item.isCurrency && typeof item.value === 'number'
                    ? formatRupiah(item.value)
                    : String(item.value);
                return `<tr><td><strong>${escapeHtml(item.label)}</strong></td><td style="text-align:right;font-variant-numeric:tabular-nums;"><strong>${escapeHtml(val)}</strong></td></tr>`;
              })
              .join('')}
          </tbody>
        </table>`
      : '';

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(payload.title)}</title>
  <style>
    @page { size: A4 landscape; margin: 14mm; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; font-size: 11px; margin: 0; }
    .kop { border-bottom: 2px solid #0F2544; padding-bottom: 8px; margin-bottom: 12px; }
    .kop h1 { font-size: 14px; margin: 0 0 2px 0; color: #0F2544; text-transform: uppercase; }
    .kop .sub { font-size: 11px; color: #475569; margin: 0; }
    .meta { display: flex; justify-content: space-between; font-size: 10px; color: #334155; margin-bottom: 10px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 6px; vertical-align: top; }
    th { background: #f1f5f9; color: #0f172a; font-weight: 700; font-size: 10px; }
    .summary-table { width: 420px; margin-top: 12px; margin-left: auto; }
    .footer-sign { margin-top: 22px; display: flex; justify-content: space-between; font-size: 10px; }
    .sign-box { width: 220px; text-align: center; }
    .sign-space { height: 54px; }
  </style>
</head>
<body>
  <div class="kop">
    <h1>${escapeHtml(payload.title)}</h1>
    <p class="sub">${escapeHtml(payload.unitName || 'Dinas Kesehatan Daerah — Bendahara Pengeluaran Pembantu')} · ${escapeHtml(payload.subtitle)}</p>
  </div>
  <div class="meta">
    <div><strong>Periode:</strong> ${escapeHtml(payload.periodLabel)}</div>
    <div><strong>Dicetak oleh:</strong> ${escapeHtml(payload.printedBy)} · <strong>Waktu Cetak:</strong> ${escapeHtml(printedAt)}</div>
  </div>
  <table>
    <thead><tr>${headerCells}</tr></thead>
    <tbody>${bodyRows || `<tr><td colspan="${payload.columns.length}" style="text-align:center;">Tidak ada data pada filter yang dipilih.</td></tr>`}</tbody>
  </table>
  ${summaryHtml}
  <div class="footer-sign">
    <div class="sign-box">
      <div>Mengetahui,</div>
      <div>Kuasa Pengguna Anggaran / PPK</div>
      <div class="sign-space"></div>
      <div>__________________________</div>
    </div>
    <div class="sign-box">
      <div>Bendahara Pengeluaran Pembantu</div>
      <div>Dinas Kesehatan Daerah</div>
      <div class="sign-space"></div>
      <div><strong>${escapeHtml(payload.printedBy)}</strong></div>
    </div>
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 1500);
    }
  };
}
