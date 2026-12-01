package handlers

import (
	"context"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"kawal/internal/auth"
	"kawal/internal/db"
	"kawal/internal/services"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

var (
	violationIdemMu  sync.Mutex
	violationIdemMap = make(map[string]time.Time)
)

func (h *Handler) GetViolationOptions(w http.ResponseWriter, r *http.Request) {
	rows, err := h.Pool.Query(r.Context(), `
		SELECT kp.id, kp.nama, dp.id, dp.nama, dp.poin, COALESCE(dp.tingkat, '')
		FROM "KategoriPelanggaran" kp
		JOIN "DetailPelanggaran" dp ON dp."kategoriId" = kp.id
		WHERE kp.nama <> 'MIGRASI' AND dp."isActive" = true
		ORDER BY kp.nama ASC, dp.poin ASC, dp.nama ASC
	`)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat daftar pelanggaran.")
		return
	}
	defer rows.Close()

	type detailItem struct {
		ID           string  `json:"id"`
		KategoriID   string  `json:"kategoriId"`
		KategoriNama string  `json:"kategoriNama"`
		Nama         string  `json:"nama"`
		Poin         float64 `json:"poin"`
		Tingkat      string  `json:"tingkat"`
	}
	type catGroup struct {
		ID      string       `json:"id"`
		Nama    string       `json:"nama"`
		Details []detailItem `json:"details"`
	}

	catMap := make(map[string]*catGroup)
	var catOrder []string
	var flatDetails []detailItem

	for rows.Next() {
		var kid, knama, did, dnama, tingkat string
		var poin float64
		if rows.Scan(&kid, &knama, &did, &dnama, &poin, &tingkat) == nil {
			if tingkat == "" {
				tingkat = db.TierFromPoin(poin)
			}
			it := detailItem{
				ID:           did,
				KategoriID:   kid,
				KategoriNama: knama,
				Nama:         dnama,
				Poin:         poin,
				Tingkat:      tingkat,
			}
			flatDetails = append(flatDetails, it)
			cg, ok := catMap[kid]
			if !ok {
				cg = &catGroup{ID: kid, Nama: knama}
				catMap[kid] = cg
				catOrder = append(catOrder, kid)
			}
			cg.Details = append(cg.Details, it)
		}
	}

	var categories []*catGroup
	for _, kid := range catOrder {
		categories = append(categories, catMap[kid])
	}

	tiers := []map[string]any{
		{"kode": "RINGAN", "label": "Tingkat I — Ringan", "shortLabel": "Tingkat I (1-10)", "minPoin": 1, "maxPoin": 10, "tindakLanjut": "Teguran lisan & pembinaan langsung Guru/Walas"},
		{"kode": "SEDANG", "label": "Tingkat II — Sedang", "shortLabel": "Tingkat II (11-25)", "minPoin": 11, "maxPoin": 25, "tindakLanjut": "Peringatan tertulis, pembinaan Walas & BK (Ambang Panggilan I)"},
		{"kode": "BERAT", "label": "Tingkat III — Berat", "shortLabel": "Tingkat III (26-74)", "minPoin": 26, "maxPoin": 74, "tindakLanjut": "Panggilan Orang Tua II & Surat Perjanjian Bermaterai"},
		{"kode": "SANGAT_BERAT", "label": "Tingkat IV — Sangat Berat", "shortLabel": "Tingkat IV (75-100)", "minPoin": 75, "maxPoin": 100, "tindakLanjut": "Panggilan Orang Tua III / Konferensi Kasus Kepala Sekolah"},
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success":    true,
		"tiers":      tiers,
		"categories": categories,
		"details":    flatDetails,
	})
}

