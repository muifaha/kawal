package handlers

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"kawal/internal/auth"
	"kawal/internal/db"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func (h *Handler) ListPenanganan(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	sqlStr := `
		SELECT ps.id, ps."siswaId", s.nis, s.nama, COALESCE(k.nama, '-'),
		       ps.kasus, ps.solusi, COALESCE(ps.bukti, '{}'), ps."petugasId", u.nama, ps.tanggal
		FROM "PenangananSiswa" ps
		JOIN "Siswa" s ON s.id = ps."siswaId"
		JOIN "User" u ON u.id = ps."petugasId"
		LEFT JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
		LEFT JOIN "Kelas" k ON k.id = sk."kelasId"
		WHERE 1=1
	`
	args := []any{taID}
	if u.Role == "BK" {
		sqlStr += ` AND k."bkId" = $2`
		args = append(args, u.ID)
	} else if u.Role == "WALAS" {
		sqlStr += ` AND k."walasId" = $2`
		args = append(args, u.ID)
	}
	sqlStr += ` ORDER BY ps.tanggal DESC LIMIT 200`

	rows, err := h.Pool.Query(r.Context(), sqlStr, args...)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat log penanganan.")
		return
	}
	defer rows.Close()

	var list []map[string]any
	for rows.Next() {
		var id, sid, nis, snama, knama, kasus, solusi, petID, petNama string
		var bukti []string
		var tgl time.Time
		if rows.Scan(&id, &sid, &nis, &snama, &knama, &kasus, &solusi, &bukti, &petID, &petNama, &tgl) == nil {
			list = append(list, map[string]any{
				"id":          id,
				"siswaId":     sid,
				"siswaNis":    nis,
				"siswaNama":   snama,
				"kelasNama":   knama,
				"kasus":       kasus,
				"solusi":      solusi,
				"bukti":       bukti,
				"petugasId":   petID,
				"petugasNama": petNama,
				"tanggal":     tgl,
			})
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "data": list})
}

func (h *Handler) CreatePenanganan(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		SiswaID         string   `json:"siswaId"`
		Kasus           string   `json:"kasus"`
		Solusi          string   `json:"solusi"`
		BuktiBase64     []string `json:"buktiBase64"`
		SummonsID       string   `json:"summonsId"`
		ThresholdPoints *int     `json:"thresholdPoints"`
	}
	if err := decodeJSON(r, &req); err != nil || req.SiswaID == "" || strings.TrimSpace(req.Kasus) == "" || strings.TrimSpace(req.Solusi) == "" {
		db.WriteError(w, http.StatusBadRequest, "Siswa, kasus/masalah, dan solusi wajib diisi.")
		return
	}

	// Verify BK assignment (or WAKA)
	if u.Role == "BK" {
		var bkID *string
		_ = h.Pool.QueryRow(r.Context(), `
			SELECT k."bkId" FROM "SiswaKelas" sk
			JOIN "Kelas" k ON k.id = sk."kelasId"
			JOIN "TahunAjaran" ta ON ta.id = sk."tahunAjaranId"
			WHERE sk."siswaId" = $1 AND ta."isActive" = true LIMIT 1
		`, req.SiswaID).Scan(&bkID)
		if bkID != nil && *bkID != "" && *bkID != u.ID {
			db.WriteError(w, http.StatusForbidden, "Akses ditolak. Anda tidak ditugaskan sebagai Guru BK untuk siswa ini.")
			return
		}
	}

	var uploaded []string
	for i, b64 := range req.BuktiBase64 {
		if b64 != "" {
			if p, err := h.saveBase64File(b64, "", fmt.Sprintf("penanganan_%d", i)); err == nil && p != "" {
				uploaded = append(uploaded, p)
			}
		}
	}
	if uploaded == nil {
		uploaded = []string{}
	}

	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memulai transaksi.")
		return
	}
	defer tx.Rollback(r.Context())

	_, err = tx.Exec(r.Context(), `
		INSERT INTO "PenangananSiswa" (id, "siswaId", kasus, solusi, bukti, "petugasId", tanggal, "createdAt")
		VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
	`, uuid.NewString(), req.SiswaID, strings.TrimSpace(req.Kasus), strings.TrimSpace(req.Solusi), uploaded, u.ID)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan penanganan siswa.")
		return
	}

	var surat *string
	if len(uploaded) > 0 {
		surat = &uploaded[0]
	}
	if req.ThresholdPoints != nil {
		_, _ = tx.Exec(r.Context(), `
			INSERT INTO "PemanggilanSiswa" (id, "siswaId", "thresholdPoints", status, "suratPerjanjian", "createdAt", "resolvedAt")
			VALUES ($1, $2, $3, 'SELESAI', $4, NOW(), NOW())
			ON CONFLICT ("siswaId", "thresholdPoints")
			DO UPDATE SET status = 'SELESAI', "resolvedAt" = NOW(), "suratPerjanjian" = COALESCE(EXCLUDED."suratPerjanjian", "PemanggilanSiswa"."suratPerjanjian")
		`, uuid.NewString(), req.SiswaID, *req.ThresholdPoints, surat)
	} else if req.SummonsID != "" {
		_, _ = tx.Exec(r.Context(), `
			UPDATE "PemanggilanSiswa"
			SET status = 'SELESAI', "resolvedAt" = NOW(), "suratPerjanjian" = COALESCE($1, "suratPerjanjian")
			WHERE id = $2
		`, surat, req.SummonsID)
	}

	if err := tx.Commit(r.Context()); err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal commit penanganan siswa.")
		return
	}
	db.WriteJSON(w, http.StatusCreated, map[string]any{"success": true, "message": "Penanganan siswa berhasil disimpan."})
}

