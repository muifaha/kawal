package db

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

var WibLoc *time.Location

func init() {
	loc, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		loc = time.FixedZone("WIB", 7*3600)
	}
	WibLoc = loc
}

func Connect(ctx context.Context, databaseURL string) (*pgxpool.Pool, error) {
	if u, err := url.Parse(databaseURL); err == nil {
		q := u.Query()
		q.Del("schema")
		u.RawQuery = q.Encode()
		databaseURL = u.String()
	}
	cfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse database url: %w", err)
	}
	cfg.MaxConns = 25
	cfg.MinConns = 2
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("connect database: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		return nil, fmt.Errorf("ping database: %w", err)
	}
	return pool, nil
}

func TodayWIB() string {
	return time.Now().In(WibLoc).Format("2006-01-02")
}

func FormatDateWIB(t time.Time) string {
	return t.In(WibLoc).Format("2006-01-02")
}

var indoMonths = []string{
	"", "Januari", "Februari", "Maret", "April", "Mei", "Juni",
	"Juli", "Agustus", "September", "Oktober", "November", "Desember",
}

var indoDays = map[time.Weekday]string{
	time.Sunday:    "Minggu",
	time.Monday:    "Senin",
	time.Tuesday:   "Selasa",
	time.Wednesday: "Rabu",
	time.Thursday:  "Kamis",
	time.Friday:    "Jumat",
	time.Saturday:  "Sabtu",
}

func FormatDateIndo(t time.Time) string {
	w := t.In(WibLoc)
	return fmt.Sprintf("%s, %d %s %d", indoDays[w.Weekday()], w.Day(), indoMonths[int(w.Month())], w.Year())
}

func FormatDateIndoShort(t time.Time) string {
	w := t.In(WibLoc)
	return fmt.Sprintf("%d %s %d", w.Day(), indoMonths[int(w.Month())], w.Year())
}

func ExtractJenjang(className string) string {
	clean := strings.TrimSpace(strings.ToUpper(className))
	clean = strings.TrimPrefix(clean, "KELAS ")
	if strings.HasPrefix(clean, "XII") || strings.HasPrefix(clean, "12") {
		return "XII"
	}
	if strings.HasPrefix(clean, "XI") || strings.HasPrefix(clean, "11") {
		return "XI"
	}
	if strings.HasPrefix(clean, "X") || strings.HasPrefix(clean, "10") {
		return "X"
	}
	return ""
}

type Holiday struct {
	Date       string `json:"date"`
	Keterangan string `json:"keterangan"`
	Jenjang    string `json:"jenjang"`
}

func CheckClassHoliday(dateStr, className string, holidays []Holiday, settings map[string]string) (bool, string, string) {
	t, err := time.Parse("2006-01-02", dateStr)
	if err == nil {
		if t.Weekday() == time.Saturday && settings["libur_sabtu"] == "true" {
			return true, "Hari Sabtu (Libur Akhir Pekan)", "ALL"
		}
		if t.Weekday() == time.Sunday && settings["libur_minggu"] != "false" {
			return true, "Hari Minggu (Libur Akhir Pekan)", "ALL"
		}
	}

	grade := ExtractJenjang(className)
	for _, h := range holidays {
		if h.Date != dateStr {
			continue
		}
		hj := strings.ToUpper(strings.TrimSpace(h.Jenjang))
		if hj == "" {
			hj = "ALL"
		}
		if hj == "ALL" {
			return true, h.Keterangan, "ALL"
		}
		if grade != "" && hj == grade {
			return true, fmt.Sprintf("%s (Khusus Kelas %s)", h.Keterangan, hj), hj
		}
		if className == "" && (hj == "X" || hj == "XI" || hj == "XII") {
			return true, fmt.Sprintf("%s (Khusus Kelas %s)", h.Keterangan, hj), hj
		}
	}
	return false, "", ""
}

func LoadSettings(ctx context.Context, pool *pgxpool.Pool) (map[string]string, error) {
	rows, err := pool.Query(ctx, `SELECT key, value FROM "AppSetting"`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]string)
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err == nil {
			out[k] = v
		}
	}
	return out, nil
}

func LoadHolidays(ctx context.Context, pool *pgxpool.Pool) ([]Holiday, error) {
	rows, err := pool.Query(ctx, `SELECT tanggal::text, keterangan, COALESCE(jenjang, 'ALL') FROM "HariLibur" ORDER BY tanggal ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []Holiday
	for rows.Next() {
		var h Holiday
		var dt string
		if err := rows.Scan(&dt, &h.Keterangan, &h.Jenjang); err == nil {
			if len(dt) >= 10 {
				h.Date = dt[:10]
			}
			list = append(list, h)
		}
	}
	return list, nil
}

func Round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func FormatPoin(val float64) string {
	r := Round2(val)
	if r == float64(int64(r)) {
		return fmt.Sprintf("%d", int64(r))
	}
	return fmt.Sprintf("%.2f", r)
}

func TierFromPoin(poin float64) string {
	if poin <= 10 {
		return "RINGAN"
	}
	if poin <= 25 {
		return "SEDANG"
	}
	if poin < 75 {
		return "BERAT"
	}
	return "SANGAT_BERAT"
}

func EnsureDir(dir string) error {
	return os.MkdirAll(dir, 0o755)
}

func SaveFileBytes(baseDir, subDir, filename string, data []byte) (string, error) {
	targetDir := baseDir
	if subDir != "" {
		targetDir = filepath.Join(baseDir, subDir)
	}
	if err := EnsureDir(targetDir); err != nil {
		return "", err
	}
	fullPath := filepath.Join(targetDir, filename)
	if err := os.WriteFile(fullPath, data, 0o644); err != nil {
		return "", err
	}
	if subDir != "" {
		return fmt.Sprintf("/uploads/%s/%s", subDir, filename), nil
	}
	return fmt.Sprintf("/uploads/%s", filename), nil
}

func WriteJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func WriteError(w http.ResponseWriter, status int, msg string) {
	WriteJSON(w, status, map[string]any{
		"success": false,
		"error":   msg,
	})
}

func ClassGradeRank(className string) int {
	upper := strings.ToUpper(strings.TrimSpace(className))
	if strings.HasPrefix(upper, "XII") || strings.HasPrefix(upper, "12") {
		return 3
	}
	if strings.HasPrefix(upper, "XI") || strings.HasPrefix(upper, "11") {
		return 2
	}
	if strings.HasPrefix(upper, "X") || strings.HasPrefix(upper, "10") {
		return 1
	}
	return 4
}
