package handlers

import (
	"context"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"kawal/internal/auth"
	"kawal/internal/db"
	"kawal/internal/services"

	"github.com/google/uuid"
)

func (h *Handler) ListClasses(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	taID := r.URL.Query().Get("tahunAjaranId")
	if taID == "" {
		_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)
	}

	query := `
		SELECT k.id, k.nama, k."tahunAjaranId", k."walasId", COALESCE(w.nama, ''),
		       k."bkId", COALESCE(b.nama, ''), k."sekretarisId", COALESCE(s.nama, ''),
		       (SELECT COUNT(*) FROM "SiswaKelas" sk JOIN "Siswa" sw ON sw.id = sk."siswaId" WHERE sk."kelasId" = k.id AND sk."tahunAjaranId" = k."tahunAjaranId" AND sw.status = 'AKTIF')
		FROM "Kelas" k
		LEFT JOIN "User" w ON w.id = k."walasId"
		LEFT JOIN "User" b ON b.id = k."bkId"
		LEFT JOIN "User" s ON s.id = k."sekretarisId"
		WHERE k."tahunAjaranId" = $1
	`
	args := []any{taID}
	if u.Role == "SEKRETARIS" {
		query += ` AND k."sekretarisId" = $2`
		args = append(args, u.ID)
	} else if r.URL.Query().Get("scope") == "own" {
		if u.Role == "WALAS" {
			query += ` AND k."walasId" = $2`
			args = append(args, u.ID)
		} else if u.Role == "BK" {
			query += ` AND k."bkId" = $2`
			args = append(args, u.ID)
		}
	}
	rows, err := h.Pool.Query(r.Context(), query, args...)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat daftar kelas.")
		return
	}
	defer rows.Close()

	type kelasRow struct {
		ID             string  `json:"id"`
		Nama           string  `json:"nama"`
		TahunAjaranID  string  `json:"tahunAjaranId"`
		WalasID        *string `json:"walasId"`
		WalasNama      string  `json:"walasNama"`
		BkID           *string `json:"bkId"`
		BkNama         string  `json:"bkNama"`
		SekretarisID   *string `json:"sekretarisId"`
		SekretarisNama string  `json:"sekretarisNama"`
		JumlahSiswa    int     `json:"jumlahSiswa"`
	}
	var list []kelasRow
	for rows.Next() {
		var kr kelasRow
		if rows.Scan(&kr.ID, &kr.Nama, &kr.TahunAjaranID, &kr.WalasID, &kr.WalasNama, &kr.BkID, &kr.BkNama, &kr.SekretarisID, &kr.SekretarisNama, &kr.JumlahSiswa) == nil {
			list = append(list, kr)
		}
	}
	sort.Slice(list, func(i, j int) bool {
		ri, rj := db.ClassGradeRank(list[i].Nama), db.ClassGradeRank(list[j].Nama)
		if ri != rj {
			return ri < rj
		}
		return list[i].Nama < list[j].Nama
	})

	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "data": list})
}

