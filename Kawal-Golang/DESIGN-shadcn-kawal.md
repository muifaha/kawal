# DESIGN.md — Kawal (SMAN 6 Tangerang)

Desain UI berbasis **shadcn/ui** yang dipetakan dari skema database `backup_kawal_20261129`.
Dokumen ini adalah titik awal: nama halaman, komponen, dan aturan UX diturunkan dari tabel, enum, dan temuan audit data.

> **Stack:** Backend **Go** (chi + pgx + sqlc) dengan frontend **React SPA (Vite)** yang di-embed ke binary lewat `go:embed`. UI memakai Tailwind CSS + shadcn/ui + react-hook-form + zod + TanStack (Query, Table). Database PostgreSQL. Bagian 3 dan 12 menjelaskan setup dan struktur proyeknya.

---

## 1. Ringkasan Produk

Kawal adalah sistem sekolah untuk:

| Domain | Tabel utama |
|---|---|
| Kehadiran harian | `Absensi` |
| Jurnal mengajar & absensi per jam | `JurnalMengajar`, `JurnalAbsensi`, `JurnalDraft`, `JadwalPelajaran` |
| Penilaian | `PenilaianKelas`, `PenilaianSiswa`, `TujuanPembelajaran` |
| Kedisiplinan (poin) | `LaporanPelanggaran`, `DetailPelanggaran`, `KategoriPelanggaran` |
| Remisi (pengurangan poin) | `TransaksiRemisi`, `MasterRemisi`, `PrestasiSiswa` |
| Pemanggilan orang tua | `PemanggilanSiswa` |
| Layanan siswa | `PenangananSiswa`, `BimbinganKonseling`, `RujukanSiswa` |
| Alumni | `TracerStudy` |
| Layanan informasi publik | `PpidPermohonan`, `PpidKeberatan` |
| Master & pengaturan | `User`, `Siswa`, `Kelas`, `SiswaKelas`, `TahunAjaran`, `MataPelajaran`, `HariLibur`, `AppSetting` |

Skala data (untuk keputusan performa UI): ±1.136 siswa, 35 kelas, 92 user, ±95 ribu baris absensi, ±131 ribu baris absensi jurnal, ±2.900 laporan pelanggaran.

## 2. Prinsip Desain

1. **Mobile-first untuk input harian.** Sekretaris, guru, dan piket mengisi absensi/jurnal dari ponsel. Dashboard dan laporan boleh desktop-first.
2. **Satu tugas utama per layar.** Role hanya melihat menu yang relevan.
3. **Cegah kesalahan sebelum terjadi.** Audit data menemukan duplikat jurnal, remisi ganda, dan absensi bolong. UI harus mencegahnya (lihat bagian 10).
4. **Status selalu berwarna + berikon + berteks.** Tidak mengandalkan warna saja.
5. **Angka poin selalu punya konteks.** Tampilkan poin bersama ambang (25/50/75), bukan angka mentah.
6. **Privasi default.** Catatan konseling, NIK PPID, dan bukti pelanggaran disembunyikan kecuali role berhak.

## 3. Stack & Setup

### 3.1 Pilihan teknologi

| Lapisan | Pilihan | Catatan |
|---|---|---|
| Frontend | Vite + React + TypeScript | Build statis ke `web/dist`, di-embed ke binary Go |
| UI | Tailwind CSS v4 + shadcn/ui | Mendukung Vite secara resmi |
| Routing | TanStack Router (atau React Router) | Pengganti App Router Next.js |
| Data fetching | TanStack Query | Cache, refetch, status loading, optimistic update |
| Tabel & form | TanStack Table, react-hook-form, zod | |
| Kontrak API | `api/openapi.yaml` → `openapi-typescript` + `openapi-fetch` | Tipe TS otomatis dari API Go |
| Backend | Go + `chi` | Router ringan, idiomatis |
| Akses DB | `pgx` + `sqlc` | Query SQL aman tipe, cocok dengan skema yang ada |
| Migrasi | `goose` atau `atlas` | Skema dimulai dari dump yang ada (baseline) |
| Password | `golang.org/x/crypto/bcrypt` | Hash lama berawalan `$2b$` bisa langsung diverifikasi |
| Tugas terjadwal | `robfig/cron` atau goroutine ticker | Remisi otomatis, pembersihan draf |

### 3.2 Setup frontend (folder `web/`)

