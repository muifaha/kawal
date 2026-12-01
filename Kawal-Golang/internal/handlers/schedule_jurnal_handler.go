package handlers

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"kawal/internal/auth"
	"kawal/internal/db"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"
)

func (h *Handler) ListScheduleBundle(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	// 1. JamPelajaran
	jamRows, _ := h.Pool.Query(r.Context(), `
		SELECT id, "hariTipe", "jamKe", "waktuMulai", "waktuSelesai", "isIstirahat", COALESCE(keterangan, '')
		FROM "JamPelajaran" ORDER BY "hariTipe" ASC, "jamKe" ASC
	`)
	var jams []map[string]any
	if jamRows != nil {
		for jamRows.Next() {
			var id, ht, wm, ws, ket string
			var jk int
			var ist bool
			if jamRows.Scan(&id, &ht, &jk, &wm, &ws, &ist, &ket) == nil {
				jams = append(jams, map[string]any{
					"id": id, "hariTipe": ht, "jamKe": jk, "waktuMulai": wm, "waktuSelesai": ws, "isIstirahat": ist, "keterangan": ket,
				})
			}
		}
		jamRows.Close()
	}

	// 2. MataPelajaran
	mRows, _ := h.Pool.Query(r.Context(), `SELECT id, kode, nama FROM "MataPelajaran" ORDER BY nama ASC`)
	var mapels []map[string]any
	if mRows != nil {
		for mRows.Next() {
			var id, kode, nama string
			if mRows.Scan(&id, &kode, &nama) == nil {
				mapels = append(mapels, map[string]any{"id": id, "kode": kode, "nama": nama})
			}
		}
		mRows.Close()
	}

	// 3. Teachers list (WAKA/PIKET get all teachers; teachers get only themselves)
	var gurus []map[string]any
	if u.Role == "WAKA" || u.Role == "PIKET" {
		tRows, _ := h.Pool.Query(r.Context(), `
			SELECT id, nama, COALESCE(nip, ''), role::text FROM "User"
			WHERE role IN ('GURU', 'WALAS', 'WAKA', 'BK') ORDER BY nama ASC
		`)
		if tRows != nil {
			for tRows.Next() {
				var id, nama, nip, role string
				if tRows.Scan(&id, &nama, &nip, &role) == nil {
					gurus = append(gurus, map[string]any{"id": id, "nama": nama, "nip": nip, "role": role})
				}
			}
			tRows.Close()
		}
	} else {
		var id, nama, nip, role string
		if h.Pool.QueryRow(r.Context(), `
			SELECT id, nama, COALESCE(nip, ''), role::text FROM "User" WHERE id = $1
		`, u.ID).Scan(&id, &nama, &nip, &role) == nil {
			gurus = append(gurus, map[string]any{"id": id, "nama": nama, "nip": nip, "role": role})
		}
	}

	// 4. JadwalPelajaran (GURU, WALAS, etc. only see their own schedules)
	sqlJ := `
		SELECT jp.id, jp."kelasId", k.nama, jp."guruId", g.nama, jp."mapelId", mp.kode, mp.nama,
		       jp.hari, jp."jamMulai", jp."jamSelesai"
		FROM "JadwalPelajaran" jp
		JOIN "Kelas" k ON k.id = jp."kelasId"
		JOIN "User" g ON g.id = jp."guruId"
		JOIN "MataPelajaran" mp ON mp.id = jp."mapelId"
		WHERE k."tahunAjaranId" = $1
	`
	args := []any{taID}
	if u.Role != "WAKA" && u.Role != "PIKET" {
		sqlJ += ` AND jp."guruId" = $2`
		args = append(args, u.ID)
	}
	sqlJ += ` ORDER BY jp.hari ASC, jp."jamMulai" ASC`

	jRows, _ := h.Pool.Query(r.Context(), sqlJ, args...)
	var jadwals []map[string]any
	if jRows != nil {
		for jRows.Next() {
			var id, kid, knama, gid, gnama, mid, mkode, mnama string
			var hari, jm, js int
			if jRows.Scan(&id, &kid, &knama, &gid, &gnama, &mid, &mkode, &mnama, &hari, &jm, &js) == nil {
				jadwals = append(jadwals, map[string]any{
					"id": id, "kelasId": kid, "kelasNama": knama, "guruId": gid, "guruNama": gnama,
					"mapelId": mid, "mapelKode": mkode, "mapelNama": mnama,
					"hari": hari, "jamMulai": jm, "jamSelesai": js,
				})
			}
		}
		jRows.Close()
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"jams":    jams,
		"mapels":  mapels,
		"gurus":   gurus,
		"jadwals": jadwals,
	})
}