func (h *Handler) GetAttendance(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	classID := r.URL.Query().Get("kelasId")
	dateStr := r.URL.Query().Get("tanggal")
	if dateStr == "" {
		dateStr = db.TodayWIB()
	}

	if u.Role == "SEKRETARIS" {
		var ownClassID string
		err := h.Pool.QueryRow(r.Context(), `
			SELECT k.id FROM "Kelas" k
			JOIN "TahunAjaran" ta ON ta.id = k."tahunAjaranId"
			WHERE k."sekretarisId" = $1 AND ta."isActive" = true LIMIT 1
		`, u.ID).Scan(&ownClassID)
		if err != nil {
			db.WriteError(w, http.StatusForbidden, "Akun sekretaris belum terhubung ke kelas aktif.")
			return
		}
		classID = ownClassID
	}

	if classID == "" {
		db.WriteError(w, http.StatusBadRequest, "Parameter kelasId wajib dipilih.")
		return
	}

	var className, taID string
	err := h.Pool.QueryRow(r.Context(), `SELECT nama, "tahunAjaranId" FROM "Kelas" WHERE id = $1`, classID).Scan(&className, &taID)
	if err != nil {
		db.WriteError(w, http.StatusNotFound, "Kelas tidak ditemukan.")
		return
	}

	settings, _ := db.LoadSettings(r.Context(), h.Pool)
	holidays, _ := db.LoadHolidays(r.Context(), h.Pool)
	isHol, holName, _ := db.CheckClassHoliday(dateStr, className, holidays, settings)

	rows, err := h.Pool.Query(r.Context(), `
		SELECT s.id, s.nis, s.nama, COALESCE(a.status::text, '') AS status
		FROM "SiswaKelas" sk
		JOIN "Siswa" s ON s.id = sk."siswaId"
		LEFT JOIN "Absensi" a ON a."siswaId" = s.id AND a.tanggal = $2::date
		WHERE sk."kelasId" = $1 AND sk."tahunAjaranId" = $3 AND s.status = 'AKTIF'
		ORDER BY s.nama ASC
	`, classID, dateStr, taID)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat daftar siswa.")
		return
	}
	defer rows.Close()

	var students []map[string]any
	isRecorded := false
	for rows.Next() {
		var id, nis, nama, st string
		if rows.Scan(&id, &nis, &nama, &st) == nil {
			if st != "" {
				isRecorded = true
			}
			students = append(students, map[string]any{
				"studentId": id,
				"nis":       nis,
				"nama":      nama,
				"status":    st,
			})
		}
	}

	todayStr := db.TodayWIB()
	isLockedForSekretaris := u.Role == "SEKRETARIS" && dateStr != todayStr

	// Check previous school day unfilled alert
	var unfilledPrevDate string
	tDate, parseErr := time.Parse("2006-01-02", dateStr)
	if parseErr == nil {
		for offset := 1; offset <= 4; offset++ {
			cand := tDate.AddDate(0, 0, -offset).Format("2006-01-02")
			hol, _, _ := db.CheckClassHoliday(cand, className, holidays, settings)
			if !hol {
				var cnt int
				_ = h.Pool.QueryRow(r.Context(), `
					SELECT COUNT(*) FROM "Absensi" a
					JOIN "SiswaKelas" sk ON sk."siswaId" = a."siswaId"
					WHERE sk."kelasId" = $1 AND sk."tahunAjaranId" = $2 AND a.tanggal = $3::date
				`, classID, taID, cand).Scan(&cnt)
				if cnt == 0 && len(students) > 0 {
					unfilledPrevDate = cand
				}
				break
			}
		}
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success":               true,
		"kelasId":               classID,
		"kelasNama":             className,
		"tanggal":               dateStr,
		"isRecorded":            isRecorded,
		"isLockedForSekretaris": isLockedForSekretaris,
		"isHoliday":             isHol,
		"holidayName":           holName,
		"unfilledPrevDate":      unfilledPrevDate,
		"holidays":              holidays,
		"students":              students,
	})
}