```bash
npm create vite@latest web -- --template react-ts
cd web
npm install tailwindcss @tailwindcss/vite
npm install -D @types/node
# tambahkan alias "@" -> ./src di vite.config.ts dan tsconfig, lalu:
npx shadcn@latest init
npx shadcn@latest add sidebar button input textarea label select checkbox switch \
  radio-group toggle-group tabs card badge avatar separator skeleton alert alert-dialog \
  dialog sheet drawer popover command calendar dropdown-menu table form tooltip \
  progress sonner breadcrumb pagination scroll-area collapsible chart
```

Dependensi tambahan: `@tanstack/react-router`, `@tanstack/react-query`, `@tanstack/react-table`, `@tanstack/react-virtual`, `react-hook-form`, `@hookform/resolvers`, `zod`, `date-fns` (locale `id`), `lucide-react`, `recharts`, `openapi-fetch`, dan `openapi-typescript` (dev).

`vite.config.ts`: proxy ke Go saat development agar hot reload tetap jalan.

```ts
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  server: {
    proxy: {
      "/api": "http://localhost:8080",
      "/uploads": "http://localhost:8080",
    },
  },
});
```

### 3.3 Embed ke binary Go

`web/embed.go`:

```go
package web

import (
	"embed"
	"io/fs"
	"net/http"
	"path"
	"strings"
)

//go:embed all:dist
var dist embed.FS

// Handler melayani file statis dan fallback ke index.html (SPA).
func Handler() http.Handler {
	sub, _ := fs.Sub(dist, "dist")
	files := http.FileServerFS(sub)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if p == "" {
			p = "index.html"
		}
		if _, err := fs.Stat(sub, p); err != nil {
			r.URL.Path = "/" // rute SPA -> index.html
		}
		if strings.HasPrefix(p, "assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		files.ServeHTTP(w, r)
	})
}
```

Perutean di `router.go`:

```go
r := chi.NewRouter()
r.Route("/api", func(api chi.Router) { /* handler + middleware auth */ })
r.Handle("/uploads/*", uploadsHandler)   // dilayani dari disk, bukan di-embed
r.Handle("/*", web.Handler())            // frontend SPA
```

Aturan penting:

- **`uploads/` tidak di-embed.** Isinya berubah saat aplikasi berjalan (foto jurnal, TTD, piagam, bukti). Layani dari disk atau volume dan sertakan dalam backup terpisah dari dump SQL.
- File di `/assets/*` memakai hash nama dari Vite, jadi aman di-cache lama. `index.html` harus `no-cache` agar versi baru langsung terpakai.
- **Autentikasi:** cookie sesi `HttpOnly`, `Secure`, `SameSite=Lax`, ditambah token CSRF untuk request yang mengubah data. Kolom `User.activeSessions` dipakai untuk membatasi dan mencabut sesi.
- Halaman PPID publik tidak memakai sesi; beri rate limit dan validasi ukuran unggahan.

## 4. Design Tokens

### 4.1 Warna (CSS variables shadcn, `globals.css`)

```css
:root {
  --background: 0 0% 100%;
  --foreground: 222 47% 11%;
  --card: 0 0% 100%;
  --card-foreground: 222 47% 11%;
  --primary: 221 83% 45%;          /* biru sekolah */
  --primary-foreground: 0 0% 100%;
  --secondary: 210 40% 96%;
  --muted: 210 40% 96%;
  --muted-foreground: 215 16% 40%;
  --accent: 210 40% 94%;
  --destructive: 0 72% 46%;
  --border: 214 32% 91%;
  --ring: 221 83% 45%;
  --radius: 0.625rem;

  /* Semantik domain */
  --hadir: 142 71% 35%;
  --sakit: 38 92% 45%;
  --izin: 199 89% 40%;
  --alfa: 0 72% 46%;
  --dispensasi: 262 60% 52%;
}
.dark {
  --background: 222 47% 7%;
  --foreground: 210 40% 98%;
  --card: 222 47% 10%;
  --primary: 217 91% 65%;
  --muted: 217 33% 17%;
  --muted-foreground: 215 20% 70%;
  --border: 217 33% 20%;
  --hadir: 142 60% 50%;
  --sakit: 38 92% 60%;
  --izin: 199 89% 60%;
  --alfa: 0 80% 65%;
  --dispensasi: 262 80% 75%;
}
```

### 4.2 Pemetaan enum → tampilan

**`AttendanceStatus`** (juga dipakai `JurnalAbsensi.status`)

| Kode | Label | Warna | Ikon lucide |
|---|---|---|---|
| H | Hadir | `--hadir` | `CheckCircle2` |
| S | Sakit | `--sakit` | `Thermometer` |
| I | Izin | `--izin` | `FileText` |
| A | Alfa | `--alfa` | `XCircle` |
| D | Dispensasi | `--dispensasi` | `BadgeCheck` |

