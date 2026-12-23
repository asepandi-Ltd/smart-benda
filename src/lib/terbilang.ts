const SATUAN = [
  '',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
  'Sepuluh',
  'Sebelas',
];

function ejaBilanganBulat(n: number): string {
  const num = Math.floor(Math.abs(n));
  if (num === 0) return '';
  if (num < 12) return SATUAN[num];
  if (num < 20) return `${SATUAN[num - 10]} Belas`;
  if (num < 100) {
    const puluhan = Math.floor(num / 10);
    const sisa = num % 10;
    return `${SATUAN[puluhan]} Puluh${sisa > 0 ? ` ${ejaBilanganBulat(sisa)}` : ''}`;
  }
  if (num < 200) {
    const sisa = num - 100;
    return `Seratus${sisa > 0 ? ` ${ejaBilanganBulat(sisa)}` : ''}`;
  }
  if (num < 1000) {
    const ratusan = Math.floor(num / 100);
    const sisa = num % 100;
    return `${SATUAN[ratusan]} Ratus${sisa > 0 ? ` ${ejaBilanganBulat(sisa)}` : ''}`;
  }
  if (num < 2000) {
    const sisa = num - 1000;
    return `Seribu${sisa > 0 ? ` ${ejaBilanganBulat(sisa)}` : ''}`;
  }
  if (num < 1_000_000) {
    const ribuan = Math.floor(num / 1000);
    const sisa = num % 1000;
    return `${ejaBilanganBulat(ribuan)} Ribu${sisa > 0 ? ` ${ejaBilanganBulat(sisa)}` : ''}`;
  }
  if (num < 1_000_000_000) {
    const jutaan = Math.floor(num / 1_000_000);
    const sisa = num % 1_000_000;
    return `${ejaBilanganBulat(jutaan)} Juta${sisa > 0 ? ` ${ejaBilanganBulat(sisa)}` : ''}`;
  }
  if (num < 1_000_000_000_000) {
    const miliaran = Math.floor(num / 1_000_000_000);
    const sisa = num % 1_000_000_000;
    return `${ejaBilanganBulat(miliaran)} Miliar${sisa > 0 ? ` ${ejaBilanganBulat(sisa)}` : ''}`;
  }
  if (num < 1_000_000_000_000_000) {
    const triliunan = Math.floor(num / 1_000_000_000_000);
    const sisa = num % 1_000_000_000_000;
    return `${ejaBilanganBulat(triliunan)} Triliun${sisa > 0 ? ` ${ejaBilanganBulat(sisa)}` : ''}`;
  }
  return String(num);
}

/**
 * Mengubah angka nominal menjadi kalimat Terbilang Kuitansi.
 * Contoh: 45245265 -> "# Empat Puluh Lima Juta Dua Ratus Empat Puluh Lima Ribu Dua Ratus Enam Puluh Lima Rupiah #"
 */
export function formatTerbilangKuitansi(nominal: number): string {
  const bersih = Math.round(Number.isFinite(nominal) ? Math.max(0, nominal) : 0);
  if (bersih === 0) {
    return '# Nol Rupiah #';
  }
  const kalimat = ejaBilanganBulat(bersih).replace(/\s+/g, ' ').trim();
  return `# ${kalimat} Rupiah #`;
}

/**
 * Memformat angka tanpa simbol Rp dengan pemisah titik ribuan (contoh: 45.245.265)
 */
export function formatAngkaTitik(nominal: number): string {
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number.isFinite(nominal) ? nominal : 0);
}

/**
 * Mengubah tanggal YYYY-MM-DD ke format DD/MM/YYYY sesuai Kuitansi (contoh: 24/07/2026)
 */
export function formatTanggalGarisMiring(isoDate: string): string {
  if (!isoDate) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const dd = String(parsed.getDate()).padStart(2, '0');
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const yyyy = parsed.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}
