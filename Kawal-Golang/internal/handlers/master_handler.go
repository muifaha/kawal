package handlers

import (
	"fmt"
	"net/http"
	"sort"
	"strings"

	"kawal/internal/auth"
	"kawal/internal/db"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func (h *Handler) GetMasterOverview(w http.ResponseWriter, r *http.Request) {
	taID := r.URL.Query().Get("tahunAjaranId")
	if taID == "" {
		_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)
	}

	// Users
	uRows, _ := h.Pool.Query(r.Context(), `
		SELECT id, COALESCE(nip, ''), username, nama, role::text, COALESCE("whatsappNumber", ''), COALESCE("activeSessions", '{}')
		FROM "User" ORDER BY role ASC, nama ASC
	`)
	var users []map[string]any
	if uRows != nil {
		for uRows.Next() {
			var id, nip, uname, nama, role, wa string
			var sess []string
			if uRows.Scan(&id, &nip, &uname, &nama, &role, &wa, &sess) == nil {
				users = append(users, map[string]any{
					"id": id, "nip": nip, "username": uname, "nama": nama, "role": role,
					"whatsappNumber": wa, "activeSessionCount": len(sess),
				})
			}
		}
		uRows.Close()
	}

	// Classes
	cRows, _ := h.Pool.Query(r.Context(), `
		SELECT k.id, k.nama, k."walasId", COALESCE(w.nama, ''), k."bkId", COALESCE(b.nama, ''),
		       k."sekretarisId", COALESCE(s.nama, ''),
		       (SELECT COUNT(*) FROM "SiswaKelas" sk WHERE sk."kelasId" = k.id AND sk."tahunAjaranId" = k."tahunAjaranId")
		FROM "Kelas" k
		LEFT JOIN "User" w ON w.id = k."walasId"
		LEFT JOIN "User" b ON b.id = k."bkId"
		LEFT JOIN "User" s ON s.id = k."sekretarisId"
		WHERE k."tahunAjaranId" = $1
	`, taID)
	var classes []map[string]any
	if cRows != nil {
		for cRows.Next() {
			var id, nama, wn, bn, sn string
			var wid, bid, sid *string
			var cnt int
			if cRows.Scan(&id, &nama, &wid, &wn, &bid, &bn, &sid, &sn, &cnt) == nil {
				classes = append(classes, map[string]any{
					"id": id, "nama": nama, "walasId": wid, "walasNama": wn,
					"bkId": bid, "bkNama": bn, "sekretarisId": sid, "sekretarisNama": sn, "jumlahSiswa": cnt,
				})
			}
		}
		cRows.Close()
		sort.Slice(classes, func(i, j int) bool {
			ci, cj := classes[i]["nama"].(string), classes[j]["nama"].(string)
			ri, rj := db.ClassGradeRank(ci), db.ClassGradeRank(cj)
			if ri != rj {
				return ri < rj
			}
			return ci < cj
		})
	}

	// Students
	sRows, _ := h.Pool.Query(r.Context(), `
		SELECT s.id, s.nis, COALESCE(s.nisn, ''), s.nama, COALESCE(s."tanggalLahir"::text, ''), s.status,
		       COALESCE(k.id, ''), COALESCE(k.nama, '-')
		FROM "Siswa" s
		LEFT JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
		LEFT JOIN "Kelas" k ON k.id = sk."kelasId"
		ORDER BY s.nama ASC
	`, taID)
	var students []map[string]any
	if sRows != nil {
		for sRows.Next() {
			var id, nis, nisn, nama, tgl, st, kid, knama string
			if sRows.Scan(&id, &nis, &nisn, &nama, &tgl, &st, &kid, &knama) == nil {
				if len(tgl) >= 10 {
					tgl = tgl[:10]
				}
				students = append(students, map[string]any{
					"id": id, "nis": nis, "nisn": nisn, "nama": nama, "tanggalLahir": tgl,
					"status": st, "kelasId": kid, "kelasNama": knama,
				})
			}
		}
		sRows.Close()
	}

	// Violation Categories & Details (with tier)
	kRows, _ := h.Pool.Query(r.Context(), `SELECT id, nama FROM "KategoriPelanggaran" ORDER BY nama ASC`)
	var categories []map[string]any
	if kRows != nil {
		for kRows.Next() {
			var id, nama string
			if kRows.Scan(&id, &nama) == nil {
				categories = append(categories, map[string]any{"id": id, "nama": nama})
			}
		}
		kRows.Close()
	}

	dRows, _ := h.Pool.Query(r.Context(), `
		SELECT dp.id, dp."kategoriId", kp.nama, dp.nama, dp.poin, dp."isActive", COALESCE(dp.tingkat, '')
		FROM "DetailPelanggaran" dp
		JOIN "KategoriPelanggaran" kp ON kp.id = dp."kategoriId"
		WHERE kp.nama <> 'MIGRASI'
		ORDER BY dp.poin ASC, kp.nama ASC, dp.nama ASC
	`)
	var violationDetails []map[string]any
	if dRows != nil {
		for dRows.Next() {
			var id, kid, knama, nama, ting string
			var poin float64
			var active bool
			if dRows.Scan(&id, &kid, &knama, &nama, &poin, &active, &ting) == nil {
				if ting == "" {
					ting = db.TierFromPoin(poin)
				}
				violationDetails = append(violationDetails, map[string]any{
					"id": id, "kategoriId": kid, "kategoriNama": knama, "nama": nama,
					"poin": poin, "isActive": active, "tingkat": ting,
				})
			}
		}
		dRows.Close()
	}

	// Holidays
	hRows, _ := h.Pool.Query(r.Context(), `SELECT id, tanggal::text, keterangan, COALESCE(jenjang, 'ALL') FROM "HariLibur" ORDER BY tanggal DESC`)
	var holidays []map[string]any
	if hRows != nil {
		for hRows.Next() {
			var id, tgl, ket, jen string
			if hRows.Scan(&id, &tgl, &ket, &jen) == nil {
				if len(tgl) >= 10 {
					tgl = tgl[:10]
				}
				holidays = append(holidays, map[string]any{"id": id, "tanggal": tgl, "keterangan": ket, "jenjang": jen})
			}
		}
		hRows.Close()
	}

	// MasterRemisi
	mrRows, _ := h.Pool.Query(r.Context(), `
		SELECT id, nama, "tipePengurangan", "persentasePengurangan", COALESCE("poinPengurangan", 0), "isActive", jenis, COALESCE("hariTanpaPelanggaran", 30)
		FROM "MasterRemisi" ORDER BY jenis ASC, nama ASC
	`)
	var remisiMasters []map[string]any
	if mrRows != nil {
		for mrRows.Next() {
			var id, nama, tipe, jenis string
			var pct, hari int
			var poin float64
			var active bool
			if mrRows.Scan(&id, &nama, &tipe, &pct, &poin, &active, &jenis, &hari) == nil {
				remisiMasters = append(remisiMasters, map[string]any{
					"id": id, "nama": nama, "tipePengurangan": tipe, "persentasePengurangan": pct,
					"poinPengurangan": poin, "isActive": active, "jenis": jenis, "hariTanpaPelanggaran": hari,
				})
			}
		}
		mrRows.Close()
	}

	settings, _ := db.LoadSettings(r.Context(), h.Pool)

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success":          true,
		"users":            users,
		"classes":          classes,
		"students":         students,
		"categories":       categories,
		"violationDetails": violationDetails,
		"holidays":         holidays,
		"remisiMasters":    remisiMasters,
		"settings":         settings,
	})
}