func (h *Handler) SaveAttendance(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		ClassID string `json:"classId"`
		Tanggal string `json:"tanggal"`
		Items   []struct {
			StudentID string `json:"studentId"`
			Status    string `json:"status"`
		} `json:"items"`
	}
	if err := decodeJSON(r, &req); err != nil || req.ClassID == "" || req.Tanggal == "" || len(req.Items) == 0 {
		db.WriteError(w, http.StatusBadRequest, "Data input absensi tidak lengkap.")
		return
	}

	var className, taID string
	var sekretarisID, walasID *string
	err := h.Pool.QueryRow(r.Context(), `
		SELECT nama, "tahunAjaranId", "sekretarisId", "walasId"
		FROM "Kelas" WHERE id = $1
	`, req.ClassID).Scan(&className, &taID, &sekretarisID, &walasID)
	if err != nil {
		db.WriteError(w, http.StatusNotFound, "Kelas tidak ditemukan.")
		return
	}

	if u.Role == "SEKRETARIS" {
		if sekretarisID == nil || *sekretarisID != u.ID {
			db.WriteError(w, http.StatusForbidden, "Akses ditolak. Anda tidak ditugaskan sebagai Sekretaris untuk kelas ini.")
			return
		}
		if req.Tanggal != db.TodayWIB() {
			db.WriteError(w, http.StatusForbidden, "Sekretaris Kelas hanya dapat mencatat atau mengubah absensi untuk HARI INI.")
			return
		}
	}

	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memulai transaksi database.")
		return
	}
	defer tx.Rollback(r.Context())

	validStatuses := map[string]bool{"H": true, "S": true, "I": true, "A": true, "D": true}
	for _, it := range req.Items {
		if !validStatuses[it.Status] {
			db.WriteError(w, http.StatusBadRequest, "Status absensi tidak valid: "+it.Status)
			return
		}
		_, err := tx.Exec(r.Context(), `
			INSERT INTO "Absensi" (id, "siswaId", tanggal, status, "pencatatId", "createdAt")
			VALUES ($1, $2, $3::date, $4::"AttendanceStatus", $5, NOW())
			ON CONFLICT ("siswaId", tanggal)
			DO UPDATE SET status = EXCLUDED.status, "pencatatId" = EXCLUDED."pencatatId"
		`, uuid.NewString(), it.StudentID, req.Tanggal, it.Status, u.ID)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan absensi siswa.")
			return
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal commit absensi.")
		return
	}

	// Async WhatsApp Notification to Walas & Class WA Group
	go func() {
		bgCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()

		settings, _ := db.LoadSettings(bgCtx, h.Pool)
		schoolName := settings["school_name"]
		if schoolName == "" {
			schoolName = "SMAN 6 Tangerang"
		}

		studentNames := make(map[string]string)
		sRows, err := h.Pool.Query(bgCtx, `
			SELECT s.id, s.nama FROM "SiswaKelas" sk JOIN "Siswa" s ON s.id = sk."siswaId"
			WHERE sk."kelasId" = $1 AND sk."tahunAjaranId" = $2
		`, req.ClassID, taID)
		if err == nil {
			for sRows.Next() {
				var sid, snama string
				if sRows.Scan(&sid, &snama) == nil {
					studentNames[sid] = snama
				}
			}
			sRows.Close()
		}

		statusMap := map[string]string{"S": "Sakit", "I": "Izin", "A": "Alpha", "D": "Dispensasi"}
		var notHadir []string
		for _, it := range req.Items {
			if it.Status != "H" {
				notHadir = append(notHadir, fmt.Sprintf("%d. *%s* (%s)", len(notHadir)+1, studentNames[it.StudentID], statusMap[it.Status]))
			}
		}

		tDate, _ := time.Parse("2006-01-02", req.Tanggal)
		dateIndo := db.FormatDateIndo(tDate)
		var msg strings.Builder
		fmt.Fprintf(&msg, "Yth. Wali Kelas *%s*\n\nBerikut ini daftar hadir murid kelas *%s* pada hari *%s* (Dicatat oleh: %s - %s):\n",
			className, className, dateIndo, u.Nama, u.Role)
		if len(notHadir) > 0 {
			fmt.Fprintf(&msg, "\n⚠️ *Tidak Hadir: %d Siswa*\n%s\n\nMohon perhatian dan tindak lanjutnya terhadap kehadiran siswa tersebut. Terima kasih.\n_%s powered by Kawal_",
				len(notHadir), strings.Join(notHadir, "\n"), schoolName)
		} else {
			fmt.Fprintf(&msg, "\n✅ *Hadir Semua*\n\nTerima kasih atas kerja samanya.\n_%s powered by Kawal_", schoolName)
		}

		if walasID != nil && *walasID != "" {
			var waNum *string
			_ = h.Pool.QueryRow(bgCtx, `SELECT "whatsappNumber" FROM "User" WHERE id = $1`, *walasID).Scan(&waNum)
			if waNum != nil && *waNum != "" {
				services.SendWhatsAppNotification(h.Cfg, *waNum, msg.String())
			}
		}

		for _, gid := range services.GetClassWAGroups(className) {
			services.SendWhatsAppNotification(h.Cfg, gid, msg.String())
		}
	}()

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"message": fmt.Sprintf("Absensi kelas %s berhasil disimpan dan notifikasi WhatsApp sedang dikirim.", className),
	})
}

