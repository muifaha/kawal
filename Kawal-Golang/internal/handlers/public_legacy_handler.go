package handlers

import (
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"kawal/internal/auth"
	"kawal/internal/db"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func (h *Handler) GetPublicSettings(w http.ResponseWriter, r *http.Request) {
	settings, err := db.LoadSettings(r.Context(), h.Pool)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat pengaturan.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{
		"schoolName":     settings["school_name"],
		"schoolLogo":     settings["school_logo"],
		"provinceLogo":   settings["province_logo"],
		"schoolHeader":   settings["school_header"],
		"schoolAddress":  settings["school_address"],
		"schoolCity":     settings["school_city"],
		"printPaperSize": settings["print_paper_size"],
		"threshold1":     settings["threshold_1"],
		"threshold2":     settings["threshold_2"],
		"threshold3":     settings["threshold_3"],
		"raw":            settings,
	})
}

// Alumni Tracer Study (Public)
func (h *Handler) VerifyAlumni(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Identifier   string `json:"identifier"`
		TanggalLahir string `json:"tanggalLahir"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Identifier) == "" {
		db.WriteError(w, http.StatusBadRequest, "Silakan masukkan NISN atau NIS Anda.")
		return
	}
	cid := strings.TrimSpace(req.Identifier)
	var sid, nis, nisn, nama, status, tglLahir, kelasTerakhir string
	err := h.Pool.QueryRow(r.Context(), `
		SELECT s.id, s.nis, COALESCE(s.nisn, s.nis), s.nama, s.status, COALESCE(s."tanggalLahir"::text, ''),
		       COALESCE((SELECT k.nama FROM "SiswaKelas" sk JOIN "Kelas" k ON k.id = sk."kelasId" JOIN "TahunAjaran" ta ON ta.id = sk."tahunAjaranId" WHERE sk."siswaId" = s.id ORDER BY ta.nama DESC LIMIT 1), 'Alumni')
		FROM "Siswa" s
		WHERE s.nisn = $1 OR s.nis = $1
		LIMIT 1
	`, cid).Scan(&sid, &nis, &nisn, &nama, &status, &tglLahir, &kelasTerakhir)
	if err != nil {
		db.WriteError(w, http.StatusNotFound, "Data siswa tidak ditemukan. Pastikan NISN atau NIS sudah benar.")
		return
	}
	if len(tglLahir) >= 10 {
		tglLahir = tglLahir[:10]
	}
	if req.TanggalLahir != "" && tglLahir != "" && req.TanggalLahir != tglLahir {
		db.WriteError(w, http.StatusBadRequest, "Tanggal lahir tidak cocok dengan data sekolah.")
		return
	}

	var existingTracer map[string]any
	var tid, statusUtama, np, pj, bp, wt, kp, pt, jp, fp, jm, sp, nu, bu, skep, jk, nl, bk, dp, rp, lmk, spen, ku, bs, ak, rmd, ts, ap, hp, em, al, rk, pf, pb, ss string
	var bd bool
	tErr := h.Pool.QueryRow(r.Context(), `
		SELECT id, "statusUtama", COALESCE("namaPerusahaan",''), COALESCE("posisiJabatan",''), COALESCE("bidangPekerjaan",''),
		       COALESCE("waktuTungguKerja",''), COALESCE("kisaranPendapatan",''), COALESCE("namaPerguruanTinggi",''),
		       COALESCE("jenjangPendidikan",''), COALESCE("fakultasProdi",''), COALESCE("jalurMasuk",''), COALESCE("statusPembiayaan",''),
		       COALESCE("namaUsaha",''), COALESCE("bidangUsaha",''), COALESCE("statusKepemilikan",''), COALESCE("jumlahKaryawan",''),
		       COALESCE("namaLembaga",''), COALESCE("bidangKeahlian",''), COALESCE("durasiProgram",''), COALESCE("rencanaPasca",''),
		       COALESCE("lamaMencariKerja",''), COALESCE("saluranPencarian",''), COALESCE("kendalaUtama",''), COALESCE("bantuanSekolah",''),
		       COALESCE("alasanUtamaKeluarga",''), COALESCE("rencanaMasaDepan",''), COALESCE("targetSeleksi",''), COALESCE("aktivitasPengisi",''),
		       COALESCE("nomorHp",''), COALESCE(email,''), COALESCE(alamat,''), COALESCE("relevansiKurikulum",''),
		       COALESCE("penilaianFasilitas",''), COALESCE("penilaianBKK",''), COALESCE("saranSekolah",''), "bersediaDihubungi"
		FROM "TracerStudy" WHERE "siswaId" = $1
	`, sid).Scan(&tid, &statusUtama, &np, &pj, &bp, &wt, &kp, &pt, &jp, &fp, &jm, &sp, &nu, &bu, &skep, &jk, &nl, &bk, &dp, &rp, &lmk, &spen, &ku, &bs, &ak, &rmd, &ts, &ap, &hp, &em, &al, &rk, &pf, &pb, &ss, &bd)
	if tErr == nil {
		existingTracer = map[string]any{
			"id": tid, "statusUtama": statusUtama, "namaPerusahaan": np, "posisiJabatan": pj, "bidangPekerjaan": bp,
			"waktuTungguKerja": wt, "kisaranPendapatan": kp, "namaPerguruanTinggi": pt, "jenjangPendidikan": jp,
			"fakultasProdi": fp, "jalurMasuk": jm, "statusPembiayaan": sp, "namaUsaha": nu, "bidangUsaha": bu,
			"statusKepemilikan": skep, "jumlahKaryawan": jk, "namaLembaga": nl, "bidangKeahlian": bk,
			"durasiProgram": dp, "rencanaPasca": rp, "lamaMencariKerja": lmk, "saluranPencarian": spen,
			"kendalaUtama": ku, "bantuanSekolah": bs, "alasanUtamaKeluarga": ak, "rencanaMasaDepan": rmd,
			"targetSeleksi": ts, "aktivitasPengisi": ap, "nomorHp": hp, "email": em, "alamat": al,
			"relevansiKurikulum": rk, "penilaianFasilitas": pf, "penilaianBKK": pb, "saranSekolah": ss,
			"bersediaDihubungi": bd,
		}
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"siswa": map[string]any{
			"id": sid, "nis": nis, "nisn": nisn, "nama": nama, "status": status,
			"kelasTerakhir": kelasTerakhir, "tanggalLahir": tglLahir,
		},
		"existingTracer": existingTracer,
	})
}

func (h *Handler) SubmitTracerStudy(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SiswaID             string `json:"siswaId"`
		StatusUtama         string `json:"statusUtama"`
		NomorHp             string `json:"nomorHp"`
		Email               string `json:"email"`
		Alamat              string `json:"alamat"`
		NamaPerusahaan      string `json:"namaPerusahaan"`
		PosisiJabatan       string `json:"posisiJabatan"`
		BidangPekerjaan     string `json:"bidangPekerjaan"`
		WaktuTungguKerja    string `json:"waktuTungguKerja"`
		KisaranPendapatan   string `json:"kisaranPendapatan"`
		NamaPerguruanTinggi string `json:"namaPerguruanTinggi"`
		JenjangPendidikan   string `json:"jenjangPendidikan"`
		FakultasProdi       string `json:"fakultasProdi"`
		JalurMasuk          string `json:"jalurMasuk"`
		StatusPembiayaan    string `json:"statusPembiayaan"`
		NamaUsaha           string `json:"namaUsaha"`
		BidangUsaha         string `json:"bidangUsaha"`
		StatusKepemilikan   string `json:"statusKepemilikan"`
		JumlahKaryawan      string `json:"jumlahKaryawan"`
		NamaLembaga         string `json:"namaLembaga"`
		BidangKeahlian      string `json:"bidangKeahlian"`
		DurasiProgram       string `json:"durasiProgram"`
		RencanaPasca        string `json:"rencanaPasca"`
		LamaMencariKerja    string `json:"lamaMencariKerja"`
		SaluranPencarian    string `json:"saluranPencarian"`
		KendalaUtama        string `json:"kendalaUtama"`
		BantuanSekolah      string `json:"bantuanSekolah"`
		AlasanUtamaKeluarga string `json:"alasanUtamaKeluarga"`
		RencanaMasaDepan    string `json:"rencanaMasaDepan"`
		TargetSeleksi       string `json:"targetSeleksi"`
		AktivitasPengisi    string `json:"aktivitasPengisi"`
		RelevansiKurikulum  string `json:"relevansiKurikulum"`
		PenilaianFasilitas  string `json:"penilaianFasilitas"`
		PenilaianBKK        string `json:"penilaianBKK"`
		SaranSekolah        string `json:"saranSekolah"`
		BersediaDihubungi   *bool  `json:"bersediaDihubungi"`
	}
	if err := decodeJSON(r, &req); err != nil || req.SiswaID == "" || req.StatusUtama == "" {
		db.WriteError(w, http.StatusBadRequest, "Siswa ID dan Status Utama wajib diisi.")
		return
	}
	bersedia := true
	if req.BersediaDihubungi != nil {
		bersedia = *req.BersediaDihubungi
	}
	ns := func(s string) *string {
		s = strings.TrimSpace(s)
		if s == "" {
			return nil
		}
		return &s
	}

	_, err := h.Pool.Exec(r.Context(), `
		INSERT INTO "TracerStudy" (
			id, "siswaId", "statusUtama", "nomorHp", email, alamat,
			"namaPerusahaan", "posisiJabatan", "bidangPekerjaan", "waktuTungguKerja", "kisaranPendapatan",
			"namaPerguruanTinggi", "jenjangPendidikan", "fakultasProdi", "jalurMasuk", "statusPembiayaan",
			"namaUsaha", "bidangUsaha", "statusKepemilikan", "jumlahKaryawan",
			"namaLembaga", "bidangKeahlian", "durasiProgram", "rencanaPasca",
			"lamaMencariKerja", "saluranPencarian", "kendalaUtama", "bantuanSekolah",
			"alasanUtamaKeluarga", "rencanaMasaDepan", "targetSeleksi", "aktivitasPengisi",
			"relevansiKurikulum", "penilaianFasilitas", "penilaianBKK", "saranSekolah", "bersediaDihubungi",
			"createdAt", "updatedAt"
		) VALUES (
			$1, $2, $3, $4, $5, $6,
			$7, $8, $9, $10, $11,
			$12, $13, $14, $15, $16,
			$17, $18, $19, $20,
			$21, $22, $23, $24,
			$25, $26, $27, $28,
			$29, $30, $31, $32,
			$33, $34, $35, $36, $37,
			NOW(), NOW()
		)
		ON CONFLICT ("siswaId") DO UPDATE SET
			"statusUtama" = EXCLUDED."statusUtama", "nomorHp" = EXCLUDED."nomorHp", email = EXCLUDED.email, alamat = EXCLUDED.alamat,
			"namaPerusahaan" = EXCLUDED."namaPerusahaan", "posisiJabatan" = EXCLUDED."posisiJabatan", "bidangPekerjaan" = EXCLUDED."bidangPekerjaan",
			"waktuTungguKerja" = EXCLUDED."waktuTungguKerja", "kisaranPendapatan" = EXCLUDED."kisaranPendapatan",
			"namaPerguruanTinggi" = EXCLUDED."namaPerguruanTinggi", "jenjangPendidikan" = EXCLUDED."jenjangPendidikan", "fakultasProdi" = EXCLUDED."fakultasProdi",
			"jalurMasuk" = EXCLUDED."jalurMasuk", "statusPembiayaan" = EXCLUDED."statusPembiayaan",
			"namaUsaha" = EXCLUDED."namaUsaha", "bidangUsaha" = EXCLUDED."bidangUsaha", "statusKepemilikan" = EXCLUDED."statusKepemilikan", "jumlahKaryawan" = EXCLUDED."jumlahKaryawan",
			"namaLembaga" = EXCLUDED."namaLembaga", "bidangKeahlian" = EXCLUDED."bidangKeahlian", "durasiProgram" = EXCLUDED."durasiProgram", "rencanaPasca" = EXCLUDED."rencanaPasca",
			"lamaMencariKerja" = EXCLUDED."lamaMencariKerja", "saluranPencarian" = EXCLUDED."saluranPencarian", "kendalaUtama" = EXCLUDED."kendalaUtama", "bantuanSekolah" = EXCLUDED."bantuanSekolah",
			"alasanUtamaKeluarga" = EXCLUDED."alasanUtamaKeluarga", "rencanaMasaDepan" = EXCLUDED."rencanaMasaDepan", "targetSeleksi" = EXCLUDED."targetSeleksi", "aktivitasPengisi" = EXCLUDED."aktivitasPengisi",
			"relevansiKurikulum" = EXCLUDED."relevansiKurikulum", "penilaianFasilitas" = EXCLUDED."penilaianFasilitas", "penilaianBKK" = EXCLUDED."penilaianBKK",
			"saranSekolah" = EXCLUDED."saranSekolah", "bersediaDihubungi" = EXCLUDED."bersediaDihubungi", "updatedAt" = NOW()
	`, uuid.NewString(), req.SiswaID, req.StatusUtama, ns(req.NomorHp), ns(req.Email), ns(req.Alamat),
		ns(req.NamaPerusahaan), ns(req.PosisiJabatan), ns(req.BidangPekerjaan), ns(req.WaktuTungguKerja), ns(req.KisaranPendapatan),
		ns(req.NamaPerguruanTinggi), ns(req.JenjangPendidikan), ns(req.FakultasProdi), ns(req.JalurMasuk), ns(req.StatusPembiayaan),
		ns(req.NamaUsaha), ns(req.BidangUsaha), ns(req.StatusKepemilikan), ns(req.JumlahKaryawan),
		ns(req.NamaLembaga), ns(req.BidangKeahlian), ns(req.DurasiProgram), ns(req.RencanaPasca),
		ns(req.LamaMencariKerja), ns(req.SaluranPencarian), ns(req.KendalaUtama), ns(req.BantuanSekolah),
		ns(req.AlasanUtamaKeluarga), ns(req.RencanaMasaDepan), ns(req.TargetSeleksi), ns(req.AktivitasPengisi),
		ns(req.RelevansiKurikulum), ns(req.PenilaianFasilitas), ns(req.PenilaianBKK), ns(req.SaranSekolah), bersedia)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan Tracer Study.")
		return
	}
	_, _ = h.Pool.Exec(r.Context(), `UPDATE "Siswa" SET status = 'LULUS', "updatedAt" = NOW() WHERE id = $1 AND status <> 'LULUS'`, req.SiswaID)
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Terima kasih! Data Tracer Study Anda berhasil disimpan."})
}

func (h *Handler) ListAlumniTracer(w http.ResponseWriter, r *http.Request) {
	rows, err := h.Pool.Query(r.Context(), `
		SELECT s.id, s.nama, s.nis, COALESCE(s.nisn, '-'), s.status,
		       COALESCE((SELECT k.nama FROM "SiswaKelas" sk JOIN "Kelas" k ON k.id = sk."kelasId" JOIN "TahunAjaran" ta ON ta.id = sk."tahunAjaranId" WHERE sk."siswaId" = s.id ORDER BY ta.nama DESC LIMIT 1), '-'),
		       COALESCE((SELECT ta.nama FROM "SiswaKelas" sk JOIN "TahunAjaran" ta ON ta.id = sk."tahunAjaranId" WHERE sk."siswaId" = s.id ORDER BY ta.nama DESC LIMIT 1), '-'),
		       COALESCE(ts."statusUtama", ''), COALESCE(ts."namaPerguruanTinggi", ''), COALESCE(ts."fakultasProdi", ''),
		       COALESCE(ts."namaPerusahaan", ''), COALESCE(ts."posisiJabatan", ''), COALESCE(ts."namaUsaha", ''),
		       COALESCE(ts."nomorHp", ''), COALESCE(ts.email, ''), COALESCE(ts."penilaianFasilitas", ''), COALESCE(ts."penilaianBKK", '')
		FROM "Siswa" s
		LEFT JOIN "TracerStudy" ts ON ts."siswaId" = s.id
		WHERE s.status = 'LULUS' OR ts.id IS NOT NULL
		ORDER BY s.nama ASC
	`)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat data alumni.")
		return
	}
	defer rows.Close()

	var list []map[string]any
	for rows.Next() {
		var sid, nama, nis, nisn, st, kt, tl, su, pt, fp, np, pj, nu, hp, em, pf, pb string
		if rows.Scan(&sid, &nama, &nis, &nisn, &st, &kt, &tl, &su, &pt, &fp, &np, &pj, &nu, &hp, &em, &pf, &pb) == nil {
			var tracer any
			if su != "" {
				tracer = map[string]any{
					"statusUtama": su, "namaPerguruanTinggi": pt, "fakultasProdi": fp,
					"namaPerusahaan": np, "posisiJabatan": pj, "namaUsaha": nu,
					"nomorHp": hp, "email": em, "penilaianFasilitas": pf, "penilaianBKK": pb,
				}
			}
			list = append(list, map[string]any{
				"siswaId": sid, "nama": nama, "nis": nis, "nisn": nisn, "statusSiswa": st,
				"kelasTerakhir": kt, "tahunLulus": tl, "tracer": tracer,
			})
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "data": list})
}

// PPID Public & Admin
func (h *Handler) SubmitPpidPermohonan(w http.ResponseWriter, r *http.Request) {
	var req struct {
		NamaLengkap      string `json:"namaLengkap"`
		NIK              string `json:"nik"`
		KategoriPemohon  string `json:"kategoriPemohon"`
		Alamat           string `json:"alamat"`
		NomorHp          string `json:"nomorHp"`
		Email            string `json:"email"`
		FileIdentitas    string `json:"fileIdentitas"`
		RincianInformasi string `json:"rincianInformasi"`
		TujuanPenggunaan string `json:"tujuanPenggunaan"`
		CaraMemperoleh   string `json:"caraMemperoleh"`
		CaraPengiriman   string `json:"caraPengiriman"`
	}
	if err := decodeJSON(r, &req); err != nil {
		db.WriteError(w, http.StatusBadRequest, "Format permohonan tidak valid.")
		return
	}
	cleanNik := regexp.MustCompile(`\D`).ReplaceAllString(req.NIK, "")
	if len(cleanNik) != 16 {
		db.WriteError(w, http.StatusBadRequest, "NIK wajib berisi 16 digit angka.")
		return
	}
	if strings.TrimSpace(req.NamaLengkap) == "" || strings.TrimSpace(req.RincianInformasi) == "" || req.FileIdentitas == "" {
		db.WriteError(w, http.StatusBadRequest, "Lengkapi seluruh data wajib termasuk identitas.")
		return
	}

	var filePath *string
	if strings.HasPrefix(req.FileIdentitas, "data:") {
		if p, err := h.saveBase64File(req.FileIdentitas, "", "ppid_id"); err == nil && p != "" {
			filePath = &p
		}
	} else {
		filePath = &req.FileIdentitas
	}

	var cnt int
	_ = h.Pool.QueryRow(r.Context(), `SELECT COUNT(*) FROM "PpidPermohonan"`).Scan(&cnt)
	reg := fmt.Sprintf("PPID-6TNG/%d/%04d", time.Now().In(db.WibLoc).Year(), cnt+1)

	_, err := h.Pool.Exec(r.Context(), `
		INSERT INTO "PpidPermohonan" (
			id, "nomorRegistrasi", "namaLengkap", nik, "kategoriPemohon", alamat, "nomorHp", email,
			"fileIdentitas", "rincianInformasi", "tujuanPenggunaan", "caraMemperoleh", "caraPengiriman",
			status, "createdAt", "updatedAt"
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'PENDING', NOW(), NOW())
	`, uuid.NewString(), reg, strings.TrimSpace(req.NamaLengkap), cleanNik, req.KategoriPemohon,
		strings.TrimSpace(req.Alamat), strings.TrimSpace(req.NomorHp), strings.TrimSpace(req.Email),
		filePath, strings.TrimSpace(req.RincianInformasi), strings.TrimSpace(req.TujuanPenggunaan),
		req.CaraMemperoleh, req.CaraPengiriman)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan permohonan PPID.")
		return
	}
	db.WriteJSON(w, http.StatusCreated, map[string]any{"success": true, "nomorRegistrasi": reg, "message": "Permohonan informasi publik berhasil dikirim."})
}

func (h *Handler) SubmitPpidKeberatan(w http.ResponseWriter, r *http.Request) {
	var req struct {
		NomorPermohonan     string   `json:"nomorPermohonan"`
		NamaLengkap         string   `json:"namaLengkap"`
		NomorHp             string   `json:"nomorHp"`
		Email               string   `json:"email"`
		AlasanKeberatan     []string `json:"alasanKeberatan"`
		PenjelasanKeberatan string   `json:"penjelasanKeberatan"`
		FileBuktiAwal       string   `json:"fileBuktiAwal"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.NomorPermohonan) == "" || len(req.AlasanKeberatan) == 0 {
		db.WriteError(w, http.StatusBadRequest, "Lengkapi nomor permohonan dan alasan keberatan.")
		return
	}
	var filePath *string
	if strings.HasPrefix(req.FileBuktiAwal, "data:") {
		if p, err := h.saveBase64File(req.FileBuktiAwal, "", "ppid_keb"); err == nil && p != "" {
			filePath = &p
		}
	}

	var cnt int
	_ = h.Pool.QueryRow(r.Context(), `SELECT COUNT(*) FROM "PpidKeberatan"`).Scan(&cnt)
	reg := fmt.Sprintf("KEBERATAN-6TNG/%d/%04d", time.Now().In(db.WibLoc).Year(), cnt+1)

	_, err := h.Pool.Exec(r.Context(), `
		INSERT INTO "PpidKeberatan" (
			id, "nomorRegistrasi", "nomorPermohonan", "namaLengkap", "nomorHp", email,
			"alasanKeberatan", "penjelasanKeberatan", "fileBuktiAwal", status, "createdAt", "updatedAt"
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING', NOW(), NOW())
	`, uuid.NewString(), reg, strings.TrimSpace(req.NomorPermohonan), strings.TrimSpace(req.NamaLengkap),
		strings.TrimSpace(req.NomorHp), strings.TrimSpace(req.Email), req.AlasanKeberatan,
		strings.TrimSpace(req.PenjelasanKeberatan), filePath)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal mengirim pengajuan keberatan.")
		return
	}
	db.WriteJSON(w, http.StatusCreated, map[string]any{"success": true, "nomorRegistrasi": reg, "message": "Pengajuan keberatan berhasil dikirim."})
}