func (h *Handler) SaveUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req struct {
		NIP            string `json:"nip"`
		Username       string `json:"username"`
		Password       string `json:"password"`
		Nama           string `json:"nama"`
		Role           string `json:"role"`
		WhatsappNumber string `json:"whatsappNumber"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Username) == "" || strings.TrimSpace(req.Nama) == "" || req.Role == "" {
		db.WriteError(w, http.StatusBadRequest, "Username, nama, dan role wajib diisi.")
		return
	}
	var nipPtr, waPtr *string
	if strings.TrimSpace(req.NIP) != "" {
		v := strings.TrimSpace(req.NIP)
		nipPtr = &v
	}
	if strings.TrimSpace(req.WhatsappNumber) != "" {
		v := strings.TrimSpace(req.WhatsappNumber)
		waPtr = &v
	}

	if id == "" {
		if strings.TrimSpace(req.Password) == "" {
			db.WriteError(w, http.StatusBadRequest, "Password wajib diisi untuk akun baru.")
			return
		}
		hash, err := auth.HashPassword(req.Password)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal memproses password.")
			return
		}
		_, err = h.Pool.Exec(r.Context(), `
			INSERT INTO "User" (id, nip, username, "passwordHash", nama, role, "whatsappNumber", "createdAt", "updatedAt")
			VALUES ($1, $2, $3, $4, $5, $6::"Role", $7, NOW(), NOW())
		`, uuid.NewString(), nipPtr, strings.TrimSpace(req.Username), hash, strings.TrimSpace(req.Nama), req.Role, waPtr)
		if err != nil {
			db.WriteError(w, http.StatusConflict, "Username atau NIP sudah terdaftar.")
			return
		}
		db.WriteJSON(w, http.StatusCreated, map[string]any{"success": true, "message": "Akun berhasil dibuat."})
		return
	}

	if strings.TrimSpace(req.Password) != "" {
		hash, _ := auth.HashPassword(req.Password)
		_, err := h.Pool.Exec(r.Context(), `
			UPDATE "User" SET nip = $1, username = $2, "passwordHash" = $3, nama = $4, role = $5::"Role", "whatsappNumber" = $6, "updatedAt" = NOW()
			WHERE id = $7
		`, nipPtr, strings.TrimSpace(req.Username), hash, strings.TrimSpace(req.Nama), req.Role, waPtr, id)
		if err != nil {
			db.WriteError(w, http.StatusConflict, "Gagal memperbarui akun (username/NIP duplikat).")
			return
		}
	} else {
		_, err := h.Pool.Exec(r.Context(), `
			UPDATE "User" SET nip = $1, username = $2, nama = $3, role = $4::"Role", "whatsappNumber" = $5, "updatedAt" = NOW()
			WHERE id = $6
		`, nipPtr, strings.TrimSpace(req.Username), strings.TrimSpace(req.Nama), req.Role, waPtr, id)
		if err != nil {
			db.WriteError(w, http.StatusConflict, "Gagal memperbarui akun.")
			return
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Akun berhasil diperbarui."})
}

func (h *Handler) DeleteUser(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if u.ID == id {
		db.WriteError(w, http.StatusBadRequest, "Tidak dapat menghapus akun yang sedang aktif digunakan.")
		return
	}
	_, _ = h.Pool.Exec(r.Context(), `UPDATE "Kelas" SET "walasId" = NULL WHERE "walasId" = $1`, id)
	_, _ = h.Pool.Exec(r.Context(), `UPDATE "Kelas" SET "bkId" = NULL WHERE "bkId" = $1`, id)
	_, _ = h.Pool.Exec(r.Context(), `UPDATE "Kelas" SET "sekretarisId" = NULL WHERE "sekretarisId" = $1`, id)
	_, err := h.Pool.Exec(r.Context(), `DELETE FROM "User" WHERE id = $1`, id)
	if err != nil {
		db.WriteError(w, http.StatusConflict, "Akun masih memiliki riwayat data terkait.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Akun dihapus."})
}

func (h *Handler) ResetUserSession(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	_, _ = h.Pool.Exec(r.Context(), `UPDATE "User" SET "activeSessions" = '{}' WHERE id = $1`, id)
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Sesi perangkat akun berhasil direset."})
}

func (h *Handler) SaveKelas(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req struct {
		Nama         string  `json:"nama"`
		WalasID      *string `json:"walasId"`
		BkID         *string `json:"bkId"`
		SekretarisID *string `json:"sekretarisId"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Nama) == "" {
		db.WriteError(w, http.StatusBadRequest, "Nama kelas wajib diisi.")
		return
	}
	cleanPtr := func(p *string) *string {
		if p == nil || strings.TrimSpace(*p) == "" {
			return nil
		}
		v := strings.TrimSpace(*p)
		return &v
	}
	wid := cleanPtr(req.WalasID)
	bid := cleanPtr(req.BkID)
	sid := cleanPtr(req.SekretarisID)

	if id == "" {
		var taID string
		_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)
		_, err := h.Pool.Exec(r.Context(), `
			INSERT INTO "Kelas" (id, nama, "tahunAjaranId", "walasId", "bkId", "sekretarisId", "createdAt")
			VALUES ($1, $2, $3, $4, $5, $6, NOW())
		`, uuid.NewString(), strings.TrimSpace(req.Nama), taID, wid, bid, sid)
		if err != nil {
			db.WriteError(w, http.StatusConflict, "Gagal membuat kelas (Walas/Sekretaris sudah ditugaskan di kelas lain).")
			return
		}
		db.WriteJSON(w, http.StatusCreated, map[string]any{"success": true, "message": "Kelas berhasil dibuat."})
		return
	}

	_, err := h.Pool.Exec(r.Context(), `
		UPDATE "Kelas" SET nama = $1, "walasId" = $2, "bkId" = $3, "sekretarisId" = $4 WHERE id = $5
	`, strings.TrimSpace(req.Nama), wid, bid, sid, id)
	if err != nil {
		db.WriteError(w, http.StatusConflict, "Gagal memperbarui penugasan kelas.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Kelas berhasil diperbarui."})
}