func (h *Handler) SearchStudents(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	classID := r.URL.Query().Get("kelasId")
	taID := r.URL.Query().Get("tahunAjaranId")
	if taID == "" {
		_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)
	}

	sqlStr := `
		SELECT s.id, s.nis, COALESCE(s.nisn, ''), s.nama, s.status,
		       COALESCE(k.id, ''), COALESCE(k.nama, '-'),
		       COALESCE((SELECT SUM(dp.poin) FROM "LaporanPelanggaran" lp JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId" WHERE lp."siswaId" = s.id AND lp.status = 'APPROVED'), 0) AS tv,
		       COALESCE((SELECT SUM(tr."poinDikurangi") FROM "TransaksiRemisi" tr WHERE tr."siswaId" = s.id), 0) AS tr
		FROM "Siswa" s
		LEFT JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
		LEFT JOIN "Kelas" k ON k.id = sk."kelasId"
		WHERE s.status = 'AKTIF'
	`
	args := []any{taID}
	argIdx := 2
	if classID != "" {
		sqlStr += fmt.Sprintf(` AND k.id = $%d`, argIdx)
		args = append(args, classID)
		argIdx++
	}
	if q != "" {
		sqlStr += fmt.Sprintf(` AND (s.nama ILIKE $%d OR s.nis ILIKE $%d OR COALESCE(s.nisn, '') ILIKE $%d OR COALESCE(k.nama, '') ILIKE $%d)`, argIdx, argIdx, argIdx, argIdx)
		args = append(args, "%"+q+"%")
		argIdx++
	}
	sqlStr += ` ORDER BY s.nama ASC LIMIT 60`

	rows, err := h.Pool.Query(r.Context(), sqlStr, args...)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal mencari siswa.")
		return
	}
	defer rows.Close()

	var students []map[string]any
	for rows.Next() {
		var id, nis, nisn, nama, status, kid, knama string
		var tv, tr float64
		if rows.Scan(&id, &nis, &nisn, &nama, &status, &kid, &knama, &tv, &tr) == nil {
			net := db.Round2(tv - tr)
			if net < 0 {
				net = 0
			}
			students = append(students, map[string]any{
				"id":        id,
				"nis":       nis,
				"nisn":      nisn,
				"nama":      nama,
				"status":    status,
				"kelasId":   kid,
				"kelasNama": knama,
				"netPoin":   net,
			})
		}
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "data": students})
}

