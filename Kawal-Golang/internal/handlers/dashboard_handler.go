package handlers

import (
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"time"

	"kawal/internal/auth"
	"kawal/internal/db"
)

func roleClassColumn(role string) string {
	switch role {
	case "SEKRETARIS":
		return `k."sekretarisId"`
	case "WALAS":
		return `k."walasId"`
	case "BK":
		return `k."bkId"`
	default:
		return ""
	}
}

func currentWibDayNumber() int {
	dayNum := int(time.Now().In(db.WibLoc).Weekday())
	if dayNum == 0 {
		return 7
	}
	return dayNum
}

func sortByClassName[T any](items []T, nameFn func(T) string) {
	sort.Slice(items, func(i, j int) bool {
		ni, nj := nameFn(items[i]), nameFn(items[j])
		ri, rj := db.ClassGradeRank(ni), db.ClassGradeRank(nj)
		if ri != rj {
			return ri < rj
		}
		return ni < nj
	})
}

func (h *Handler) GetDashboard(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	ctx := r.Context()
	taID := r.URL.Query().Get("tahunAjaranId")
	if taID == "" {
		_ = h.Pool.QueryRow(ctx, `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)
	}

	settings, _ := db.LoadSettings(ctx, h.Pool)
	holidays, _ := db.LoadHolidays(ctx, h.Pool)
	todayStr := db.TodayWIB()

	t1, t2, t3 := 25, 50, 75
	if v, err := strconv.Atoi(settings["threshold_1"]); err == nil {
		t1 = v
	}
	if v, err := strconv.Atoi(settings["threshold_2"]); err == nil {
		t2 = v
	}
	if v, err := strconv.Atoi(settings["threshold_3"]); err == nil {
		t3 = v
	}

	col := roleClassColumn(u.Role)
	scopeClause := func(argPos int) string {
		if col == "" {
			return ""
		}
		return fmt.Sprintf(` AND %s = $%d`, col, argPos)
	}

	// Assigned classes (scoped for SEKRETARIS, WALAS, BK; all classes otherwise)
	type assignedClass struct {
		ID   string `json:"id"`
		Nama string `json:"nama"`
	}
	assignedClasses := []assignedClass{}
	acArgs := []any{taID}
	acSQL := `SELECT k.id, k.nama FROM "Kelas" k WHERE k."tahunAjaranId" = $1`
	if col != "" {
		acSQL += scopeClause(2)
		acArgs = append(acArgs, u.ID)
	}
	if acRows, err := h.Pool.Query(ctx, acSQL, acArgs...); err == nil {
		for acRows.Next() {
			var c assignedClass
			if acRows.Scan(&c.ID, &c.Nama) == nil {
				assignedClasses = append(assignedClasses, c)
			}
		}
		acRows.Close()
		sortByClassName(assignedClasses, func(c assignedClass) string { return c.Nama })
	}

	// 1. Attendance summary today (scoped for SEKRETARIS, WALAS, BK)
	var totalSiswa, totalH, totalS, totalI, totalA, totalD int
	baseArgs := []any{taID}
	if col != "" {
		baseArgs = append(baseArgs, u.ID)
	}
	_ = h.Pool.QueryRow(ctx, `
		SELECT COUNT(DISTINCT s.id)
		FROM "SiswaKelas" sk
		JOIN "Siswa" s ON s.id = sk."siswaId"
		JOIN "Kelas" k ON k.id = sk."kelasId"
		WHERE sk."tahunAjaranId" = $1 AND s.status = 'AKTIF'`+scopeClause(2), baseArgs...).Scan(&totalSiswa)

	attArgs := append([]any{todayStr}, baseArgs...)
	if rows, err := h.Pool.Query(ctx, `
		SELECT a.status::text, COUNT(*)
		FROM "Absensi" a
		JOIN "Siswa" s ON s.id = a."siswaId"
		JOIN "SiswaKelas" sk ON sk."siswaId" = s.id
		JOIN "Kelas" k ON k.id = sk."kelasId"
		WHERE a.tanggal = $1::date AND sk."tahunAjaranId" = $2 AND s.status = 'AKTIF'`+scopeClause(3)+`
		GROUP BY a.status
	`, attArgs...); err == nil {
		for rows.Next() {
			var st string
			var cnt int
			if rows.Scan(&st, &cnt) == nil {
				switch st {
				case "H":
					totalH = cnt
				case "S":
					totalS = cnt
				case "I":
					totalI = cnt
				case "A":
					totalA = cnt
				case "D":
					totalD = cnt
				}
			}
		}
		rows.Close()
	}

	// 2. Unfilled classes today (scoped for SEKRETARIS, WALAS, BK)
	type missingClass struct {
		KelasID   string `json:"kelasId"`
		KelasNama string `json:"kelasNama"`
		Total     int    `json:"totalSiswa"`
		Recorded  int    `json:"recorded"`
	}
	missingToday := []missingClass{}
	missArgs := []any{taID, todayStr}
	if col != "" {
		missArgs = append(missArgs, u.ID)
	}
	if cRows, err := h.Pool.Query(ctx, `
		SELECT k.id, k.nama,
		       (SELECT COUNT(*) FROM "SiswaKelas" sk JOIN "Siswa" s ON s.id = sk."siswaId" WHERE sk."kelasId" = k.id AND sk."tahunAjaranId" = $1 AND s.status = 'AKTIF') AS total_s,
		       (SELECT COUNT(*) FROM "Absensi" a JOIN "SiswaKelas" sk ON sk."siswaId" = a."siswaId" WHERE sk."kelasId" = k.id AND sk."tahunAjaranId" = $1 AND a.tanggal = $2::date) AS rec_s
		FROM "Kelas" k
		WHERE k."tahunAjaranId" = $1`+scopeClause(3)+`
		ORDER BY k.nama ASC
	`, missArgs...); err == nil {
		for cRows.Next() {
			var mc missingClass
			if cRows.Scan(&mc.KelasID, &mc.KelasNama, &mc.Total, &mc.Recorded) == nil && mc.Total > 0 {
				isHol, _, _ := db.CheckClassHoliday(todayStr, mc.KelasNama, holidays, settings)
				if !isHol && mc.Recorded == 0 {
					missingToday = append(missingToday, mc)
				}
			}
		}
		cRows.Close()
		sortByClassName(missingToday, func(m missingClass) string { return m.KelasNama })
	}

	// 3. Pending violations, summons, top students (scoped for BK & WALAS)
	var pendingCount, pendingSummons int
	if u.Role == "BK" {
		_ = h.Pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM "LaporanPelanggaran" lp
			JOIN "SiswaKelas" sk ON sk."siswaId" = lp."siswaId" AND sk."tahunAjaranId" = $1
			JOIN "Kelas" k ON k.id = sk."kelasId"
			WHERE lp.status = 'PENDING' AND k."bkId" = $2
		`, taID, u.ID).Scan(&pendingCount)
		_ = h.Pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM "PemanggilanSiswa" pm
			JOIN "SiswaKelas" sk ON sk."siswaId" = pm."siswaId" AND sk."tahunAjaranId" = $1
			JOIN "Kelas" k ON k.id = sk."kelasId"
			WHERE pm.status = 'PENDING' AND k."bkId" = $2
		`, taID, u.ID).Scan(&pendingSummons)
	} else if u.Role == "WALAS" {
		_ = h.Pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM "PemanggilanSiswa" pm
			JOIN "SiswaKelas" sk ON sk."siswaId" = pm."siswaId" AND sk."tahunAjaranId" = $1
			JOIN "Kelas" k ON k.id = sk."kelasId"
			WHERE pm.status = 'PENDING' AND k."walasId" = $2
		`, taID, u.ID).Scan(&pendingSummons)
	} else {
		_ = h.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM "LaporanPelanggaran" WHERE status = 'PENDING'`).Scan(&pendingCount)
		_ = h.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM "PemanggilanSiswa" WHERE status = 'PENDING'`).Scan(&pendingSummons)
	}

	topStudents := []map[string]any{}
	if u.Role == "WAKA" || u.Role == "BK" || u.Role == "WALAS" {
		topQuery := `
			SELECT s.id, s.nis, s.nama, COALESCE(k.nama, '-'),
			       COALESCE((SELECT SUM(dp.poin) FROM "LaporanPelanggaran" lp JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId" WHERE lp."siswaId" = s.id AND lp.status = 'APPROVED'), 0) AS tv,
			       COALESCE((SELECT SUM(tr."poinDikurangi") FROM "TransaksiRemisi" tr WHERE tr."siswaId" = s.id), 0) AS tr,
			       COALESCE((SELECT COUNT(*) FROM "Absensi" a WHERE a."siswaId" = s.id AND a.status = 'A'), 0) AS alfa_cnt
			FROM "Siswa" s
			JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
			JOIN "Kelas" k ON k.id = sk."kelasId"
			WHERE s.status = 'AKTIF'` + scopeClause(2) + `
			ORDER BY (COALESCE((SELECT SUM(dp.poin) FROM "LaporanPelanggaran" lp JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId" WHERE lp."siswaId" = s.id AND lp.status = 'APPROVED'), 0)
			        - COALESCE((SELECT SUM(tr."poinDikurangi") FROM "TransaksiRemisi" tr WHERE tr."siswaId" = s.id), 0)) DESC
			LIMIT 10`
		if tRows, err := h.Pool.Query(ctx, topQuery, baseArgs...); err == nil {
			for tRows.Next() {
				var id, nis, nama, kNama string
				var tv, tr float64
				var alfa int
				if tRows.Scan(&id, &nis, &nama, &kNama, &tv, &tr, &alfa) == nil {
					net := db.Round2(tv - tr)
					if net < 0 {
						net = 0
					}
					if net > 0 || alfa >= 3 {
						topStudents = append(topStudents, map[string]any{
							"id":        id,
							"nis":       nis,
							"nama":      nama,
							"kelas":     kNama,
							"netPoin":   net,
							"alfaCount": alfa,
						})
					}
				}
			}
			tRows.Close()
		}
	}

	// 4. Teacher today's schedule & journal status (GURU, WALAS, WAKA)
	todaySchedules := []map[string]any{}
	if u.Role == "GURU" || u.Role == "WALAS" || u.Role == "WAKA" {
		dayNum := currentWibDayNumber()
		if sRows, err := h.Pool.Query(ctx, `
			SELECT jp.id, k.id, k.nama, mp.id, mp.nama, jp."jamMulai", jp."jamSelesai",
			       COALESCE((SELECT jm.id FROM "JurnalMengajar" jm WHERE jm."jadwalId" = jp.id AND jm.tanggal = $2::date LIMIT 1), '') AS jurnal_id,
			       EXISTS(SELECT 1 FROM "JurnalDraft" jd WHERE jd."jadwalId" = jp.id AND jd."guruId" = jp."guruId") AS has_draft
			FROM "JadwalPelajaran" jp
			JOIN "Kelas" k ON k.id = jp."kelasId"
			JOIN "MataPelajaran" mp ON mp.id = jp."mapelId"
			WHERE jp."guruId" = $1 AND jp.hari = $3
			ORDER BY jp."jamMulai" ASC
		`, u.ID, todayStr, dayNum); err == nil {
			for sRows.Next() {
				var jid, kid, knama, mid, mnama, jurnalID string
				var jm, js int
				var hasDraft bool
				if sRows.Scan(&jid, &kid, &knama, &mid, &mnama, &jm, &js, &jurnalID, &hasDraft) == nil {
					status := "BELUM"
					if jurnalID != "" {
						status = "TERKIRIM"
					} else if hasDraft {
						status = "DRAFT"
					}
					todaySchedules = append(todaySchedules, map[string]any{
						"jadwalId":   jid,
						"kelasId":    kid,
						"kelasNama":  knama,
						"mapelId":    mid,
						"mapelNama":  mnama,
						"jamMulai":   jm,
						"jamSelesai": js,
						"jurnalId":   jurnalID,
						"status":     status,
					})
				}
			}
			sRows.Close()
		}
	}

	// 5. WAKA & BK additions: violation trend (WAKA), uncreated summons, pending referrals, journal summary (WAKA)
	trend := []map[string]any{}
	uncreatedSummons := []map[string]any{}
	pendingReferrals := []map[string]any{}
	var journalSummary map[string]int

	if u.Role == "WAKA" || u.Role == "BK" {
		usSQL := `
			SELECT s.id, s.nama, k.nama,
			       (COALESCE((SELECT SUM(dp.poin) FROM "LaporanPelanggaran" lp JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId" WHERE lp."siswaId" = s.id AND lp.status = 'APPROVED'), 0)
			        - COALESCE((SELECT SUM(tr."poinDikurangi") FROM "TransaksiRemisi" tr WHERE tr."siswaId" = s.id), 0)) AS net
			FROM "Siswa" s
			JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
			JOIN "Kelas" k ON k.id = sk."kelasId"
			WHERE s.status = 'AKTIF'` + scopeClause(2)
		if usRows, err := h.Pool.Query(ctx, usSQL, baseArgs...); err == nil {
			for usRows.Next() {
				var sid, snama, knama string
				var net float64
				if usRows.Scan(&sid, &snama, &knama, &net) == nil && net >= float64(t1) {
					targetTh := t1
					if net >= float64(t3) {
						targetTh = t3
					} else if net >= float64(t2) {
						targetTh = t2
					}
					var exists bool
					_ = h.Pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM "PemanggilanSiswa" WHERE "siswaId" = $1 AND "thresholdPoints" = $2)`, sid, targetTh).Scan(&exists)
					if !exists {
						uncreatedSummons = append(uncreatedSummons, map[string]any{
							"siswaId":         sid,
							"nama":            snama,
							"kelas":           knama,
							"netPoin":         db.Round2(net),
							"thresholdPoints": targetTh,
						})
					}
				}
			}
			usRows.Close()
		}

		refSQL := `
			SELECT rs.id, rs."siswaId", s.nama, COALESCE(k.nama, '-'), pm.nama, rs.kategori, rs.deskripsi, rs.tanggal
			FROM "RujukanSiswa" rs
			JOIN "Siswa" s ON s.id = rs."siswaId"
			JOIN "User" pm ON pm.id = rs."pembuatId"
			LEFT JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
			LEFT JOIN "Kelas" k ON k.id = sk."kelasId"
			WHERE rs.status = 'PENDING'` + scopeClause(2) + `
			ORDER BY rs.tanggal DESC LIMIT 5`
		if refRows, err := h.Pool.Query(ctx, refSQL, baseArgs...); err == nil {
			for refRows.Next() {
				var id, sid, snama, knama, pnama, kat, desk string
				var tgl time.Time
				if refRows.Scan(&id, &sid, &snama, &knama, &pnama, &kat, &desk, &tgl) == nil {
					pendingReferrals = append(pendingReferrals, map[string]any{
						"id":          id,
						"siswaId":     sid,
						"siswaNama":   snama,
						"kelasNama":   knama,
						"pembuatNama": pnama,
						"kategori":    kat,
						"deskripsi":   desk,
						"tanggal":     tgl,
					})
				}
			}
			refRows.Close()
		}
	}

	if u.Role == "WAKA" {
		if trRows, err := h.Pool.Query(ctx, `
			SELECT to_char(tanggal AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS dt, COUNT(*)
			FROM "LaporanPelanggaran"
			WHERE tanggal >= NOW() - INTERVAL '7 days'
			GROUP BY dt ORDER BY dt ASC
		`); err == nil {
			for trRows.Next() {
				var dt string
				var cnt int
				if trRows.Scan(&dt, &cnt) == nil {
					trend = append(trend, map[string]any{"tanggal": dt, "jumlah": cnt})
				}
			}
			trRows.Close()
		}

		var totalSched, filledSched int
		dayNum := currentWibDayNumber()
		_ = h.Pool.QueryRow(ctx, `
			SELECT COUNT(*),
			       COUNT(*) FILTER (WHERE EXISTS (
			           SELECT 1 FROM "JurnalMengajar" jm WHERE jm."jadwalId" = jp.id AND jm.tanggal = $2::date
			       ))
			FROM "JadwalPelajaran" jp
			JOIN "Kelas" k ON k.id = jp."kelasId"
			WHERE k."tahunAjaranId" = $1 AND jp.hari = $3
		`, taID, todayStr, dayNum).Scan(&totalSched, &filledSched)
		journalSummary = map[string]int{
			"totalSessions":  totalSched,
			"filledSessions": filledSched,
		}
	}

	// 6. WALAS & PIKET: today's absent students (S, I, A, D)
	type absentItem struct {
		ID        string `json:"id"`
		SiswaID   string `json:"siswaId"`
		NIS       string `json:"nis"`
		Nama      string `json:"nama"`
		KelasID   string `json:"kelasId"`
		KelasNama string `json:"kelasNama"`
		Status    string `json:"status"`
	}
	todayAbsentStudents := []absentItem{}
	if u.Role == "WALAS" || u.Role == "PIKET" {
		absArgs := []any{todayStr, taID}
		absExtra := ""
		if u.Role == "WALAS" {
			absExtra = ` AND k."walasId" = $3`
			absArgs = append(absArgs, u.ID)
		}
		if abRows, err := h.Pool.Query(ctx, `
			SELECT a.id, s.id, s.nis, s.nama, k.id, k.nama, a.status::text
			FROM "Absensi" a
			JOIN "Siswa" s ON s.id = a."siswaId"
			JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $2
			JOIN "Kelas" k ON k.id = sk."kelasId"
			WHERE a.tanggal = $1::date AND a.status IN ('S', 'I', 'A', 'D') AND s.status = 'AKTIF'`+absExtra+`
			ORDER BY k.nama ASC, s.nama ASC
		`, absArgs...); err == nil {
			for abRows.Next() {
				var it absentItem
				if abRows.Scan(&it.ID, &it.SiswaID, &it.NIS, &it.Nama, &it.KelasID, &it.KelasNama, &it.Status) == nil {
					todayAbsentStudents = append(todayAbsentStudents, it)
				}
			}
			abRows.Close()
			sort.Slice(todayAbsentStudents, func(i, j int) bool {
				ri, rj := db.ClassGradeRank(todayAbsentStudents[i].KelasNama), db.ClassGradeRank(todayAbsentStudents[j].KelasNama)
				if ri != rj {
					return ri < rj
				}
				if todayAbsentStudents[i].KelasNama != todayAbsentStudents[j].KelasNama {
					return todayAbsentStudents[i].KelasNama < todayAbsentStudents[j].KelasNama
				}
				return todayAbsentStudents[i].Nama < todayAbsentStudents[j].Nama
			})
		}
	}

	// 7. GURU: total journal count & recent journals
	var guruStats map[string]int
	recentJournals := []map[string]any{}
	if u.Role == "GURU" {
		var totalJurnal int
		_ = h.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM "JurnalMengajar" WHERE "guruId" = $1`, u.ID).Scan(&totalJurnal)
		guruStats = map[string]int{"totalJurnalCount": totalJurnal}

		if jRows, err := h.Pool.Query(ctx, `
			SELECT jm.id, jm.tanggal::text, k.nama, mp.nama, jm."jamMulai", jm."jamSelesai", jm."namaJurnal", jm.kegiatan
			FROM "JurnalMengajar" jm
			JOIN "Kelas" k ON k.id = jm."kelasId"
			JOIN "MataPelajaran" mp ON mp.id = jm."mapelId"
			WHERE jm."guruId" = $1
			ORDER BY jm.tanggal DESC, jm."jamMulai" ASC
			LIMIT 8
		`, u.ID); err == nil {
			for jRows.Next() {
				var id, tgl, knama, mnama, nj, keg string
				var jm, js int
				if jRows.Scan(&id, &tgl, &knama, &mnama, &jm, &js, &nj, &keg) == nil {
					if len(tgl) >= 10 {
						tgl = tgl[:10]
					}
					recentJournals = append(recentJournals, map[string]any{
						"id":            id,
						"tanggal":       tgl,
						"kelasNama":     knama,
						"mapelNama":     mnama,
						"jamMulai":      jm,
						"jamSelesai":    js,
						"materi":        nj,
						"jenisKegiatan": keg,
					})
				}
			}
			jRows.Close()
		}
	}

	// 8. PEMBINA_OSIS: achievement stats & latest achievements
	var prestasiStats map[string]any
	recentPrestasi := []map[string]any{}
	if u.Role == "PEMBINA_OSIS" {
		var totalPrestasi, natPlus, uniqStudents int
		var totalRemisi float64
		_ = h.Pool.QueryRow(ctx, `
			SELECT COUNT(*),
			       COUNT(*) FILTER (WHERE tingkat IN ('NASIONAL', 'INTERNASIONAL')),
			       COALESCE((SELECT COUNT(DISTINCT "siswaId") FROM "PrestasiSiswaAnggota"), 0),
			       COALESCE((SELECT SUM(p."poinRemisi" * (SELECT COUNT(*) FROM "PrestasiSiswaAnggota" pa WHERE pa."prestasiId" = p.id)) FROM "PrestasiSiswa" p WHERE p."isRemisiOtomatis" = true), 0)
			FROM "PrestasiSiswa"
		`).Scan(&totalPrestasi, &natPlus, &uniqStudents, &totalRemisi)
		prestasiStats = map[string]any{
			"totalPrestasi":       totalPrestasi,
			"nationalPlusCount":   natPlus,
			"uniqueStudentsCount": uniqStudents,
			"totalRemisiPoin":     db.Round2(totalRemisi),
		}

		if pRows, err := h.Pool.Query(ctx, `
			SELECT p.id, p."namaPrestasi", p."waktuPelaksanaan"::text, p.penyelenggara, p.tingkat::text, p."poinRemisi",
			       COALESCE((SELECT STRING_AGG(s.nama || ' (' || COALESCE(k.nama, '-') || ')', ', ')
			                 FROM "PrestasiSiswaAnggota" pa
			                 JOIN "Siswa" s ON s.id = pa."siswaId"
			                 LEFT JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
			                 LEFT JOIN "Kelas" k ON k.id = sk."kelasId"
			                 WHERE pa."prestasiId" = p.id), '-') AS anggota
			FROM "PrestasiSiswa" p
			ORDER BY p."waktuPelaksanaan" DESC LIMIT 8
		`, taID); err == nil {
			for pRows.Next() {
				var id, namaP, waktu, peny, ting, anggota string
				var poinRem float64
				if pRows.Scan(&id, &namaP, &waktu, &peny, &ting, &poinRem, &anggota) == nil {
					if len(waktu) >= 10 {
						waktu = waktu[:10]
					}
					recentPrestasi = append(recentPrestasi, map[string]any{
						"id":               id,
						"namaPrestasi":     namaP,
						"waktuPelaksanaan": waktu,
						"penyelenggara":    peny,
						"tingkat":          ting,
						"poinRemisi":       poinRem,
						"anggota":          anggota,
					})
				}
			}
			pRows.Close()
		}
	}

	// 9. SEKRETARIS: Mon-Fri absent summary for assigned class
	weeklyAbsent := []map[string]any{}
	if u.Role == "SEKRETARIS" && len(assignedClasses) > 0 {
		nowWib := time.Now().In(db.WibLoc)
		wd := int(nowWib.Weekday())
		monOffset := 1 - wd
		if wd == 0 {
			monOffset = -6
		}
		monday := time.Date(nowWib.Year(), nowWib.Month(), nowWib.Day(), 0, 0, 0, 0, db.WibLoc).AddDate(0, 0, monOffset)
		dayNames := []string{"Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"}

		byDate := make(map[string][]map[string]any)
		monStr := monday.Format("2006-01-02")
		friStr := monday.AddDate(0, 0, 4).Format("2006-01-02")
		if wRows, err := h.Pool.Query(ctx, `
			SELECT a.id, to_char(a.tanggal, 'YYYY-MM-DD'), s.nis, s.nama, a.status::text
			FROM "Absensi" a
			JOIN "Siswa" s ON s.id = a."siswaId"
			JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
			WHERE sk."kelasId" = $2 AND a.tanggal >= $3::date AND a.tanggal <= $4::date AND a.status IN ('S', 'I', 'A', 'D')
			ORDER BY a.tanggal ASC, s.nama ASC
		`, taID, assignedClasses[0].ID, monStr, friStr); err == nil {
			for wRows.Next() {
				var id, dt, nis, snama, st string
				if wRows.Scan(&id, &dt, &nis, &snama, &st) == nil {
					byDate[dt] = append(byDate[dt], map[string]any{
						"id": id, "nis": nis, "nama": snama, "status": st,
					})
				}
			}
			wRows.Close()
		}

		for i := 0; i < 5; i++ {
			d := monday.AddDate(0, 0, i)
			ds := d.Format("2006-01-02")
			absList := byDate[ds]
			if absList == nil {
				absList = []map[string]any{}
			}
			weeklyAbsent = append(weeklyAbsent, map[string]any{
				"tanggal":        ds,
				"hari":           dayNames[int(d.Weekday())],
				"absentStudents": absList,
			})
		}
	}

	// 10. OSIS: today & my week violation counts + latest non-censored violations
	var osisStats map[string]int
	recentViolations := []map[string]any{}
	if u.Role == "OSIS" {
		var todayCnt, myWeekCnt int
		_ = h.Pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM "LaporanPelanggaran"
			WHERE (tanggal AT TIME ZONE 'Asia/Jakarta')::date = $1::date AND "isCensored" = false
		`, todayStr).Scan(&todayCnt)
		_ = h.Pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM "LaporanPelanggaran"
			WHERE "pelaporId" = $1 AND tanggal >= NOW() - INTERVAL '7 days'
		`, u.ID).Scan(&myWeekCnt)
		osisStats = map[string]int{
			"todayReportsCount":  todayCnt,
			"myWeekReportsCount": myWeekCnt,
		}

		if vRows, err := h.Pool.Query(ctx, `
			SELECT lp.id, lp.tanggal, s.nama, s.nis, COALESCE(k.nama, '-'), dp.nama, dp.poin, lp.status::text, pel.nama
			FROM "LaporanPelanggaran" lp
			JOIN "Siswa" s ON s.id = lp."siswaId"
			JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId"
			JOIN "User" pel ON pel.id = lp."pelaporId"
			LEFT JOIN "SiswaKelas" sk ON sk."siswaId" = s.id AND sk."tahunAjaranId" = $1
			LEFT JOIN "Kelas" k ON k.id = sk."kelasId"
			WHERE lp."isCensored" = false
			ORDER BY lp.tanggal DESC LIMIT 8
		`, taID); err == nil {
			for vRows.Next() {
				var id, snama, snis, knama, dnama, st, pnama string
				var tgl time.Time
				var poin float64
				if vRows.Scan(&id, &tgl, &snama, &snis, &knama, &dnama, &poin, &st, &pnama) == nil {
					recentViolations = append(recentViolations, map[string]any{
						"id":          id,
						"tanggal":     tgl,
						"siswaNama":   snama,
						"siswaNis":    snis,
						"kelasNama":   knama,
						"detailNama":  dnama,
						"poin":        poin,
						"status":      st,
						"pelaporNama": pnama,
					})
				}
			}
			vRows.Close()
		}
	}

	isHoliday, holidayName, _ := db.CheckClassHoliday(todayStr, "", holidays, settings)

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"data": map[string]any{
			"today":               todayStr,
			"isHoliday":           isHoliday,
			"holidayName":         holidayName,
			"thresholds":          map[string]int{"t1": t1, "t2": t2, "t3": t3},
			"assignedClasses":     assignedClasses,
			"attendance": map[string]int{
				"totalSiswa": totalSiswa,
				"hadir":      totalH,
				"sakit":      totalS,
				"izin":       totalI,
				"alfa":       totalA,
				"dispensasi": totalD,
				"recorded":   totalH + totalS + totalI + totalA + totalD,
			},
			"missingToday":        missingToday,
			"pendingViolations":   pendingCount,
			"pendingSummons":      pendingSummons,
			"uncreatedSummons":    uncreatedSummons,
			"pendingReferrals":    pendingReferrals,
			"journalSummary":      journalSummary,
			"topStudents":         topStudents,
			"todaySchedules":      todaySchedules,
			"violationTrend":      trend,
			"todayAbsentStudents": todayAbsentStudents,
			"guruStats":           guruStats,
			"recentJournals":      recentJournals,
			"prestasiStats":       prestasiStats,
			"recentPrestasi":      recentPrestasi,
			"weeklyAbsent":        weeklyAbsent,
			"osisStats":           osisStats,
			"recentViolations":    recentViolations,
		},
	})
}