func (h *Handler) DeleteKelas(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	_, err := h.Pool.Exec(r.Context(), `DELETE FROM "Kelas" WHERE id = $1`, id)
	if err != nil {
		db.WriteError(w, http.StatusConflict, "Kelas masih memiliki data jadwal atau siswa.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Kelas berhasil dihapus."})
}

func (h *Handler) GraduateClassStudents(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	res, err := h.Pool.Exec(r.Context(), `
		UPDATE "Siswa" SET status = 'LULUS', "updatedAt" = NOW()
		WHERE id IN (SELECT "siswaId" FROM "SiswaKelas" WHERE "kelasId" = $1)
	`, id)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal meluluskan siswa kelas.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": fmt.Sprintf("%d siswa berhasil ditandai LULUS.", res.RowsAffected())})
}

func (h *Handler) SaveSiswa(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req struct {
		NIS          string `json:"nis"`
		NISN         string `json:"nisn"`
		Nama         string `json:"nama"`
		TanggalLahir string `json:"tanggalLahir"`
		Status       string `json:"status"`
		KelasID      string `json:"kelasId"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.NIS) == "" || strings.TrimSpace(req.Nama) == "" {
		db.WriteError(w, http.StatusBadRequest, "NIS dan nama siswa wajib diisi.")
		return
	}
	if req.Status == "" {
		req.Status = "AKTIF"
	}
	var nisnPtr, tglPtr *string
	if strings.TrimSpace(req.NISN) != "" {
		v := strings.TrimSpace(req.NISN)
		nisnPtr = &v
	}
	if strings.TrimSpace(req.TanggalLahir) != "" {
		v := strings.TrimSpace(req.TanggalLahir)
		tglPtr = &v
	}

	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memulai transaksi.")
		return
	}
	defer tx.Rollback(r.Context())

	if id == "" {
		newID := uuid.NewString()
		_, err = tx.Exec(r.Context(), `
			INSERT INTO "Siswa" (id, nis, nisn, "tanggalLahir", nama, status, "createdAt", "updatedAt")
			VALUES ($1, $2, $3, $4::date, $5, $6, NOW(), NOW())
		`, newID, strings.TrimSpace(req.NIS), nisnPtr, tglPtr, strings.TrimSpace(req.Nama), req.Status)
		if err != nil {
			db.WriteError(w, http.StatusConflict, "NIS atau NISN sudah terdaftar.")
			return
		}
		if req.KelasID != "" && taID != "" {
			_, _ = tx.Exec(r.Context(), `
				INSERT INTO "SiswaKelas" (id, "siswaId", "kelasId", "tahunAjaranId", "createdAt")
				VALUES ($1, $2, $3, $4, NOW())
			`, uuid.NewString(), newID, req.KelasID, taID)
		}
	} else {
		_, err = tx.Exec(r.Context(), `
			UPDATE "Siswa" SET nis = $1, nisn = $2, "tanggalLahir" = $3::date, nama = $4, status = $5, "updatedAt" = NOW()
			WHERE id = $6
		`, strings.TrimSpace(req.NIS), nisnPtr, tglPtr, strings.TrimSpace(req.Nama), req.Status, id)
		if err != nil {
			db.WriteError(w, http.StatusConflict, "NIS atau NISN sudah digunakan siswa lain.")
			return
		}
		if req.KelasID != "" && taID != "" {
			_, _ = tx.Exec(r.Context(), `
				INSERT INTO "SiswaKelas" (id, "siswaId", "kelasId", "tahunAjaranId", "createdAt")
				VALUES ($1, $2, $3, $4, NOW())
				ON CONFLICT ("siswaId", "tahunAjaranId") DO UPDATE SET "kelasId" = EXCLUDED."kelasId"
			`, uuid.NewString(), id, req.KelasID, taID)
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan siswa.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Data siswa berhasil disimpan."})
}

func (h *Handler) DeleteSiswa(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	_, _ = h.Pool.Exec(r.Context(), `DELETE FROM "Absensi" WHERE "siswaId" = $1`, id)
	_, _ = h.Pool.Exec(r.Context(), `DELETE FROM "LaporanPelanggaran" WHERE "siswaId" = $1`, id)
	_, _ = h.Pool.Exec(r.Context(), `DELETE FROM "TransaksiRemisi" WHERE "siswaId" = $1`, id)
	_, err := h.Pool.Exec(r.Context(), `DELETE FROM "Siswa" WHERE id = $1`, id)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menghapus siswa.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Siswa berhasil dihapus."})
}

func (h *Handler) SaveTahunAjaran(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req struct {
		Nama          string `json:"nama"`
		SemesterAktif string `json:"semesterAktif"`
		GanjilMulai   string `json:"ganjilMulai"`
		GanjilSelesai string `json:"ganjilSelesai"`
		GenapMulai    string `json:"genapMulai"`
		GenapSelesai  string `json:"genapSelesai"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Nama) == "" {
		db.WriteError(w, http.StatusBadRequest, "Nama tahun ajaran wajib diisi.")
		return
	}
	if req.SemesterAktif != "GENAP" {
		req.SemesterAktif = "GANJIL"
	}
	dPtr := func(s string) *string {
		s = strings.TrimSpace(s)
		if s == "" {
			return nil
		}
		return &s
	}

	if id == "" {
		_, err := h.Pool.Exec(r.Context(), `
			INSERT INTO "TahunAjaran" (id, nama, "isActive", "semesterAktif", "ganjilMulai", "ganjilSelesai", "genapMulai", "genapSelesai", "createdAt")
			VALUES ($1, $2, false, $3, $4::date, $5::date, $6::date, $7::date, NOW())
		`, uuid.NewString(), strings.TrimSpace(req.Nama), req.SemesterAktif, dPtr(req.GanjilMulai), dPtr(req.GanjilSelesai), dPtr(req.GenapMulai), dPtr(req.GenapSelesai))
		if err != nil {
			db.WriteError(w, http.StatusConflict, "Nama tahun ajaran sudah ada.")
			return
		}
	} else {
		_, err := h.Pool.Exec(r.Context(), `
			UPDATE "TahunAjaran"
			SET nama = $1, "semesterAktif" = $2, "ganjilMulai" = $3::date, "ganjilSelesai" = $4::date, "genapMulai" = $5::date, "genapSelesai" = $6::date
			WHERE id = $7
		`, strings.TrimSpace(req.Nama), req.SemesterAktif, dPtr(req.GanjilMulai), dPtr(req.GanjilSelesai), dPtr(req.GenapMulai), dPtr(req.GenapSelesai), id)
		if err != nil {
			db.WriteError(w, http.StatusConflict, "Gagal memperbarui tahun ajaran.")
			return
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Tahun ajaran disimpan."})
}

func (h *Handler) ActivateTahunAjaran(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	tx, _ := h.Pool.Begin(r.Context())
	defer tx.Rollback(r.Context())
	_, _ = tx.Exec(r.Context(), `UPDATE "TahunAjaran" SET "isActive" = false`)
	_, _ = tx.Exec(r.Context(), `UPDATE "TahunAjaran" SET "isActive" = true WHERE id = $1`, id)
	_ = tx.Commit(r.Context())
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Tahun ajaran aktif diperbarui."})
}

func (h *Handler) SaveHoliday(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Tanggal    string `json:"tanggal"`
		Keterangan string `json:"keterangan"`
		Jenjang    string `json:"jenjang"`
	}
	if err := decodeJSON(r, &req); err != nil || req.Tanggal == "" || strings.TrimSpace(req.Keterangan) == "" {
		db.WriteError(w, http.StatusBadRequest, "Tanggal dan keterangan libur wajib diisi.")
		return
	}
	if req.Jenjang == "" {
		req.Jenjang = "ALL"
	}
	_, err := h.Pool.Exec(r.Context(), `
		INSERT INTO "HariLibur" (id, tanggal, keterangan, jenjang, "createdAt")
		VALUES ($1, $2::date, $3, $4, NOW())
		ON CONFLICT (tanggal, jenjang) DO UPDATE SET keterangan = EXCLUDED.keterangan
	`, uuid.NewString(), req.Tanggal, strings.TrimSpace(req.Keterangan), req.Jenjang)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan hari libur.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Hari libur disimpan."})
}

func (h *Handler) DeleteHoliday(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	_, _ = h.Pool.Exec(r.Context(), `DELETE FROM "HariLibur" WHERE id = $1`, id)
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Hari libur dihapus."})
}

func (h *Handler) SaveViolationMaster(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req struct {
		KategoriID   string  `json:"kategoriId"`
		KategoriNama string  `json:"kategoriNama"`
		Nama         string  `json:"nama"`
		Poin         float64 `json:"poin"`
		Tingkat      string  `json:"tingkat"`
		IsActive     *bool   `json:"isActive"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Nama) == "" || req.Poin <= 0 {
		db.WriteError(w, http.StatusBadRequest, "Nama pelanggaran dan poin (> 0) wajib diisi.")
		return
	}
	if req.Tingkat == "" {
		req.Tingkat = db.TierFromPoin(req.Poin)
	}
	active := true
	if req.IsActive != nil {
		active = *req.IsActive
	}

	kid := req.KategoriID
	if kid == "" && strings.TrimSpace(req.KategoriNama) != "" {
		kn := strings.TrimSpace(req.KategoriNama)
		_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "KategoriPelanggaran" WHERE LOWER(nama) = LOWER($1) LIMIT 1`, kn).Scan(&kid)
		if kid == "" {
			kid = uuid.NewString()
			_, _ = h.Pool.Exec(r.Context(), `INSERT INTO "KategoriPelanggaran" (id, nama) VALUES ($1, $2)`, kid, kn)
		}
	}
	if kid == "" {
		db.WriteError(w, http.StatusBadRequest, "Kategori pelanggaran wajib dipilih.")
		return
	}

	if id == "" {
		_, err := h.Pool.Exec(r.Context(), `
			INSERT INTO "DetailPelanggaran" (id, "kategoriId", nama, poin, "isActive", tingkat)
			VALUES ($1, $2, $3, $4, $5, $6)
		`, uuid.NewString(), kid, strings.TrimSpace(req.Nama), req.Poin, active, req.Tingkat)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal menambah item pelanggaran.")
			return
		}
	} else {
		_, err := h.Pool.Exec(r.Context(), `
			UPDATE "DetailPelanggaran" SET "kategoriId" = $1, nama = $2, poin = $3, "isActive" = $4, tingkat = $5 WHERE id = $6
		`, kid, strings.TrimSpace(req.Nama), req.Poin, active, req.Tingkat, id)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal memperbarui item pelanggaran.")
			return
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Item pelanggaran disimpan."})
}