func (h *Handler) CheckPpidStatus(w http.ResponseWriter, r *http.Request) {
	reg := strings.TrimSpace(r.URL.Query().Get("nomorRegistrasi"))
	if reg == "" {
		db.WriteError(w, http.StatusBadRequest, "Masukkan nomor registrasi.")
		return
	}
	var status, nama, tanggapan string
	var createdAt time.Time
	err := h.Pool.QueryRow(r.Context(), `
		SELECT status, "namaLengkap", COALESCE(tanggapan, ''), "createdAt"
		FROM "PpidPermohonan" WHERE "nomorRegistrasi" = $1
	`, reg).Scan(&status, &nama, &tanggapan, &createdAt)
	if err == nil {
		db.WriteJSON(w, http.StatusOK, map[string]any{
			"success": true, "tipe": "Permohonan Informasi", "nomorRegistrasi": reg,
			"namaLengkap": nama, "status": status, "tanggapan": tanggapan, "createdAt": createdAt,
		})
		return
	}
	err = h.Pool.QueryRow(r.Context(), `
		SELECT status, "namaLengkap", COALESCE(tanggapan, ''), "createdAt"
		FROM "PpidKeberatan" WHERE "nomorRegistrasi" = $1
	`, reg).Scan(&status, &nama, &tanggapan, &createdAt)
	if err == nil {
		db.WriteJSON(w, http.StatusOK, map[string]any{
			"success": true, "tipe": "Pengajuan Keberatan", "nomorRegistrasi": reg,
			"namaLengkap": nama, "status": status, "tanggapan": tanggapan, "createdAt": createdAt,
		})
		return
	}
	db.WriteError(w, http.StatusNotFound, "Nomor registrasi tidak ditemukan.")
}