func (h *Handler) SaveJamPelajaran(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID           string `json:"id"`
		HariTipe     string `json:"hariTipe"`
		JamKe        int    `json:"jamKe"`
		WaktuMulai   string `json:"waktuMulai"`
		WaktuSelesai string `json:"waktuSelesai"`
		IsIstirahat  bool   `json:"isIstirahat"`
		Keterangan   string `json:"keterangan"`
	}
	if err := decodeJSON(r, &req); err != nil || req.HariTipe == "" || req.WaktuMulai == "" || req.WaktuSelesai == "" {
		db.WriteError(w, http.StatusBadRequest, "Data jam pelajaran tidak lengkap.")
		return
	}
	var ket *string
	if strings.TrimSpace(req.Keterangan) != "" {
		v := strings.TrimSpace(req.Keterangan)
		ket = &v
	}
	if req.ID != "" {
		_, err := h.Pool.Exec(r.Context(), `
			UPDATE "JamPelajaran" SET "hariTipe" = $1, "jamKe" = $2, "waktuMulai" = $3, "waktuSelesai" = $4, "isIstirahat" = $5, keterangan = $6
			WHERE id = $7
		`, req.HariTipe, req.JamKe, req.WaktuMulai, req.WaktuSelesai, req.IsIstirahat, ket, req.ID)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal memperbarui jam pelajaran.")
			return
		}
	} else {
		_, err := h.Pool.Exec(r.Context(), `
			INSERT INTO "JamPelajaran" (id, "hariTipe", "jamKe", "waktuMulai", "waktuSelesai", "isIstirahat", keterangan)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
		`, uuid.NewString(), req.HariTipe, req.JamKe, req.WaktuMulai, req.WaktuSelesai, req.IsIstirahat, ket)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal menambah jam pelajaran.")
			return
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Jam pelajaran disimpan."})
}

func (h *Handler) DeleteJamPelajaran(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	_, _ = h.Pool.Exec(r.Context(), `DELETE FROM "JamPelajaran" WHERE id = $1`, id)
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Jam pelajaran dihapus."})
}