func (h *Handler) ReportViolation(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		StudentIDs        []string `json:"studentIds"`
		DetailID          string   `json:"detailPelanggaranId"`
		Notes             string   `json:"notes"`
		BuktiBase64       []string `json:"buktiBase64"`
		IdempotencyKey    string   `json:"idempotencyKey"`
	}
	if err := decodeJSON(r, &req); err != nil {
		db.WriteError(w, http.StatusBadRequest, "Format data pelanggaran tidak valid.")
		return
	}
	if len(req.StudentIDs) == 0 || req.DetailID == "" {
		db.WriteError(w, http.StatusBadRequest, "Siswa (minimal satu) dan jenis pelanggaran wajib dipilih.")
		return
	}

	if req.IdempotencyKey != "" {
		violationIdemMu.Lock()
		if exp, exists := violationIdemMap[req.IdempotencyKey]; exists && time.Now().Before(exp) {
			violationIdemMu.Unlock()
			db.WriteError(w, http.StatusConflict, "Permintaan pelanggaran duplikat terdeteksi. Silakan muat ulang daftar.")
			return
		}
		violationIdemMap[req.IdempotencyKey] = time.Now().Add(2 * time.Minute)
		violationIdemMu.Unlock()
	}

	var detailNama, katNama string
	var isActive bool
	err := h.Pool.QueryRow(r.Context(), `
		SELECT dp.nama, kp.nama, dp."isActive"
		FROM "DetailPelanggaran" dp
		JOIN "KategoriPelanggaran" kp ON kp.id = dp."kategoriId"
		WHERE dp.id = $1
	`, req.DetailID).Scan(&detailNama, &katNama, &isActive)
	if err != nil || !isActive {
		db.WriteError(w, http.StatusBadRequest, "Jenis pelanggaran tidak ditemukan atau telah dinonaktifkan.")
		return
	}

	if u.Role == "OSIS" {
		if !strings.Contains(strings.ToLower(detailNama), "upacara") && !strings.Contains(strings.ToLower(katNama), "upacara") {
			db.WriteError(w, http.StatusForbidden, "OSIS hanya diperbolehkan melaporkan poin terkait upacara.")
			return
		}
	}

	var uploaded []string
	for i, b64 := range req.BuktiBase64 {
		if b64 != "" {
			if p, err := h.saveBase64File(b64, "", fmt.Sprintf("pelanggaran_%d", i)); err == nil && p != "" {
				uploaded = append(uploaded, p)
			}
		}
	}
	if uploaded == nil {
		uploaded = []string{}
	}

	isBK := u.Role == "BK"
	status := "PENDING"
	var approverID *string
	if isBK {
		status = "APPROVED"
		approverID = &u.ID
	}
	var notesPtr *string
	if strings.TrimSpace(req.Notes) != "" {
		n := strings.TrimSpace(req.Notes)
		notesPtr = &n
	}

	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memulai transaksi.")
		return
	}
	defer tx.Rollback(r.Context())

	var createdIDs []string
	for _, sid := range req.StudentIDs {
		rid := uuid.NewString()
		_, err := tx.Exec(r.Context(), `
			INSERT INTO "LaporanPelanggaran" (id, "siswaId", "detailPelanggaranId", "pelaporId", tanggal, status, "approverId", "approvedAt", notes, bukti, "isCensored")
			VALUES ($1, $2, $3, $4, NOW(), $5::"ViolationStatus", $6, CASE WHEN $5 = 'APPROVED' THEN NOW() ELSE NULL END, $7, $8, false)
		`, rid, sid, req.DetailID, u.ID, status, approverID, notesPtr, uploaded)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan laporan pelanggaran.")
			return
		}
		createdIDs = append(createdIDs, rid)
	}

	if err := tx.Commit(r.Context()); err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal commit laporan pelanggaran.")
		return
	}

	if isBK {
		for _, sid := range req.StudentIDs {
			_ = services.EnsureThresholdSummons(r.Context(), h.Pool, sid)
		}
		go func(ids []string) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			services.NotifyWalasForViolations(bgCtx, h.Pool, h.Cfg, ids)
		}(createdIDs)
	}

	msg := fmt.Sprintf("Laporan pelanggaran untuk %d siswa berhasil diajukan. Menunggu verifikasi Guru BK.", len(req.StudentIDs))
	if isBK {
		msg = fmt.Sprintf("Laporan pelanggaran untuk %d siswa berhasil disahkan dan notifikasi WhatsApp sedang dikirim ke Wali Kelas.", len(req.StudentIDs))
	}
	db.WriteJSON(w, http.StatusCreated, map[string]any{
		"success": true,
		"message": msg,
		"ids":     createdIDs,
	})
}