func (h *Handler) AdminListPpid(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	canSeeFull := u.Role == "WAKA"

	pRows, _ := h.Pool.Query(r.Context(), `
		SELECT id, "nomorRegistrasi", "namaLengkap", nik, "kategoriPemohon", alamat, "nomorHp", email,
		       COALESCE("fileIdentitas", ''), "rincianInformasi", "tujuanPenggunaan", "caraMemperoleh", "caraPengiriman",
		       status, COALESCE(tanggapan, ''), "createdAt"
		FROM "PpidPermohonan" ORDER BY "createdAt" DESC
	`)
	var permohonan []map[string]any
	if pRows != nil {
		for pRows.Next() {
			var id, reg, nama, nik, kat, al, hp, em, fi, ri, tj, cm, cp, st, tg string
			var ca time.Time
			if pRows.Scan(&id, &reg, &nama, &nik, &kat, &al, &hp, &em, &fi, &ri, &tj, &cm, &cp, &st, &tg, &ca) == nil {
				maskedNik := "•••• " + nik
				if len(nik) > 4 {
					maskedNik = "••••••••••••" + nik[len(nik)-4:]
				}
				item := map[string]any{
					"id": id, "nomorRegistrasi": reg, "namaLengkap": nama, "nikMasked": maskedNik,
					"kategoriPemohon": kat, "alamat": al, "nomorHp": hp, "email": em,
					"rincianInformasi": ri, "tujuanPenggunaan": tj, "caraMemperoleh": cm, "caraPengiriman": cp,
					"status": st, "tanggapan": tg, "createdAt": ca,
				}
				if canSeeFull {
					item["nik"] = nik
					item["fileIdentitas"] = fi
				}
				permohonan = append(permohonan, item)
			}
		}
		pRows.Close()
	}

	kRows, _ := h.Pool.Query(r.Context(), `
		SELECT id, "nomorRegistrasi", "nomorPermohonan", "namaLengkap", "nomorHp", email,
		       COALESCE("alasanKeberatan", '{}'), "penjelasanKeberatan", COALESCE("fileBuktiAwal", ''), status, COALESCE(tanggapan, ''), "createdAt"
		FROM "PpidKeberatan" ORDER BY "createdAt" DESC
	`)
	var keberatan []map[string]any
	if kRows != nil {
		for kRows.Next() {
			var id, reg, np, nama, hp, em, pj, fb, st, tg string
			var alasan []string
			var ca time.Time
			if kRows.Scan(&id, &reg, &np, &nama, &hp, &em, &alasan, &pj, &fb, &st, &tg, &ca) == nil {
				keberatan = append(keberatan, map[string]any{
					"id": id, "nomorRegistrasi": reg, "nomorPermohonan": np, "namaLengkap": nama,
					"nomorHp": hp, "email": em, "alasanKeberatan": alasan, "penjelasanKeberatan": pj,
					"fileBuktiAwal": fb, "status": st, "tanggapan": tg, "createdAt": ca,
				})
			}
		}
		kRows.Close()
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success":        true,
		"permohonanList": permohonan,
		"keberatanList":  keberatan,
	})
}

