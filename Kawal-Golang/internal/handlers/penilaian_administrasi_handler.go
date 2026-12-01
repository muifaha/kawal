package handlers

import (
	"fmt"
	"math"
	"net/http"
	"strings"

	"kawal/internal/auth"
	"kawal/internal/db"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func (h *Handler) GetTeacherClassesSubjects(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	var kelasRows, mapelRows interface {
		Next() bool
		Close()
		Scan(...any) error
	}
	var err error
	if u.Role == "WAKA" {
		kelasRows, err = h.Pool.Query(r.Context(), `SELECT id, nama FROM "Kelas" WHERE "tahunAjaranId" = $1 ORDER BY nama ASC`, taID)
		if err == nil {
			mapelRows, err = h.Pool.Query(r.Context(), `SELECT id, kode, nama FROM "MataPelajaran" ORDER BY nama ASC`)
		}
	} else {
		kelasRows, err = h.Pool.Query(r.Context(), `
			SELECT DISTINCT k.id, k.nama
			FROM "Kelas" k
			LEFT JOIN "JadwalPelajaran" jp ON jp."kelasId" = k.id
			WHERE k."tahunAjaranId" = $1 AND (jp."guruId" = $2 OR k."walasId" = $2)
			ORDER BY k.nama ASC
		`, taID, u.ID)
		if err == nil {
			mapelRows, err = h.Pool.Query(r.Context(), `
				SELECT DISTINCT mp.id, mp.kode, mp.nama
				FROM "MataPelajaran" mp
				LEFT JOIN "JadwalPelajaran" jp ON jp."mapelId" = mp.id
				WHERE jp."guruId" = $1 OR NOT EXISTS (SELECT 1 FROM "JadwalPelajaran" WHERE "guruId" = $1)
				ORDER BY mp.nama ASC
			`, u.ID)
		}
	}
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat kelas dan mata pelajaran.")
		return
	}

	var classes, mapels []map[string]string
	for kelasRows.Next() {
		var id, nama string
		if kelasRows.Scan(&id, &nama) == nil {
			classes = append(classes, map[string]string{"id": id, "nama": nama})
		}
	}
	kelasRows.Close()
	for mapelRows.Next() {
		var id, kode, nama string
		if mapelRows.Scan(&id, &kode, &nama) == nil {
			mapels = append(mapels, map[string]string{"id": id, "kode": kode, "nama": nama})
		}
	}
	mapelRows.Close()

	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "classes": classes, "mapels": mapels})
}

func (h *Handler) ListTujuanPembelajaran(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	mapelID := r.URL.Query().Get("mapelId")
	tingkat := r.URL.Query().Get("tingkat")

	sqlStr := `
		SELECT tp.id, tp."guruId", tp."kelasId", tp."mapelId", mp.nama, tp."tingkatKelas", tp.materi, tp."kodeTp", COALESCE(tp.deskripsi, ''), tp.semester
		FROM "TujuanPembelajaran" tp
		JOIN "MataPelajaran" mp ON mp.id = tp."mapelId"
		WHERE 1=1
	`
	var args []any
	idx := 1
	if u.Role != "WAKA" {
		sqlStr += fmt.Sprintf(` AND tp."guruId" = $%d`, idx)
		args = append(args, u.ID)
		idx++
	}
	if mapelID != "" {
		sqlStr += fmt.Sprintf(` AND tp."mapelId" = $%d`, idx)
		args = append(args, mapelID)
		idx++
	}
	if tingkat != "" {
		sqlStr += fmt.Sprintf(` AND tp."tingkatKelas" = $%d`, idx)
		args = append(args, tingkat)
		idx++
	}
	sqlStr += ` ORDER BY tp."tingkatKelas" ASC, tp.semester ASC, tp.materi ASC, tp."kodeTp" ASC`

	rows, err := h.Pool.Query(r.Context(), sqlStr, args...)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat tujuan pembelajaran.")
		return
	}
	defer rows.Close()

	var list []map[string]any
	for rows.Next() {
		var id, gid, mid, mnama, tk, mat, kode, desk string
		var kid *string
		var sem int
		if rows.Scan(&id, &gid, &kid, &mid, &mnama, &tk, &mat, &kode, &desk, &sem) == nil {
			list = append(list, map[string]any{
				"id": id, "guruId": gid, "kelasId": kid, "mapelId": mid, "mapelNama": mnama,
				"tingkatKelas": tk, "materi": mat, "kodeTp": kode, "deskripsi": desk, "semester": sem,
			})
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "data": list})
}