func (h *Handler) ListViolations(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	status := r.URL.Query().Get("status")
	kelasID := r.URL.Query().Get("kelasId")
	tier := r.URL.Query().Get("tingkat")
	kategoriID := r.URL.Query().Get("kategoriId")
	startDate := r.URL.Query().Get("startDate")
	endDate := r.URL.Query().Get("endDate")
	search := strings.TrimSpace(r.URL.Query().Get("search"))

	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	baseWhere := ` WHERE 1=1`
	baseArgs := []any{taID}
	argIdx := 2

	if u.Role == "WALAS" {
		baseWhere += fmt.Sprintf(` AND k."walasId" = $%d`, argIdx)
		baseArgs = append(baseArgs, u.ID)
		argIdx++
	} else if u.Role == "SEKRETARIS" {
		baseWhere += fmt.Sprintf(` AND k."sekretarisId" = $%d`, argIdx)
		baseArgs = append(baseArgs, u.ID)
		argIdx++
	} else if u.Role == "BK" {
		baseWhere += fmt.Sprintf(` AND k."bkId" = $%d`, argIdx)
		baseArgs = append(baseArgs, u.ID)
		argIdx++
	}

	if u.Role != "BK" && u.Role != "WAKA" {
		baseWhere += ` AND lp."isCensored" = false`
	}
	if kelasID != "" {
		baseWhere += fmt.Sprintf(` AND k.id = $%d`, argIdx)
		baseArgs = append(baseArgs, kelasID)
		argIdx++
	}
	if tier != "" {
		baseWhere += fmt.Sprintf(` AND COALESCE(dp.tingkat, '') = $%d`, argIdx)
		baseArgs = append(baseArgs, tier)
		argIdx++
	}
	if kategoriID != "" {
		baseWhere += fmt.Sprintf(` AND kp.id = $%d`, argIdx)
		baseArgs = append(baseArgs, kategoriID)
		argIdx++
	}
	if startDate != "" {
		baseWhere += fmt.Sprintf(` AND (lp.tanggal AT TIME ZONE 'Asia/Jakarta')::date >= $%d::date`, argIdx)
		baseArgs = append(baseArgs, startDate)
		argIdx++
	}
	if endDate != "" {
		baseWhere += fmt.Sprintf(` AND (lp.tanggal AT TIME ZONE 'Asia/Jakarta')::date <= $%d::date`, argIdx)
		baseArgs = append(baseArgs, endDate)
		argIdx++
	}
	if search != "" {
		baseWhere += fmt.Sprintf(` AND (s.nama ILIKE $%d OR s.nis ILIKE $%d OR dp.nama ILIKE $%d)`, argIdx, argIdx, argIdx)
		baseArgs = append(baseArgs, "%"+search+"%")
		argIdx++
	}

	// Summary per student (independent of status filter so both Approved & Pending counts are accurate)
	sumWhere := ` WHERE s.status = 'AKTIF'`
	sumArgs := []any{taID}
	sumIdx := 2
	if u.Role == "WALAS" {
		sumWhere += fmt.Sprintf(` AND k."walasId" = $%d`, sumIdx)
		sumArgs = append(sumArgs, u.ID)
		sumIdx++
	} else if u.Role == "SEKRETARIS" {
		sumWhere += fmt.Sprintf(` AND k."sekretarisId" = $%d`, sumIdx)
		sumArgs = append(sumArgs, u.ID)
		sumIdx++
	} else if u.Role == "BK" {
		sumWhere += fmt.Sprintf(` AND k."bkId" = $%d`, sumIdx)
		sumArgs = append(sumArgs, u.ID)
		sumIdx++
	}
	if kelasID != "" {
		sumWhere += fmt.Sprintf(` AND k.id = $%d`, sumIdx)
		sumArgs = append(sumArgs, kelasID)
		sumIdx++
	}
	if search != "" {
		sumWhere += fmt.Sprintf(` AND (s.nama ILIKE $%d OR s.nis ILIKE $%d)`, sumIdx, sumIdx)
		sumArgs = append(sumArgs, "%"+search+"%")
		sumIdx++
	}
	lpJoinCond := `lp."siswaId" = s.id`
	if u.Role != "BK" && u.Role != "WAKA" {
		lpJoinCond += ` AND lp."isCensored" = false`
	}

	type studentSummary struct {
		SiswaID        string  `json:"siswaId"`
		Nis            string  `json:"nis"`
		Nama           string  `json:"nama"`
		KelasID        string  `json:"kelasId"`
		KelasNama      string  `json:"kelasNama"`
		CountApproved  int     `json:"countApproved"`
		CountPending   int     `json:"countPending"`
		CountPrestasi  int     `json:"countPrestasi"`
		NetPoin        float64 `json:"netPoin"`
		AttendanceRate int     `json:"attendanceRate"`
	}
	sumSQL := `
		SELECT s.id, s.nis, s.nama, k.id, k.nama,
		       COUNT(lp.id) FILTER (WHERE lp.status = 'APPROVED'),
		       COUNT(lp.id) FILTER (WHERE lp.status = 'PENDING'),
		       COALESCE((SELECT COUNT(*) FROM "PrestasiSiswaAnggota" psa WHERE psa."siswaId" = s.id), 0),
		       COALESCE(SUM(dp.poin) FILTER (WHERE lp.status = 'APPROVED'), 0),
		       COALESCE((SELECT SUM(tr."poinDikurangi") FROM "TransaksiRemisi" tr WHERE tr."siswaId" = s.id), 0)
		FROM "Siswa" s
		JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
		JOIN "Kelas" k ON k.id = sk."kelasId"
		LEFT JOIN "LaporanPelanggaran" lp ON ` + lpJoinCond + `
		LEFT JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId"` + sumWhere + `
		GROUP BY s.id, s.nis, s.nama, k.id, k.nama`

	summaries := []studentSummary{}
	if sRows, sErr := h.Pool.Query(r.Context(), sumSQL, sumArgs...); sErr == nil {
		var sids []string
		for sRows.Next() {
			var sm studentSummary
			var appPoin, remPoin float64
			if sRows.Scan(&sm.SiswaID, &sm.Nis, &sm.Nama, &sm.KelasID, &sm.KelasNama, &sm.CountApproved, &sm.CountPending, &sm.CountPrestasi, &appPoin, &remPoin) == nil {
				net := db.Round2(appPoin - remPoin)
				if net < 0 {
					net = 0
				}
				sm.NetPoin = net
				sm.AttendanceRate = 100
				sids = append(sids, sm.SiswaID)
				summaries = append(summaries, sm)
			}
		}
		sRows.Close()

		if len(sids) > 0 {
			type attCounts struct{ h, s, i, a, d int }
			attByStudent := make(map[string]*attCounts)
			if aRows, aErr := h.Pool.Query(r.Context(), `
				SELECT "siswaId", status::text, COUNT(*)
				FROM "Absensi"
				WHERE "siswaId" = ANY($1)
				GROUP BY "siswaId", status
			`, sids); aErr == nil {
				for aRows.Next() {
					var sid, st string
					var cnt int
					if aRows.Scan(&sid, &st, &cnt) == nil {
						c := attByStudent[sid]
						if c == nil {
							c = &attCounts{}
							attByStudent[sid] = c
						}
						switch st {
						case "H":
							c.h = cnt
						case "S":
							c.s = cnt
						case "I":
							c.i = cnt
						case "A":
							c.a = cnt
						case "D":
							c.d = cnt
						}
					}
				}
				aRows.Close()
			}
			for idx := range summaries {
				if c := attByStudent[summaries[idx].SiswaID]; c != nil {
					total := c.h + c.s + c.i + c.a + c.d
					if total > 0 {
						weight := float64(c.a)*1.0 + float64(c.i)*0.7 + float64(c.s)*0.5
						rate := int(math.Round((1.0 - weight/float64(total)) * 100))
						if rate < 0 {
							rate = 0
						} else if rate > 100 {
							rate = 100
						}
						summaries[idx].AttendanceRate = rate
					}
				}
			}
		}

		sort.Slice(summaries, func(i, j int) bool {
			if summaries[i].NetPoin != summaries[j].NetPoin {
				return summaries[i].NetPoin > summaries[j].NetPoin
			}
			if summaries[i].CountApproved != summaries[j].CountApproved {
				return summaries[i].CountApproved > summaries[j].CountApproved
			}
			return summaries[i].Nama < summaries[j].Nama
		})
	}

	sqlStr := `
		SELECT lp.id, lp."siswaId", s.nis, s.nama, COALESCE(k.id, ''), COALESCE(k.nama, '-'),
		       dp.id, dp.nama, dp.poin, COALESCE(dp.tingkat, ''), kp.id, kp.nama,
		       lp."pelaporId", pel.nama, pel.role::text,
		       lp.tanggal, lp.status::text, COALESCE(app.nama, ''), lp."approvedAt",
		       COALESCE(lp.notes, ''), COALESCE(lp.bukti, '{}'), lp."isCensored"
		FROM "LaporanPelanggaran" lp
		JOIN "Siswa" s ON s.id = lp."siswaId"
		JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId"
		JOIN "KategoriPelanggaran" kp ON kp.id = dp."kategoriId"
		JOIN "User" pel ON pel.id = lp."pelaporId"
		LEFT JOIN "User" app ON app.id = lp."approverId"
		LEFT JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
		LEFT JOIN "Kelas" k ON k.id = sk."kelasId"` + baseWhere

	args := append([]any(nil), baseArgs...)
	if status != "" {
		sqlStr += fmt.Sprintf(` AND lp.status::text = $%d`, argIdx)
		args = append(args, status)
	}

	sqlStr += ` ORDER BY lp.tanggal DESC LIMIT 500`

	rows, err := h.Pool.Query(r.Context(), sqlStr, args...)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat rekap pelanggaran.")
		return
	}
	defer rows.Close()

	var list []map[string]any
	for rows.Next() {
		var id, sid, snis, snama, kid, knama, did, dnama, dtingkat, kpid, kpnama, pelID, pelNama, pelRole, st, appNama, notes string
		var poin float64
		var tgl time.Time
		var appAt *time.Time
		var bukti []string
		var censored bool
		if rows.Scan(&id, &sid, &snis, &snama, &kid, &knama, &did, &dnama, &poin, &dtingkat, &kpid, &kpnama,
			&pelID, &pelNama, &pelRole, &tgl, &st, &appNama, &appAt, &notes, &bukti, &censored) == nil {
			if dtingkat == "" {
				dtingkat = db.TierFromPoin(poin)
			}
			list = append(list, map[string]any{
				"id":           id,
				"siswaId":      sid,
				"siswaNis":     snis,
				"siswaNama":    snama,
				"kelasId":      kid,
				"kelasNama":    knama,
				"detailId":     did,
				"detailNama":   dnama,
				"poin":         poin,
				"tingkat":      dtingkat,
				"kategoriId":   kpid,
				"kategoriNama": kpnama,
				"pelaporId":    pelID,
				"pelaporNama":  pelNama,
				"pelaporRole":  pelRole,
				"tanggal":      tgl,
				"status":       st,
				"approverNama": appNama,
				"approvedAt":   appAt,
				"notes":        notes,
				"bukti":        bukti,
				"isCensored":   censored,
			})
		}
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "data": list, "summaries": summaries})
}