**`ViolationStatus`**: `PENDING` (outline kuning, `Clock`), `APPROVED` (solid hijau, `Check`), `REJECTED` (solid merah, `X`).

**`TingkatPrestasi`**: KECAMATAN → KOTA → PROVINSI → NASIONAL → INTERNASIONAL, tampil sebagai badge dengan intensitas warna naik.

**Level poin** (ambang dibaca dari `AppSetting.threshold_1/2/3`, bukan hardcode):

| Poin netto | Level | Warna |
|---|---|---|
| < 25 | Aman | hijau |
| 25–49 | Waspada | kuning |
| 50–74 | Peringatan | oranye |
| ≥ 75 | Kritis | merah |

Alfa: ambang `threshold_alfa_1/2/3` = 3/5/7 kali, dengan skema warna yang sama.

### 4.3 Tipografi & spasi

- Font: Inter (UI), `tabular-nums` untuk semua angka (poin, NIS, jam).
- Skala: judul halaman `text-2xl font-semibold`, judul kartu `text-base font-medium`, isi `text-sm`, caption `text-xs text-muted-foreground`.
- Spasi kelipatan 4px. Padding halaman `p-4 md:p-6`. Gap antar kartu `gap-4`.
- Target sentuh minimum 44px pada layar mobile (`h-11` untuk tombol dan baris daftar siswa).

## 5. Role & Navigasi

Enum `Role`: `BK`, `WALAS`, `GURU`, `WAKA`, `OSIS`, `SEKRETARIS`, `PIKET`, `PEMBINA_OSIS`.
Matriks di bawah adalah **usulan** yang diturunkan dari pola data; konfirmasi dengan aturan sekolah.

| Menu | SEKRETARIS | GURU | WALAS | BK | WAKA | PIKET | OSIS / PEMBINA |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Dashboard | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Absensi harian | ✓ (kelas sendiri) | – | ✓ (lihat) | ✓ | ✓ | ✓ | – |
| Jurnal mengajar | – | ✓ | ✓ | – | ✓ (lihat) | – | – |
| Jadwal | – | ✓ (milik sendiri) | ✓ | – | ✓ (kelola) | ✓ (lihat) | – |
| Penilaian | – | ✓ | ✓ | – | ✓ (lihat) | – | – |
| Lapor pelanggaran | – | – | ✓ | ✓ | ✓ | ✓ | ✓ |
| Persetujuan pelanggaran | – | – | – | ✓ | ✓ | – | – |
| Remisi & Prestasi | – | – | ✓ | ✓ | ✓ | – | ✓ (prestasi) |
| Pemanggilan | – | – | ✓ (lihat) | ✓ | ✓ | – | – |
| Konseling & Rujukan | – | – | ✓ (rujuk) | ✓ | ✓ (ringkas) | – | – |
| Tracer Study | – | – | – | ✓ | ✓ | – | – |
| PPID (admin) | – | – | – | – | ✓ | – | – |
| Master data & Pengaturan | – | – | – | – | ✓ | – | – |

Catatan data: ada user WALAS tanpa kelas dan 32 SEKRETARIS terhubung 1:1 ke kelas (`Kelas.sekretarisId` unik). Menu "Absensi" sekretaris harus otomatis terkunci ke kelasnya. Pembatasan ini ditegakkan di backend Go (query selalu difilter dengan `Kelas.sekretarisId` / `walasId` milik user), bukan hanya di UI.

## 6. Layout Aplikasi

Gunakan komponen `Sidebar` shadcn.

```
┌──────────────┬──────────────────────────────────────────────┐
│ ▣ Kawal      │ Breadcrumb              [TA 2026/2027 ▾] [🔔] [👤] │
│ SMAN 6 Tng   ├──────────────────────────────────────────────┤
│              │  Judul Halaman                    [+ Aksi]   │
│ Dashboard    │  ─────────────────────────────────────────── │
│ Kehadiran  ▸ │  Filter bar (kelas • tanggal • status)       │
│ Pembelajaran▸│  ┌────────────────────────────────────────┐  │
│ Kedisiplinan▸│  │ Konten (Card / DataTable)              │  │
│ Layanan    ▸ │  └────────────────────────────────────────┘  │
│ Master     ▸ │                                              │
│ ──────────── │                                              │
│ ⚙ Pengaturan │                                              │
└──────────────┴──────────────────────────────────────────────┘
```

- **Desktop:** sidebar tetap, dapat diciutkan ke ikon.
- **Mobile:** sidebar menjadi `Sheet`; untuk SEKRETARIS, GURU, dan PIKET tambahkan **bottom tab bar** (3–4 item: Beranda, Absensi/Jurnal, Riwayat, Profil).
- **Pemilih Tahun Ajaran** di topbar (`Select`), default `TahunAjaran.isActive`. Data TA nonaktif tampil dengan banner "Mode arsip, hanya baca".