func (h *Handler) ToggleViolationMasterActive(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	_, _ = h.Pool.Exec(r.Context(), `UPDATE "DetailPelanggaran" SET "isActive" = NOT "isActive" WHERE id = $1`, id)
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Status aktif pelanggaran diubah."})
}

func (h *Handler) SaveMasterRemisi(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req struct {
		Nama                  string  `json:"nama"`
		Jenis                 string  `json:"jenis"`
		TipePengurangan       string  `json:"tipePengurangan"`
		PersentasePengurangan int     `json:"persentasePengurangan"`
		PoinPengurangan       float64 `json:"poinPengurangan"`
		HariTanpaPelanggaran  int     `json:"hariTanpaPelanggaran"`
		IsActive              *bool   `json:"isActive"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Nama) == "" {
		db.WriteError(w, http.StatusBadRequest, "Nama master remisi wajib diisi.")
		return
	}
	if req.Jenis != "OTOMATIS" {
		req.Jenis = "KONDISIONAL"
	}
	if req.TipePengurangan == "POIN_TETAP" {
		if req.PoinPengurangan <= 0 {
			db.WriteError(w, http.StatusBadRequest, "Poin pengurangan tetap harus lebih dari 0.")
			return
		}
		req.PersentasePengurangan = 0
	} else {
		req.TipePengurangan = "PERSENTASE"
		if req.PersentasePengurangan < 1 || req.PersentasePengurangan > 100 {
			db.WriteError(w, http.StatusBadRequest, "Persentase pengurangan harus 1-100%.")
			return
		}
		req.PoinPengurangan = 0
	}
	if req.HariTanpaPelanggaran <= 0 {
		req.HariTanpaPelanggaran = 30
	}
	active := true
	if req.IsActive != nil {
		active = *req.IsActive
	}

	if id == "" {
		_, err := h.Pool.Exec(r.Context(), `
			INSERT INTO "MasterRemisi" (id, nama, jenis, "tipePengurangan", "persentasePengurangan", "poinPengurangan", "hariTanpaPelanggaran", "isActive")
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		`, uuid.NewString(), strings.TrimSpace(req.Nama), req.Jenis, req.TipePengurangan, req.PersentasePengurangan, req.PoinPengurangan, req.HariTanpaPelanggaran, active)
		if err != nil {
			db.WriteError(w, http.StatusConflict, "Nama master remisi sudah ada.")
			return
		}
	} else {
		_, err := h.Pool.Exec(r.Context(), `
			UPDATE "MasterRemisi"
			SET nama = $1, jenis = $2, "tipePengurangan" = $3, "persentasePengurangan" = $4, "poinPengurangan" = $5, "hariTanpaPelanggaran" = $6, "isActive" = $7
			WHERE id = $8
		`, strings.TrimSpace(req.Nama), req.Jenis, req.TipePengurangan, req.PersentasePengurangan, req.PoinPengurangan, req.HariTanpaPelanggaran, active, id)
		if err != nil {
			db.WriteError(w, http.StatusConflict, "Gagal memperbarui master remisi.")
			return
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Aturan remisi disimpan."})
}

func (h *Handler) ToggleMasterRemisiActive(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	_, _ = h.Pool.Exec(r.Context(), `UPDATE "MasterRemisi" SET "isActive" = NOT "isActive" WHERE id = $1`, id)
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Status master remisi diubah."})
}

func (h *Handler) SaveSettings(w http.ResponseWriter, r *http.Request) {
	var req map[string]string
	if err := decodeJSON(r, &req); err != nil {
		db.WriteError(w, http.StatusBadRequest, "Format pengaturan tidak valid.")
		return
	}

	imageKeys := []string{"school_logo", "province_logo", "school_header"}
	for _, ik := range imageKeys {
		if val, ok := req[ik]; ok && strings.HasPrefix(val, "data:image") {
			if p, err := h.saveBase64File(val, "", ik); err == nil && p != "" {
				req[ik] = p
			}
		}
	}

	tx, _ := h.Pool.Begin(r.Context())
	defer tx.Rollback(r.Context())
	for k, v := range req {
		_, _ = tx.Exec(r.Context(), `
			INSERT INTO "AppSetting" (id, key, value) VALUES ($1, $2, $3)
			ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
		`, uuid.NewString(), k, v)
	}
	_ = tx.Commit(r.Context())
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Pengaturan aplikasi berhasil disimpan."})
}

func (h *Handler) BulkImportMaster(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Type string              `json:"type"` // "users" | "classes" | "students" | "violations" | "remissions"
		Rows []map[string]string `json:"rows"`
	}
	if err := decodeJSON(r, &req); err != nil || len(req.Rows) == 0 {
		db.WriteError(w, http.StatusBadRequest, "Data impor kosong.")
		return
	}

	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	imported := 0
	skipped := 0
	switch req.Type {
	case "students":
		for _, row := range req.Rows {
			nis := strings.TrimSpace(row["nis"])
			nama := strings.TrimSpace(row["nama"])
			kelasNama := strings.TrimSpace(row["kelas"])
			nisn := strings.TrimSpace(row["nisn"])
			if nis == "" || nama == "" {
				skipped++
				continue
			}
			var nisnPtr *string
			if nisn != "" {
				nisnPtr = &nisn
			}
			sid := uuid.NewString()
			_, err := h.Pool.Exec(r.Context(), `
				INSERT INTO "Siswa" (id, nis, nisn, nama, status, "createdAt", "updatedAt")
				VALUES ($1, $2, $3, $4, 'AKTIF', NOW(), NOW())
				ON CONFLICT (nis) DO UPDATE SET nama = EXCLUDED.nama, nisn = COALESCE(EXCLUDED.nisn, "Siswa".nisn), "updatedAt" = NOW()
			`, sid, nis, nisnPtr, nama)
			if err != nil {
				skipped++
				continue
			}
			_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "Siswa" WHERE nis = $1`, nis).Scan(&sid)
			if kelasNama != "" && taID != "" {
				var kid string
				_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "Kelas" WHERE "tahunAjaranId" = $1 AND LOWER(nama) = LOWER($2) LIMIT 1`, taID, kelasNama).Scan(&kid)
				if kid == "" {
					kid = uuid.NewString()
					_, _ = h.Pool.Exec(r.Context(), `INSERT INTO "Kelas" (id, nama, "tahunAjaranId", "createdAt") VALUES ($1, $2, $3, NOW())`, kid, kelasNama, taID)
				}
				_, _ = h.Pool.Exec(r.Context(), `
					INSERT INTO "SiswaKelas" (id, "siswaId", "kelasId", "tahunAjaranId", "createdAt")
					VALUES ($1, $2, $3, $4, NOW())
					ON CONFLICT ("siswaId", "tahunAjaranId") DO UPDATE SET "kelasId" = EXCLUDED."kelasId"
				`, uuid.NewString(), sid, kid, taID)
			}
			imported++
		}
	case "users":
		for _, row := range req.Rows {
			uname := strings.TrimSpace(row["username"])
			nama := strings.TrimSpace(row["nama"])
			role := strings.ToUpper(strings.TrimSpace(row["role"]))
			pass := strings.TrimSpace(row["password"])
			if pass == "" {
				pass = "123456"
			}
			if uname == "" || nama == "" || role == "" {
				skipped++
				continue
			}
			hash, _ := auth.HashPassword(pass)
			_, err := h.Pool.Exec(r.Context(), `
				INSERT INTO "User" (id, username, "passwordHash", nama, role, "createdAt", "updatedAt")
				VALUES ($1, $2, $3, $4, $5::"Role", NOW(), NOW())
				ON CONFLICT (username) DO NOTHING
			`, uuid.NewString(), uname, hash, nama, role)
			if err == nil {
				imported++
			} else {
				skipped++
			}
		}
	default:
		db.WriteError(w, http.StatusBadRequest, "Tipe impor tidak dikenali.")
		return
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"message": fmt.Sprintf("Impor selesai: %d berhasil, %d dilewati.", imported, skipped),
	})
}
