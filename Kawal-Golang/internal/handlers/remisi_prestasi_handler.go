package handlers

import (
	"fmt"
	"math"
	"net/http"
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
	remisiIdemMu  sync.Mutex
	remisiIdemMap = make(map[string]time.Time)
)

func isPrestasiRemisi(nama string) bool {
	n := strings.ToLower(nama)
	return strings.Contains(n, "meraih prestasi") ||
		(strings.Contains(n, "prestasi") && (strings.Contains(n, "tingkat") || strings.Contains(n, "sekolah") ||
			strings.Contains(n, "kota") || strings.Contains(n, "kabupaten") || strings.Contains(n, "provinsi") ||
			strings.Contains(n, "nasional") || strings.Contains(n, "internasional") || strings.Contains(n, "juara")))
}

func (h *Handler) ListRemisi(w http.ResponseWriter, r *http.Request) {
	mRows, err := h.Pool.Query(r.Context(), `
		SELECT id, nama, "tipePengurangan", "persentasePengurangan", COALESCE("poinPengurangan", 0), "isActive", jenis, COALESCE("hariTanpaPelanggaran", 30)
		FROM "MasterRemisi" ORDER BY jenis ASC, nama ASC
	`)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat master remisi.")
		return
	}
	var masters []map[string]any
	for mRows.Next() {
		var id, nama, tipe, jenis string
		var pct, hari int
		var poin float64
		var active bool
		if mRows.Scan(&id, &nama, &tipe, &pct, &poin, &active, &jenis, &hari) == nil {
			masters = append(masters, map[string]any{
				"id":                    id,
				"nama":                  nama,
				"tipePengurangan":       tipe,
				"persentasePengurangan": pct,
				"poinPengurangan":       poin,
				"isActive":              active,
				"jenis":                 jenis,
				"hariTanpaPelanggaran":  hari,
				"isPrestasi":            isPrestasiRemisi(nama),
			})
		}
	}
	mRows.Close()

	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	tRows, err := h.Pool.Query(r.Context(), `
		SELECT tr.id, tr."siswaId", s.nis, s.nama, COALESCE(k.nama, '-'),
		       tr.jenis, COALESCE(mr.nama, 'Remisi'), tr."poinDikurangi", tr.tanggal,
		       COALESCE(app.nama, 'Sistem'), COALESCE(tr.bukti, '{}')
		FROM "TransaksiRemisi" tr
		JOIN "Siswa" s ON s.id = tr."siswaId"
		LEFT JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
		LEFT JOIN "Kelas" k ON k.id = sk."kelasId"
		LEFT JOIN "MasterRemisi" mr ON mr.id = tr."masterRemisiId"
		LEFT JOIN "User" app ON app.id = tr."approverId"
		ORDER BY tr.tanggal DESC LIMIT 300
	`, taID)
	var transactions []map[string]any
	if err == nil {
		for tRows.Next() {
			var id, sid, nis, snama, knama, jenis, mrNama, appNama string
			var poin float64
			var tgl time.Time
			var bukti []string
			if tRows.Scan(&id, &sid, &nis, &snama, &knama, &jenis, &mrNama, &poin, &tgl, &appNama, &bukti) == nil {
				transactions = append(transactions, map[string]any{
					"id":            id,
					"siswaId":       sid,
					"siswaNis":      nis,
					"siswaNama":     snama,
					"kelasNama":     knama,
					"jenis":         jenis,
					"masterNama":    mrNama,
					"poinDikurangi": poin,
					"tanggal":       tgl,
					"approverNama":  appNama,
					"bukti":         bukti,
				})
			}
		}
		tRows.Close()
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success":      true,
		"masters":      masters,
		"transactions": transactions,
	})
}