## 7. Halaman per Modul

### 7.1 Dashboard (per role)

| Role | Kartu utama |
|---|---|
| WAKA/BK | Kehadiran hari ini (donut), siswa melewati ambang poin, laporan PENDING, pemanggilan aktif |
| WALAS | Kehadiran kelas hari ini, siswa berpoin tertinggi, alfa ≥3 |
| SEKRETARIS | Status absensi hari ini (belum/sudah), tombol besar "Isi Absensi" |
| GURU | Jadwal mengajar hari ini + status jurnal tiap jam (belum/draft/terkirim) |

Komponen: `Card`, `Chart` (recharts), `Progress`, `Badge`, `Alert`.

**Alert kelengkapan data** (WAKA): daftar kelas yang belum mengisi absensi hari berjalan dan hari kerja sebelumnya. Ini langsung menjawab temuan absensi bolong.

### 7.2 Absensi Harian (`Absensi`)

Tujuan: sekretaris mengisi status 1 kelas per hari dalam waktu < 1 menit.

```
┌ Absensi • XI D2 • Senin, 30 Nov 2026 ───────────────┐
│ ⚠ Belum disimpan                  Hadir 34 · Tdk hadir 2 │
│ [Semua Hadir]                                        │
│ ┌──────────────────────────────────────────────────┐ │
│ │ 1  AHMAD FAUZI        [H][S][I][A][D]            │ │
│ │ 2  BUNGA LESTARI      [H][S][I][A][D]            │ │
│ └──────────────────────────────────────────────────┘ │
│            [ Simpan Absensi ] (sticky bawah)         │
└──────────────────────────────────────────────────────┘
```

- `ToggleGroup type="single"` 5 opsi per baris, default **H**; tombol "Semua Hadir" lalu hanya ubah pengecualian.
- Sticky footer berisi ringkasan dan tombol simpan.
- `Calendar` di `Popover` untuk pindah tanggal. Hari Sabtu/Minggu dan tanggal `HariLibur` tampil nonaktif + keterangan libur. Libur berjenjang (`HariLibur.jenjang`) hanya memblokir kelas jenjang tersebut.
- Constraint unik `(siswaId, tanggal)`: gunakan upsert, tampilkan mode "Edit" jika sudah ada data.
- Siswa berstatus bukan AKTIF tidak ikut daftar.
- Banner hari sebelumnya yang belum terisi: "Absensi Kamis 26 Nov belum diisi — Isi sekarang".

### 7.3 Jadwal Pelajaran (`JadwalPelajaran`, `JamPelajaran`)

- Tampilan grid mingguan (hari 1–5 × jam 1–9), tab per **Kelas** / **Guru**.
- Sel = `Card` kecil berisi kode mapel + guru/kelas, diberi warna per mapel.
- Form tambah/ubah (`Dialog`) memvalidasi **bentrok guru** dan **bentrok kelas** secara real-time sebelum simpan. Ada 4 bentrok guru di data saat ini.
- `JamPelajaran` kosong: sediakan halaman "Pengaturan Jam" (tabel `hariTipe`, `jamKe`, `waktuMulai`, `waktuSelesai`, `isIstirahat`) agar jam ke-n tampil sebagai rentang waktu.

### 7.4 Jurnal Mengajar (`JurnalMengajar`, `JurnalAbsensi`, `JurnalDraft`)

Alur 3 langkah dalam satu halaman (`Tabs` atau stepper):

1. **Pilih sesi:** daftar jadwal hari ini (kartu), status tiap jam: Belum / Draft / Terkirim.
2. **Isi jurnal:** `namaJurnal`, `kegiatan` (`Textarea`), `rencanaAksi`, unggah foto (+ `fotoKeterangan`).
3. **Absensi per jam:** daftar siswa dengan toggle H/S/I/A/D. Siswa yang Alfa/Sakit/Izin di absensi harian diberi **penanda "Absensi harian: A"** agar guru sadar konteksnya.

Perilaku penting:
- **Autosave draft** ke `JurnalDraft` (debounce 1,5 dtk), indikator "Tersimpan 10:42".
- Setelah kirim, **draft dihapus** (saat ini 448 draf menumpuk).
- Tombol kirim dinonaktifkan sambil memproses; tampilkan `Spinner` dan cegah klik ganda.
- **Jurnal manual (tanpa jadwal):** tersedia lewat tombol sekunder "Jurnal di luar jadwal". Peringatkan jika ada jurnal dengan kelas, guru, mapel, jam, dan tanggal yang sama.
- Hari libur atau PJJ: tampilkan `Alert` informatif sesuai `HariLibur.keterangan`.