func (h *Handler) MonthlyAttendanceMatrix(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	classID := r.URL.Query().Get("kelasId")
	monthStr := r.URL.Query().Get("month") // 1-12
	yearStr := r.URL.Query().Get("year")
	month, _ := strconv.Atoi(monthStr)
	year, _ := strconv.Atoi(yearStr)
	if month < 1 || month > 12 {
		month = int(time.Now().In(db.WibLoc).Month())
	}
	if year < 2000 {
		year = time.Now().In(db.WibLoc).Year()
	}

	var className, taID string
	var sekID *string
	err := h.Pool.QueryRow(r.Context(), `SELECT nama, "tahunAjaranId", "sekretarisId" FROM "Kelas" WHERE id = $1`, classID).Scan(&className, &taID, &sekID)
	if err != nil {
		db.WriteError(w, http.StatusNotFound, "Kelas tidak ditemukan.")
		return
	}
	if u.Role == "SEKRETARIS" && (sekID == nil || *sekID != u.ID) {
		db.WriteError(w, http.StatusForbidden, "Akses ditolak untuk kelas ini.")
		return
	}

	sRows, err := h.Pool.Query(r.Context(), `
		SELECT s.id, s.nis, s.nama,
		       COALESCE((SELECT SUM(dp.poin) FROM "LaporanPelanggaran" lp JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId" WHERE lp."siswaId" = s.id AND lp.status = 'APPROVED'), 0)
		       - COALESCE((SELECT SUM(tr."poinDikurangi") FROM "TransaksiRemisi" tr WHERE tr."siswaId" = s.id), 0) AS net
		FROM "SiswaKelas" sk
		JOIN "Siswa" s ON s.id = sk."siswaId"
		WHERE sk."kelasId" = $1 AND sk."tahunAjaranId" = $2 AND s.status = 'AKTIF'
		ORDER BY s.nama ASC
	`, classID, taID)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat siswa.")
		return
	}
	defer sRows.Close()

	var students []map[string]any
	var studentIDs []string
	for sRows.Next() {
		var id, nis, nama string
		var net float64
		if sRows.Scan(&id, &nis, &nama, &net) == nil {
			if net < 0 {
				net = 0
			}
			studentIDs = append(studentIDs, id)
			students = append(students, map[string]any{
				"id":      id,
				"nis":     nis,
				"nama":    nama,
				"netPoin": db.Round2(net),
			})
		}
	}

	startDate := time.Date(year, time.Month(month), 1, 0, 0, 0, 0, time.UTC)
	endDate := startDate.AddDate(0, 1, -1)
	daysInMonth := endDate.Day()

	matrix := make(map[string]map[int]string)
	if len(studentIDs) > 0 {
		aRows, err := h.Pool.Query(r.Context(), `
			SELECT "siswaId", EXTRACT(DAY FROM tanggal)::int, status::text
			FROM "Absensi"
			WHERE "siswaId" = ANY($1) AND tanggal >= $2::date AND tanggal <= $3::date
		`, studentIDs, startDate.Format("2006-01-02"), endDate.Format("2006-01-02"))
		if err == nil {
			for aRows.Next() {
				var sid string
				var day int
				var st string
				if aRows.Scan(&sid, &day, &st) == nil {
					if matrix[sid] == nil {
						matrix[sid] = make(map[int]string)
					}
					matrix[sid][day] = st
				}
			}
			aRows.Close()
		}
	}

	settings, _ := db.LoadSettings(r.Context(), h.Pool)
	holidaysList, _ := db.LoadHolidays(r.Context(), h.Pool)
	holidays := make(map[int]string)
	for d := 1; d <= daysInMonth; d++ {
		dateStr := fmt.Sprintf("%04d-%02d-%02d", year, month, d)
		if isHol, holName, _ := db.CheckClassHoliday(dateStr, className, holidaysList, settings); isHol {
			holidays[d] = holName
		}
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"data": map[string]any{
			"className":   className,
			"month":       month,
			"year":        year,
			"daysInMonth": daysInMonth,
			"students":    students,
			"matrix":      matrix,
			"holidays":    holidays,
		},
	})
}