func (h *Handler) AdminUpdatePpidStatus(w http.ResponseWriter, r *http.Request) {
	typ := chi.URLParam(r, "type")
	id := chi.URLParam(r, "id")
	var req struct {
		Status    string `json:"status"`
		Tanggapan string `json:"tanggapan"`
	}
	if err := decodeJSON(r, &req); err != nil || req.Status == "" {
		db.WriteError(w, http.StatusBadRequest, "Status wajib diisi.")
		return
	}
	var tg *string
	if strings.TrimSpace(req.Tanggapan) != "" {
		v := strings.TrimSpace(req.Tanggapan)
		tg = &v
	}
	if typ == "permohonan" {
		_, _ = h.Pool.Exec(r.Context(), `UPDATE "PpidPermohonan" SET status = $1, tanggapan = $2, "updatedAt" = NOW() WHERE id = $3`, req.Status, tg, id)
	} else {
		_, _ = h.Pool.Exec(r.Context(), `UPDATE "PpidKeberatan" SET status = $1, tanggapan = $2, "updatedAt" = NOW() WHERE id = $3`, req.Status, tg, id)
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Status PPID berhasil diperbarui."})
}

func (h *Handler) AdminDeletePpid(w http.ResponseWriter, r *http.Request) {
	typ := chi.URLParam(r, "type")
	id := chi.URLParam(r, "id")
	if typ == "permohonan" {
		_, _ = h.Pool.Exec(r.Context(), `DELETE FROM "PpidPermohonan" WHERE id = $1`, id)
	} else {
		_, _ = h.Pool.Exec(r.Context(), `DELETE FROM "PpidKeberatan" WHERE id = $1`, id)
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Berkas PPID dihapus."})
}

// Legacy Endpoint: /api/get_public_data.php, /api/get_public_data, /api/public_data
func (h *Handler) LegacyGetPublicData(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, OPTIONS")
	w.Header().Set("Cache-Control", "no-store, max-age=0")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	action := r.URL.Query().Get("action")
	if action == "" {
		action = "stats"
	}

	if action == "prestasi" {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		if page < 1 {
			page = 1
		}
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		if limit < 1 {
			limit = 20
		}
		offset := (page - 1) * limit

		var totalRows int
		_ = h.Pool.QueryRow(r.Context(), `SELECT COUNT(*) FROM "PrestasiSiswa"`).Scan(&totalRows)
		totalPages := int(math.Ceil(float64(totalRows) / float64(limit)))
		if totalPages < 1 {
			totalPages = 1
		}

		rows, err := h.Pool.Query(r.Context(), `
			SELECT p.id, p."namaPrestasi", COALESCE(p.catatan, ''), p."jenisKepesertaan"::text,
			       COALESCE(p."namaTim", ''), p."waktuPelaksanaan"::text, p.penyelenggara, p.tingkat::text,
			       COALESCE((SELECT string_agg(s.nama, ', ' ORDER BY s.nama) FROM "PrestasiSiswaAnggota" pa JOIN "Siswa" s ON s.id = pa."siswaId" WHERE pa."prestasiId" = p.id), '-')
			FROM "PrestasiSiswa" p
			ORDER BY p."waktuPelaksanaan" DESC
			LIMIT $1 OFFSET $2
		`, limit, offset)
		var data []map[string]any
		if err == nil {
			for rows.Next() {
				var id, np, cat, jenis, ntim, waktu, peny, ting, daftar string
				if rows.Scan(&id, &np, &cat, &jenis, &ntim, &waktu, &peny, &ting, &daftar) == nil {
					jLabel := "Individu"
					if jenis == "TIM" {
						jLabel = "Kelompok"
					}
					if len(waktu) >= 10 {
						waktu = waktu[:10]
					}
					data = append(data, map[string]any{
						"id":                id,
						"nama_prestasi":     np,
						"deskripsi":         cat,
						"jenis":             jLabel,
						"nama_tim":          ntim,
						"daftar_siswa":      daftar,
						"waktu_pelaksanaan": waktu,
						"penyelenggara":     peny,
						"tingkat":           ting,
					})
				}
			}
			rows.Close()
		}
		if data == nil {
			data = []map[string]any{}
		}
		db.WriteJSON(w, http.StatusOK, map[string]any{
			"status": "success",
			"prestasi": map[string]any{
				"data":         data,
				"total_rows":   totalRows,
				"total_pages":  totalPages,
				"current_page": page,
				"limit":        limit,
			},
		})
		return
	}

	// Action: stats
	rows, _ := h.Pool.Query(r.Context(), `
		SELECT ts."statusUtama", s.nama, ts."createdAt",
		       COALESCE((SELECT ta.nama FROM "SiswaKelas" sk JOIN "TahunAjaran" ta ON ta.id = sk."tahunAjaranId" WHERE sk."siswaId" = s.id ORDER BY sk."createdAt" DESC LIMIT 1), ''),
		       COALESCE(ts."namaPerguruanTinggi", ''), COALESCE(ts."jenjangPendidikan", ''), COALESCE(ts."fakultasProdi", ''), COALESCE(ts."jalurMasuk", ''),
		       COALESCE(ts."namaPerusahaan", ''), COALESCE(ts."posisiJabatan", ''), COALESCE(ts."bidangPekerjaan", ''), COALESCE(ts."waktuTungguKerja", '')
		FROM "TracerStudy" ts
		JOIN "Siswa" s ON s.id = ts."siswaId"
		ORDER BY ts."createdAt" DESC
	`)

	var total, kuliah, bekerja, wirausaha, lainnya int
	univMap := map[string]int{}
	prodiMap := map[string]int{}
	bidangMap := map[string]int{}
	kuliahList := []map[string]string{}
	bekerjaList := []map[string]string{}

	if rows != nil {
		for rows.Next() {
			var su, snama, taNama, pt, jen, prodi, jalur, pers, pos, bid, wt string
			var ca time.Time
			if rows.Scan(&su, &snama, &ca, &taNama, &pt, &jen, &prodi, &jalur, &pers, &pos, &bid, &wt) == nil {
				total++
				tahunLulus := strconv.Itoa(ca.Year())
				if parts := strings.Split(taNama, "/"); len(parts) > 0 && parts[0] != "" {
					tahunLulus = parts[0]
				}
				switch su {
				case "KULIAH":
					kuliah++
					if strings.TrimSpace(pt) != "" {
						univMap[strings.TrimSpace(pt)]++
					}
					if strings.TrimSpace(prodi) != "" {
						prodiMap[strings.TrimSpace(prodi)]++
					}
					kuliahList = append(kuliahList, map[string]string{
						"nama": snama, "tahun_lulus": tahunLulus, "institusi": pt, "jenjang": jen, "prodi": prodi, "jalur": jalur,
					})
				case "BEKERJA":
					bekerja++
					if strings.TrimSpace(bid) != "" {
						bidangMap[strings.TrimSpace(bid)]++
					}
					bekerjaList = append(bekerjaList, map[string]string{
						"nama": snama, "tahun_lulus": tahunLulus, "perusahaan": pers, "posisi": pos, "waktu_tunggu": wt,
					})
				case "WIRAUSAHA":
					wirausaha++
				default:
					lainnya++
				}
			}
		}
		rows.Close()
	}

	pct := func(c int) float64 {
		if total == 0 {
			return 0
		}
		return math.Round((float64(c)/float64(total))*1000) / 10
	}
	top5 := func(m map[string]int) map[string]int {
		type kv struct {
			k string
			v int
		}
		var arr []kv
		for k, v := range m {
			arr = append(arr, kv{k, v})
		}
		sort.Slice(arr, func(i, j int) bool { return arr[i].v > arr[j].v })
		out := map[string]int{}
		for i := 0; i < len(arr) && i < 5; i++ {
			out[arr[i].k] = arr[i].v
		}
		return out
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"status": "success",
		"stats": map[string]any{
			"total_responden": total,
			"summary": map[string]any{
				"kuliah":    map[string]any{"count": kuliah, "pct": pct(kuliah)},
				"bekerja":   map[string]any{"count": bekerja, "pct": pct(bekerja)},
				"wirausaha": map[string]any{"count": wirausaha, "pct": pct(wirausaha)},
				"lainnya":   map[string]any{"count": lainnya, "pct": pct(lainnya)},
			},
			"top_universitas": top5(univMap),
			"top_prodi":       top5(prodiMap),
			"top_bidang":      top5(bidangMap),
			"kuliah_list":     kuliahList,
			"bekerja_list":    bekerjaList,
		},
	})
}

// Legacy Endpoint: /api/rencana-aksi and /api/jurnal/rencana-aksi
func (h *Handler) LegacyRencanaAksi(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-API-Key")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}

	q := r.URL.Query()
	getParam := func(keys ...string) string {
		for _, k := range keys {
			if v := q.Get(k); v != "" {
				return v
			}
			if v := q.Get("amp;" + k); v != "" {
				return v
			}
		}
		return ""
	}

	authH := r.Header.Get("Authorization")
	headerTok := ""
	if strings.HasPrefix(authH, "Bearer ") {
		headerTok = authH[7:]
	} else if v := r.Header.Get("X-API-Key"); v != "" {
		headerTok = v
	} else if v := r.Header.Get("X-API-Token"); v != "" {
		headerTok = v
	}
	provided := strings.TrimSpace(headerTok)
	if provided == "" {
		provided = strings.TrimSpace(getParam("token", "api_key", "key"))
	}
	if provided == "" || provided != h.Cfg.RencanaAksiToken {
		db.WriteJSON(w, http.StatusUnauthorized, map[string]any{
			"success": false,
			"error":   "Akses ditolak. Token API tidak valid atau tidak disertakan.",
		})
		return
	}

	tanggalStr := getParam("tanggal", "date")
	dariStr := getParam("dari", "startDate", "dariTanggal")
	sampaiStr := getParam("sampai", "endDate", "sampaiTanggal")
	bulanStr := getParam("bulan", "month")
	guruID := getParam("guruId")
	nip := getParam("nip")
	search := getParam("search")

	// Teachers query
	tSQL := `SELECT id, nama, COALESCE(nip, '-'), username FROM "User" WHERE role IN ('GURU', 'WALAS')`
	var tArgs []any
	idx := 1
	if guruID != "" {
		tSQL += fmt.Sprintf(` AND id = $%d`, idx)
		tArgs = append(tArgs, guruID)
		idx++
	} else if nip != "" {
		tSQL += fmt.Sprintf(` AND nip = $%d`, idx)
		tArgs = append(tArgs, nip)
		idx++
	} else if search != "" {
		tSQL += fmt.Sprintf(` AND (nama ILIKE $%d OR COALESCE(nip, '') ILIKE $%d OR username ILIKE $%d)`, idx, idx, idx)
		tArgs = append(tArgs, "%"+search+"%")
		idx++
	}
	tSQL += ` ORDER BY nama ASC`

	tRows, _ := h.Pool.Query(r.Context(), tSQL, tArgs...)
	type teacherInfo struct {
		ID, Nama, NIP, Username string
	}
	var teachers []teacherInfo
	var teacherIDs []string
	if tRows != nil {
		for tRows.Next() {
			var t teacherInfo
			if tRows.Scan(&t.ID, &t.Nama, &t.NIP, &t.Username) == nil {
				teachers = append(teachers, t)
				teacherIDs = append(teacherIDs, t.ID)
			}
		}
		tRows.Close()
	}

	var dates []string
	if regexp.MustCompile(`^\d{4}-\d{2}$`).MatchString(bulanStr) {
		parts := strings.Split(bulanStr, "-")
		yr, _ := strconv.Atoi(parts[0])
		mo, _ := strconv.Atoi(parts[1])
		d := time.Date(yr, time.Month(mo), 1, 0, 0, 0, 0, db.WibLoc)
		for d.Month() == time.Month(mo) {
			dates = append(dates, d.Format("2006-01-02"))
			d = d.AddDate(0, 0, 1)
		}
	} else if regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`).MatchString(dariStr) && regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`).MatchString(sampaiStr) {
		curr, _ := time.Parse("2006-01-02", dariStr)
		end, _ := time.Parse("2006-01-02", sampaiStr)
		for !curr.After(end) && len(dates) < 62 {
			dates = append(dates, curr.Format("2006-01-02"))
			curr = curr.AddDate(0, 0, 1)
		}
	} else if regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`).MatchString(tanggalStr) {
		dates = []string{tanggalStr}
	} else {
		dates = []string{db.TodayWIB()}
	}

	proto := r.Header.Get("X-Forwarded-Proto")
	if proto == "" {
		if strings.Contains(r.Host, "localhost") || strings.HasPrefix(r.Host, "127.") {
			proto = "http"
		} else {
			proto = "https"
		}
	}
	baseURL := fmt.Sprintf("%s://%s", proto, r.Host)
	defaultRA := "Melaksanakan pembelajaran/pembimbingan dalam mewujudkan pembelajaran yang bermutu"

	var results []map[string]any
	if len(teacherIDs) > 0 {
		for _, dtStr := range dates {
			dtObj, _ := time.Parse("2006-01-02", dtStr)
			dayNum := int(dtObj.Weekday())
			if dayNum == 0 {
				dayNum = 7
			}

			// Schedules for dayNum
			schedByGuru := map[string][]string{}
			schedCnt := map[string]int{}
			sRows, _ := h.Pool.Query(r.Context(), `
				SELECT jp."guruId", k.nama FROM "JadwalPelajaran" jp JOIN "Kelas" k ON k.id = jp."kelasId"
				WHERE jp."guruId" = ANY($1) AND jp.hari = $2 ORDER BY jp."jamMulai" ASC
			`, teacherIDs, dayNum)
			if sRows != nil {
				for sRows.Next() {
					var gid, kn string
					if sRows.Scan(&gid, &kn) == nil {
						schedCnt[gid]++
						found := false
						for _, x := range schedByGuru[gid] {
							if x == kn {
								found = true
								break
							}
						}
						if !found {
							schedByGuru[gid] = append(schedByGuru[gid], kn)
						}
					}
				}
				sRows.Close()
			}

			// Journals for dtStr
			jCnt := map[string]int{}
			jRA := map[string]string{}
			jCustom := map[string][]map[string]any{}
			jRows, _ := h.Pool.Query(r.Context(), `
				SELECT jm.id, jm."guruId", jm."jadwalId", jm."namaJurnal", jm.kegiatan, COALESCE(jm."rencanaAksi", ''),
				       COALESCE(jm.foto, ''), COALESCE(jm."fotoKeterangan", ''), k.nama, mp.nama
				FROM "JurnalMengajar" jm
				JOIN "Kelas" k ON k.id = jm."kelasId"
				JOIN "MataPelajaran" mp ON mp.id = jm."mapelId"
				WHERE jm."guruId" = ANY($1) AND jm.tanggal = $2::date
			`, teacherIDs, dtStr)
			if jRows != nil {
				for jRows.Next() {
					var id, gid, nj, keg, ra, foto, fk, kn, mn string
					var jid *string
					if jRows.Scan(&id, &gid, &jid, &nj, &keg, &ra, &foto, &fk, &kn, &mn) == nil {
						jCnt[gid]++
						if jRA[gid] == "" && ra != "" {
							jRA[gid] = ra
						}
						if jid == nil || kn == "KEGIATAN UMUM" || mn == "Kegiatan Pembelajaran" {
							link := fmt.Sprintf("%s/jurnal/cetak?guruId=%s&tanggal=%s&jurnalId=%s&token=%s", baseURL, gid, dtStr, id, url.QueryEscape(provided))
							jCustom[gid] = append(jCustom[gid], map[string]any{
								"id": id, "namaJurnal": nj, "kegiatan": keg, "jamMulai": "07.00", "jamSelesai": "16.00",
								"jam": "07.00 - 16.00", "waktu": "07.00 - 16.00", "rencanaAksi": ra, "foto": foto,
								"fotoKeterangan": fk, "kelas": kn, "mapel": mn, "tipe": "KEGIATAN_TAMBAHAN", "buktiDukung": link,
							})
						}
					}
				}
				jRows.Close()
			}

			for _, t := range teachers {
				totSched := schedCnt[t.ID]
				totJ := jCnt[t.ID]
				cust := jCustom[t.ID]
				if totSched == 0 && len(cust) == 0 && guruID == "" && nip == "" {
					continue
				}
				kegText := "Tidak ada jadwal mengajar pada tanggal ini"
				classes := schedByGuru[t.ID]
				if len(classes) == 1 {
					kegText = "Mengajar di kelas " + classes[0]
				} else if len(classes) == 2 {
					kegText = "Mengajar di kelas " + classes[0] + " dan " + classes[1]
				} else if len(classes) > 2 {
					kegText = "Mengajar di kelas " + strings.Join(classes[:len(classes)-1], ", ") + " dan " + classes[len(classes)-1]
				} else if len(cust) > 0 {
					kegText = "Kegiatan Tambahan"
				}

				isComp := (totSched > 0 && totJ >= totSched) || (totSched == 0 && len(cust) > 0)
				statusJ := "TIDAK_ADA_JADWAL"
				if totSched > 0 || len(cust) > 0 {
					if isComp {
						statusJ = "LENGKAP"
					} else {
						statusJ = "BELUM_LENGKAP"
					}
				}
				var pdfLink *string
				if isComp {
					tp := "kbm"
					if totSched == 0 {
						tp = "tambahan"
					}
					l := fmt.Sprintf("%s/jurnal/cetak?guruId=%s&tanggal=%s&tipe=%s&token=%s", baseURL, t.ID, dtStr, tp, url.QueryEscape(provided))
					pdfLink = &l
				}
				ra := jRA[t.ID]
				if ra == "" {
					ra = defaultRA
				}
				results = append(results, map[string]any{
					"guruId": t.ID, "namaGuru": t.Nama, "nip": t.NIP, "rencanaAksi": ra,
					"tanggal": dtStr, "jamMulai": "07.00", "jamSelesai": "16.00", "jam": "07.00 - 16.00",
					"kegiatan": kegText, "realisasi": 1, "buktiDukung": pdfLink, "statusJurnal": statusJ,
					"totalJadwal": totSched, "totalJurnalTerisi": totJ, "kegiatanTambahan": cust,
					"Nama Guru": t.Nama, "NIP": t.NIP, "Rencana Aksi": ra, "Tanggal": dtStr,
					"Jam Mulai": "07.00", "Jam Selesai": "16.00", "Jam": "07.00 - 16.00",
					"Kegiatan": kegText, "Realisasi": 1, "Bukti Dukung": pdfLink,
				})
			}
		}
	}
	if results == nil {
		results = []map[string]any{}
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success":   true,
		"totalData": len(results),
		"data":      results,
	})
}

func (h *Handler) LegacyCetakPDFRedirect(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	guruID := q.Get("guruId")
	if guruID == "" {
		guruID = q.Get("amp;guruId")
	}
	tanggal := q.Get("tanggal")
	if tanggal == "" {
		tanggal = q.Get("amp;tanggal")
	}
	token := q.Get("token")
	if token == "" {
		token = q.Get("amp;token")
	}
	if guruID == "" || tanggal == "" {
		db.WriteError(w, http.StatusBadRequest, "Parameter guruId dan tanggal wajib diisi.")
		return
	}
	target := fmt.Sprintf("/jurnal/cetak?guruId=%s&tanggal=%s", url.QueryEscape(guruID), url.QueryEscape(tanggal))
	if token != "" {
		target += "&token=" + url.QueryEscape(token)
	}
	http.Redirect(w, r, target, http.StatusFound)
}

var masterPT = []string{
	"Universitas Indonesia (UI)", "Institut Teknologi Bandung (ITB)", "Universitas Gadjah Mada (UGM)",
	"Institut Teknologi Sepuluh Nopember (ITS)", "Universitas Diponegoro (UNDIP)", "Universitas Padjadjaran (UNPAD)",
	"Universitas Airlangga (UNAIR)", "Universitas Brawijaya (UB)", "Universitas Sebelas Maret (UNS)",
	"Universitas IPB (IPB University)", "Universitas Sultan Ageng Tirtayasa (UNTIRTA)", "Universitas Negeri Jakarta (UNJ)",
	"Universitas Negeri Yogyakarta (UNY)", "Universitas Pendidikan Indonesia (UPI)", "UPN Veteran Jakarta (UPNVJ)",
	"UIN Syarif Hidayatullah Jakarta", "Telkom University (Tel-U)", "Universitas Bina Nusantara (BINUS University)",
	"Universitas Multimedia Nusantara (UMN)", "Universitas Pelita Harapan (UPH)", "Universitas Trisakti",
	"Politeknik Negeri Jakarta (PNJ)", "Politeknik Negeri Bandung (POLBAN)", "PKN STAN", "IPDN", "Politeknik Statistika STIS",
}

var masterProdi = []string{
	"S1 Teknik Informatika", "S1 Sistem Informasi", "S1 Ilmu Komputer", "S1 Teknik Elektro", "S1 Teknik Mesin",
	"S1 Teknik Sipil", "S1 Teknik Industri", "S1 Arsitektur", "S1 Kedokteran", "S1 Farmasi", "S1 Ilmu Keperawatan",
	"S1 Psikologi", "S1 Manajemen", "S1 Akuntansi", "S1 Bisnis Digital", "S1 Ilmu Hukum", "S1 Ilmu Komunikasi",
	"S1 Hubungan Internasional", "S1 Desain Komunikasi Visual (DKV)", "S1 PGSD", "S1 Matematika", "D4 Teknik Informatika",
}

func (h *Handler) PddiktiSearch(w http.ResponseWriter, r *http.Request) {
	typ := r.URL.Query().Get("type")
	if typ == "" {
		typ = "pt"
	}
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if len(q) < 2 {
		db.WriteJSON(w, http.StatusOK, map[string]any{"results": []string{}})
		return
	}

	var live []string
	encoded := url.PathEscape(q)
	endpoint := fmt.Sprintf("https://sivitas.rone.dev/search/%s/%s", typ, encoded)
	client := &http.Client{Timeout: 1500 * time.Millisecond}
	if req, err := http.NewRequest(http.MethodGet, endpoint, nil); err == nil {
		req.Header.Set("Accept", "application/json")
		if resp, err := client.Do(req); err == nil {
			defer resp.Body.Close()
			if resp.StatusCode == 200 {
				body, _ := io.ReadAll(resp.Body)
				var raw any
				if json.Unmarshal(body, &raw) == nil {
					if arr, ok := raw.([]any); ok {
						for _, item := range arr {
							if m, ok := item.(map[string]any); ok {
								if typ == "pt" {
									if v, ok := m["nama_pt"].(string); ok && v != "" {
										live = append(live, v)
									}
								} else if v, ok := m["nama_prodi"].(string); ok && v != "" {
									live = append(live, v)
								}
							}
						}
					}
				}
			}
		}
	}

	src := masterPT
	if typ != "pt" {
		src = masterProdi
	}
	ql := strings.ToLower(q)
	seen := map[string]bool{}
	var out []string
	for _, x := range live {
		if !seen[x] {
			seen[x] = true
			out = append(out, x)
		}
	}
	for _, x := range src {
		if strings.Contains(strings.ToLower(x), ql) && !seen[x] {
			seen[x] = true
			out = append(out, x)
		}
	}
	if len(out) == 0 {
		if typ == "pt" {
			out = []string{q}
		} else {
			out = []string{q + " (Lainnya)"}
		}
	}
	if len(out) > 20 {
		out = out[:20]
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"results": out})
}
