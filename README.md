# PustakaSekolah — Sistem Manajemen Perpustakaan

Aplikasi manajemen perpustakaan sekolah (**PustakaSekolah**) dengan katalog publik, sirkulasi peminjaman/pengembalian, barcode anggota, buku kunjungan, perhitungan denda otomatis, serta laporan PDF/Excel.

## Database

Aplikasi menggunakan **database bawaan lokal (SQLite)** di `data/library.db` sehingga langsung berjalan tanpa memerlukan konfigurasi Google Sheets, Google Apps Script, ataupun Supabase.

## Menjalankan Secara Lokal

```bash
npm install
npm run dev
```

Build produksi:

```bash
npm run build
npm start
```
