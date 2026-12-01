# Product Requirements Document (PRD): Kawal v2 (Golang + React shadcn/ui Neutral)

## 1. Feature Name
**Kawal v2 — Sistem Monitoring Kehadiran, Pembelajaran, Kedisiplinan Bertingkat, dan Layanan Siswa SMAN 6 Tangerang (Full-Stack Rewrite ke Golang + React SPA shadcn/ui Neutral)**

## 2. Epic & Referensi Dokumen
- **Panduan Desain & Arsitektur**: [DESIGN-shadcn-kawal.md](file:///home/muifaha/Project/kawal/Kawal-Golang/DESIGN-shadcn-kawal.md)
- **Identitas Produk**: [PRODUCT.md](file:///home/muifaha/Project/kawal/PRODUCT.md)
- **Backup Database Baseline**: [backup_kawal_20261129_025053.sql](file:///home/muifaha/Project/kawal/Kawal-Golang/backup_kawal_20261129_025053.sql)
- **Target Direktori**: [Kawal-Golang](file:///home/muifaha/Project/kawal/Kawal-Golang)

---

## 3. Goal

### Problem
1. **Beban Runtime & Deployment Next.js**: Versi Next.js + Prisma saat ini membutuhkan memori besar (`--max-old-space-size=4096`), lambat saat build/navigasi, dan rentan mengalami duplikasi input (jurnal terduplikasi hingga 7 kali, remisi ganda dalam 51 detik, serta 504 draf jurnal menumpuk).
2. **Inkonsistensi UI & Tema**: UI lama dibangun secara manual dengan styling dark-slate kustom tanpa sistem komponen terstandar, sehingga kurang konsisten antara tampilan desktop dan mobile serta belum memiliki Light Mode default yang bersih.
3. **Klasifikasi Pelanggaran Tidak Bertingkat**: Daftar pelanggaran saat ini (73 item aktif di luar migrasi) hanya dikelompokkan berdasarkan bidang (`KEHADIRAN SISWA`, `PAKAIAN & ATRIBUT`, `PELANGGARAN BERAT`, dll.) dengan rentang poin 3 hingga 100 yang tercampur tanpa struktur tingkatan bertahap (Tingkat I/Ringan, Tingkat II/Sedang, Tingkat III/Berat, Tingkat IV/Sangat Berat), sehingga menyulitkan pemilihan pelanggaran dan penegakan sanksi berjenjang.

### Solution
1. **Single-Binary Golang + Embedded React SPA**: Membangun ulang backend menggunakan Go (`chi` + `pgx/v5`) yang menyematkan build statis frontend (`Vite + React + TypeScript`) menggunakan `go:embed`, menghasilkan 1 binary ringan dengan koneksi langsung ke PostgreSQL dan folder eksternal `/uploads`.
2. **Design System shadcn/ui Neutral (OKLCH)**: Mengadopsi komponen resmi `shadcn/ui` dengan palet **Neutral / Zinc Monochrome** (Light Mode default + toggle Dark Mode penuh). Warna non-netral dikhususkan murni untuk indikator semantik (`H/S/I/A/D`, status persetujuan, dan level poin).
3. **Hierarki Pelanggaran Bertingkat (Tiered Violation System)**: Menambahkan struktur tingkatan bertahap (**Tingkat Pelanggaran → Kategori Bidang → Daftar Item & Poin Pelanggaran**) baik pada manajemen master data, form pencatatan pelanggaran, maupun rekapitulasi/tindak lanjut sanksi.
4. **Kompatibilitas Penuh Fitur Eksisting**: Mempertahankan seluruh integrasi aktif (WhatsApp Gateway Fonnte untuk Walas & Grup WA Kelas/Sekolah, API publik website sekolah `/api/get_public_data.php`, API `/api/rencana-aksi`, `/api/pddikti/search`, Cetak Administrasi Guru Kurikulum Merdeka, dan Impor/Ekspor Excel).

### Impact
- Penggunaan RAM server turun dari >1.5 GB (Node.js/Next.js) menjadi <50 MB (Go single binary).
- Waktu catat absensi harian oleh Sekretaris Kelas < 1 menit di layar ponsel dengan zero duplicate submission.
- Kejelasan alur penegakan disiplin berkat pengelompokan pelanggaran bertingkat yang selaras dengan ambang poin sanksi (`25` / `50` / `75` / `100`).

---

## 4. User Personas

| Role (`enum Role`) | Persona & Tanggung Jawab Utama |
|---|---|
| **WAKA** (Waka Kesiswaan / Admin) | Mengelola seluruh master data (User, Kelas, Siswa, TA, Jam/Jadwal, Kategori & Tingkatan Pelanggaran, Remisi, Pengaturan Sekolah), memantau kelengkapan absensi & jurnal, menyetujui pelanggaran, mengirim rekap harian ke Grup WA Sekolah, dan mengelola PPID/Alumni. |
| **BK** (Guru Bimbingan Konseling) | Memverifikasi (Approve/Reject) laporan pelanggaran, memberikan remisi poin (kondisional & pemicu otomatis), memantau siswa yang melewati ambang poin, mengelola pemanggilan orang tua, penanganan kasus, rujukan, dan catatan konseling rahasia (`catatanRahasia`). |
| **WALAS** (Wali Kelas) | Memantau kehadiran harian, rekap pelanggaran, prestasi, dan catatan publik BK untuk siswa di kelas perwaliannya; menerima notifikasi WA otomatis saat ada siswa absen atau melanggar; mengajukan rujukan BK. |
| **GURU** (Guru Mata Pelajaran) | Mengisi jurnal mengajar harian (beserta foto, rencana aksi, dan absensi per jam pelajaran), mengelola Tujuan Pembelajaran (TP/Materi), menginput nilai Formatif & Sumatif, melaporkan pelanggaran, serta mencetak bundel Administrasi Guru. |
| **SEKRETARIS** (Pengurus Kelas) | Mencatat absensi harian khusus untuk kelasnya sendiri pada hari berjalan (dibatasi maksimal 2 sesi perangkat aktif via `activeSessions`). |
| **PIKET** (Guru Piket) | Memantau absensi harian lintas kelas, melihat jadwal guru, dan mencatat laporan pelanggaran harian. |
| **OSIS / PEMBINA_OSIS** | Melaporkan pelanggaran ketertiban harian (OSIS) dan mencatat prestasi siswa individu/tim beserta bukti piagam untuk remisi poin otomatis (Pembina OSIS). |
| **Publik / Alumni** (Tanpa Login) | Mengisi form Tracer Study Alumni (`/alumni`), mengajukan permohonan informasi atau keberatan PPID (`/ppid`), serta sistem eksternal sekolah yang mengakses API publik. |

---

## 5. User Stories

1. **Absensi Harian & Notifikasi WA**: *Sebagai* `SEKRETARIS`, *saya ingin* mencatat absensi kelas saya hari ini dengan default "Semua Hadir" dan hanya menekan pengecualian (`S/I/A/D`), *sehingga* pengisian selesai dalam <1 menit dan sistem otomatis mengirim rekap WA ke Wali Kelas serta Grup WA Kelas.
2. **Pelaporan Pelanggaran Bertingkat**: *Sebagai* `GURU/BK/PIKET/OSIS`, *saya ingin* memilih pelanggaran secara bertahap mulai dari **Tingkatan Pelanggaran (Ringan / Sedang / Berat / Sangat Berat) → Kategori Bidang → Item Pelanggaran beserta Poinnya**, *sehingga* saya tidak bingung mencari dari ratusan daftar pelanggaran dan langsung melihat simulasi dampak poin siswa terhadap ambang pemanggilan (`25/50/75`).
3. **Verifikasi Pelanggaran & Pemanggilan Otomatis**: *Sebagai* `BK/WAKA`, *saya ingin* menyetujui/menolak antrean laporan pelanggaran secara tunggal maupun massal, *sehingga* poin siswa terakumulasi secara sah, notifikasi WA terkirim ke Wali Kelas, dan tiket `PemanggilanSiswa` otomatis terbuat jika poin netto mencapai ambang 25, 50, atau 75.
4. **Jurnal Mengajar Anti-Duplikat**: *Sebagai* `GURU`, *saya ingin* mengisi jurnal mengajar dari jadwal hari ini (atau jurnal manual di luar jadwal) dengan autosave draf dan proteksi idempotency saat kirim, *sehingga* draf tidak hilang saat sinyal buruk dan tidak terjadi duplikasi jurnal saat tombol kirim tertekan dua kali.
5. **Penilaian & Cetak Administrasi Guru**: *Sebagai* `GURU`, *saya ingin* mengelola Tujuan Pembelajaran (TP), mengisi nilai Formatif/Sumatif secara inline di tabel, dan mencetak bundel Administrasi Guru (Agenda Jurnal, Matriks Kehadiran Pertemuan, Daftar Nilai, dan Deskripsi Rapor Kurikulum Merdeka), *sehingga* kewajiban administrasi semester selesai dalam satu klik cetak A4/F4.
6. **Remisi Otomatis & Kondisional**: *Sebagai* `BK`, *saya ingin* sistem memotong poin secara otomatis bagi siswa yang 30 hari bersih tanpa pelanggaran serta dapat menginput remisi kondisional (misal: Bawa Pohon) dan remisi dari Prestasi Siswa, *sehingga* siswa termotivasi memperbaiki perilaku.
7. **Privasi Konseling & PPID**: *Sebagai* `BK`, *saya ingin* mencatat `catatanRahasia` pada Bimbingan Konseling yang dijamin tidak dikirim oleh backend Go ke role selain BK/WAKA, *sehingga* kerahasiaan siswa terjaga.
8. **Manajemen Master & Tahun Ajaran**: *Sebagai* `WAKA`, *saya ingin* mengimpor data via Excel, menggandakan struktur kelas ke Tahun Ajaran baru, meluluskan siswa kelas XII, serta mengatur tingkatan dan kategori pelanggaran, *sehingga* pergantian tahun ajaran berjalan mulus.

---

## 6. Requirements

### 6.1 Desain Sistem: Tingkatan Pelanggaran Bertahap (Tiered Violation Hierarchy)

Untuk menjawab kebutuhan **"tingkatan bertahap kategori dan daftar poin pelanggaran"**, sistem mengorganisasikan pelanggaran dalam **3 Level Hierarki**:

#### Level 1: Tingkatan Pelanggaran (`tingkat` / Tier)
Setiap item pelanggaran diklasifikasikan ke dalam 4 tingkatan berdasarkan bobot poin dan konsekuensi pembinaan:

| Tingkatan | Kode | Rentang Poin | Konsekuensi / Tindak Lanjut Standar | Warna Badge Semantik |
|---|---|---|---|---|
| **Tingkat I — Ringan** | `RINGAN` | `1 – 10` poin | Teguran lisan & pembinaan langsung oleh Guru / Wali Kelas | Abu-abu / Biru (`info`) |
| **Tingkat II — Sedang** | `SEDANG` | `11 – 25` poin | Peringatan tertulis, pembinaan Wali Kelas & Guru BK (Ambang Panggilan I: 25 Poin) | Kuning (`warning`) |
| **Tingkat III — Berat** | `BERAT` | `26 – 74` poin | Panggilan Orang Tua ke-2 (50 Poin), Surat Perjanjian Bermaterai & Skorsing Pembinaan | Oranye (`orange`) |
| **Tingkat IV — Sangat Berat** | `SANGAT_BERAT` | `75 – 100` poin | Panggilan Orang Tua ke-3 (≥75 Poin) / Konferensi Kasus Kepala Sekolah (100 Poin) | Merah (`destructive`) |

#### Level 2: Kategori Bidang (`KategoriPelanggaran`)
Di dalam (atau beririsan dengan) setiap tingkatan, terdapat Kategori Bidang:
1. `KEHADIRAN SISWA` (poin 3 → 5 → 10 → 20)
2. `PAKAIAN & ATRIBUT` (poin 3 → 5)
3. `UPACARA BENDERA` (poin 5)
4. `KEGIATAN BELAJAR MENGAJAR` (poin 5 → 10 → 20)
5. `KETERTIBAN & KEAMANAN` (poin 5 → 10 → 15 → 20 → 25 → 30)
6. `ETIKA & PERILAKU` (poin 5 → 10 → 15 → 25 → 30 → 50)
7. `TEKNOLOGI DAN MEDIA SOSIAL` (poin 15 → 20 → 30)
8. `PELANGGARAN BERAT` (poin 10 → 25 → 50 → 70 → 75 → 80 → 100)

*(Catatan: Kategori legacy non-aktif dan kategori internal `MIGRASI` disembunyikan dari form input pelanggaran, namun tetap dipertahankan di database agar histori 2.905 laporan lama tetap utuh).*

#### Level 3: Daftar Item & Poin Pelanggaran (`DetailPelanggaran`)
- Diurutkan secara menaik (*ascending*) berdasarkan angka `poin` kemudian `nama`.
- **Alur UI Bertahap pada Form Lapor Pelanggaran**:
  1. **Pilih Siswa** → Menampilkan kartu ringkasan poin siswa saat ini & PoinMeter (`0 / 25 / 50 / 75`).
  2. **Langkah 1 (Filter Tingkatan / Kategori)**: User dapat memilih filter **Tingkatan** (`Semua`, `Ringan 1–10`, `Sedang 11–25`, `Berat 26–74`, `Sangat Berat 75–100`) dan memilih **Kategori Bidang** (sebagai *stepped selector* atau *accordion/tabs* bertingkat).
  3. **Langkah 2 (Pilih Item & Poin)**: Menampilkan daftar pelanggaran yang sesuai, dikelompokkan per sub-tier poin (misal: kelompok `+3 Poin`, `+5 Poin`, `+10 Poin`, `+20 Poin`), lengkap dengan badge poin di kanan.
  4. **Langkah 3 (Simulasi Dampak & Bukti)**: Menampilkan kalkulasi otomatis: `Poin Saat Ini (20) + Pelanggaran Ini (+15) = 35 Poin (Naik ke Level WASPADA / Melewati Ambang 25 - Memicu Pemanggilan Orang Tua)`.
- **Halaman Master Pelanggaran (WAKA)**:
  - Tampilan matriks/tree bertingkat: **Tingkatan → Kategori → Item Pelanggaran (Poin & Status Aktif/Nonaktif)**.
  - Kolom opsional `tingkat` pada `DetailPelanggaran` (atau dihitung otomatis dari rentang `poin` + dapat di-override di Master Data).

---

### 6.2 Functional Requirements (Per Modul)

1. **Autentikasi & Sesi (`internal/auth`)**
   - Verifikasi password bcrypt (`$2b$` / `$2a$`) terhadap tabel `User`.
   - Cookie JWT `kawal_session` (`HttpOnly`, `SameSite=Lax`, auto-detect `Secure`).
   - Enforsemen `limit_sekretaris_login`: maksimal 2 sesi aktif di `User.activeSessions` untuk role `SEKRETARIS`; WAKA dapat mereset sesi user kapan saja.
   - Update profil: ubah nama, username, password, dan unggah tanda tangan digital (`User.ttd` disimpan ke `/uploads/ttd/`).

2. **Dashboard Multi-Role & Pemilih Tahun Ajaran**
   - Pemilih Tahun Ajaran di topbar (`TahunAjaran.isActive` default; mode arsip baca-saja untuk TA nonaktif).
   - **WAKA / BK**: Ringkasan kehadiran sekolah hari ini, daftar kelas yang **belum mengisi absensi** hari ini/kemarin, grafik tren pelanggaran, antrean laporan `PENDING`, daftar siswa melewati ambang poin (`25/50/75`) & alfa (`3/5/7`), serta tombol **"Kirim Rekap Harian ke Grup WA Sekolah"**.
   - **WALAS**: Ringkasan kehadiran kelas perwalian, daftar siswa poin tertinggi & alfa di kelasnya.
   - **GURU**: Daftar jadwal mengajar hari ini dengan status jurnal per sesi (`Belum Diisi` / `Draft` / `Terkirim`).
   - **SEKRETARIS**: Status absensi kelas hari ini + tombol langsung "Isi Absensi Hari Ini".

3. **Absensi Harian & Rekap Matriks (`Absensi`)**
   - Input cepat satu kelas dengan `ToggleGroup` 5 status (`H`, `S`, `I`, `A`, `D`), tombol "Semua Hadir", dan sticky action bar di bawah.
   - Pengecekan hari libur (`HariLibur` per jenjang `ALL/X/XI/XII` serta pengaturan `libur_sabtu` & `libur_minggu`).
   - Peringatan konfirmasi (`AlertDialog`) apabila >30% siswa dalam satu kelas ditandai `Alfa`.
   - Pengiriman notifikasi WhatsApp otomatis (non-blocking goroutine) ke nomor WA Wali Kelas dan ID Grup WA Kelas (`CLASS_WA_GROUPS`) via Fonnte API.
   - **Rekap Absensi**: Matriks Bulanan (tanggal 1..31), Matriks Semester (Ganjil/Genap/1 Tahun Penuh), Cetak PDF/Print A4, dan Ekspor Excel.

4. **Jadwal Pelajaran, Jam Pelajaran & Jurnal Mengajar (`JadwalPelajaran`, `JurnalMengajar`, `JurnalDraft`)**
   - Pengaturan `JamPelajaran` (`SENIN-KAMIS` dan `JUMAT`, jam ke-n, rentang waktu, istirahat) & `MataPelajaran`.
   - Grid jadwal mingguan per Kelas dan per Guru + validasi anti-bentrok guru/kelas saat input + impor jadwal dari Excel.
   - Input Jurnal 3-langkah: Pilih sesi jadwal (atau kegiatan kustom di luar jadwal) → Isi materi, kegiatan, rencana aksi, foto kegiatan → Absensi siswa per jam pelajaran (menampilkan indikator status absensi harian siswa hari itu).
   - Autosave ke `JurnalDraft` (debounce 1.5 detik) dan **hapus draf otomatis** saat jurnal berhasil disimpan.
   - Anti-duplikat di backend Go: tolak penyimpanan jurnal ganda pada `(kelasId, guruId, mapelId, jamMulai, tanggal)` yang sama dalam jendela waktu berdekatan.
   - Matriks pemantauan keterisian jurnal harian per jam pelajaran untuk WAKA/Piket + ekspor Excel & cetak jurnal (`/jurnal/cetak`).

5. **Penilaian, Tujuan Pembelajaran (Materi) & Cetak Administrasi Guru**
   - CRUD `TujuanPembelajaran` (Lingkup Materi & Kode TP per mapel, tingkat kelas, semester).
   - CRUD `PenilaianKelas` (`FORMATIF`, `SUMATIF`, `PTS`, `PAS`) dan editor nilai siswa inline (`0–100`) dengan navigasi keyboard (`Tab`/`Enter`) dan simpan massal.
   - **Cetak Administrasi Guru (`/administrasi`)**: Menghasilkan dokumen siap cetak berisi Cover/Identitas, Daftar TP, Agenda Jurnal Pembelajaran, Matriks Kehadiran Siswa per Pertemuan, Rekap Nilai Formatif, Rekap Nilai Sumatif, dan Rekap Nilai Rapor Kurikulum Merdeka beserta deskripsi capaian otomatis.

6. **Kedisiplinan Bertingkat, Persetujuan, Remisi, Prestasi & Pemanggilan**
   - **Lapor Pelanggaran**: Pemilih bertingkat (Tingkatan → Kategori → Detail & Poin), upload multi-foto bukti, pratinjau lonjakan poin.
   - **Antrean Persetujuan (BK/WAKA)**: Setujui/Tolak tunggal & massal, edit laporan, sensor laporan (`isCensored`), hapus laporan. Saat disetujui: kirim WA ke Wali Kelas dan evaluasi otomatis ambang `PemanggilanSiswa` (`25/50/75`).
   - **Remisi Poin (`MasterRemisi`, `TransaksiRemisi`)**:
     - Remisi Kondisional manual oleh BK (potongan persentase atau poin tetap + upload bukti + proteksi anti-ganda).
     - Remisi Otomatis 30 hari tanpa pelanggaran (berjalan via background job harian Go dan tombol pemicu manual BK).
   - **Prestasi Siswa (`PrestasiSiswa`, `PrestasiSiswaAnggota`)**: Input prestasi Individu/Tim, tingkat (`KECAMATAN` s/d `INTERNASIONAL`), upload foto piagam & kegiatan, serta pembuatan transaksi remisi poin otomatis.
   - **Pemanggilan Siswa (`PemanggilanSiswa`)**: Daftar status panggilan orang tua (`PENDING` / `SELESAI`), cetak surat panggilan resmi ber-kop sekolah, dan unggah `suratPerjanjian`.

7. **Layanan Siswa (`PenangananSiswa`, `BimbinganKonseling`, `RujukanSiswa`)**
   - **Penanganan Siswa**: Pencatatan kasus, solusi, dan dokumen bukti oleh BK/WAKA.
   - **Rujukan BK**: Guru/Walas membuat rujukan masalah siswa (`PERILAKU`, `AKADEMIS`, `EMOSIONAL`, `SOSIAL`, `LAINNYA`); BK memperbarui status (`PENDING` → `DIPROSES` → `SELESAI`) dan mengisi `tindakLanjut`.
   - **Bimbingan Konseling**: Pencatatan bimbingan (`PRIBADI`, `SOSIAL`, `BELAJAR`, `KARIR`). Field `catatanRahasia` **di-strip di level struct/JSON serializer Go** untuk semua user selain role `BK` dan `WAKA`.

8. **Alumni Tracer Study & Layanan Publik PPID**
   - **Tracer Study Publik (`/alumni`)**: Verifikasi alumni dengan NIS/NISN & tanggal lahir, form dinamis 7 cabang `statusUtama`, autocomplete Kampus/Prodi (`/api/pddikti/search`), serta dashboard analitik & ekspor di `/rekap-alumni`.
   - **PPID Publik (`/ppid`) & Admin (`/rekap-ppid`)**: Form permohonan informasi (`PPID-6TNG/YYYY/XXXX`) dan pengajuan keberatan (`KEBERATAN-6TNG/YYYY/XXXX`) tanpa login dengan unggah identitas; panel verifikasi & tanggapan untuk WAKA/BK dengan masking NIK di tabel utama.

9. **Endpoint API Publik & Legacy Compatibility**
   - `GET /api/get_public_data.php`, `GET /api/get_public_data`, `GET /api/public_data`: Mendukung `?action=prestasi` dan `?action=stats` dengan struktur JSON & header CORS identik untuk website utama sekolah.
   - `GET /api/rencana-aksi` & `GET /api/jurnal/rencana-aksi`: Autentikasi token `RENCANA_AKSI_TOKEN`, filter tanggal/rentang/bulan/NIP/guruId.
   - `GET /api/jurnal/cetak-pdf`: Redirect kompatibel ke halaman cetak jurnal.
   - `GET /api/pddikti/search`: Pencarian PT & Prodi (hybrid live + dataset lokal).

---

### 6.3 Non-Functional Requirements & Design Constraints (`/impeccable`, `/antislop`, `/ponytail`)

1. **Visual & Theming (`shadcn/ui` Neutral Monochrome + `/impeccable` Product Register)**:
   - Menggunakan CSS Variables **OKLCH** standar `shadcn/ui` base color **Neutral / Zinc**.
   - **Light Mode sebagai default**, dengan toggle **Dark Mode** yang tersimpan di `localStorage` dan bekerja konsisten di seluruh halaman (`R-21`, `R-34`).
   - **Flat-by-default**: Pemisahan kontainer menggunakan border `1px solid` (`--border`) dan perbedaan warna permukaan (`--background` vs `--muted`/`--card`), tanpa drop shadow berlebih, tanpa glassmorphism berlebih, tanpa side-stripe border tebal, dan tanpa teks gradien.
   - **Kontras WCAG AA (`R-25`)**: Rasio kontras teks utama minimal `4.5:1` di kedua tema. Angka tabel, poin, jam, dan NIS wajib memakai `tabular-nums`.
2. **Aturan `/antislop` (Mode: `DURING`)**:
   - **Dials**: `ENERGY 1 (Calm Institutional)` / `RHYTHM 1 (Predictable High-Density Grid)` / `MOTION 1 (150-200ms State & Focus Transitions Only)`.
   - **Hard Gates**: Tidak ada karakter em-dash di teks UI yang ditulis baru (`R-02`), mobile layout bebas horizontal overflow dengan tap target minimal `44px` (`h-11`) pada kontrol input mobile (`R-03`), setiap halaman data wajib memiliki *Loading State* (Skeleton), *Empty State*, dan *Error State* (`R-27`), seluruh tombol/link memiliki fungsi nyata (`R-26`), serta aksesibilitas keyboard & focus ring terlihat jelas (`R-32`, `R-39`).
3. **Prinsip `/ponytail` (Arsitektur Go & React yang Ringkas & Tepat Guna)**:
   - Backend Go menggunakan `go-chi/chi/v5`, `jackc/pgx/v5`, `golang.org/x/crypto/bcrypt`, `golang-jwt/jwt/v5`, dan `xuri/excelize/v2` dengan layer yang datar dan mudah dibaca (`cmd/kawal`, `internal/db`, `internal/auth`, `internal/handlers`, `internal/services`, `web`).
   - Tanpa generator berlapis yang menambah friksi build; query SQL ditulis langsung secara aman (parameterized queries dengan `pgx/v5`) terhadap skema PostgreSQL yang sudah ada.
   - Zona waktu penyimpanan tetap UTC di database dan seluruh kalkulasi batas hari menggunakan `Asia/Jakarta` (WIB).

---

## 7. Acceptance Criteria

- [ ] **AC-01 (Database & Restore)**: File `backup_kawal_20261129_025053.sql` berhasil di-restore ke PostgreSQL lokal tanpa kehilangan satu pun baris data (`1.136` siswa, `95.442` absensi, `131.412` jurnal absensi, `2.905` laporan pelanggaran, `92` user), dan seluruh hash password bcrypt lama dapat digunakan login di backend Go.
- [ ] **AC-02 (Build & Single Binary)**: Frontend React + Vite + shadcn/ui di `Kawal-Golang/web` dapat di-build ke `web/dist` dan di-compile bersama backend Go menjadi satu binary `bin/kawal` yang melayani SPA, API `/api/*`, dan static `/uploads/*`.
- [ ] **AC-03 (UI Neutral & Theme Toggle)**: Seluruh halaman menggunakan komponen `shadcn/ui` dengan palet Neutral/Zinc monochrome, default Light Mode, dan ketika di-toggle ke Dark Mode seluruh tabel, form, badge status, dan dialog memiliki kontras minimal 4.5:1 tanpa layout yang pecah.
- [ ] **AC-04 (Pelanggaran Bertingkat)**: Pada form Lapor Pelanggaran dan halaman Master Kesiswaan, pelanggaran tampil secara bertahap menurut **Tingkatan (`Ringan 1–10`, `Sedang 11–25`, `Berat 26–74`, `Sangat Berat 75–100`) → Kategori Bidang → Item & Poin**, dengan simulasi poin netto dan indikator ambang `25/50/75`.
- [ ] **AC-05 (Anti-Duplikat & Cleanup Draft)**: Pengiriman jurnal mengajar menghapus `JurnalDraft` terkait secara transaksional, serta menolak request duplikat pada sesi jadwal dan tanggal yang sama.
- [ ] **AC-06 (Privasi & RBAC Server-Side)**: Request API ke endpoint Bimbingan Konseling oleh role selain `BK` dan `WAKA` tidak pernah mengembalikan isi field `catatanRahasia` di payload JSON; `SEKRETARIS` hanya dapat mengakses dan menyimpan absensi kelasnya sendiri pada hari ini.
- [ ] **AC-07 (Kompatibilitas Integrasi)**: Endpoint `/api/get_public_data.php`, `/api/rencana-aksi`, `/api/pddikti/search`, cetak administrasi guru, impor/ekspor Excel, dan pengiriman notifikasi WhatsApp Fonnte berjalan sesuai kontrak sistem lama.
- [ ] **AC-08 (Responsivitas Mobile 360px)**: Halaman Absensi Harian, Jurnal Mengajar, dan Lapor Pelanggaran diuji pada viewport mobile (360px) tanpa horizontal overflow dan dengan tinggi tombol aksi minimal 44px.

---

## 8. Out of Scope (Untuk Iterasi Ini)

- Penghapusan paksa atau penggabungan destruktif atas 2.905 histori `LaporanPelanggaran` lama dan 310 item `MIGRASI` (data historis dibiarkan utuh; penataan bertingkat diterapkan pada item aktif dan pengelompokan UI/query).
- Pembuatan aplikasi mobile native (Android/iOS) terpisah (digantikan oleh desain web responsif mobile-first & PWA).
- Integrasi pembayaran atau modul akademik di luar lingkup skema database Kawal yang ada.