func (h *Handler) ListRujukan(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	sqlStr := `
		SELECT rs.id, rs."siswaId", s.nis, s.nama, COALESCE(k.nama, '-'),
		       rs."pembuatId", pm.nama, pm.role::text, rs.kategori, rs.deskripsi,
		       rs.status, COALESCE(rs."tindakLanjut", ''), rs.tanggal
		FROM "RujukanSiswa" rs
		JOIN "Siswa" s ON s.id = rs."siswaId"
		JOIN "User" pm ON pm.id = rs."pembuatId"
		LEFT JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
		LEFT JOIN "Kelas" k ON k.id = sk."kelasId"
		WHERE 1=1
	`
	args := []any{taID}
	if u.Role == "WALAS" || u.Role == "GURU" {
		sqlStr += ` AND rs."pembuatId" = $2`
		args = append(args, u.ID)
	}
	sqlStr += ` ORDER BY rs.tanggal DESC`

	rows, err := h.Pool.Query(r.Context(), sqlStr, args...)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat rujukan BK.")
		return
	}
	defer rows.Close()

	var list []map[string]any
	for rows.Next() {
		var id, sid, nis, snama, knama, pemID, pemNama, pemRole, kat, desk, st, tindak string
		var tgl time.Time
		if rows.Scan(&id, &sid, &nis, &snama, &knama, &pemID, &pemNama, &pemRole, &kat, &desk, &st, &tindak, &tgl) == nil {
			list = append(list, map[string]any{
				"id":           id,
				"siswaId":      sid,
				"siswaNis":     nis,
				"siswaNama":    snama,
				"kelasNama":    knama,
				"pembuatId":    pemID,
				"pembuatNama":  pemNama,
				"pembuatRole":  pemRole,
				"kategori":     kat,
				"deskripsi":    desk,
				"status":       st,
				"tindakLanjut": tindak,
				"tanggal":      tgl,
			})
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "data": list})
}

func (h *Handler) CreateRujukan(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		SiswaID   string `json:"siswaId"`
		Kategori  string `json:"kategori"`
		Deskripsi string `json:"deskripsi"`
	}
	if err := decodeJSON(r, &req); err != nil || req.SiswaID == "" || req.Kategori == "" || strings.TrimSpace(req.Deskripsi) == "" {
		db.WriteError(w, http.StatusBadRequest, "Semua data rujukan wajib diisi.")
		return
	}
	_, err := h.Pool.Exec(r.Context(), `
		INSERT INTO "RujukanSiswa" (id, "siswaId", "pembuatId", kategori, deskripsi, status, tanggal, "createdAt")
		VALUES ($1, $2, $3, $4, $5, 'PENDING', NOW(), NOW())
	`, uuid.NewString(), req.SiswaID, u.ID, req.Kategori, strings.TrimSpace(req.Deskripsi))
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal mengirim rujukan ke BK.")
		return
	}
	db.WriteJSON(w, http.StatusCreated, map[string]any{"success": true, "message": "Rujukan siswa berhasil dikirim ke BK."})
}

func (h *Handler) UpdateRujukanStatus(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req struct {
		Status       string `json:"status"`
		TindakLanjut string `json:"tindakLanjut"`
	}
	if err := decodeJSON(r, &req); err != nil || req.Status == "" {
		db.WriteError(w, http.StatusBadRequest, "Status rujukan wajib diisi.")
		return
	}
	var tl *string
	if strings.TrimSpace(req.TindakLanjut) != "" {
		v := strings.TrimSpace(req.TindakLanjut)
		tl = &v
	}
	_, err := h.Pool.Exec(r.Context(), `
		UPDATE "RujukanSiswa" SET status = $1, "tindakLanjut" = $2 WHERE id = $3
	`, req.Status, tl, id)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memperbarui status rujukan.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Status rujukan berhasil diperbarui."})
}