func (h *Handler) SaveMataPelajaran(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID   string `json:"id"`
		Kode string `json:"kode"`
		Nama string `json:"nama"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Kode) == "" || strings.TrimSpace(req.Nama) == "" {
		db.WriteError(w, http.StatusBadRequest, "Kode dan nama mata pelajaran wajib diisi.")
		return
	}
	if req.ID != "" {
		_, err := h.Pool.Exec(r.Context(), `UPDATE "MataPelajaran" SET kode = $1, nama = $2 WHERE id = $3`, strings.TrimSpace(req.Kode), strings.TrimSpace(req.Nama), req.ID)
		if err != nil {
			db.WriteError(w, http.StatusConflict, "Kode mata pelajaran sudah digunakan.")
			return
		}
	} else {
		_, err := h.Pool.Exec(r.Context(), `INSERT INTO "MataPelajaran" (id, kode, nama, "createdAt") VALUES ($1, $2, $3, NOW())`, uuid.NewString(), strings.TrimSpace(req.Kode), strings.TrimSpace(req.Nama))
		if err != nil {
			db.WriteError(w, http.StatusConflict, "Kode mata pelajaran sudah digunakan.")
			return
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Mata pelajaran disimpan."})
}

func (h *Handler) DeleteMataPelajaran(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	_, _ = h.Pool.Exec(r.Context(), `DELETE FROM "MataPelajaran" WHERE id = $1`, id)
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Mata pelajaran dihapus."})
}

func (h *Handler) SaveJadwal(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID         string `json:"id"`
		KelasID    string `json:"kelasId"`
		GuruID     string `json:"guruId"`
		MapelID    string `json:"mapelId"`
		Hari       int    `json:"hari"`
		JamMulai   int    `json:"jamMulai"`
		JamSelesai int    `json:"jamSelesai"`
	}
	if err := decodeJSON(r, &req); err != nil || req.KelasID == "" || req.GuruID == "" || req.MapelID == "" || req.Hari < 1 || req.Hari > 6 || req.JamMulai <= 0 || req.JamSelesai < req.JamMulai {
		db.WriteError(w, http.StatusBadRequest, "Data jadwal tidak valid (jam mulai harus <= jam selesai).")
		return
	}

	// Real-time conflict check: teacher or class clash on the same day & overlapping periods
	var conflictDesc *string
	_ = h.Pool.QueryRow(r.Context(), `
		SELECT CASE
			WHEN jp."guruId" = $1 THEN 'Bentrok Guru: sudah mengajar di kelas ' || k.nama || ' (Jam ' || jp."jamMulai" || '-' || jp."jamSelesai" || ')'
			ELSE 'Bentrok Kelas: kelas sudah terjadwal dengan ' || g.nama || ' (Jam ' || jp."jamMulai" || '-' || jp."jamSelesai" || ')'
		END
		FROM "JadwalPelajaran" jp
		JOIN "Kelas" k ON k.id = jp."kelasId"
		JOIN "User" g ON g.id = jp."guruId"
		WHERE jp.hari = $3
		  AND jp.id <> $6
		  AND (jp."guruId" = $1 OR jp."kelasId" = $2)
		  AND jp."jamMulai" <= $5 AND jp."jamSelesai" >= $4
		LIMIT 1
	`, req.GuruID, req.KelasID, req.Hari, req.JamMulai, req.JamSelesai, req.ID).Scan(&conflictDesc)
	if conflictDesc != nil {
		db.WriteError(w, http.StatusConflict, *conflictDesc)
		return
	}

	if req.ID != "" {
		_, err := h.Pool.Exec(r.Context(), `
			UPDATE "JadwalPelajaran" SET "kelasId" = $1, "guruId" = $2, "mapelId" = $3, hari = $4, "jamMulai" = $5, "jamSelesai" = $6
			WHERE id = $7
		`, req.KelasID, req.GuruID, req.MapelID, req.Hari, req.JamMulai, req.JamSelesai, req.ID)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal memperbarui jadwal.")
			return
		}
	} else {
		_, err := h.Pool.Exec(r.Context(), `
			INSERT INTO "JadwalPelajaran" (id, "kelasId", "guruId", "mapelId", hari, "jamMulai", "jamSelesai", "createdAt")
			VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
		`, uuid.NewString(), req.KelasID, req.GuruID, req.MapelID, req.Hari, req.JamMulai, req.JamSelesai)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan jadwal.")
			return
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Jadwal pelajaran disimpan."})
}

func (h *Handler) DeleteJadwal(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	_, _ = h.Pool.Exec(r.Context(), `DELETE FROM "JadwalPelajaran" WHERE id = $1`, id)
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Jadwal pelajaran dihapus."})
}

func (h *Handler) ImportJadwalExcel(w http.ResponseWriter, r *http.Request) {
	var req struct {
		FileBase64 string `json:"fileBase64"`
	}
	if err := decodeJSON(r, &req); err != nil || req.FileBase64 == "" {
		db.WriteError(w, http.StatusBadRequest, "File Excel wajib diunggah.")
		return
	}
	b64 := req.FileBase64
	if idx := strings.Index(b64, ";base64,"); idx >= 0 {
		b64 = b64[idx+8:]
	}
	raw, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		db.WriteError(w, http.StatusBadRequest, "Format file base64 tidak valid.")
		return
	}
	xf, err := excelize.OpenReader(bytes.NewReader(raw))
	if err != nil {
		db.WriteError(w, http.StatusBadRequest, "File Excel tidak dapat dibaca.")
		return
	}
	defer xf.Close()

	sheets := xf.GetSheetList()
	if len(sheets) == 0 {
		db.WriteError(w, http.StatusBadRequest, "Sheet Excel kosong.")
		return
	}
	rows, err := xf.GetRows(sheets[0])
	if err != nil || len(rows) < 2 {
		db.WriteError(w, http.StatusBadRequest, "Baris data Excel kosong.")
		return
	}

	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	dayMap := map[string]int{"SENIN": 1, "SELASA": 2, "RABU": 3, "KAMIS": 4, "JUMAT": 5, "SABTU": 6}
	inserted := 0
	skipped := 0
	for i, row := range rows {
		if i == 0 || len(row) < 6 {
			continue
		}
		kelasNama := strings.TrimSpace(row[0])
		hariStr := strings.ToUpper(strings.TrimSpace(row[1]))
		jm, _ := strconv.Atoi(strings.TrimSpace(row[2]))
		js, _ := strconv.Atoi(strings.TrimSpace(row[3]))
		mapelKode := strings.TrimSpace(row[4])
		guruUser := strings.TrimSpace(row[5])

		hari := dayMap[hariStr]
		if hari == 0 {
			hari, _ = strconv.Atoi(hariStr)
		}
		if kelasNama == "" || hari < 1 || jm <= 0 || js < jm || mapelKode == "" || guruUser == "" {
			skipped++
			continue
		}

		var kid, mid, gid string
		if h.Pool.QueryRow(r.Context(), `SELECT id FROM "Kelas" WHERE "tahunAjaranId" = $1 AND LOWER(nama) = LOWER($2) LIMIT 1`, taID, kelasNama).Scan(&kid) != nil {
			skipped++
			continue
		}
		if h.Pool.QueryRow(r.Context(), `SELECT id FROM "MataPelajaran" WHERE LOWER(kode) = LOWER($1) OR LOWER(nama) = LOWER($1) LIMIT 1`, mapelKode).Scan(&mid) != nil {
			skipped++
			continue
		}
		if h.Pool.QueryRow(r.Context(), `SELECT id FROM "User" WHERE LOWER(username) = LOWER($1) OR LOWER(nama) = LOWER($1) LIMIT 1`, guruUser).Scan(&gid) != nil {
			skipped++
			continue
		}

		_, err := h.Pool.Exec(r.Context(), `
			INSERT INTO "JadwalPelajaran" (id, "kelasId", "guruId", "mapelId", hari, "jamMulai", "jamSelesai", "createdAt")
			VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
		`, uuid.NewString(), kid, gid, mid, hari, jm, js)
		if err == nil {
			inserted++
		} else {
			skipped++
		}
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"message": fmt.Sprintf("Impor jadwal selesai: %d ditambahkan, %d dilewati.", inserted, skipped),
	})
}

func (h *Handler) GetJurnalSessionData(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	jadwalID := r.URL.Query().Get("jadwalId")
	kelasID := r.URL.Query().Get("kelasId")
	dateStr := r.URL.Query().Get("tanggal")
	if dateStr == "" {
		dateStr = db.TodayWIB()
	}

	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	var jadwalGuruID, jadwalMapelID, foundKelasID string
	if jadwalID != "" {
		_ = h.Pool.QueryRow(r.Context(), `SELECT "kelasId", "guruId", "mapelId" FROM "JadwalPelajaran" WHERE id = $1`, jadwalID).Scan(&foundKelasID, &jadwalGuruID, &jadwalMapelID)
		if u.Role != "WAKA" && u.Role != "PIKET" && jadwalGuruID != "" && jadwalGuruID != u.ID {
			db.WriteError(w, http.StatusForbidden, "Jadwal mengajar ini bukan milik Anda.")
			return
		}
		if kelasID == "" {
			kelasID = foundKelasID
		}
	}
	if kelasID == "" {
		db.WriteError(w, http.StatusBadRequest, "Kelas tidak ditemukan.")
		return
	}

	var className string
	_ = h.Pool.QueryRow(r.Context(), `SELECT nama FROM "Kelas" WHERE id = $1`, kelasID).Scan(&className)

	settings, _ := db.LoadSettings(r.Context(), h.Pool)
	holidays, _ := db.LoadHolidays(r.Context(), h.Pool)
	isHol, holName, _ := db.CheckClassHoliday(dateStr, className, holidays, settings)

	// Students + daily attendance indicator for teacher context
	sRows, _ := h.Pool.Query(r.Context(), `
		SELECT s.id, s.nis, s.nama, COALESCE(a.status::text, '') AS daily_status
		FROM "SiswaKelas" sk
		JOIN "Siswa" s ON s.id = sk."siswaId"
		LEFT JOIN "Absensi" a ON a."siswaId" = s.id AND a.tanggal = $2::date
		WHERE sk."kelasId" = $1 AND sk."tahunAjaranId" = $3 AND s.status = 'AKTIF'
		ORDER BY s.nama ASC
	`, kelasID, dateStr, taID)
	var students []map[string]any
	if sRows != nil {
		for sRows.Next() {
			var id, nis, nama, dst string
			if sRows.Scan(&id, &nis, &nama, &dst) == nil {
				students = append(students, map[string]any{
					"siswaId":     id,
					"nis":         nis,
					"nama":        nama,
					"dailyStatus": dst,
				})
			}
		}
		sRows.Close()
	}

	// Check existing draft
	var draft map[string]any
	if jadwalID != "" {
		var nj, keg, pjson, ajson *string
		var upd time.Time
		if h.Pool.QueryRow(r.Context(), `
			SELECT "namaJurnal", kegiatan, "photosJson", "attendanceJson", "updatedAt"
			FROM "JurnalDraft" WHERE "jadwalId" = $1 AND "guruId" = $2
		`, jadwalID, u.ID).Scan(&nj, &keg, &pjson, &ajson, &upd) == nil {
			draft = map[string]any{
				"namaJurnal":     nj,
				"kegiatan":       keg,
				"photosJson":     pjson,
				"attendanceJson": ajson,
				"updatedAt":      upd,
			}
		}
	}

	// Check existing submitted journal
	var existingJurnal map[string]any
	if jadwalID != "" {
		var jid, nj, keg string
		var ra, foto, fk *string
		targetGuruID := u.ID
		if (u.Role == "WAKA" || u.Role == "PIKET") && jadwalGuruID != "" {
			targetGuruID = jadwalGuruID
		}
		var errExisting error
		if jadwalMapelID != "" {
			errExisting = h.Pool.QueryRow(r.Context(), `
				SELECT id, "namaJurnal", kegiatan, "rencanaAksi", foto, "fotoKeterangan"
				FROM "JurnalMengajar"
				WHERE ("jadwalId" = $1 OR ("kelasId" = $3 AND "mapelId" = $4 AND "guruId" = $5))
				  AND tanggal = $2::date
				ORDER BY CASE WHEN "jadwalId" = $1 THEN 0 ELSE 1 END
				LIMIT 1
			`, jadwalID, dateStr, kelasID, jadwalMapelID, targetGuruID).Scan(&jid, &nj, &keg, &ra, &foto, &fk)
		} else {
			errExisting = h.Pool.QueryRow(r.Context(), `
				SELECT id, "namaJurnal", kegiatan, "rencanaAksi", foto, "fotoKeterangan"
				FROM "JurnalMengajar"
				WHERE "jadwalId" = $1 AND tanggal = $2::date
				LIMIT 1
			`, jadwalID, dateStr).Scan(&jid, &nj, &keg, &ra, &foto, &fk)
		}
		if errExisting == nil {
			attMap := make(map[string]string)
			jaRows, _ := h.Pool.Query(r.Context(), `SELECT "siswaId", status FROM "JurnalAbsensi" WHERE "jurnalId" = $1`, jid)
			if jaRows != nil {
				for jaRows.Next() {
					var sid, st string
					if jaRows.Scan(&sid, &st) == nil {
						attMap[sid] = st
					}
				}
				jaRows.Close()
			}
			existingJurnal = map[string]any{
				"id":             jid,
				"namaJurnal":     nj,
				"kegiatan":       keg,
				"rencanaAksi":    ra,
				"foto":           foto,
				"fotoKeterangan": fk,
				"attendance":     attMap,
			}
		}
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success":        true,
		"kelasNama":      className,
		"isHoliday":      isHol,
		"holidayName":    holName,
		"students":       students,
		"draft":          draft,
		"existingJurnal": existingJurnal,
	})
}

func (h *Handler) SaveJurnalDraft(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		JadwalID       string `json:"jadwalId"`
		NamaJurnal     string `json:"namaJurnal"`
		Kegiatan       string `json:"kegiatan"`
		PhotosJson     string `json:"photosJson"`
		AttendanceJson string `json:"attendanceJson"`
	}
	if err := decodeJSON(r, &req); err != nil || req.JadwalID == "" {
		db.WriteError(w, http.StatusBadRequest, "jadwalId wajib diisi.")
		return
	}

	_, err := h.Pool.Exec(r.Context(), `
		INSERT INTO "JurnalDraft" (id, "jadwalId", "guruId", "namaJurnal", kegiatan, "photosJson", "attendanceJson", "updatedAt")
		VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
		ON CONFLICT ("jadwalId", "guruId")
		DO UPDATE SET "namaJurnal" = EXCLUDED."namaJurnal", kegiatan = EXCLUDED.kegiatan,
		              "photosJson" = EXCLUDED."photosJson", "attendanceJson" = EXCLUDED."attendanceJson",
		              "updatedAt" = NOW()
	`, uuid.NewString(), req.JadwalID, u.ID, req.NamaJurnal, req.Kegiatan, req.PhotosJson, req.AttendanceJson)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan draf jurnal.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "savedAt": time.Now().In(db.WibLoc).Format("15:04")})
}

func (h *Handler) SaveJurnal(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		JurnalID       string `json:"jurnalId"`
		JadwalID       string `json:"jadwalId"`
		KelasID        string `json:"kelasId"`
		MapelID        string `json:"mapelId"`
		JamMulai       int    `json:"jamMulai"`
		JamSelesai     int    `json:"jamSelesai"`
		Tanggal        string `json:"tanggal"`
		NamaJurnal     string `json:"namaJurnal"`
		Kegiatan       string `json:"kegiatan"`
		RencanaAksi    string `json:"rencanaAksi"`
		FotoBase64     string `json:"fotoBase64"`
		FotoKeterangan string `json:"fotoKeterangan"`
		IsCustom       bool   `json:"isCustom"`
		Attendance     []struct {
			SiswaID string `json:"siswaId"`
			Status  string `json:"status"`
		} `json:"attendance"`
	}
	if err := decodeJSON(r, &req); err != nil || req.Tanggal == "" || strings.TrimSpace(req.NamaJurnal) == "" || strings.TrimSpace(req.Kegiatan) == "" {
		db.WriteError(w, http.StatusBadRequest, "Judul jurnal, tanggal, dan deskripsi kegiatan wajib diisi.")
		return
	}

	if req.JadwalID != "" {
		var schedKelasID, schedMapelID, jadwalGuruID string
		var schedJM, schedJS int
		_ = h.Pool.QueryRow(r.Context(), `
			SELECT "kelasId", "mapelId", "jamMulai", "jamSelesai", "guruId" FROM "JadwalPelajaran" WHERE id = $1
		`, req.JadwalID).Scan(&schedKelasID, &schedMapelID, &schedJM, &schedJS, &jadwalGuruID)
		if u.Role != "WAKA" && u.Role != "PIKET" && jadwalGuruID != "" && jadwalGuruID != u.ID {
			db.WriteError(w, http.StatusForbidden, "Jadwal mengajar ini bukan milik Anda.")
			return
		}
		if req.KelasID == "" {
			req.KelasID = schedKelasID
		}
		if req.MapelID == "" {
			req.MapelID = schedMapelID
		}
		if req.JamMulai == 0 {
			req.JamMulai = schedJM
		}
		if req.JamSelesai == 0 {
			req.JamSelesai = schedJS
		}
	}

	if req.IsCustom && (req.KelasID == "" || req.MapelID == "") {
		// Fallback to general class/mapel if custom activity
		var taID string
		_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)
		if req.KelasID == "" {
			_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "Kelas" WHERE nama = 'KEGIATAN UMUM' AND "tahunAjaranId" = $1 LIMIT 1`, taID).Scan(&req.KelasID)
			if req.KelasID == "" {
				req.KelasID = uuid.NewString()
				_, _ = h.Pool.Exec(r.Context(), `INSERT INTO "Kelas" (id, nama, "tahunAjaranId", "createdAt") VALUES ($1, 'KEGIATAN UMUM', $2, NOW())`, req.KelasID, taID)
			}
		}
		if req.MapelID == "" {
			_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "MataPelajaran" WHERE nama = 'Kegiatan Pembelajaran' LIMIT 1`).Scan(&req.MapelID)
			if req.MapelID == "" {
				req.MapelID = uuid.NewString()
				_, _ = h.Pool.Exec(r.Context(), `INSERT INTO "MataPelajaran" (id, kode, nama, "createdAt") VALUES ($1, 'KEG-UMUM', 'Kegiatan Pembelajaran', NOW())`, req.MapelID)
			}
		}
		if req.JamMulai <= 0 {
			req.JamMulai = 1
		}
		if req.JamSelesai <= 0 {
			req.JamSelesai = req.JamMulai
		}
	}

	// Duplicate guard when creating a new journal
	if req.JurnalID == "" {
		var dupTime *time.Time
		if req.JadwalID != "" {
			_ = h.Pool.QueryRow(r.Context(), `
				SELECT "createdAt" FROM "JurnalMengajar"
				WHERE "jadwalId" = $1 AND tanggal = $2::date LIMIT 1
			`, req.JadwalID, req.Tanggal).Scan(&dupTime)
		} else {
			_ = h.Pool.QueryRow(r.Context(), `
				SELECT "createdAt" FROM "JurnalMengajar"
				WHERE "kelasId" = $1 AND "guruId" = $2 AND "mapelId" = $3 AND "jamMulai" = $4 AND tanggal = $5::date AND "namaJurnal" = $6
				LIMIT 1
			`, req.KelasID, u.ID, req.MapelID, req.JamMulai, req.Tanggal, strings.TrimSpace(req.NamaJurnal)).Scan(&dupTime)
		}
		if dupTime != nil {
			db.WriteError(w, http.StatusConflict, fmt.Sprintf("Jurnal serupa sudah tercatat pada %s.", dupTime.In(db.WibLoc).Format("15:04")))
			return
		}
	}

	var fotoPath *string
	if req.FotoBase64 != "" {
		if strings.HasPrefix(req.FotoBase64, "/uploads/") {
			fotoPath = &req.FotoBase64
		} else if p, err := h.saveBase64File(req.FotoBase64, "jurnal", "jurnal"); err == nil && p != "" {
			fotoPath = &p
		}
	}

	var jadwalPtr, raPtr, fkPtr *string
	if req.JadwalID != "" {
		jadwalPtr = &req.JadwalID
	}
	if strings.TrimSpace(req.RencanaAksi) != "" {
		v := strings.TrimSpace(req.RencanaAksi)
		raPtr = &v
	}
	if strings.TrimSpace(req.FotoKeterangan) != "" {
		v := strings.TrimSpace(req.FotoKeterangan)
		fkPtr = &v
	}

	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memulai transaksi.")
		return
	}
	defer tx.Rollback(r.Context())

	jurnalID := req.JurnalID
	if jurnalID != "" {
		_, err = tx.Exec(r.Context(), `
			UPDATE "JurnalMengajar"
			SET "namaJurnal" = $1, kegiatan = $2, "rencanaAksi" = $3,
			    foto = COALESCE($4, foto), "fotoKeterangan" = $5
			WHERE id = $6 AND "guruId" = $7
		`, strings.TrimSpace(req.NamaJurnal), strings.TrimSpace(req.Kegiatan), raPtr, fotoPath, fkPtr, jurnalID, u.ID)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal memperbarui jurnal.")
			return
		}
		_, _ = tx.Exec(r.Context(), `DELETE FROM "JurnalAbsensi" WHERE "jurnalId" = $1`, jurnalID)
	} else {
		jurnalID = uuid.NewString()
		_, err = tx.Exec(r.Context(), `
			INSERT INTO "JurnalMengajar" (
				id, "jadwalId", "kelasId", "guruId", "mapelId", "jamMulai", "jamSelesai",
				tanggal, "namaJurnal", kegiatan, "rencanaAksi", foto, "fotoKeterangan", "createdAt"
			) VALUES (
				$1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10, $11, $12, $13, NOW()
			)
		`, jurnalID, jadwalPtr, req.KelasID, u.ID, req.MapelID, req.JamMulai, req.JamSelesai,
			req.Tanggal, strings.TrimSpace(req.NamaJurnal), strings.TrimSpace(req.Kegiatan), raPtr, fotoPath, fkPtr)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan jurnal mengajar.")
			return
		}
	}

	for _, a := range req.Attendance {
		_, _ = tx.Exec(r.Context(), `
			INSERT INTO "JurnalAbsensi" (id, "jurnalId", "siswaId", status) VALUES ($1, $2, $3, $4)
		`, uuid.NewString(), jurnalID, a.SiswaID, a.Status)
	}

	// Automatically delete draft after submit!
	if req.JadwalID != "" {
		_, _ = tx.Exec(r.Context(), `DELETE FROM "JurnalDraft" WHERE "jadwalId" = $1 AND "guruId" = $2`, req.JadwalID, u.ID)
	}

	if err := tx.Commit(r.Context()); err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal commit jurnal.")
		return
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success":  true,
		"message":  "Jurnal mengajar berhasil disimpan.",
		"jurnalId": jurnalID,
	})
}

func (h *Handler) ListJurnalHistory(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	dateStr := r.URL.Query().Get("tanggal")

	sqlStr := `
		SELECT jm.id, jm."jadwalId", jm."kelasId", k.nama, jm."guruId", g.nama,
		       jm."mapelId", mp.nama, jm."jamMulai", jm."jamSelesai", jm.tanggal::text,
		       jm."namaJurnal", jm.kegiatan, COALESCE(jm."rencanaAksi", ''), COALESCE(jm.foto, ''), COALESCE(jm."fotoKeterangan", ''),
		       (SELECT COUNT(*) FROM "JurnalAbsensi" ja WHERE ja."jurnalId" = jm.id AND ja.status <> 'H') AS tidak_hadir
		FROM "JurnalMengajar" jm
		JOIN "Kelas" k ON k.id = jm."kelasId"
		JOIN "User" g ON g.id = jm."guruId"
		JOIN "MataPelajaran" mp ON mp.id = jm."mapelId"
		WHERE 1=1
	`
	var args []any
	argIdx := 1
	if u.Role != "WAKA" && u.Role != "PIKET" {
		sqlStr += fmt.Sprintf(` AND jm."guruId" = $%d`, argIdx)
		args = append(args, u.ID)
		argIdx++
	}
	if dateStr != "" {
		sqlStr += fmt.Sprintf(` AND jm.tanggal = $%d::date`, argIdx)
		args = append(args, dateStr)
		argIdx++
	}
	sqlStr += ` ORDER BY jm.tanggal DESC, jm."jamMulai" ASC LIMIT 200`

	rows, err := h.Pool.Query(r.Context(), sqlStr, args...)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat riwayat jurnal.")
		return
	}
	defer rows.Close()

	var list []map[string]any
	for rows.Next() {
		var id, kid, knama, gid, gnama, mid, mnama, tgl, nj, keg, ra, foto, fk string
		var jid *string
		var jm, js, th int
		if rows.Scan(&id, &jid, &kid, &knama, &gid, &gnama, &mid, &mnama, &jm, &js, &tgl, &nj, &keg, &ra, &foto, &fk, &th) == nil {
			if len(tgl) >= 10 {
				tgl = tgl[:10]
			}
			list = append(list, map[string]any{
				"id": id, "jadwalId": jid, "kelasId": kid, "kelasNama": knama,
				"guruId": gid, "guruNama": gnama, "mapelId": mid, "mapelNama": mnama,
				"jamMulai": jm, "jamSelesai": js, "tanggal": tgl, "namaJurnal": nj,
				"kegiatan": keg, "rencanaAksi": ra, "foto": foto, "fotoKeterangan": fk,
				"tidakHadirCount": th,
			})
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "data": list})
}

func (h *Handler) DeleteJurnal(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if u.Role == "WAKA" {
		_, _ = h.Pool.Exec(r.Context(), `DELETE FROM "JurnalMengajar" WHERE id = $1`, id)
	} else {
		_, _ = h.Pool.Exec(r.Context(), `DELETE FROM "JurnalMengajar" WHERE id = $1 AND "guruId" = $2`, id, u.ID)
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Jurnal dihapus."})
}

func (h *Handler) DailyJurnalMatrix(w http.ResponseWriter, r *http.Request) {
	dateStr := r.URL.Query().Get("tanggal")
	if dateStr == "" {
		dateStr = db.TodayWIB()
	}
	tDate, err := time.Parse("2006-01-02", dateStr)
	if err != nil {
		db.WriteError(w, http.StatusBadRequest, "Format tanggal tidak valid.")
		return
	}
	dayNum := int(tDate.Weekday())
	if dayNum == 0 {
		dayNum = 7
	}

	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	rows, err := h.Pool.Query(r.Context(), `
		SELECT jp.id, k.id, k.nama, g.nama, mp.nama, jp."jamMulai", jp."jamSelesai",
		       COALESCE((SELECT jm.id FROM "JurnalMengajar" jm WHERE jm."jadwalId" = jp.id AND jm.tanggal = $2::date LIMIT 1), '') AS jurnal_id,
		       COALESCE((SELECT jm."namaJurnal" FROM "JurnalMengajar" jm WHERE jm."jadwalId" = jp.id AND jm.tanggal = $2::date LIMIT 1), '') AS nama_jurnal
		FROM "JadwalPelajaran" jp
		JOIN "Kelas" k ON k.id = jp."kelasId"
		JOIN "User" g ON g.id = jp."guruId"
		JOIN "MataPelajaran" mp ON mp.id = jp."mapelId"
		WHERE k."tahunAjaranId" = $1 AND jp.hari = $3
		ORDER BY k.nama ASC, jp."jamMulai" ASC
	`, taID, dateStr, dayNum)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat matriks jurnal harian.")
		return
	}
	defer rows.Close()

	var items []map[string]any
	for rows.Next() {
		var jid, kid, knama, gnama, mnama, jurnalID, nj string
		var jm, js int
		if rows.Scan(&jid, &kid, &knama, &gnama, &mnama, &jm, &js, &jurnalID, &nj) == nil {
			items = append(items, map[string]any{
				"jadwalId": jid, "kelasId": kid, "kelasNama": knama, "guruNama": gnama,
				"mapelNama": mnama, "jamMulai": jm, "jamSelesai": js,
				"filled": jurnalID != "", "jurnalId": jurnalID, "namaJurnal": nj,
			})
		}
	}
	sort.Slice(items, func(i, j int) bool {
		ci, cj := items[i]["kelasNama"].(string), items[j]["kelasNama"].(string)
		ri, rj := db.ClassGradeRank(ci), db.ClassGradeRank(cj)
		if ri != rj {
			return ri < rj
		}
		if ci != cj {
			return ci < cj
		}
		return items[i]["jamMulai"].(int) < items[j]["jamMulai"].(int)
	})

	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "tanggal": dateStr, "data": items})
}

func (h *Handler) GetJurnalCetakData(w http.ResponseWriter, r *http.Request) {
	guruID := r.URL.Query().Get("guruId")
	tanggal := r.URL.Query().Get("tanggal")
	jurnalID := r.URL.Query().Get("jurnalId")
	tipe := r.URL.Query().Get("tipe")
	token := r.URL.Query().Get("token")

	// Allow either authenticated session or valid RENCANA_AKSI_TOKEN
	cookie, cErr := r.Cookie(auth.CookieName)
	authed := false
	if cErr == nil && cookie.Value != "" {
		if _, err := auth.VerifyToken(cookie.Value, h.Cfg.JWTSecret); err == nil {
			authed = true
		}
	}
	if !authed && (token == "" || token != h.Cfg.RencanaAksiToken) {
		db.WriteError(w, http.StatusUnauthorized, "Token tidak valid atau belum login.")
		return
	}

	settings, _ := db.LoadSettings(r.Context(), h.Pool)
	var guruNama, guruNip, guruTtd string
	_ = h.Pool.QueryRow(r.Context(), `SELECT nama, COALESCE(nip, '-'), COALESCE(ttd, '') FROM "User" WHERE id = $1`, guruID).Scan(&guruNama, &guruNip, &guruTtd)

	sqlStr := `
		SELECT jm.id, jm."jadwalId", k.nama, mp.nama, jm."jamMulai", jm."jamSelesai", jm.tanggal::text,
		       jm."namaJurnal", jm.kegiatan, COALESCE(jm."rencanaAksi", ''), COALESCE(jm.foto, ''), COALESCE(jm."fotoKeterangan", '')
		FROM "JurnalMengajar" jm
		JOIN "Kelas" k ON k.id = jm."kelasId"
		JOIN "MataPelajaran" mp ON mp.id = jm."mapelId"
		WHERE jm."guruId" = $1 AND jm.tanggal = $2::date
	`
	args := []any{guruID, tanggal}
	if jurnalID != "" {
		sqlStr += ` AND jm.id = $3`
		args = append(args, jurnalID)
	} else if tipe == "kbm" {
		sqlStr += ` AND jm."jadwalId" IS NOT NULL`
	} else if tipe == "tambahan" {
		sqlStr += ` AND (jm."jadwalId" IS NULL OR k.nama = 'KEGIATAN UMUM')`
	}
	sqlStr += ` ORDER BY jm."jamMulai" ASC`

	rows, err := h.Pool.Query(r.Context(), sqlStr, args...)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat data cetak jurnal.")
		return
	}
	defer rows.Close()

	var journals []map[string]any
	for rows.Next() {
		var id, knama, mnama, tgl, nj, keg, ra, foto, fk string
		var jid *string
		var jm, js int
		if rows.Scan(&id, &jid, &knama, &mnama, &jm, &js, &tgl, &nj, &keg, &ra, &foto, &fk) == nil {
			if len(tgl) >= 10 {
				tgl = tgl[:10]
			}
			// Load attendance summary for this journal
			jaRows, _ := h.Pool.Query(r.Context(), `
				SELECT s.nama, ja.status FROM "JurnalAbsensi" ja JOIN "Siswa" s ON s.id = ja."siswaId"
				WHERE ja."jurnalId" = $1 AND ja.status <> 'H' ORDER BY s.nama ASC
			`, id)
			var absen []map[string]string
			if jaRows != nil {
				for jaRows.Next() {
					var sn, st string
					if jaRows.Scan(&sn, &st) == nil {
						absen = append(absen, map[string]string{"nama": sn, "status": st})
					}
				}
				jaRows.Close()
			}
			journals = append(journals, map[string]any{
				"id": id, "jadwalId": jid, "kelasNama": knama, "mapelNama": mnama,
				"jamMulai": jm, "jamSelesai": js, "tanggal": tgl, "namaJurnal": nj,
				"kegiatan": keg, "rencanaAksi": ra, "foto": foto, "fotoKeterangan": fk,
				"ketidakhadiran": absen,
			})
		}
	}

	_ = json.NewEncoder(ioDiscard{})
	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success":  true,
		"guru":     map[string]string{"id": guruID, "nama": guruNama, "nip": guruNip, "ttd": guruTtd},
		"tanggal":  tanggal,
		"settings": settings,
		"journals": journals,
	})
}

type ioDiscard struct{}

func (ioDiscard) Write(p []byte) (int, error) { return len(p), nil }
