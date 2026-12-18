# PustakaSekolah — Sistem Manajemen Perpustakaan

Aplikasi manajemen perpustakaan sekolah (**PustakaSekolah**) dengan katalog publik, sirkulasi peminjaman/pengembalian, barcode anggota, buku kunjungan, perhitungan denda otomatis, serta laporan PDF/Excel.

## Database

Aplikasi menyimpan dan menyinkronkan seluruh data langsung ke **Google Sheets** melalui Web App **Google Apps Script** (URL tertanam di `server/appsScriptSync.ts`). Runtime server hanya memakai cache sementara selama aplikasi berjalan agar query tetap cepat, atau PostgreSQL jika `DATABASE_URL` / `POSTGRES_URL` dikonfigurasi.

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