func (h *Handler) StudentPointProfile(w http.ResponseWriter, r *http.Request) {
	siswaID := chi.URLParam(r, "id")
	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	var nis, nisn, nama, status, kelasNama string
	err := h.Pool.QueryRow(r.Context(), `
		SELECT s.nis, COALESCE(s.nisn, ''), s.nama, s.status, COALESCE(k.nama, '-')
		FROM "Siswa" s
		LEFT JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $2
		LEFT JOIN "Kelas" k ON k.id = sk."kelasId"
		WHERE s.id = $1
	`, siswaID, taID).Scan(&nis, &nisn, &nama, &status, &kelasNama)
	if err != nil {
		db.WriteError(w, http.StatusNotFound, "Siswa tidak ditemukan.")
		return
	}

	net, totalV, totalR := services.ComputeStudentNetPoints(r.Context(), h.Pool, siswaID)

	// Violations
	vRows, _ := h.Pool.Query(r.Context(), `
		SELECT lp.id, lp.tanggal, lp.status::text, dp.nama, dp.poin, COALESCE(dp.tingkat, ''), kp.nama, pel.nama, COALESCE(lp.notes, ''), COALESCE(lp.bukti, '{}')
		FROM "LaporanPelanggaran" lp
		JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId"
		JOIN "KategoriPelanggaran" kp ON kp.id = dp."kategoriId"
		JOIN "User" pel ON pel.id = lp."pelaporId"
		WHERE lp."siswaId" = $1 ORDER BY lp.tanggal DESC
	`, siswaID)
	var violations []map[string]any
	if vRows != nil {
		for vRows.Next() {
			var id, st, dnama, dting, knama, pnama, notes string
			var tgl time.Time
			var poin float64
			var bukti []string
			if vRows.Scan(&id, &tgl, &st, &dnama, &poin, &dting, &knama, &pnama, &notes, &bukti) == nil {
				if dting == "" {
					dting = db.TierFromPoin(poin)
				}
				violations = append(violations, map[string]any{
					"id": id, "tanggal": tgl, "status": st, "nama": dnama, "poin": poin,
					"tingkat": dting, "kategori": knama, "pelapor": pnama, "notes": notes, "bukti": bukti,
				})
			}
		}
		vRows.Close()
	}

	// Remissions
	rRows, _ := h.Pool.Query(r.Context(), `
		SELECT tr.id, tr.jenis, tr."poinDikurangi", tr.tanggal, COALESCE(mr.nama, 'Remisi'), COALESCE(app.nama, 'Sistem'), COALESCE(tr.bukti, '{}')
		FROM "TransaksiRemisi" tr
		LEFT JOIN "MasterRemisi" mr ON mr.id = tr."masterRemisiId"
		LEFT JOIN "User" app ON app.id = tr."approverId"
		WHERE tr."siswaId" = $1 ORDER BY tr.tanggal DESC
	`, siswaID)
	var remissions []map[string]any
	if rRows != nil {
		for rRows.Next() {
			var id, jenis, mrNama, appNama string
			var poin float64
			var tgl time.Time
			var bukti []string
			if rRows.Scan(&id, &jenis, &poin, &tgl, &mrNama, &appNama, &bukti) == nil {
				remissions = append(remissions, map[string]any{
					"id": id, "jenis": jenis, "poinDikurangi": poin, "tanggal": tgl,
					"nama": mrNama, "approver": appNama, "bukti": bukti,
				})
			}
		}
		rRows.Close()
	}

	// Summons
	pRows, _ := h.Pool.Query(r.Context(), `
		SELECT id, "thresholdPoints", status, COALESCE("suratPerjanjian", ''), "createdAt", "resolvedAt"
		FROM "PemanggilanSiswa" WHERE "siswaId" = $1 ORDER BY "thresholdPoints" ASC
	`, siswaID)
	var summons []map[string]any
	if pRows != nil {
		for pRows.Next() {
			var id, st, surat string
			var th int
			var createdAt time.Time
			var resolvedAt *time.Time
			if pRows.Scan(&id, &th, &st, &surat, &createdAt, &resolvedAt) == nil {
				summons = append(summons, map[string]any{
					"id": id, "thresholdPoints": th, "status": st, "suratPerjanjian": surat, "createdAt": createdAt, "resolvedAt": resolvedAt,
				})
			}
		}
		pRows.Close()
	}

	// Attendance summary
	attCounts := map[string]int{"H": 0, "S": 0, "I": 0, "A": 0, "D": 0}
	aRows, _ := h.Pool.Query(r.Context(), `SELECT status::text, COUNT(*) FROM "Absensi" WHERE "siswaId" = $1 GROUP BY status`, siswaID)
	if aRows != nil {
		for aRows.Next() {
			var st string
			var cnt int
			if aRows.Scan(&st, &cnt) == nil {
				attCounts[st] = cnt
			}
		}
		aRows.Close()
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"data": map[string]any{
			"siswa": map[string]any{
				"id": siswaID, "nis": nis, "nisn": nisn, "nama": nama, "status": status, "kelasNama": kelasNama,
			},
			"points": map[string]float64{
				"totalViolations": totalV,
				"totalRemissions": totalR,
				"netPoin":         net,
			},
			"violations": violations,
			"remissions": remissions,
			"summons":    summons,
			"attendance": attCounts,
		},
	})
}