func (h *Handler) SaveTujuanPembelajaran(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		ID           string `json:"id"`
		MapelID      string `json:"mapelId"`
		TingkatKelas string `json:"tingkatKelas"`
		Materi       string `json:"materi"`
		KodeTp       string `json:"kodeTp"`
		Deskripsi    string `json:"deskripsi"`
		Semester     int    `json:"semester"`
	}
	if err := decodeJSON(r, &req); err != nil || req.MapelID == "" || strings.TrimSpace(req.Materi) == "" || strings.TrimSpace(req.KodeTp) == "" {
		db.WriteError(w, http.StatusBadRequest, "Mapel, materi, dan kode TP wajib diisi.")
		return
	}
	if req.TingkatKelas == "" {
		req.TingkatKelas = "X"
	}
	if req.Semester != 2 {
		req.Semester = 1
	}

	var desk *string
	if strings.TrimSpace(req.Deskripsi) != "" {
		v := strings.TrimSpace(req.Deskripsi)
		desk = &v
	}

	if req.ID != "" {
		_, err := h.Pool.Exec(r.Context(), `
			UPDATE "TujuanPembelajaran"
			SET "mapelId" = $1, "tingkatKelas" = $2, materi = $3, "kodeTp" = $4, deskripsi = $5, semester = $6, "updatedAt" = NOW()
			WHERE id = $7
		`, req.MapelID, req.TingkatKelas, strings.TrimSpace(req.Materi), strings.TrimSpace(req.KodeTp), desk, req.Semester, req.ID)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal memperbarui TP.")
			return
		}
	} else {
		_, err := h.Pool.Exec(r.Context(), `
			INSERT INTO "TujuanPembelajaran" (id, "guruId", "mapelId", "tingkatKelas", materi, "kodeTp", deskripsi, semester, "createdAt", "updatedAt")
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
		`, uuid.NewString(), u.ID, req.MapelID, req.TingkatKelas, strings.TrimSpace(req.Materi), strings.TrimSpace(req.KodeTp), desk, req.Semester)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal membuat TP.")
			return
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Tujuan Pembelajaran disimpan."})
}

func (h *Handler) DeleteTujuanPembelajaran(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	_, _ = h.Pool.Exec(r.Context(), `DELETE FROM "TujuanPembelajaran" WHERE id = $1`, id)
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Tujuan Pembelajaran dihapus."})
}