func (h *Handler) ApplyConditionalRemisi(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		SiswaID        string   `json:"siswaId"`
		MasterRemisiID string   `json:"masterRemisiId"`
		BuktiBase64    []string `json:"buktiBase64"`
		IdempotencyKey string   `json:"idempotencyKey"`
	}
	if err := decodeJSON(r, &req); err != nil || req.SiswaID == "" || req.MasterRemisiID == "" {
		db.WriteError(w, http.StatusBadRequest, "Siswa dan jenis remisi wajib dipilih.")
		return
	}

	if req.IdempotencyKey != "" {
		remisiIdemMu.Lock()
		if exp, ok := remisiIdemMap[req.IdempotencyKey]; ok && time.Now().Before(exp) {
			remisiIdemMu.Unlock()
			db.WriteError(w, http.StatusConflict, "Permintaan remisi duplikat terdeteksi.")
			return
		}
		remisiIdemMap[req.IdempotencyKey] = time.Now().Add(2 * time.Minute)
		remisiIdemMu.Unlock()
	}

	var mrNama, tipe string
	var pct int
	var poinTetap float64
	var active bool
	err := h.Pool.QueryRow(r.Context(), `
		SELECT nama, "tipePengurangan", "persentasePengurangan", COALESCE("poinPengurangan", 0), "isActive"
		FROM "MasterRemisi" WHERE id = $1
	`, req.MasterRemisiID).Scan(&mrNama, &tipe, &pct, &poinTetap, &active)
	if err != nil || !active {
		db.WriteError(w, http.StatusBadRequest, "Jenis remisi tidak aktif atau tidak ditemukan.")
		return
	}
	if isPrestasiRemisi(mrNama) {
		db.WriteError(w, http.StatusBadRequest, "Remisi prestasi diproses otomatis melalui menu Prestasi Siswa.")
		return
	}

	// Prevent duplicate conditional remission on the same day for the same student & master
	todayStr := db.TodayWIB()
	var dupExists bool
	_ = h.Pool.QueryRow(r.Context(), `
		SELECT EXISTS(
			SELECT 1 FROM "TransaksiRemisi"
			WHERE "siswaId" = $1 AND "masterRemisiId" = $2 AND jenis = 'KONDISIONAL'
			  AND (tanggal AT TIME ZONE 'Asia/Jakarta')::date = $3::date
		)
	`, req.SiswaID, req.MasterRemisiID, todayStr).Scan(&dupExists)
	if dupExists {
		db.WriteError(w, http.StatusConflict, "Remisi yang sama sudah diberikan kepada siswa ini hari ini.")
		return
	}

	net, _, _ := services.ComputeStudentNetPoints(r.Context(), h.Pool, req.SiswaID)
	if net <= 0 {
		db.WriteError(w, http.StatusBadRequest, "Siswa memiliki 0 poin pelanggaran. Tidak memerlukan remisi.")
		return
	}

	var reduce float64
	if tipe == "POIN_TETAP" {
		reduce = poinTetap
	} else {
		reduce = math.Max(0.1, db.Round2(net*(float64(pct)/100.0)))
	}
	actual := math.Min(net, reduce)
	if actual <= 0 {
		db.WriteError(w, http.StatusBadRequest, "Nilai pengurangan poin harus lebih dari 0.")
		return
	}

	var uploaded []string
	for i, b64 := range req.BuktiBase64 {
		if b64 != "" {
			if p, err := h.saveBase64File(b64, "", fmt.Sprintf("remisi_%d", i)); err == nil && p != "" {
				uploaded = append(uploaded, p)
			}
		}
	}
	if uploaded == nil {
		uploaded = []string{}
	}

	_, err = h.Pool.Exec(r.Context(), `
		INSERT INTO "TransaksiRemisi" (id, "siswaId", jenis, "masterRemisiId", "poinDikurangi", tanggal, "approverId", bukti)
		VALUES ($1, $2, 'KONDISIONAL', $3, $4, NOW(), $5, $6)
	`, uuid.NewString(), req.SiswaID, req.MasterRemisiID, actual, u.ID, uploaded)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan transaksi remisi.")
		return
	}

	db.WriteJSON(w, http.StatusCreated, map[string]any{
		"success": true,
		"message": fmt.Sprintf("Remisi \"%s\" berhasil diterapkan (-%s poin).", mrNama, db.FormatPoin(actual)),
	})
}

func (h *Handler) RunAutoRemisi(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	cnt, msg, err := services.ProcessAutomaticRemissions(r.Context(), h.Pool, true, u.ID)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menjalankan remisi otomatis.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success":        true,
		"processedCount": cnt,
		"message":        msg,
	})
}