func (h *Handler) ApproveViolation(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var siswaID string
	err := h.Pool.QueryRow(r.Context(), `
		UPDATE "LaporanPelanggaran"
		SET status = 'APPROVED', "approverId" = $1, "approvedAt" = NOW()
		WHERE id = $2
		RETURNING "siswaId"
	`, u.ID, id).Scan(&siswaID)
	if err != nil {
		db.WriteError(w, http.StatusNotFound, "Laporan pelanggaran tidak ditemukan.")
		return
	}

	_ = services.EnsureThresholdSummons(r.Context(), h.Pool, siswaID)
	go func(rid string) {
		bgCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		services.NotifyWalasForViolations(bgCtx, h.Pool, h.Cfg, []string{rid})
	}(id)

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"message": "Laporan pelanggaran disetujui dan notifikasi WhatsApp sedang dikirim ke Wali Kelas.",
	})
}

func (h *Handler) RejectViolation(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")
	var req struct {
		Notes string `json:"notes"`
	}
	_ = decodeJSON(r, &req)

	var tag string
	if strings.TrimSpace(req.Notes) != "" {
		err := h.Pool.QueryRow(r.Context(), `
			UPDATE "LaporanPelanggaran"
			SET status = 'REJECTED', "approverId" = $1, "approvedAt" = NOW(), notes = $2
			WHERE id = $3 RETURNING id
		`, u.ID, strings.TrimSpace(req.Notes), id).Scan(&tag)
		if err != nil {
			db.WriteError(w, http.StatusNotFound, "Laporan tidak ditemukan.")
			return
		}
	} else {
		err := h.Pool.QueryRow(r.Context(), `
			UPDATE "LaporanPelanggaran"
			SET status = 'REJECTED', "approverId" = $1, "approvedAt" = NOW()
			WHERE id = $2 RETURNING id
		`, u.ID, id).Scan(&tag)
		if err != nil {
			db.WriteError(w, http.StatusNotFound, "Laporan tidak ditemukan.")
			return
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Laporan pelanggaran ditolak."})
}

func (h *Handler) BulkApproveViolations(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		ReportIDs []string `json:"reportIds"`
	}
	if err := decodeJSON(r, &req); err != nil || len(req.ReportIDs) == 0 {
		db.WriteError(w, http.StatusBadRequest, "Pilih minimal satu laporan.")
		return
	}

	rows, err := h.Pool.Query(r.Context(), `
		UPDATE "LaporanPelanggaran"
		SET status = 'APPROVED', "approverId" = $1, "approvedAt" = NOW()
		WHERE id = ANY($2) AND status = 'PENDING'
		RETURNING id, "siswaId"
	`, u.ID, req.ReportIDs)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menyetujui laporan massal.")
		return
	}
	var approvedIDs []string
	studentSet := make(map[string]bool)
	for rows.Next() {
		var rid, sid string
		if rows.Scan(&rid, &sid) == nil {
			approvedIDs = append(approvedIDs, rid)
			studentSet[sid] = true
		}
	}
	rows.Close()

	for sid := range studentSet {
		_ = services.EnsureThresholdSummons(r.Context(), h.Pool, sid)
	}
	if len(approvedIDs) > 0 {
		go func(ids []string) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			services.NotifyWalasForViolations(bgCtx, h.Pool, h.Cfg, ids)
		}(approvedIDs)
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"message": fmt.Sprintf("%d laporan berhasil disetujui dan notifikasi WhatsApp dikirim ke Wali Kelas.", len(approvedIDs)),
	})
}