func (h *Handler) ListPenilaianKelas(w http.ResponseWriter, r *http.Request) {
	kelasID := r.URL.Query().Get("kelasId")
	mapelID := r.URL.Query().Get("mapelId")
	if kelasID == "" || mapelID == "" {
		db.WriteError(w, http.StatusBadRequest, "kelasId dan mapelId wajib dipilih.")
		return
	}

	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT "tahunAjaranId" FROM "Kelas" WHERE id = $1`, kelasID).Scan(&taID)
	var totalSiswa int
	_ = h.Pool.QueryRow(r.Context(), `SELECT COUNT(*) FROM "SiswaKelas" sk JOIN "Siswa" s ON s.id = sk."siswaId" WHERE sk."kelasId" = $1 AND sk."tahunAjaranId" = $2 AND s.status = 'AKTIF'`, kelasID, taID).Scan(&totalSiswa)

	rows, err := h.Pool.Query(r.Context(), `
		SELECT pk.id, pk."namaPenilaian", pk."jenisPenilaian", COALESCE(pk.materi, ''), COALESCE(pk."tpCode", ''),
		       pk.tanggal::text, COALESCE(pk.deskripsi, ''),
		       (SELECT COUNT(*) FROM "PenilaianSiswa" ps WHERE ps."penilaianKelasId" = pk.id) AS filled
		FROM "PenilaianKelas" pk
		WHERE pk."kelasId" = $1 AND pk."mapelId" = $2
		ORDER BY pk.tanggal DESC, pk."createdAt" DESC
	`, kelasID, mapelID)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat daftar penilaian.")
		return
	}
	defer rows.Close()

	var list []map[string]any
	for rows.Next() {
		var id, nama, jenis, mat, tp, tgl, desk string
		var filled int
		if rows.Scan(&id, &nama, &jenis, &mat, &tp, &tgl, &desk, &filled) == nil {
			if len(tgl) >= 10 {
				tgl = tgl[:10]
			}
			list = append(list, map[string]any{
				"id": id, "namaPenilaian": nama, "jenisPenilaian": jenis, "materi": mat,
				"tpCode": tp, "tanggal": tgl, "deskripsi": desk, "filledCount": filled, "totalSiswa": totalSiswa,
			})
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "data": list})
}

func (h *Handler) SavePenilaianKelas(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		ID             string `json:"id"`
		KelasID        string `json:"kelasId"`
		MapelID        string `json:"mapelId"`
		NamaPenilaian  string `json:"namaPenilaian"`
		JenisPenilaian string `json:"jenisPenilaian"`
		Materi         string `json:"materi"`
		TpCode         string `json:"tpCode"`
		Tanggal        string `json:"tanggal"`
		Deskripsi      string `json:"deskripsi"`
	}
	if err := decodeJSON(r, &req); err != nil || req.KelasID == "" || req.MapelID == "" || strings.TrimSpace(req.NamaPenilaian) == "" {
		db.WriteError(w, http.StatusBadRequest, "Kelas, mapel, dan nama penilaian wajib diisi.")
		return
	}
	if req.JenisPenilaian == "" {
		req.JenisPenilaian = "FORMATIF"
	}
	if req.Tanggal == "" {
		req.Tanggal = db.TodayWIB()
	}

	if req.ID != "" {
		_, err := h.Pool.Exec(r.Context(), `
			UPDATE "PenilaianKelas"
			SET "namaPenilaian" = $1, "jenisPenilaian" = $2, materi = $3, "tpCode" = $4, tanggal = $5::date, deskripsi = $6, "updatedAt" = NOW()
			WHERE id = $7
		`, strings.TrimSpace(req.NamaPenilaian), req.JenisPenilaian, req.Materi, req.TpCode, req.Tanggal, req.Deskripsi, req.ID)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal memperbarui penilaian.")
			return
		}
		db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "id": req.ID, "message": "Penilaian diperbarui."})
	} else {
		newID := uuid.NewString()
		_, err := h.Pool.Exec(r.Context(), `
			INSERT INTO "PenilaianKelas" (id, "kelasId", "mapelId", "guruId", "namaPenilaian", "jenisPenilaian", materi, "tpCode", tanggal, deskripsi, "createdAt", "updatedAt")
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, NOW(), NOW())
		`, newID, req.KelasID, req.MapelID, u.ID, strings.TrimSpace(req.NamaPenilaian), req.JenisPenilaian, req.Materi, req.TpCode, req.Tanggal, req.Deskripsi)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal membuat penilaian.")
			return
		}
		db.WriteJSON(w, http.StatusCreated, map[string]any{"success": true, "id": newID, "message": "Penilaian berhasil dibuat."})
	}
}

func (h *Handler) DeletePenilaianKelas(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	_, _ = h.Pool.Exec(r.Context(), `DELETE FROM "PenilaianKelas" WHERE id = $1`, id)
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Penilaian dihapus."})
}

func (h *Handler) GetPenilaianScores(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var kelasID, taID, namaP, jenisP string
	err := h.Pool.QueryRow(r.Context(), `
		SELECT pk."kelasId", k."tahunAjaranId", pk."namaPenilaian", pk."jenisPenilaian"
		FROM "PenilaianKelas" pk JOIN "Kelas" k ON k.id = pk."kelasId" WHERE pk.id = $1
	`, id).Scan(&kelasID, &taID, &namaP, &jenisP)
	if err != nil {
		db.WriteError(w, http.StatusNotFound, "Penilaian tidak ditemukan.")
		return
	}

	rows, err := h.Pool.Query(r.Context(), `
		SELECT s.id, s.nis, s.nama, ps.nilai, COALESCE(ps.catatan, '')
		FROM "SiswaKelas" sk
		JOIN "Siswa" s ON s.id = sk."siswaId"
		LEFT JOIN "PenilaianSiswa" ps ON ps."siswaId" = s.id AND ps."penilaianKelasId" = $1
		WHERE sk."kelasId" = $2 AND sk."tahunAjaranId" = $3 AND s.status = 'AKTIF'
		ORDER BY s.nama ASC
	`, id, kelasID, taID)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat nilai siswa.")
		return
	}
	defer rows.Close()

	var students []map[string]any
	for rows.Next() {
		var sid, nis, nama, cat string
		var nilai *float64
		if rows.Scan(&sid, &nis, &nama, &nilai, &cat) == nil {
			students = append(students, map[string]any{
				"siswaId": sid, "nis": nis, "nama": nama, "nilai": nilai, "catatan": cat,
			})
		}
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success":        true,
		"namaPenilaian":  namaP,
		"jenisPenilaian": jenisP,
		"students":       students,
	})
}

func (h *Handler) SavePenilaianScores(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req struct {
		Scores []struct {
			SiswaID string   `json:"siswaId"`
			Nilai   *float64 `json:"nilai"`
			Catatan string   `json:"catatan"`
		} `json:"scores"`
	}
	if err := decodeJSON(r, &req); err != nil {
		db.WriteError(w, http.StatusBadRequest, "Format nilai tidak valid.")
		return
	}

	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memulai transaksi.")
		return
	}
	defer tx.Rollback(r.Context())

	for _, sc := range req.Scores {
		if sc.Nilai == nil {
			_, _ = tx.Exec(r.Context(), `DELETE FROM "PenilaianSiswa" WHERE "penilaianKelasId" = $1 AND "siswaId" = $2`, id, sc.SiswaID)
			continue
		}
		if *sc.Nilai < 0 || *sc.Nilai > 100 {
			db.WriteError(w, http.StatusBadRequest, "Nilai harus berada di rentang 0 sampai 100.")
			return
		}
		_, err := tx.Exec(r.Context(), `
			INSERT INTO "PenilaianSiswa" (id, "penilaianKelasId", "siswaId", nilai, catatan, "createdAt", "updatedAt")
			VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
			ON CONFLICT ("penilaianKelasId", "siswaId")
			DO UPDATE SET nilai = EXCLUDED.nilai, catatan = EXCLUDED.catatan, "updatedAt" = NOW()
		`, uuid.NewString(), id, sc.SiswaID, *sc.Nilai, sc.Catatan)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan nilai siswa.")
			return
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal commit nilai.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Seluruh nilai siswa berhasil disimpan."})
}

func (h *Handler) GetAdministrasiGuru(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	kelasID := r.URL.Query().Get("kelasId")
	mapelID := r.URL.Query().Get("mapelId")
	semester := strings.ToUpper(r.URL.Query().Get("semester"))
	if semester != "GENAP" {
		semester = "GANJIL"
	}
	taID := r.URL.Query().Get("tahunAjaranId")

	if kelasID == "" || mapelID == "" {
		db.WriteError(w, http.StatusBadRequest, "kelasId dan mapelId wajib dipilih.")
		return
	}

	if taID == "" {
		_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)
	}
	var taNama string
	var gStart, gEnd, gpStart, gpEnd *string
	_ = h.Pool.QueryRow(r.Context(), `
		SELECT nama, "ganjilMulai"::text, "ganjilSelesai"::text, "genapMulai"::text, "genapSelesai"::text
		FROM "TahunAjaran" WHERE id = $1
	`, taID).Scan(&taNama, &gStart, &gEnd, &gpStart, &gpEnd)

	var kelasNama, walasNama, walasNip string
	err := h.Pool.QueryRow(r.Context(), `
		SELECT k.nama, COALESCE(w.nama, '-'), COALESCE(w.nip, '-')
		FROM "Kelas" k LEFT JOIN "User" w ON w.id = k."walasId" WHERE k.id = $1
	`, kelasID).Scan(&kelasNama, &walasNama, &walasNip)
	if err != nil {
		db.WriteError(w, http.StatusNotFound, "Kelas tidak ditemukan.")
		return
	}

	var mapelKode, mapelNama string
	err = h.Pool.QueryRow(r.Context(), `SELECT kode, nama FROM "MataPelajaran" WHERE id = $1`, mapelID).Scan(&mapelKode, &mapelNama)
	if err != nil {
		db.WriteError(w, http.StatusNotFound, "Mata pelajaran tidak ditemukan.")
		return
	}

	// Find all mapel IDs with the same subject name
	var mapelIDs []string
	mIDRows, _ := h.Pool.Query(r.Context(), `SELECT id FROM "MataPelajaran" WHERE nama = $1`, mapelNama)
	if mIDRows != nil {
		for mIDRows.Next() {
			var mid string
			if mIDRows.Scan(&mid) == nil {
				mapelIDs = append(mapelIDs, mid)
			}
		}
		mIDRows.Close()
	}
	if len(mapelIDs) == 0 {
		mapelIDs = []string{mapelID}
	}

	// Teacher info (from journal/schedule or current user)
	var guruID, guruNama, guruNip, guruTtd string
	_ = h.Pool.QueryRow(r.Context(), `
		SELECT g.id, g.nama, COALESCE(g.nip, '-'), COALESCE(g.ttd, '')
		FROM "JurnalMengajar" jm JOIN "User" g ON g.id = jm."guruId"
		WHERE jm."kelasId" = $1 AND jm."mapelId" = ANY($2)
		ORDER BY jm.tanggal DESC LIMIT 1
	`, kelasID, mapelIDs).Scan(&guruID, &guruNama, &guruNip, &guruTtd)
	if guruID == "" {
		_ = h.Pool.QueryRow(r.Context(), `
			SELECT g.id, g.nama, COALESCE(g.nip, '-'), COALESCE(g.ttd, '')
			FROM "JadwalPelajaran" jp JOIN "User" g ON g.id = jp."guruId"
			WHERE jp."kelasId" = $1 AND jp."mapelId" = ANY($2) LIMIT 1
		`, kelasID, mapelIDs).Scan(&guruID, &guruNama, &guruNip, &guruTtd)
	}
	if guruID == "" {
		_ = h.Pool.QueryRow(r.Context(), `SELECT id, nama, COALESCE(nip, '-'), COALESCE(ttd, '') FROM "User" WHERE id = $1`, u.ID).Scan(&guruID, &guruNama, &guruNip, &guruTtd)
	}

	settings, _ := db.LoadSettings(r.Context(), h.Pool)

	// Students
	sRows, _ := h.Pool.Query(r.Context(), `
		SELECT s.id, s.nis, COALESCE(s.nisn, '-'), s.nama
		FROM "SiswaKelas" sk JOIN "Siswa" s ON s.id = sk."siswaId"
		WHERE sk."kelasId" = $1 AND sk."tahunAjaranId" = $2 AND s.status = 'AKTIF'
		ORDER BY s.nama ASC
	`, kelasID, taID)
	type stInfo struct {
		ID   string `json:"id"`
		NIS  string `json:"nis"`
		NISN string `json:"nisn"`
		Nama string `json:"nama"`
	}
	var students []stInfo
	if sRows != nil {
		for sRows.Next() {
			var s stInfo
			if sRows.Scan(&s.ID, &s.NIS, &s.NISN, &s.Nama) == nil {
				students = append(students, s)
			}
		}
		sRows.Close()
	}

	// Journals
	jSQL := `
		SELECT id, tanggal::text, "namaJurnal", kegiatan, "jamMulai", "jamSelesai", COALESCE("rencanaAksi", '')
		FROM "JurnalMengajar"
		WHERE "kelasId" = $1 AND "mapelId" = ANY($2)
	`
	jArgs := []any{kelasID, mapelIDs}
	var boundStart, boundEnd *string
	if semester == "GANJIL" {
		boundStart, boundEnd = gStart, gEnd
	} else {
		boundStart, boundEnd = gpStart, gpEnd
	}
	if boundStart != nil && boundEnd != nil {
		jSQL += ` AND tanggal >= $3::date AND tanggal <= $4::date`
		jArgs = append(jArgs, (*boundStart)[:10], (*boundEnd)[:10])
	}
	jSQL += ` ORDER BY tanggal ASC, "jamMulai" ASC`

	jRows, _ := h.Pool.Query(r.Context(), jSQL, jArgs...)
	type jInfo struct {
		ID          string            `json:"id"`
		Tanggal     string            `json:"tanggal"`
		NamaJurnal  string            `json:"namaJurnal"`
		Kegiatan    string            `json:"kegiatan"`
		JamMulai    int               `json:"jamMulai"`
		JamSelesai  int               `json:"jamSelesai"`
		RencanaAksi string            `json:"rencanaAksi"`
		AbsensiMap  map[string]string `json:"-"`
	}
	var journals []jInfo
	var jIDs []string
	if jRows != nil {
		for jRows.Next() {
			var j jInfo
			if jRows.Scan(&j.ID, &j.Tanggal, &j.NamaJurnal, &j.Kegiatan, &j.JamMulai, &j.JamSelesai, &j.RencanaAksi) == nil {
				if len(j.Tanggal) >= 10 {
					j.Tanggal = j.Tanggal[:10]
				}
				j.AbsensiMap = make(map[string]string)
				jIDs = append(jIDs, j.ID)
				journals = append(journals, j)
			}
		}
		jRows.Close()
	}

	if len(jIDs) > 0 {
		jaRows, _ := h.Pool.Query(r.Context(), `SELECT "jurnalId", "siswaId", status FROM "JurnalAbsensi" WHERE "jurnalId" = ANY($1)`, jIDs)
		if jaRows != nil {
			byJ := make(map[string]map[string]string)
			for jaRows.Next() {
				var jid, sid, st string
				if jaRows.Scan(&jid, &sid, &st) == nil {
					if byJ[jid] == nil {
						byJ[jid] = make(map[string]string)
					}
					byJ[jid][sid] = st
				}
			}
			jaRows.Close()
			for i := range journals {
				if m, ok := byJ[journals[i].ID]; ok {
					journals[i].AbsensiMap = m
				}
			}
		}
	}

	// PenilaianKelas & scores
	pkRows, _ := h.Pool.Query(r.Context(), `
		SELECT id, "namaPenilaian", "jenisPenilaian", COALESCE("tpCode", '-'), tanggal::text
		FROM "PenilaianKelas" WHERE "kelasId" = $1 AND "mapelId" = ANY($2)
		ORDER BY tanggal ASC
	`, kelasID, mapelIDs)
	type pkInfo struct {
		ID     string `json:"id"`
		Nama   string `json:"namaPenilaian"`
		Jenis  string `json:"jenisPenilaian"`
		TpCode string `json:"tpCode"`
		Tgl    string `json:"tanggal"`
	}
	var formatifList, sumatifList []pkInfo
	var pkIDs []string
	if pkRows != nil {
		for pkRows.Next() {
			var pk pkInfo
			if pkRows.Scan(&pk.ID, &pk.Nama, &pk.Jenis, &pk.TpCode, &pk.Tgl) == nil {
				if len(pk.Tgl) >= 10 {
					pk.Tgl = pk.Tgl[:10]
				}
				pkIDs = append(pkIDs, pk.ID)
				lj := strings.ToLower(pk.Jenis)
				if strings.Contains(lj, "formatif") {
					formatifList = append(formatifList, pk)
				} else {
					sumatifList = append(sumatifList, pk)
				}
			}
		}
		pkRows.Close()
	}

	scoreMap := make(map[string]map[string]float64) // pkId -> siswaId -> nilai
	if len(pkIDs) > 0 {
		scRows, _ := h.Pool.Query(r.Context(), `SELECT "penilaianKelasId", "siswaId", nilai FROM "PenilaianSiswa" WHERE "penilaianKelasId" = ANY($1)`, pkIDs)
		if scRows != nil {
			for scRows.Next() {
				var pkid, sid string
				var val float64
				if scRows.Scan(&pkid, &sid, &val) == nil {
					if scoreMap[pkid] == nil {
						scoreMap[pkid] = make(map[string]float64)
					}
					scoreMap[pkid][sid] = val
				}
			}
			scRows.Close()
		}
	}

	// TP list
	semNum := 1
	if semester == "GENAP" {
		semNum = 2
	}
	tpRows, _ := h.Pool.Query(r.Context(), `
		SELECT id, materi, "kodeTp", COALESCE(deskripsi, ''), "tingkatKelas"
		FROM "TujuanPembelajaran"
		WHERE "mapelId" = ANY($1) AND "guruId" = $2 AND semester = $3
		ORDER BY "kodeTp" ASC
	`, mapelIDs, guruID, semNum)
	var tpList []map[string]any
	if tpRows != nil {
		for tpRows.Next() {
			var id, mat, kode, desk, tk string
			if tpRows.Scan(&id, &mat, &kode, &desk, &tk) == nil {
				tpList = append(tpList, map[string]any{"id": id, "materi": mat, "kodeTp": kode, "deskripsi": desk, "tingkatKelas": tk})
			}
		}
		tpRows.Close()
	}

	// Build matrices
	var attendanceMatrix, formativeMatrix, summativeMatrix, reportSummary []map[string]any
	for _, st := range students {
		// Attendance
		recMap := make(map[string]string)
		var cH, cS, cI, cA int
		for _, j := range journals {
			status := j.AbsensiMap[st.ID]
			if status == "" {
				status = "H"
			}
			recMap[j.ID] = status
			switch status {
			case "S":
				cS++
			case "I":
				cI++
			case "A":
				cA++
			default:
				cH++
			}
		}
		attendanceMatrix = append(attendanceMatrix, map[string]any{
			"siswaId": st.ID, "nis": st.NIS, "nisn": st.NISN, "nama": st.Nama,
			"records": recMap, "countH": cH, "countS": cS, "countI": cI, "countA": cA,
		})

		// Formative
		fGrades := make(map[string]*float64)
		fTotal, fCnt := 0.0, 0
		for _, pk := range formatifList {
			if val, ok := scoreMap[pk.ID][st.ID]; ok {
				v := val
				fGrades[pk.ID] = &v
				fTotal += val
				fCnt++
			} else {
				fGrades[pk.ID] = nil
			}
		}
		var naF *float64
		if fCnt > 0 {
			avg := math.Round((fTotal/float64(fCnt))*100) / 100
			naF = &avg
		}
		formativeMatrix = append(formativeMatrix, map[string]any{
			"siswaId": st.ID, "nis": st.NIS, "nisn": st.NISN, "nama": st.Nama,
			"grades": fGrades, "average": naF,
		})

		// Summative
		sGrades := make(map[string]*float64)
		sTotal, sCnt := 0.0, 0
		for _, pk := range sumatifList {
			if val, ok := scoreMap[pk.ID][st.ID]; ok {
				v := val
				sGrades[pk.ID] = &v
				sTotal += val
				sCnt++
			} else {
				sGrades[pk.ID] = nil
			}
		}
		var naS *float64
		if sCnt > 0 {
			avg := math.Round((sTotal/float64(sCnt))*100) / 100
			naS = &avg
		}
		summativeMatrix = append(summativeMatrix, map[string]any{
			"siswaId": st.ID, "nis": st.NIS, "nisn": st.NISN, "nama": st.Nama,
			"grades": sGrades, "average": naS,
		})

		// Report summary
		var finalGrade *float64
		if naF != nil && naS != nil {
			fg := math.Round(((*naF+*naS)/2)*100) / 100
			finalGrade = &fg
		} else if naF != nil {
			finalGrade = naF
		} else if naS != nil {
			finalGrade = naS
		}
		desc := "Menunjukkan penguasaan materi yang baik."
		if finalGrade != nil {
			switch {
			case *finalGrade >= 90:
				desc = "Menunjukkan penguasaan kompetensi yang sangat memuaskan dan istimewa."
			case *finalGrade >= 80:
				desc = "Menunjukkan penguasaan kompetensi yang baik dalam seluruh tujuan pembelajaran."
			case *finalGrade >= 70:
				desc = "Menunjukkan penguasaan kompetensi yang cukup dan sesuai standar kriteria minimum."
			default:
				desc = "Perlu pendampingan lebih lanjut untuk meningkatkan penguasaan materi pembelajaran."
			}
		}
		reportSummary = append(reportSummary, map[string]any{
			"siswaId": st.ID, "nis": st.NIS, "nisn": st.NISN, "nama": st.Nama,
			"naFormatif": naF, "naSumatif": naS, "finalGrade": finalGrade, "description": desc,
		})
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"data": map[string]any{
			"kelas":              map[string]string{"id": kelasID, "nama": kelasNama, "walasNama": walasNama, "walasNip": walasNip},
			"mapel":              map[string]string{"id": mapelID, "kode": mapelKode, "nama": mapelNama},
			"guru":               map[string]string{"id": guruID, "nama": guruNama, "nip": guruNip, "ttd": guruTtd},
			"tahunAjaran":        map[string]string{"id": taID, "nama": taNama, "semester": semester},
			"schoolSettings":     settings,
			"journals":           journals,
			"students":           students,
			"formatifPenilaian":  formatifList,
			"sumatifPenilaian":   sumatifList,
			"tujuanPembelajaran": tpList,
			"attendanceMatrix":   attendanceMatrix,
			"formativeMatrix":    formativeMatrix,
			"summativeMatrix":    summativeMatrix,
			"reportSummary":      reportSummary,
		},
	})
}