### 7.5 Penilaian (`PenilaianKelas`, `PenilaianSiswa`, `TujuanPembelajaran`)

- Daftar penilaian per kelas/mapel (`Table`), badge **Formatif** / **Sumatif**, progress "terisi 34/37".
- Editor nilai berupa tabel yang bisa diedit inline (`Input type=number`, 0–100, validasi zod), navigasi dengan Tab/Enter, simpan massal.
- Pemilih TP: `Combobox` (`Command` + `Popover`) mengambil dari `TujuanPembelajaran` berdasarkan guru/mapel/tingkat/semester.

### 7.6 Kedisiplinan

**a. Lapor Pelanggaran** (`LaporanPelanggaran`)
- `Sheet` dari kanan (desktop) / `Drawer` bawah (mobile).
- Langkah: cari siswa (`Command`, cari nama/NIS) → pilih kategori → pilih detail (poin tampil di samping) → catatan → unggah bukti (multi, `bukti text[]`).
- Hanya `DetailPelanggaran.isActive = true` yang bisa dipilih. Kategori lama tidak muncul di form.
- Setelah memilih siswa, tampilkan **kartu ringkas poin saat ini** dan dampak penambahan ("45 → 60 poin, melewati ambang 50").
- Tombol kirim memakai penanda anti-ganda (lihat bagian 10).

**b. Antrean Persetujuan** (WAKA/BK)
- `Table` laporan PENDING dengan aksi cepat Setujui/Tolak (`AlertDialog` untuk tolak + alasan di `notes`).
- Aksi massal lewat checkbox. Menampilkan pelapor, tanggal, bukti (thumbnail → `Dialog` galeri).

**c. Profil Poin Siswa**
- Header: nama, kelas, NIS, **PoinMeter** (bar bersegmen dengan penanda 25/50/75).
- Tab: Riwayat Pelanggaran • Remisi • Pemanggilan • Prestasi • Absensi.
- Rumus ditampilkan eksplisit: `Poin netto = total pelanggaran disetujui − total remisi`.

**d. Rekap/Laporan**
- Filter kelas, rentang tanggal, kategori; ekspor PDF/Excel; cetak A4 dengan kop `school_header`.
- Karena kategori lama/baru bercampur, rekap harus mengelompokkan lewat tabel pemetaan kategori (lihat bagian 11).

### 7.7 Remisi & Prestasi

- **Master Remisi** (`MasterRemisi`): tabel dengan kolom `jenis` (Otomatis/Kondisional), `tipePengurangan` (Persentase/Poin Tetap), nilai, `hariTanpaPelanggaran`, `Switch` aktif. Form wajib memilih salah satu tipe, tidak boleh mengisi persentase dan poin tetap sekaligus.
- **Transaksi Remisi:** daftar kronologis; remisi otomatis berlabel "Sistem", kondisional berlabel nama approver.
- **Prestasi** (`PrestasiSiswa` + `PrestasiSiswaAnggota`): form dengan `RadioGroup` Individu/Tim. Jika Tim, tampilkan `namaTim` dan multi-pilih anggota (`Command` multi). Upload piagam dan foto kegiatan. Pratinjau poin remisi otomatis sesuai `tingkat`. Peringatkan jika `isRemisiOtomatis` aktif tetapi poin = 0.

### 7.8 Pemanggilan Siswa (`PemanggilanSiswa`)

- Kanban sederhana 3 kolom: **Perlu Dipanggil** (PENDING) → **Proses** → **Selesai**, atau `Table` dengan filter status.
- Setiap kartu: siswa, ambang tercapai (25/50/75), tanggal, tombol "Cetak surat panggilan", unggah `suratPerjanjian`, tombol "Tandai selesai" (mengisi `resolvedAt`).
- Alert di dashboard saat ada siswa yang melewati ambang tetapi belum punya pemanggilan.

### 7.9 Layanan Siswa

- **Penanganan** (`PenangananSiswa`): timeline per siswa (kasus, solusi, bukti, petugas).
- **Bimbingan Konseling** (`BimbinganKonseling`): `catatanRahasia` ditampilkan hanya untuk BK pembimbing (blur + ikon gembok untuk role lain, **bukan** sekadar disembunyikan di CSS; handler Go tidak menyertakan field ini di respons untuk role selain pembimbing).
- **Rujukan** (`RujukanSiswa`): form + status (PENDING → proses → selesai) + `tindakLanjut`.