func (h *Handler) SemesterAttendanceMatrix(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	classID := r.URL.Query().Get("kelasId")
	sem, _ := strconv.Atoi(r.URL.Query().Get("semester")) // 0=all, 1=ganjil, 2=genap
	year, _ := strconv.Atoi(r.URL.Query().Get("year"))
	if year < 2000 {
		year = time.Now().In(db.WibLoc).Year()
	}

	var className, taID string
	var sekID *string
	err := h.Pool.QueryRow(r.Context(), `SELECT nama, "tahunAjaranId", "sekretarisId" FROM "Kelas" WHERE id = $1`, classID).Scan(&className, &taID, &sekID)
	if err != nil {
		db.WriteError(w, http.StatusNotFound, "Kelas tidak ditemukan.")
		return
	}
	if u.Role == "SEKRETARIS" && (sekID == nil || *sekID != u.ID) {
		db.WriteError(w, http.StatusForbidden, "Akses ditolak untuk kelas ini.")
		return
	}

	sRows, err := h.Pool.Query(r.Context(), `
		SELECT s.id, s.nis, s.nama
		FROM "SiswaKelas" sk
		JOIN "Siswa" s ON s.id = sk."siswaId"
		WHERE sk."kelasId" = $1 AND sk."tahunAjaranId" = $2 AND s.status = 'AKTIF'
		ORDER BY s.nama ASC
	`, classID, taID)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat siswa.")
		return
	}
	defer sRows.Close()

	var students []map[string]any
	var studentIDs []string
	for sRows.Next() {
		var id, nis, nama string
		if sRows.Scan(&id, &nis, &nama) == nil {
			studentIDs = append(studentIDs, id)
			students = append(students, map[string]any{"id": id, "nis": nis, "nama": nama})
		}
	}

	var startStr, endStr string
	type monthItem struct {
		Key   string `json:"key"`
		Label string `json:"label"`
	}
	var months []monthItem
	ganjil := []monthItem{
		{fmt.Sprintf("%d-7", year), "Juli"},
		{fmt.Sprintf("%d-8", year), "Agustus"},
		{fmt.Sprintf("%d-9", year), "September"},
		{fmt.Sprintf("%d-10", year), "Oktober"},
		{fmt.Sprintf("%d-11", year), "November"},
		{fmt.Sprintf("%d-12", year), "Desember"},
	}
	genap := []monthItem{
		{fmt.Sprintf("%d-1", year+1), "Januari"},
		{fmt.Sprintf("%d-2", year+1), "Februari"},
		{fmt.Sprintf("%d-3", year+1), "Maret"},
		{fmt.Sprintf("%d-4", year+1), "April"},
		{fmt.Sprintf("%d-5", year+1), "Mei"},
		{fmt.Sprintf("%d-6", year+1), "Juni"},
	}
	switch sem {
	case 1:
		startStr = fmt.Sprintf("%d-07-01", year)
		endStr = fmt.Sprintf("%d-12-31", year)
		months = ganjil
	case 2:
		startStr = fmt.Sprintf("%d-01-01", year+1)
		endStr = fmt.Sprintf("%d-06-30", year+1)
		months = genap
	default:
		startStr = fmt.Sprintf("%d-07-01", year)
		endStr = fmt.Sprintf("%d-06-30", year+1)
		months = append(ganjil, genap...)
	}

	type counts struct {
		H int `json:"H"`
		S int `json:"S"`
		I int `json:"I"`
		A int `json:"A"`
		D int `json:"D"`
	}
	matrix := make(map[string]map[string]*counts)
	if len(studentIDs) > 0 {
		aRows, err := h.Pool.Query(r.Context(), `
			SELECT "siswaId", EXTRACT(YEAR FROM tanggal)::int, EXTRACT(MONTH FROM tanggal)::int, status::text
			FROM "Absensi"
			WHERE "siswaId" = ANY($1) AND tanggal >= $2::date AND tanggal <= $3::date
		`, studentIDs, startStr, endStr)
		if err == nil {
			for aRows.Next() {
				var sid, st string
				var yr, mo int
				if aRows.Scan(&sid, &yr, &mo, &st) == nil {
					mk := fmt.Sprintf("%d-%d", yr, mo)
					if matrix[sid] == nil {
						matrix[sid] = make(map[string]*counts)
					}
					if matrix[sid][mk] == nil {
						matrix[sid][mk] = &counts{}
					}
					switch st {
					case "H":
						matrix[sid][mk].H++
					case "S":
						matrix[sid][mk].S++
					case "I":
						matrix[sid][mk].I++
					case "A":
						matrix[sid][mk].A++
					case "D":
						matrix[sid][mk].D++
					}
				}
			}
			aRows.Close()
		}
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"data": map[string]any{
			"className": className,
			"semester":  sem,
			"year":      year,
			"months":    months,
			"students":  students,
			"matrix":    matrix,
		},
	})
}

