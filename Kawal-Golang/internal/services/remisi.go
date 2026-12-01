package services

import (
	"context"
	"fmt"
	"math"
	"strconv"
	"time"

	"kawal/internal/db"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ComputeStudentNetPoints(ctx context.Context, pool *pgxpool.Pool, siswaID string) (net float64, totalViolations float64, totalRemissions float64) {
	_ = pool.QueryRow(ctx, `
		SELECT COALESCE(SUM(dp.poin), 0)
		FROM "LaporanPelanggaran" lp
		JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId"
		WHERE lp."siswaId" = $1 AND lp.status = 'APPROVED'
	`, siswaID).Scan(&totalViolations)

	_ = pool.QueryRow(ctx, `
		SELECT COALESCE(SUM("poinDikurangi"), 0)
		FROM "TransaksiRemisi"
		WHERE "siswaId" = $1
	`, siswaID).Scan(&totalRemissions)

	net = math.Max(0, db.Round2(totalViolations-totalRemissions))
	return net, db.Round2(totalViolations), db.Round2(totalRemissions)
}

func EnsureThresholdSummons(ctx context.Context, pool *pgxpool.Pool, siswaID string) error {
	settings, _ := db.LoadSettings(ctx, pool)
	t1 := parseIntSetting(settings["threshold_1"], 25)
	t2 := parseIntSetting(settings["threshold_2"], 50)
	t3 := parseIntSetting(settings["threshold_3"], 75)

	net, _, _ := ComputeStudentNetPoints(ctx, pool, siswaID)
	thresholds := []int{t1, t2, t3}
	for _, th := range thresholds {
		if th > 0 && net >= float64(th) {
			_, err := pool.Exec(ctx, `
				INSERT INTO "PemanggilanSiswa" (id, "siswaId", "thresholdPoints", status, "createdAt")
				VALUES ($1, $2, $3, 'PENDING', NOW())
				ON CONFLICT ("siswaId", "thresholdPoints") DO NOTHING
			`, uuid.NewString(), siswaID, th)
			if err != nil {
				return err
			}
		}
	}
	return nil
}

func parseIntSetting(val string, fallback int) int {
	if val == "" {
		return fallback
	}
	n, err := strconv.Atoi(val)
	if err != nil {
		return fallback
	}
	return n
}

func ProcessAutomaticRemissions(ctx context.Context, pool *pgxpool.Pool, forceRun bool, approverID string) (int, string, error) {
	todayStr := db.TodayWIB()
	now := time.Now().In(db.WibLoc)

	if !forceRun {
		var lastCheck string
		err := pool.QueryRow(ctx, `SELECT value FROM "AppSetting" WHERE key = 'last_automatic_remission_check'`).Scan(&lastCheck)
		if err == nil && lastCheck == todayStr {
			return 0, "Pengecekan remisi otomatis sudah berjalan hari ini.", nil
		}
	}

	var masterID, tipePengurangan string
	var persentase, hariBersih int
	var poinPengurangan float64
	var isActive bool

	err := pool.QueryRow(ctx, `
		SELECT id, "tipePengurangan", COALESCE("persentasePengurangan", 10), COALESCE("poinPengurangan", 5),
		       COALESCE("hariTanpaPelanggaran", 30), "isActive"
		FROM "MasterRemisi"
		WHERE jenis = 'OTOMATIS'
		LIMIT 1
	`).Scan(&masterID, &tipePengurangan, &persentase, &poinPengurangan, &hariBersih, &isActive)

	if err == nil && !isActive {
		_, _ = pool.Exec(ctx, `
			INSERT INTO "AppSetting" (id, key, value) VALUES ($1, 'last_automatic_remission_check', $2)
			ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
		`, uuid.NewString(), todayStr)
		return 0, "Remisi otomatis sedang dinonaktifkan.", nil
	}
	if err != nil {
		hariBersih = 30
		persentase = 10
		tipePengurangan = "PERSENTASE"
	}
	if hariBersih <= 0 {
		hariBersih = 30
	}

	rows, err := pool.Query(ctx, `
		SELECT s.id, s."createdAt",
		       COALESCE((SELECT SUM(dp.poin) FROM "LaporanPelanggaran" lp JOIN "DetailPelanggaran" dp ON dp.id = lp."detailPelanggaranId" WHERE lp."siswaId" = s.id AND lp.status = 'APPROVED'), 0) AS total_v,
		       COALESCE((SELECT SUM(tr."poinDikurangi") FROM "TransaksiRemisi" tr WHERE tr."siswaId" = s.id), 0) AS total_r,
		       COALESCE((SELECT MAX(COALESCE(lp."approvedAt", lp.tanggal)) FROM "LaporanPelanggaran" lp WHERE lp."siswaId" = s.id AND lp.status = 'APPROVED'), s."createdAt") AS last_v,
		       COALESCE((SELECT MAX(tr.tanggal) FROM "TransaksiRemisi" tr WHERE tr."siswaId" = s.id AND tr.jenis = 'OTOMATIS'), s."createdAt") AS last_r
		FROM "Siswa" s
		WHERE s.status = 'AKTIF'
		  AND EXISTS (SELECT 1 FROM "LaporanPelanggaran" lp WHERE lp."siswaId" = s.id AND lp.status = 'APPROVED')
	`)
	if err != nil {
		return 0, "", err
	}
	defer rows.Close()

	type candidate struct {
		id         string
		netPoints  float64
		baselineAt time.Time
	}
	var candidates []candidate
	for rows.Next() {
		var id string
		var createdAt, lastV, lastR time.Time
		var totalV, totalR float64
		if err := rows.Scan(&id, &createdAt, &totalV, &totalR, &lastV, &lastR); err == nil {
			net := math.Max(0, db.Round2(totalV-totalR))
			if net <= 0 {
				continue
			}
			base := lastV
			if lastR.After(base) {
				base = lastR
			}
			candidates = append(candidates, candidate{id: id, netPoints: net, baselineAt: base})
		}
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return 0, "", err
	}
	defer tx.Rollback(ctx)

	processed := 0
	for _, c := range candidates {
		running := c.netPoints
		base := c.baselineAt
		for running > 0 {
			nextDate := base.AddDate(0, 0, hariBersih)
			if nextDate.After(now) {
				break
			}
			var deduct float64
			if tipePengurangan == "POIN_TETAP" {
				deduct = poinPengurangan
				if deduct <= 0 {
					deduct = 5
				}
			} else {
				deduct = math.Max(0.1, db.Round2(running*(float64(persentase)/100.0)))
			}
			actual := math.Min(running, deduct)
			if actual <= 0 {
				break
			}

			var mID *string
			if masterID != "" {
				mID = &masterID
			}
			var appID *string
			if approverID != "" {
				appID = &approverID
			}

			_, err := tx.Exec(ctx, `
				INSERT INTO "TransaksiRemisi" (id, "siswaId", jenis, "masterRemisiId", "poinDikurangi", tanggal, "approverId", bukti)
				VALUES ($1, $2, 'OTOMATIS', $3, $4, $5, $6, '{}')
			`, uuid.NewString(), c.id, mID, actual, nextDate, appID)
			if err != nil {
				return 0, "", err
			}
			running = math.Max(0, db.Round2(running-actual))
			base = nextDate
			processed++
		}
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO "AppSetting" (id, key, value) VALUES ($1, 'last_automatic_remission_check', $2)
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
	`, uuid.NewString(), todayStr)
	if err != nil {
		return 0, "", err
	}

	if err := tx.Commit(ctx); err != nil {
		return 0, "", err
	}

	ruleDesc := fmt.Sprintf("%d%%", persentase)
	if tipePengurangan == "POIN_TETAP" {
		ruleDesc = fmt.Sprintf("%s poin", db.FormatPoin(poinPengurangan))
	}
	msg := fmt.Sprintf("Pengecekan remisi otomatis selesai. %d transaksi pengurangan poin (%s) diterapkan untuk masa bersih %d hari.", processed, ruleDesc, hariBersih)
	return processed, msg, nil
}
