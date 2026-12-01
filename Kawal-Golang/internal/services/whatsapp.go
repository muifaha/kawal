package services

import (
	"context"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"kawal/internal/config"
	"kawal/internal/db"

	"github.com/jackc/pgx/v5/pgxpool"
)

var ClassWAGroups = map[string][]string{
	"X 1":    {"120363410396549736@g.us"},
	"X 2":    {"120363412382079527@g.us"},
	"X 3":    {"120363428184097518@g.us"},
	"X 4":    {"120363427949988400@g.us"},
	"X 6":    {"120363427214722194@g.us"},
	"X 7":    {"120363410456754463@g.us"},
	"X 8":    {"120363428286699158@g.us", "120363430828665404@g.us"},
	"X 9":    {"120363411370755315@g.us"},
	"X 10":   {"120363427180869072@g.us"},
	"XI A1":  {"120363430675897444@g.us"},
	"XI A2":  {"120363426970849259@g.us"},
	"XI B1":  {"120363413119293207@g.us"},
	"XI B2":  {"120363427474622572@g.us"},
	"XI C1":  {"120363412461830160@g.us"},
	"XI C2":  {"120363426723470597@g.us"},
	"XI C3":  {"120363411035306005@g.us"},
	"XI D1":  {"120363411631410356@g.us"},
	"XI D2":  {"120363410413482919@g.us"},
	"XI D3":  {"120363428967595524@g.us"},
	"XII A1": {"120363429563703182@g.us"},
	"XII A2": {"120363428722308958@g.us"},
	"XII A3": {"120363429620374551@g.us"},
	"XII B1": {"120363427708230971@g.us"},
	"XII B2": {"120363428636801999@g.us"},
	"XII C1": {"120363428818684433@g.us"},
	"XII C2": {"120363413668961215@g.us"},
	"XII C3": {"120363429032574338@g.us"},
	"XII D1": {"120363409465429278@g.us"},
	"XII D2": {"120363426315631848@g.us"},
	"XII D3": {"120363409462208883@g.us"},
}

var classMatchRe = regexp.MustCompile(`\b(XII|XI|X|12|11|10)[.\s_-]*([A-D]?)[.\s_-]*(\d+)\b`)
var nonPhoneRe = regexp.MustCompile(`[^0-9+]`)

func NormalizeClassName(className string) string {
	s := strings.ToUpper(strings.TrimSpace(className))
	if s == "" {
		return ""
	}
	s = strings.ReplaceAll(s, "TWELVE", "XII")
	s = regexp.MustCompile(`\bXL\b`).ReplaceAllString(s, "XI")
	m := classMatchRe.FindStringSubmatch(s)
	if len(m) == 4 {
		jenjang := m[1]
		switch jenjang {
		case "12":
			jenjang = "XII"
		case "11":
			jenjang = "XI"
		case "10":
			jenjang = "X"
		}
		abjad := m[2]
		nomor := m[3]
		if abjad != "" {
			return fmt.Sprintf("%s %s%s", jenjang, abjad, nomor)
		}
		return fmt.Sprintf("%s %s", jenjang, nomor)
	}
	return s
}

func GetClassWAGroups(className string) []string {
	if groups, ok := ClassWAGroups[className]; ok {
		return groups
	}
	norm := NormalizeClassName(className)
	if groups, ok := ClassWAGroups[norm]; ok {
		return groups
	}
	for k, groups := range ClassWAGroups {
		if NormalizeClassName(k) == norm {
			return groups
		}
	}
	return nil
}

func SendWhatsAppNotification(cfg config.Config, to, message string) bool {
	trimmed := strings.TrimSpace(to)
	if trimmed == "" {
		return false
	}
	target := trimmed
	if !strings.HasSuffix(trimmed, "@g.us") {
		target = nonPhoneRe.ReplaceAllString(trimmed, "")
	}

	log.Printf("[WA OUTBOX] To=%s Len=%d\n", target, len(message))
	if cfg.WAAPIKey == "" || cfg.WAAPIKey == "mock-api-key" {
		log.Printf("[WA MOCK] Simulasi terkirim ke %s\n", target)
		return true
	}

	form := url.Values{}
	form.Set("target", target)
	form.Set("message", message)

	client := &http.Client{Timeout: 10 * time.Second}
	req, err := http.NewRequest(http.MethodPost, cfg.WASenderURL, strings.NewReader(form.Encode()))
	if err != nil {
		log.Printf("[WA ERROR] build request: %v", err)
		return false
	}
	req.Header.Set("Authorization", cfg.WAAPIKey)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := client.Do(req)
	if err != nil {
		log.Printf("[WA ERROR] send failed: %v", err)
		return false
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		log.Printf("[WA ERROR] status=%d body=%s", resp.StatusCode, string(body))
		return false
	}
	log.Printf("[WA SUCCESS] target=%s resp=%s", target, string(body))
	return true
}