func (h *Handler) SendDailyAttendanceToWAGroup(w http.ResponseWriter, r *http.Request) {
	todayStr := db.TodayWIB()
	settings, _ := db.LoadSettings(r.Context(), h.Pool)
	holidays, _ := db.LoadHolidays(r.Context(), h.Pool)
	schoolName := settings["school_name"]
	if schoolName == "" {
		schoolName = "SMAN 6 Tangerang"
	}

	var taID string
	_ = h.Pool.QueryRow(r.Context(), `SELECT id FROM "TahunAjaran" WHERE "isActive" = true LIMIT 1`).Scan(&taID)

	cRows, err := h.Pool.Query(r.Context(), `SELECT id, nama FROM "Kelas" WHERE "tahunAjaranId" = $1`, taID)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat data kelas.")
		return
	}
	type kItem struct {
		ID   string
		Nama string
	}
	var classes []kItem
	for cRows.Next() {
		var k kItem
		if cRows.Scan(&k.ID, &k.Nama) == nil {
			classes = append(classes, k)
		}
	}
	cRows.Close()

	sort.Slice(classes, func(i, j int) bool {
		ri, rj := db.ClassGradeRank(classes[i].Nama), db.ClassGradeRank(classes[j].Nama)
		if ri != rj {
			return ri < rj
		}
		return classes[i].Nama < classes[j].Nama
	})

	statusLabel := map[string]string{"S": "Sakit", "I": "Izin", "A": "Alpha", "D": "Dispensasi"}
	var totalSiswa, totalS, totalI, totalA, totalD int
	var classDetails []string

	for _, k := range classes {
		isHol, holName, _ := db.CheckClassHoliday(todayStr, k.Nama, holidays, settings)
		if isHol {
			classDetails = append(classDetails, fmt.Sprintf("*Kelas %s*: 🏖️ Libur (%s)", k.Nama, holName))
			continue
		}

		sRows, err := h.Pool.Query(r.Context(), `
			SELECT s.nama, COALESCE(a.status::text, '')
			FROM "SiswaKelas" sk
			JOIN "Siswa" s ON s.id = sk."siswaId"
			LEFT JOIN "Absensi" a ON a."siswaId" = s.id AND a.tanggal = $2::date
			WHERE sk."kelasId" = $1 AND sk."tahunAjaranId" = $3 AND s.status = 'AKTIF'
			ORDER BY s.nama ASC
		`, k.ID, todayStr, taID)
		if err != nil {
			continue
		}
		var notPresent []string
		for sRows.Next() {
			var snama, st string
			if sRows.Scan(&snama, &st) == nil {
				totalSiswa++
				switch st {
				case "S":
					totalS++
					notPresent = append(notPresent, fmt.Sprintf("  • %s - (%s)", snama, statusLabel[st]))
				case "I":
					totalI++
					notPresent = append(notPresent, fmt.Sprintf("  • %s - (%s)", snama, statusLabel[st]))
				case "A":
					totalA++
					notPresent = append(notPresent, fmt.Sprintf("  • %s - (%s)", snama, statusLabel[st]))
				case "D":
					totalD++
					notPresent = append(notPresent, fmt.Sprintf("  • %s - (%s)", snama, statusLabel[st]))
				}
			}
		}
		sRows.Close()

		if len(notPresent) == 0 {
			classDetails = append(classDetails, fmt.Sprintf("*Kelas %s*: ✅ Nihil (Hadir Semua)", k.Nama))
		} else {
			classDetails = append(classDetails, fmt.Sprintf("*Kelas %s* (%d Siswa Tidak Hadir):\n%s", k.Nama, len(notPresent), strings.Join(notPresent, "\n")))
		}
	}

	totalAbsent := totalS + totalI + totalA + totalD
	totalHadir := totalSiswa - totalAbsent
	pct := "100"
	if totalSiswa > 0 {
		pct = fmt.Sprintf("%.1f", (float64(totalHadir)/float64(totalSiswa))*100)
	}

	tNow := time.Now().In(db.WibLoc)
	msg := fmt.Sprintf(
		"📊 *REKAPITULASI ABSENSI HARIAN SEKOLAH*\n🏫 *%s*\n📅 *%s*\n\n📈 *RINGKASAN KEHADIRAN SEKOLAH:*\n• Total Siswa : %d Siswa\n• Hadir (H) : %d Siswa\n• Sakit (S) : %d Siswa\n• Izin (I) : %d Siswa\n• Alpha (A) : %d Siswa\n• Dispensasi (D) : %d Siswa\n• *Persentase Kehadiran*: *%s%%*\n\n📋 *RINCIAN KETIDAKHADIRAN PER KELAS (Urut X, XI, XII):*\n-----------------------------------------\n\n%s\n\n_Pesan ini dikirim otomatis oleh Sistem KAWAL._",
		schoolName, db.FormatDateIndo(tNow), totalSiswa, totalHadir, totalS, totalI, totalA, totalD, pct, strings.Join(classDetails, "\n\n"),
	)

	targetGroup := "120363411290554371@g.us"
	ok := services.SendWhatsAppNotification(h.Cfg, targetGroup, msg)
	if !ok {
		db.WriteError(w, http.StatusBadGateway, "Gagal mengirimkan pesan ke Grup WhatsApp Sekolah. Pastikan WA Gateway aktif.")
		return
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"message": "Berhasil mengirimkan rekap absensi hari ini ke Grup WA Sekolah.",
	})
}