### 7.10 Tracer Study (`TracerStudy`)

- Formulir bercabang berdasarkan `statusUtama` (Bekerja / Kuliah / Wirausaha / Pelatihan / Mencari kerja / lainnya). Gunakan `Tabs` atau stepper agar hanya blok yang relevan tampil.
- Ringkasan: chart distribusi status, bidang pekerjaan, penilaian fasilitas dan BKK.

### 7.11 PPID (publik + admin)

- **Publik** (tanpa login): halaman form permohonan dan keberatan, dengan nomor registrasi (`PPID-6TNG/2026/0001`), unggah identitas, cek status memakai nomor registrasi.
- **Admin:** tabel permohonan (status, kategori pemohon, tenggat), detail di `Sheet`, kolom `tanggapan`.
- NIK dan kontak dimasking (`•••• 1234`) di daftar; tampil penuh hanya di detail untuk role berhak.

### 7.12 Master Data & Pengaturan

- **Siswa:** tabel dengan pencarian, filter kelas/status, impor Excel (pratinjau + laporan error per baris). Kolom `NISN` dan `tanggalLahir` ditandai "belum diisi" (badge kuning) agar mudah dilengkapi.
- **Kelas & Siswa Kelas:** penempatan walas, BK, sekretaris; tampilan drag-and-drop pindah kelas opsional.
- **Tahun Ajaran:** hanya satu `isActive`; pergantian semester (`semesterAktif`) lewat `AlertDialog` konfirmasi. TA uji coba bisa ditandai "Arsip".
- **Hari Libur:** kalender bulanan + daftar, dengan pilihan jenjang (ALL/X/XI/XII).
- **User:** tabel + dialog; role menentukan kolom wajib (NIP, nomor WA, TTD).
- **Pengaturan Aplikasi** (`AppSetting`): form berkelompok di `Tabs`: Identitas Sekolah (nama, alamat, logo, kop), Pejabat (kepsek, waka + NIP), Ambang Poin & Alfa, Cetak (`print_paper_size`), Akses (`libur_sabtu`, `libur_minggu`, `limit_sekretaris_login`).

## 8. Komponen Reusable

| Komponen | Dibangun dari | Dipakai di |
|---|---|---|
| `DataTable` | `Table` + TanStack (sort, filter, paging, kolom, ekspor) | semua daftar |
| `StatusBadge` | `Badge` + peta enum (bagian 4.2) | absensi, laporan, prestasi |
| `AttendanceToggle` | `ToggleGroup` 5 opsi | absensi harian, jurnal |
| `StudentPicker` | `Popover` + `Command` (pencarian server-side, debounce) | lapor, remisi, prestasi, konseling |
| `PoinMeter` | `Progress` kustom + penanda ambang | profil siswa, dashboard |
| `ClassSelect` | `Select` terkelompok per tingkat (X/XI/XII) | filter di mana-mana |
| `DateField` | `Popover` + `Calendar` (locale id, tandai libur) | semua form tanggal |
| `FileUploader` | input + dropzone + pratinjau + hapus | bukti, foto jurnal, piagam |
| `ConfirmDialog` | `AlertDialog` | hapus, tolak, ganti TA |
| `EmptyState` | ikon + teks + tombol aksi | semua daftar kosong |
| `PageHeader` | judul + breadcrumb + aksi | semua halaman |
| `StickyActionBar` | footer menempel | absensi, jurnal, penilaian |
| `RoleGate` | wrapper klien untuk menyembunyikan menu/tombol (kosmetik; otorisasi sebenarnya di handler Go) | menu, tombol aksi |

Daftar siswa lebih dari ±50 baris memakai **virtualisasi** (TanStack Virtual) agar tetap mulus di ponsel.

## 9. Pola Form & Validasi

- Semua form: `react-hook-form` + `zod` + komponen `Form` shadcn.
- Kontrak request/response didefinisikan di `api/openapi.yaml`; tipe TypeScript dihasilkan otomatis. Validasi zod di frontend harus selaras dengan validasi di Go.
- Validasi turunan dari database:
  - `Siswa.nis` unik, `nisn` unik (boleh kosong).
  - `Absensi (siswaId, tanggal)` unik, `SiswaKelas (siswaId, tahunAjaranId)` unik.
  - `PenilaianSiswa.nilai` 0–100; `jamMulai ≤ jamSelesai`; `hari` 1–5.
  - `PrestasiSiswa`: jika `jenisKepesertaan = TIM` maka `namaTim` wajib dan anggota ≥ 2.
  - `MasterRemisi`: persentase 1–100 **atau** poin tetap > 0 sesuai `tipePengurangan`.