func (h *Handler) ListPrestasi(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	sqlStr := `
		SELECT p.id, p."jenisKepesertaan"::text, COALESCE(p."namaTim", ''), p."namaPrestasi",
		       p."waktuPelaksanaan"::text, p.penyelenggara, p.kategori::text, p.tingkat::text,
		       COALESCE(p.catatan, ''), p."isRemisiOtomatis", p."poinRemisi",
		       COALESCE(p."fotoPiagam", ''), COALESCE(p."fotoKegiatan", ''),
		       u.id, u.nama, u.role::text
		FROM "PrestasiSiswa" p
		JOIN "User" u ON u.id = p."pelaporId"
	`
	var args []any
	if u.Role == "WALAS" {
		sqlStr += ` WHERE EXISTS (
			SELECT 1 FROM "PrestasiSiswaAnggota" pa
			JOIN "SiswaKelas" sk ON sk."siswaId" = pa."siswaId"
			JOIN "Kelas" k ON k.id = sk."kelasId"
			WHERE pa."prestasiId" = p.id AND sk."tahunAjaranId" = $1 AND k."walasId" = $2
		)`
		args = append(args, taID, u.ID)
	}
	sqlStr += ` ORDER BY p."waktuPelaksanaan" DESC`

	rows, err := h.Pool.Query(r.Context(), sqlStr, args...)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat data prestasi.")
		return
	}
	defer rows.Close()

	var list []map[string]any
	var pIDs []string
	for rows.Next() {
		var id, jenis, namaTim, namaP, waktu, peny, kat, ting, cat, piagam, keg, pelID, pelNama, pelRole string
		var isRemisi bool
		var poinRemisi float64
		if rows.Scan(&id, &jenis, &namaTim, &namaP, &waktu, &peny, &kat, &ting, &cat, &isRemisi, &poinRemisi, &piagam, &keg, &pelID, &pelNama, &pelRole) == nil {
			if len(waktu) >= 10 {
				waktu = waktu[:10]
			}
			pIDs = append(pIDs, id)
			list = append(list, map[string]any{
				"id":               id,
				"jenisKepesertaan": jenis,
				"namaTim":          namaTim,
				"namaPrestasi":     namaP,
				"waktuPelaksanaan": waktu,
				"penyelenggara":    peny,
				"kategori":         kat,
				"tingkat":          ting,
				"catatan":          cat,
				"isRemisiOtomatis": isRemisi,
				"poinRemisi":       poinRemisi,
				"fotoPiagam":       piagam,
				"fotoKegiatan":     keg,
				"pelapor":          map[string]any{"id": pelID, "nama": pelNama, "role": pelRole},
				"anggota":          []map[string]any{},
			})
		}
	}

	if len(pIDs) > 0 {
		aRows, err := h.Pool.Query(r.Context(), `
			SELECT pa."prestasiId", s.id, s.nis, s.nama, COALESCE(k.nama, '-')
			FROM "PrestasiSiswaAnggota" pa
			JOIN "Siswa" s ON s.id = pa."siswaId"
			LEFT JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
			LEFT JOIN "Kelas" k ON k.id = sk."kelasId"
			WHERE pa."prestasiId" = ANY($2)
		`, taID, pIDs)
		if err == nil {
			byP := make(map[string][]map[string]any)
			for aRows.Next() {
				var pid, sid, nis, snama, knama string
				if aRows.Scan(&pid, &sid, &nis, &snama, &knama) == nil {
					byP[pid] = append(byP[pid], map[string]any{
						"id": sid, "nis": nis, "nama": snama, "kelasNama": knama,
					})
				}
			}
			aRows.Close()
			for i := range list {
				pid := list[i]["id"].(string)
				if mem, ok := byP[pid]; ok {
					list[i]["anggota"] = mem
				}
			}
		}
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "data": list})
}

