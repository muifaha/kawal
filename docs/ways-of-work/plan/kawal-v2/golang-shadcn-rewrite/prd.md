# Product Requirements Document (PRD): Kawal v2 (Golang + React shadcn/ui Neutral)

> Dokumen ini juga tersimpan di [Kawal-Golang/PRD-kawal-golang.md](file:///home/muifaha/Project/kawal/Kawal-Golang/PRD-kawal-golang.md).

## 1. Feature Name
**Kawal v2 — Sistem Monitoring Kehadiran, Pembelajaran, Kedisiplinan Bertingkat, dan Layanan Siswa SMAN 6 Tangerang (Full-Stack Rewrite ke Golang + React SPA shadcn/ui Neutral)**

## 2. Epic & Referensi Dokumen
- **Panduan Desain & Arsitektur**: [DESIGN-shadcn-kawal.md](file:///home/muifaha/Project/kawal/Kawal-Golang/DESIGN-shadcn-kawal.md)
- **Identitas Produk**: [PRODUCT.md](file:///home/muifaha/Project/kawal/PRODUCT.md)
- **Backup Database Baseline**: [backup_kawal_20261129_025053.sql](file:///home/muifaha/Project/kawal/Kawal-Golang/backup_kawal_20261129_025053.sql)
- **Target Direktori**: [Kawal-Golang](file:///home/muifaha/Project/kawal/Kawal-Golang)

## 3. Goal

### Problem
1. **Beban Runtime & Deployment Next.js**: Versi Next.js + Prisma saat ini membutuhkan memori besar (`--max-old-space-size=4096`), lambat saat build/navigasi, dan rentan mengalami duplikasi input (jurnal terduplikasi hingga 7 kali, remisi ganda dalam 51 detik, serta 504 draf jurnal menumpuk).
2. **Inkonsistensi UI & Tema**: UI lama dibangun secara manual dengan styling dark-slate kustom tanpa sistem komponen terstandar, sehingga kurang konsisten antara tampilan desktop dan mobile serta belum memiliki Light Mode default yang bersih.
3. **Klasifikasi Pelanggaran Tidak Bertingkat**: Daftar pelanggaran saat ini (73 item aktif di luar migrasi) hanya dikelompokkan berdasarkan bidang (`KEHADIRAN SISWA`, `PAKAIAN & ATRIBUT`, `PELANGGARAN BERAT`, dll.) dengan rentang poin 3 hingga 100 yang tercampur tanpa struktur tingkatan bertahap (Tingkat I/Ringan, Tingkat II/Sedang, Tingkat III/Berat, Tingkat IV/Sangat Berat).

### Solution
1. **Single-Binary Golang + Embedded React SPA**: Membangun ulang backend menggunakan Go (`chi` + `pgx/v5`) yang menyematkan build statis frontend (`Vite + React + TypeScript`) menggunakan `go:embed`.
2. **Design System shadcn/ui Neutral (OKLCH)**: Mengadopsi komponen resmi `shadcn/ui` dengan palet **Neutral / Zinc Monochrome** (Light Mode default + toggle Dark Mode penuh).
3. **Hierarki Pelanggaran Bertingkat (Tiered Violation System)**: Menambahkan struktur tingkatan bertahap (**Tingkatan Pelanggaran → Kategori Bidang → Daftar Item & Poin Pelanggaran**) baik pada manajemen master data, form pencatatan pelanggaran, maupun rekapitulasi/tindak lanjut sanksi.
4. **Kompatibilitas Penuh Fitur Eksisting**: Mempertahankan seluruh integrasi aktif (WhatsApp Gateway Fonnte, API publik website sekolah `/api/get_public_data.php`, API `/api/rencana-aksi`, `/api/pddikti/search`, Cetak Administrasi Guru Kurikulum Merdeka, dan Impor/Ekspor Excel).