- Pesan galat berbahasa Indonesia, spesifik, dan diletakkan di bawah field (`FormMessage`).
- Notifikasi hasil aksi memakai `sonner` (toast); aksi destruktif memakai `AlertDialog`, bukan toast.

## 10. UX yang Mencegah Masalah Data

Bagian ini langsung berasal dari temuan audit database.

| Temuan | Aturan UI |
|---|---|
| Jurnal manual terduplikasi (sampai 7 salinan) | Tombol kirim `disabled` + spinner saat proses; kirim `idempotency key` per sesi form; cek duplikat di server dan tampilkan "Jurnal serupa sudah ada pada 10:42" |
| Remisi kondisional ganda (selisih 51 detik) | Sama seperti di atas + `AlertDialog` konfirmasi "Berikan remisi 5 poin kepada X?" |
| Absensi tidak terisi (26–27 Nov, beberapa kelas) | Banner "Belum diisi" per kelas/hari; dashboard WAKA menampilkan daftar kelas kosong |
| Lonjakan alfa mencurigakan | Saat simpan dengan >30% Alfa dalam satu kelas, tampilkan peringatan konfirmasi |
| Draf jurnal menumpuk | Hapus otomatis setelah kirim; draf >30 hari ditandai kedaluwarsa |
| Kategori pelanggaran lama vs baru | Form hanya menampilkan item aktif; halaman admin menyediakan "Gabungkan kategori" |
| Siswa/kelas uji coba | Badge "Uji coba"; disembunyikan dari pemilih default dan laporan resmi |
| Pemanggilan tidak terpicu | Dashboard memuat daftar siswa yang melewati ambang tanpa pemanggilan, dengan tombol "Buat pemanggilan" |
| File hanya berupa path `/uploads/...` | `FileUploader` menampilkan placeholder "File tidak ditemukan" saat gambar gagal dimuat, bukan ikon rusak |

## 11. Data Master yang Perlu Dirapikan Sebelum UI Dirilis

1. Gabungkan `KategoriPelanggaran` huruf campuran vs kapital, dan nonaktifkan duplikat `DetailPelanggaran`.
2. Hapus/arsipkan TA "Uji Coba", 3 kelas kosong, dan siswa "Tes".
3. Isi `NISN` dan `tanggalLahir` siswa yang sebenarnya.
4. Isi tabel `JamPelajaran`.
5. Hubungkan WALAS yang belum punya kelas.

Tanpa langkah ini, filter, rekap, dan dropdown akan menampilkan data ganda atau membingungkan.

## 12. Struktur Proyek

```
kawal/
├─ cmd/kawal/main.go            # entry point, load config, jalankan server + cron
├─ internal/
│  ├─ http/
│  │  ├─ router.go
│  │  ├─ middleware/            # auth, rbac, csrf, rate limit, logging
│  │  └─ handlers/              # absensi, jurnal, disiplin, remisi, ...
│  ├─ auth/                     # sesi, bcrypt, login
│  ├─ rbac/                     # matriks role -> izin
│  ├─ service/                  # aturan bisnis (poin, remisi, pemanggilan, jadwal)
│  ├─ jobs/                     # remisi otomatis, bersihkan draf, cek kelengkapan absensi
│  └─ db/                       # kode hasil sqlc
├─ db/
│  ├─ migrations/               # goose/atlas, 0001 = baseline dari dump
│  ├─ queries/*.sql             # sumber sqlc
│  └─ sqlc.yaml
├─ api/openapi.yaml             # sumber kebenaran kontrak API
├─ web/
│  ├─ embed.go
│  ├─ package.json  vite.config.ts  components.json
│  └─ src/
│     ├─ main.tsx
│     ├─ routes/
│     │  ├─ _app/               # layout dengan sidebar + topbar
│     │  │  ├─ dashboard/
│     │  │  ├─ absensi/
│     │  │  ├─ jadwal/
│     │  │  ├─ jurnal/
│     │  │  ├─ penilaian/
│     │  │  ├─ disiplin/{lapor,persetujuan,siswa.$id,rekap}/
│     │  │  ├─ remisi/  prestasi/  pemanggilan/
│     │  │  ├─ layanan/{penanganan,konseling,rujukan}/
│     │  │  ├─ tracer-study/
│     │  │  ├─ ppid/
│     │  │  └─ master/{siswa,kelas,tahun-ajaran,libur,user,pengaturan}/
│     │  ├─ login.tsx
│     │  └─ ppid-publik/        # tanpa login
│     ├─ components/ui/         # hasil shadcn add
│     ├─ components/kawal/      # StatusBadge, PoinMeter, StudentPicker, dll.
│     ├─ lib/api/               # klien openapi-fetch + tipe hasil generate
│     ├─ lib/schemas/           # zod untuk form
│     └─ styles/globals.css
├─ uploads/                     # volume, tidak di-embed
└─ Makefile
```