func (h *Handler) CreatePrestasi(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		StudentIDs         []string `json:"studentIds"`
		JenisKepesertaan   string   `json:"jenisKepesertaan"`
		NamaTim            string   `json:"namaTim"`
		NamaPrestasi       string   `json:"namaPrestasi"`
		WaktuPelaksanaan   string   `json:"waktuPelaksanaan"`
		Penyelenggara      string   `json:"penyelenggara"`
		Kategori           string   `json:"kategori"`
		Tingkat            string   `json:"tingkat"`
		Catatan            string   `json:"catatan"`
		IsRemisiOtomatis   *bool    `json:"isRemisiOtomatis"`
		FotoPiagamBase64   string   `json:"fotoPiagamBase64"`
		FotoKegiatanBase64 string   `json:"fotoKegiatanBase64"`
	}
	if err := decodeJSON(r, &req); err != nil {
		db.WriteError(w, http.StatusBadRequest, "Format data prestasi tidak valid.")
		return
	}
	if len(req.StudentIDs) == 0 || req.NamaPrestasi == "" || req.WaktuPelaksanaan == "" || req.Penyelenggara == "" {
		db.WriteError(w, http.StatusBadRequest, "Siswa, nama prestasi, waktu pelaksanaan, dan penyelenggara wajib diisi.")
		return
	}
	if req.JenisKepesertaan == "TIM" && (strings.TrimSpace(req.NamaTim) == "" || len(req.StudentIDs) < 2) {
		db.WriteError(w, http.StatusBadRequest, "Untuk prestasi Tim, nama tim wajib diisi dan minimal 2 siswa anggota.")
		return
	}

	var piagamPath, kegPath *string
	var buktiArr []string
	if req.FotoPiagamBase64 != "" {
		if p, err := h.saveBase64File(req.FotoPiagamBase64, "", "piagam"); err == nil && p != "" {
			piagamPath = &p
			buktiArr = append(buktiArr, p)
		}
	}
	if req.FotoKegiatanBase64 != "" {
		if p, err := h.saveBase64File(req.FotoKegiatanBase64, "", "kegiatan"); err == nil && p != "" {
			kegPath = &p
			buktiArr = append(buktiArr, p)
		}
	}
	if buktiArr == nil {
		buktiArr = []string{}
	}

	autoRem := true
	if req.IsRemisiOtomatis != nil {
		autoRem = *req.IsRemisiOtomatis
	}

	defaultPts := map[string]float64{"KECAMATAN": 5, "KOTA": 10, "PROVINSI": 15, "NASIONAL": 20, "INTERNASIONAL": 20}
	targetPts := defaultPts[req.Tingkat]
	if targetPts == 0 {
		targetPts = 10
	}

	var matchedMasterID *string
	var matchedTipe string
	var matchedPct int
	var matchedPoin float64
	mRows, _ := h.Pool.Query(r.Context(), `
		SELECT id, nama, "tipePengurangan", "persentasePengurangan", COALESCE("poinPengurangan", 0)
		FROM "MasterRemisi" WHERE "isActive" = true AND LOWER(nama) LIKE '%prestasi%'
	`)
	var masterIDs []string
	if mRows != nil {
		for mRows.Next() {
			var mid, mnama, mtipe string
			var mpct int
			var mpoin float64
			if mRows.Scan(&mid, &mnama, &mtipe, &mpct, &mpoin) == nil {
				masterIDs = append(masterIDs, mid)
				ln := strings.ToLower(mnama)
				match := false
				switch req.Tingkat {
				case "KOTA":
					match = strings.Contains(ln, "kota") || strings.Contains(ln, "kabupaten")
				case "PROVINSI":
					match = strings.Contains(ln, "provinsi")
				case "NASIONAL":
					match = strings.Contains(ln, "nasional")
				case "INTERNASIONAL":
					match = strings.Contains(ln, "internasional") || strings.Contains(ln, "nasional")
				case "KECAMATAN":
					match = strings.Contains(ln, "kecamatan") || strings.Contains(ln, "sekolah")
				}
				if match && matchedMasterID == nil {
					idCopy := mid
					matchedMasterID = &idCopy
					matchedTipe = mtipe
					matchedPct = mpct
					matchedPoin = mpoin
				}
			}
		}
		mRows.Close()
	}

	isPct := false
	if matchedMasterID != nil {
		if matchedTipe == "POIN_TETAP" && matchedPoin > 0 {
			targetPts = matchedPoin
		} else if matchedTipe == "PERSENTASE" {
			isPct = true
		}
	}

	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memulai transaksi.")
		return
	}
	defer tx.Rollback(r.Context())

	pid := uuid.NewString()
	var namaTimPtr, catPtr *string
	if req.JenisKepesertaan == "TIM" {
		t := strings.TrimSpace(req.NamaTim)
		namaTimPtr = &t
	}
	if strings.TrimSpace(req.Catatan) != "" {
		c := strings.TrimSpace(req.Catatan)
		catPtr = &c
	}

	_, err = tx.Exec(r.Context(), `
		INSERT INTO "PrestasiSiswa" (
			id, "jenisKepesertaan", "namaTim", "namaPrestasi", "waktuPelaksanaan",
			penyelenggara, kategori, tingkat, catatan, "isRemisiOtomatis", "poinRemisi",
			"fotoPiagam", "fotoKegiatan", "pelaporId", "createdAt", "updatedAt"
		) VALUES (
			$1, $2::"JenisKepesertaan", $3, $4, $5::date,
			$6, $7::"KategoriPrestasi", $8::"TingkatPrestasi", $9, $10, 0,
			$11, $12, $13, NOW(), NOW()
		)
	`, pid, req.JenisKepesertaan, namaTimPtr, req.NamaPrestasi, req.WaktuPelaksanaan,
		req.Penyelenggara, req.Kategori, req.Tingkat, catPtr, autoRem,
		piagamPath, kegPath, u.ID)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan prestasi siswa.")
		return
	}

	for _, sid := range req.StudentIDs {
		_, err = tx.Exec(r.Context(), `
			INSERT INTO "PrestasiSiswaAnggota" (id, "prestasiId", "siswaId")
			VALUES ($1, $2, $3) ON CONFLICT DO NOTHING
		`, uuid.NewString(), pid, sid)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan anggota prestasi.")
			return
		}
	}

	remSum := 0.0
	remCount := 0
	if autoRem {
		// Determine active TA date range
		var gStart, gEnd *time.Time
		_ = tx.QueryRow(r.Context(), `SELECT "ganjilMulai", "genapSelesai" FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&gStart, &gEnd)
		startDate := time.Date(time.Now().Year(), 1, 1, 0, 0, 0, 0, db.WibLoc)
		endDate := time.Date(time.Now().Year(), 12, 31, 23, 59, 59, 0, db.WibLoc)
		if gStart != nil && gEnd != nil {
			startDate = *gStart
			endDate = *gEnd
		}

		for _, sid := range req.StudentIDs {
			var used bool
			if len(masterIDs) > 0 {
				_ = tx.QueryRow(r.Context(), `
					SELECT EXISTS(
						SELECT 1 FROM "TransaksiRemisi"
						WHERE "siswaId" = $1 AND tanggal >= $2 AND tanggal <= $3 AND "poinDikurangi" > 0
						  AND "masterRemisiId" = ANY($4)
					)
				`, sid, startDate, endDate, masterIDs).Scan(&used)
			}
			if used {
				continue
			}

			var tv, tr float64
			_ = tx.QueryRow(r.Context(), `
				SELECT COALESCE((SELECT SUM(dp.poin) FROM "LaporanPelanggaran" lp JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId" WHERE lp."siswaId" = $1 AND lp.status = 'APPROVED'), 0),
				       COALESCE((SELECT SUM("poinDikurangi") FROM "TransaksiRemisi" WHERE "siswaId" = $1), 0)
			`, sid).Scan(&tv, &tr)
			net := math.Max(0, db.Round2(tv-tr))
			if net <= 0 {
				continue
			}

			pts := targetPts
			if isPct {
				pts = math.Max(0.1, db.Round2(net*(float64(matchedPct)/100.0)))
			}
			actual := math.Min(net, pts)
			if actual > 0 {
				_, _ = tx.Exec(r.Context(), `
					INSERT INTO "TransaksiRemisi" (id, "siswaId", jenis, "masterRemisiId", "poinDikurangi", tanggal, "approverId", bukti)
					VALUES ($1, $2, 'KONDISIONAL', $3, $4, $5::date, $6, $7)
				`, uuid.NewString(), sid, matchedMasterID, actual, req.WaktuPelaksanaan, u.ID, buktiArr)
				remSum = db.Round2(remSum + actual)
				remCount++
			}
		}

		if remCount > 0 {
			avg := db.Round2(remSum / float64(remCount))
			_, _ = tx.Exec(r.Context(), `UPDATE "PrestasiSiswa" SET "poinRemisi" = $1 WHERE id = $2`, avg, pid)
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal commit data prestasi.")
		return
	}

	msg := fmt.Sprintf("Prestasi \"%s\" berhasil dicatat.", req.NamaPrestasi)
	if remCount > 0 {
		msg += fmt.Sprintf(" Remisi otomatis diberikan kepada %d siswa.", remCount)
	}
	db.WriteJSON(w, http.StatusCreated, map[string]any{"success": true, "message": msg, "id": pid})
}

func (h *Handler) DeletePrestasi(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")
	var pelaporID string
	var piagam, keg *string
	err := h.Pool.QueryRow(r.Context(), `SELECT "pelaporId", "fotoPiagam", "fotoKegiatan" FROM "PrestasiSiswa" WHERE id = $1`, id).Scan(&pelaporID, &piagam, &keg)
	if err != nil {
		db.WriteError(w, http.StatusNotFound, "Data prestasi tidak ditemukan.")
		return
	}
	if u.Role != "WAKA" && pelaporID != u.ID {
		db.WriteError(w, http.StatusForbidden, "Akses ditolak. Hanya WAKA atau pelapor asli yang dapat menghapus prestasi ini.")
		return
	}

	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memulai transaksi.")
		return
	}
	defer tx.Rollback(r.Context())

	var buktiDel []string
	if piagam != nil && *piagam != "" {
		buktiDel = append(buktiDel, *piagam)
	}
	if keg != nil && *keg != "" {
		buktiDel = append(buktiDel, *keg)
	}
	if len(buktiDel) > 0 {
		_, _ = tx.Exec(r.Context(), `
			DELETE FROM "TransaksiRemisi"
			WHERE "siswaId" IN (SELECT "siswaId" FROM "PrestasiSiswaAnggota" WHERE "prestasiId" = $1)
			  AND bukti && $2::text[]
		`, id, buktiDel)
	}
	_, err = tx.Exec(r.Context(), `DELETE FROM "PrestasiSiswa" WHERE id = $1`, id)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menghapus data prestasi.")
		return
	}
	_ = tx.Commit(r.Context())
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Data prestasi berhasil dihapus."})
}

func (h *Handler) ListPemanggilan(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	sqlStr := `
		SELECT pm.id, pm."siswaId", s.nis, s.nama, COALESCE(k.nama, '-'),
		       pm."thresholdPoints", pm.status, COALESCE(pm."suratPerjanjian", ''), pm."createdAt", pm."resolvedAt",
		       COALESCE((SELECT SUM(dp.poin) FROM "LaporanPelanggaran" lp JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId" WHERE lp."siswaId" = s.id AND lp.status = 'APPROVED'), 0)
		       - COALESCE((SELECT SUM(tr."poinDikurangi") FROM "TransaksiRemisi" tr WHERE tr."siswaId" = s.id), 0) AS net
		FROM "PemanggilanSiswa" pm
		JOIN "Siswa" s ON s.id = pm."siswaId"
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
	sqlStr += ` ORDER BY CASE WHEN pm.status = 'PENDING' THEN 0 ELSE 1 END, pm."createdAt" DESC`

	rows, err := h.Pool.Query(r.Context(), sqlStr, args...)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat data pemanggilan.")
		return
	}
	defer rows.Close()

	var list []map[string]any
	for rows.Next() {
		var id, sid, nis, snama, knama, st, surat string
		var th int
		var createdAt time.Time
		var resolvedAt *time.Time
		var net float64
		if rows.Scan(&id, &sid, &nis, &snama, &knama, &th, &st, &surat, &createdAt, &resolvedAt, &net) == nil {
			if net < 0 {
				net = 0
			}
			list = append(list, map[string]any{
				"id":              id,
				"siswaId":         sid,
				"siswaNis":        nis,
				"siswaNama":       snama,
				"kelasNama":       knama,
				"thresholdPoints": th,
				"status":          st,
				"suratPerjanjian": surat,
				"createdAt":       createdAt,
				"resolvedAt":      resolvedAt,
				"netPoin":         db.Round2(net),
			})
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "data": list})
}

func (h *Handler) ResolvePemanggilan(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req struct {
		SuratBase64 string `json:"suratBase64"`
	}
	_ = decodeJSON(r, &req)

	var suratPath *string
	if req.SuratBase64 != "" {
		if p, err := h.saveBase64File(req.SuratBase64, "", "surat_perjanjian"); err == nil && p != "" {
			suratPath = &p
		}
	}

	_, err := h.Pool.Exec(r.Context(), `
		UPDATE "PemanggilanSiswa"
		SET status = 'SELESAI', "resolvedAt" = NOW(), "suratPerjanjian" = COALESCE($1, "suratPerjanjian")
		WHERE id = $2
	`, suratPath, id)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal menyelesaikan pemanggilan.")
		return
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "message": "Pemanggilan siswa ditandai selesai."})
}