func (h *Handler) UpdateViolation(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req struct {
		DetailID string `json:"detailPelanggaranId"`
		Notes    string `json:"notes"`
	}
	if err := decodeJSON(r, &req); err != nil || req.DetailID == "" {
		db.WriteError(w, http.StatusBadRequest, "Jenis pelanggaran wajib dipilih.")
		return
	}
	var notesPtr *string
	if strings.TrimSpace(req.Notes) != "" {
		n := strings.TrimSpace(req.Notes)
		notesPtr = &n
	}
	_, err := h.Pool.Exec(r.Context(), `
		UPDATE "LaporanPelanggaran" SET "detailPelanggaranId" = $1, notes = $2 WHERE id = $3
	`, req.DetailID, notesPtr, id)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memperbarui laporan.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Laporan pelanggaran diperbarui."})
}

func (h *Handler) ToggleCensorViolation(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req struct {
		IsCensored bool `json:"isCensored"`
	}
	if err := decodeJSON(r, &req); err != nil {
		db.WriteError(w, http.StatusBadRequest, "Format tidak valid.")
		return
	}
	_, err := h.Pool.Exec(r.Context(), `UPDATE "LaporanPelanggaran" SET "isCensored" = $1 WHERE id = $2`, req.IsCensored, id)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal mengubah sensor laporan.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Status sensor diperbarui."})
}

func (h *Handler) DeleteViolation(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	_, err := h.Pool.Exec(r.Context(), `DELETE FROM "LaporanPelanggaran" WHERE id = $1`, id)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menghapus laporan.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Laporan pelanggaran berhasil dihapus."})
}