// ListBimbingan strictly strips catatanRahasia for roles other than BK and WAKA in Go!
func (h *Handler) ListBimbingan(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	canSeeSecret := u.Role == "BK" || u.Role == "WAKA"

	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	sqlStr := `
		SELECT bk.id, bk."siswaId", s.nis, s.nama, COALESCE(k.nama, '-'),
		       bk."pembimbingId", pb.nama, bk.bidang, bk.masalah, bk.solusi,
		       COALESCE(bk."catatanRahasia", ''), bk.tanggal
		FROM "BimbinganKonseling" bk
		JOIN "Siswa" s ON s.id = bk."siswaId"
		JOIN "User" pb ON pb.id = bk."pembimbingId"
		LEFT JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
		LEFT JOIN "Kelas" k ON k.id = sk."kelasId"
		WHERE 1=1
	`
	args := []any{taID}
	if u.Role == "WALAS" {
		sqlStr += ` AND k."walasId" = $2`
		args = append(args, u.ID)
	} else if u.Role == "BK" {
		sqlStr += ` AND k."bkId" = $2`
		args = append(args, u.ID)
	}
	sqlStr += ` ORDER BY bk.tanggal DESC`

	rows, err := h.Pool.Query(r.Context(), sqlStr, args...)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat catatan bimbingan.")
		return
	}
	defer rows.Close()

	var list []map[string]any
	for rows.Next() {
		var id, sid, nis, snama, knama, pbID, pbNama, bidang, masalah, solusi, rahasia string
		var tgl time.Time
		if rows.Scan(&id, &sid, &nis, &snama, &knama, &pbID, &pbNama, &bidang, &masalah, &solusi, &rahasia, &tgl) == nil {
			item := map[string]any{
				"id":             id,
				"siswaId":        sid,
				"siswaNis":       nis,
				"siswaNama":      snama,
				"kelasNama":      knama,
				"pembimbingId":   pbID,
				"pembimbingNama": pbNama,
				"bidang":         bidang,
				"masalah":        masalah,
				"solusi":         solusi,
				"tanggal":        tgl,
				"hasSecret":      rahasia != "",
			}
			// Security: only BK & WAKA receive catatanRahasia over the wire
			if canSeeSecret {
				item["catatanRahasia"] = rahasia
			}
			list = append(list, item)
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "data": list})
}

func (h *Handler) CreateBimbingan(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		SiswaID        string `json:"siswaId"`
		Bidang         string `json:"bidang"`
		Masalah        string `json:"masalah"`
		Solusi         string `json:"solusi"`
		CatatanRahasia string `json:"catatanRahasia"`
	}
	if err := decodeJSON(r, &req); err != nil || req.SiswaID == "" || req.Bidang == "" || strings.TrimSpace(req.Masalah) == "" || strings.TrimSpace(req.Solusi) == "" {
		db.WriteError(w, http.StatusBadRequest, "Siswa, bidang, masalah, dan solusi wajib diisi.")
		return
	}

	var bkID *string
	err := h.Pool.QueryRow(r.Context(), `
		SELECT k."bkId" FROM "SiswaKelas" sk
		JOIN "Kelas" k ON k.id = sk."kelasId"
		JOIN "TahunAjaran" ta ON ta.id = sk."tahunAjaranId"
		WHERE sk."siswaId" = $1 AND ta."isActive" = true LIMIT 1
	`, req.SiswaID).Scan(&bkID)
	if err != nil {
		db.WriteError(w, http.StatusBadRequest, "Siswa tidak ditemukan atau belum terdaftar di kelas tahun ajaran aktif.")
		return
	}
	if u.Role == "BK" && bkID != nil && *bkID != "" && *bkID != u.ID {
		db.WriteError(w, http.StatusForbidden, "Akses ditolak. Anda tidak ditugaskan sebagai Guru BK untuk kelas siswa ini.")
		return
	}

	var secPtr *string
	if strings.TrimSpace(req.CatatanRahasia) != "" {
		v := strings.TrimSpace(req.CatatanRahasia)
		secPtr = &v
	}

	_, err = h.Pool.Exec(r.Context(), `
		INSERT INTO "BimbinganKonseling" (id, "siswaId", "pembimbingId", bidang, masalah, solusi, "catatanRahasia", tanggal, "createdAt")
		VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
	`, uuid.NewString(), req.SiswaID, u.ID, req.Bidang, strings.TrimSpace(req.Masalah), strings.TrimSpace(req.Solusi), secPtr)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan bimbingan konseling.")
		return
	}
	db.WriteJSON(w, http.StatusCreated, map[string]any{"success": true, "message": "Bimbingan konseling berhasil dicatat."})
}