func NotifyWalasForViolations(ctx context.Context, pool *pgxpool.Pool, cfg config.Config, reportIDs []string) {
	if len(reportIDs) == 0 {
		return
	}
	settings, _ := db.LoadSettings(ctx, pool)
	schoolName := settings["school_name"]
	if schoolName == "" {
		schoolName = "SMAN 6 Tangerang"
	}

	rows, err := pool.Query(ctx, `
		SELECT
			lp.id, lp."siswaId", lp.tanggal, lp.notes,
			dp.nama, dp.poin, kp.nama,
			pel.nama, pel.role::text,
			COALESCE(app.nama, ''), COALESCE(app.role::text, ''),
			s.nama, s.nis,
			COALESCE(k.id, ''), COALESCE(k.nama, ''),
			COALESCE(w.id, ''), COALESCE(w.nama, ''), COALESCE(w."whatsappNumber", '')
		FROM "LaporanPelanggaran" lp
		JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId"
		JOIN "KategoriPelanggaran" kp ON kp.id = dp."kategoriId"
		JOIN "User" pel ON pel.id = lp."pelaporId"
		LEFT JOIN "User" app ON app.id = lp."approverId"
		JOIN "Siswa" s ON s.id = lp."siswaId"
		LEFT JOIN LATERAL (
			SELECT k.*
			FROM "SiswaKelas" sk
			JOIN "Kelas" k ON k.id = sk."kelasId"
			JOIN "TahunAjaran" ta ON ta.id = sk."tahunAjaranId"
			WHERE sk."siswaId" = s.id
			ORDER BY ta."isActive" DESC, sk."createdAt" DESC
			LIMIT 1
		) k ON true
		LEFT JOIN "User" w ON w.id = k."walasId"
		WHERE lp.id = ANY($1) AND lp.status = 'APPROVED'
	`, reportIDs)
	if err != nil {
		log.Printf("[WA VIOLATION ERROR] query: %v", err)
		return
	}
	defer rows.Close()

	type reportItem struct {
		siswaID     string
		siswaNama   string
		siswaNIS    string
		detailNama  string
		kategori    string
		poin        float64
		notes       string
		tanggal     time.Time
		pelaporText string
		kelasID     string
		kelasNama   string
		walasID     string
		walasNama   string
		walasWA     string
	}

	var items []reportItem
	studentSet := make(map[string]bool)
	for rows.Next() {
		var it reportItem
		var pelNama, pelRole, appNama, appRole string
		var notes *string
		if err := rows.Scan(
			new(string), &it.siswaID, &it.tanggal, &notes,
			&it.detailNama, &it.poin, &it.kategori,
			&pelNama, &pelRole,
			&appNama, &appRole,
			&it.siswaNama, &it.siswaNIS,
			&it.kelasID, &it.kelasNama,
			&it.walasID, &it.walasNama, &it.walasWA,
		); err == nil {
			if notes != nil {
				it.notes = *notes
			}
			if pelRole == "BK" {
				it.pelaporText = fmt.Sprintf("%s - Guru BK", pelNama)
			} else if appNama != "" {
				it.pelaporText = fmt.Sprintf("%s (%s) - Disahkan oleh BK: %s", pelNama, pelRole, appNama)
			} else {
				it.pelaporText = fmt.Sprintf("%s - %s", pelNama, pelRole)
			}
			items = append(items, it)
			studentSet[it.siswaID] = true
		}
	}

	if len(items) == 0 {
		return
	}

	// Calculate net points per student
	studentPoin := make(map[string]float64)
	for sid := range studentSet {
		net, _, _ := ComputeStudentNetPoints(ctx, pool, sid)
		studentPoin[sid] = net
	}

	type walasGroup struct {
		walasNama string
		walasWA   string
		kelasNama string
		reports   []reportItem
	}
	groups := make(map[string]*walasGroup)
	for _, it := range items {
		if it.walasWA == "" || it.kelasID == "" {
			continue
		}
		gk := it.walasID + "_" + it.kelasID
		g, ok := groups[gk]
		if !ok {
			g = &walasGroup{
				walasNama: it.walasNama,
				walasWA:   it.walasWA,
				kelasNama: it.kelasNama,
			}
			groups[gk] = g
		}
		g.reports = append(g.reports, it)
	}

	for _, g := range groups {
		first := g.reports[0]
		dateText := db.FormatDateIndo(first.tanggal)
		var b strings.Builder
		fmt.Fprintf(&b, "Yth. Wali Kelas *%s* (%s)\n\nBerikut ini pemberitahuan catatan pelanggaran siswa kelas *%s* pada hari *%s* (Dicatat oleh: %s):\n",
			g.kelasNama, g.walasNama, g.kelasNama, dateText, first.pelaporText)

		if len(g.reports) == 1 {
			it := g.reports[0]
			tot := studentPoin[it.siswaID]
			fmt.Fprintf(&b, "\n⚠️ *Laporan Pelanggaran Siswa*\n• *Nama Siswa*: %s\n• *NIS*: %s\n• *Kelas*: %s\n• *Jenis Pelanggaran*: %s (%s)\n• *Poin Pelanggaran*: +%s Poin\n• *Total Akumulasi Poin Siswa*: %s Poin\n",
				it.siswaNama, it.siswaNIS, g.kelasNama, it.detailNama, it.kategori, db.FormatPoin(it.poin), db.FormatPoin(tot))
			if it.notes != "" {
				fmt.Fprintf(&b, "• *Keterangan / Catatan*: %s\n", it.notes)
			}
		} else {
			fmt.Fprintf(&b, "\n⚠️ *Laporan Pelanggaran Siswa (%d Siswa)*\n", len(g.reports))
			for idx, it := range g.reports {
				tot := studentPoin[it.siswaID]
				fmt.Fprintf(&b, "%d. *%s* (NIS: %s)\n   • Pelanggaran: %s (%s)\n   • Poin: +%s Poin\n   • Total Akumulasi Poin: %s Poin",
					idx+1, it.siswaNama, it.siswaNIS, it.detailNama, it.kategori, db.FormatPoin(it.poin), db.FormatPoin(tot))
				if it.notes != "" {
					fmt.Fprintf(&b, "\n   • Keterangan: %s", it.notes)
				}
				b.WriteString("\n\n")
			}
		}
		fmt.Fprintf(&b, "\nMohon perhatian dan kerja samanya untuk memberikan pembinaan serta tindak lanjut kepada siswa yang bersangkutan. Terima kasih.\n_%s powered by Kawal_", schoolName)
		SendWhatsAppNotification(cfg, g.walasWA, b.String())
	}
}