`Makefile` minimal:

```make
dev-web:   ; cd web && npm run dev
dev-api:   ; go run ./cmd/kawal
gen:       ; sqlc generate && cd web && npx openapi-typescript ../api/openapi.yaml -o src/lib/api/schema.d.ts
build:     ; cd web && npm ci && npm run build && cd .. && CGO_ENABLED=0 go build -o bin/kawal ./cmd/kawal
```

Hasilnya satu binary `bin/kawal` plus folder `uploads/` dan koneksi ke PostgreSQL.

### 12.1 Pembagian tanggung jawab frontend dan backend

Karena frontend adalah SPA, semua yang menyangkut keamanan dan konsistensi data **harus ditegakkan di Go**; frontend hanya mempermudah penggunaan.

| Hal | Frontend (React) | Backend (Go) |
|---|---|---|
| Otorisasi per role | Menyembunyikan menu/tombol | Memeriksa izin di setiap handler dan membatasi data per kelas/guru |
| Data rahasia (`catatanRahasia`, NIK PPID) | Menampilkan atau menyamarkan | Tidak mengirim field ke role yang tidak berhak |
| Validasi form | zod untuk umpan balik cepat | Validasi ulang sebagai sumber kebenaran |
| Anti-duplikat (jurnal, remisi) | Tombol nonaktif + `idempotency key` | Menyimpan key, cek duplikat, dan unique index di database |
| Hitung poin netto, ambang, pemanggilan | Menampilkan hasil | Dihitung di service; pemanggilan dibuat otomatis saat poin melewati ambang |
| Remisi otomatis 30 hari | Menampilkan riwayat | Job terjadwal dengan hitungan hari kalender zona Asia/Jakarta (menghindari selisih 29 hari) |
| Zona waktu | Menampilkan Asia/Jakarta | Menyimpan UTC, menghitung batas hari dengan WIB |
| Jadwal bentrok, hari libur | Peringatan saat input | Menolak simpan jika melanggar |

Dua unique index yang disarankan sebagai pengaman terakhir (di migrasi baru): satu untuk idempotency key permintaan, dan satu untuk mencegah remisi kondisional ganda pada siswa, master, dan hari yang sama.

## 13. Aksesibilitas, Responsif, Cetak

- Kontras teks ≥ 4,5:1 di mode terang dan gelap; fokus selalu terlihat (`ring`).
- Semua kontrol dapat dioperasikan keyboard; `ToggleGroup` absensi mendukung panah kiri/kanan.
- Breakpoint: `sm` 640, `md` 768, `lg` 1024. Tabel lebar berubah menjadi daftar kartu di bawah `md`.
- Cetak (`@media print`): sembunyikan sidebar/topbar, kop surat dari `school_header`, ukuran kertas dari `print_paper_size`, blok tanda tangan memakai `User.ttd`, nama dan NIP pejabat dari `AppSetting`.
- Format tanggal `dd MMMM yyyy` (locale `id`), zona waktu tampilan **Asia/Jakarta** (data `createdAt` tersimpan UTC).

## 14. Checklist Implementasi

- [ ] Backend: skeleton Go (chi), koneksi pgx, baseline migrasi dari dump, sqlc
- [ ] Auth: login bcrypt, cookie sesi, CSRF, middleware RBAC
- [ ] Frontend: init Vite + shadcn, proxy dev, `go:embed` + fallback SPA
- [ ] Token warna dan mode gelap
- [ ] App shell: sidebar, topbar, pemilih TA, `RoleGate`
- [ ] Komponen inti: `DataTable`, `StatusBadge`, `StudentPicker`, `AttendanceToggle`, `PoinMeter`, `FileUploader`
- [ ] Absensi harian + banner kelengkapan
- [ ] Jurnal mengajar (autosave, anti-duplikat) + jadwal (validasi bentrok)
- [ ] Lapor, persetujuan, dan profil poin siswa
- [ ] Remisi, prestasi, pemanggilan
- [ ] Layanan siswa + privasi konseling
- [ ] PPID publik + admin
- [ ] Master data + pengaturan + impor siswa
- [ ] Job terjadwal: remisi otomatis, pembersihan draf, pengecekan absensi kosong
- [ ] Cetak/ekspor laporan
- [ ] Backup: dump PostgreSQL + folder `uploads/`
- [ ] Uji aksesibilitas dan uji di ponsel 360px
