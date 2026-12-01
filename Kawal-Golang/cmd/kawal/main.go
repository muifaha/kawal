package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"kawal/internal/auth"
	"kawal/internal/config"
	"kawal/internal/db"
	"kawal/internal/handlers"
	"kawal/internal/services"
	"kawal/web"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

func main() {
	cfg := config.Load()
	if err := db.EnsureDir(cfg.UploadDir); err != nil {
		log.Fatalf("ensure upload dir: %v", err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("database connection failed: %v", err)
	}
	defer pool.Close()

	// Background daily scheduler for automatic 30-day remissions
	go func() {
		ticker := time.NewTicker(6 * time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				bgCtx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
				_, msg, err := services.ProcessAutomaticRemissions(bgCtx, pool, false, "")
				cancel()
				if err != nil {
					log.Printf("[AUTO REMISI ERROR] %v", err)
				} else {
					log.Printf("[AUTO REMISI] %s", msg)
				}
			}
		}
	}()

	h := handlers.New(pool, cfg)
	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(middleware.RealIP)

	// Serve uploaded files from disk (never embedded)
	uploadsFS := http.StripPrefix("/uploads/", http.FileServer(http.Dir(cfg.UploadDir)))
	r.Handle("/uploads/*", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=86400")
		uploadsFS.ServeHTTP(w, r)
	}))

	// Public & Legacy API routes
	r.Route("/api", func(api chi.Router) {
		api.Post("/auth/login", h.Login)
		api.Post("/auth/logout", h.Logout)
		api.Get("/settings", h.GetPublicSettings)

		// Public Alumni Tracer Study
		api.Post("/alumni/verify", h.VerifyAlumni)
		api.Post("/alumni/submit", h.SubmitTracerStudy)
		api.Get("/pddikti/search", h.PddiktiSearch)

		// Public PPID
		api.Post("/ppid/permohonan", h.SubmitPpidPermohonan)
		api.Post("/ppid/keberatan", h.SubmitPpidKeberatan)
		api.Get("/ppid/check", h.CheckPpidStatus)

		// Legacy External Compatibility Endpoints
		api.Get("/get_public_data.php", h.LegacyGetPublicData)
		api.Options("/get_public_data.php", h.LegacyGetPublicData)
		api.Get("/get_public_data", h.LegacyGetPublicData)
		api.Options("/get_public_data", h.LegacyGetPublicData)
		api.Get("/public_data", h.LegacyGetPublicData)
		api.Options("/public_data", h.LegacyGetPublicData)
		api.Get("/rencana-aksi", h.LegacyRencanaAksi)
		api.Options("/rencana-aksi", h.LegacyRencanaAksi)
		api.Get("/jurnal/rencana-aksi", h.LegacyRencanaAksi)
		api.Options("/jurnal/rencana-aksi", h.LegacyRencanaAksi)
		api.Get("/jurnal/cetak-pdf", h.LegacyCetakPDFRedirect)
		api.Get("/jurnal/cetak-data", h.GetJurnalCetakData)

		// Authenticated routes
		api.Group(func(pr chi.Router) {
			pr.Use(auth.Middleware(pool, cfg.JWTSecret))

			pr.Get("/auth/me", h.Me)
			pr.Put("/profile", h.UpdateProfile)
			pr.Get("/tahun-ajaran", h.ListTahunAjaran)
			pr.Get("/dashboard", h.GetDashboard)
			pr.Get("/kelas", h.ListClasses)
			pr.Get("/siswa/search", h.SearchStudents)

			// Absensi
			pr.With(auth.RequireRoles("SEKRETARIS", "WAKA", "BK")).Get("/absensi", h.GetAttendance)
			pr.With(auth.RequireRoles("SEKRETARIS", "WAKA", "BK")).Post("/absensi", h.SaveAttendance)
			pr.With(auth.RequireRoles("BK", "WAKA", "WALAS", "GURU", "SEKRETARIS", "PIKET")).Get("/absensi/rekap-bulanan", h.MonthlyAttendanceMatrix)
			pr.With(auth.RequireRoles("BK", "WAKA", "WALAS", "GURU", "SEKRETARIS", "PIKET")).Get("/absensi/rekap-semester", h.SemesterAttendanceMatrix)
			pr.With(auth.RequireRoles("WAKA", "BK")).Post("/absensi/send-wa-sekolah", h.SendDailyAttendanceToWAGroup)

			// Pelanggaran & Persetujuan
			pr.Get("/pelanggaran/options", h.GetViolationOptions)
			pr.With(auth.RequireRoles("BK", "WALAS", "GURU", "OSIS", "PIKET", "WAKA")).Post("/pelanggaran", h.ReportViolation)
			pr.With(auth.RequireRoles("BK", "WAKA", "WALAS", "GURU", "SEKRETARIS", "PIKET", "OSIS")).Get("/pelanggaran", h.ListViolations)
			pr.With(auth.RequireRoles("BK", "WAKA", "WALAS", "GURU", "SEKRETARIS", "PIKET", "OSIS")).Get("/pelanggaran/siswa/{id}", h.StudentPointProfile)
			pr.With(auth.RequireRoles("BK", "WAKA")).Put("/pelanggaran/{id}", h.UpdateViolation)
			pr.With(auth.RequireRoles("BK", "WAKA")).Patch("/pelanggaran/{id}/censor", h.ToggleCensorViolation)
			pr.With(auth.RequireRoles("BK", "WAKA")).Delete("/pelanggaran/{id}", h.DeleteViolation)
			pr.With(auth.RequireRoles("BK", "WAKA")).Post("/approval/{id}/approve", h.ApproveViolation)
			pr.With(auth.RequireRoles("BK", "WAKA")).Post("/approval/{id}/reject", h.RejectViolation)
			pr.With(auth.RequireRoles("BK", "WAKA")).Post("/approval/bulk-approve", h.BulkApproveViolations)

			// Remisi, Prestasi, Pemanggilan
			pr.With(auth.RequireRoles("BK", "WAKA")).Get("/remisi", h.ListRemisi)
			pr.With(auth.RequireRoles("BK", "WAKA")).Post("/remisi/apply", h.ApplyConditionalRemisi)
			pr.With(auth.RequireRoles("BK", "WAKA")).Post("/remisi/run-auto", h.RunAutoRemisi)
			pr.With(auth.RequireRoles("WAKA", "BK", "GURU", "PEMBINA_OSIS", "WALAS")).Get("/prestasi", h.ListPrestasi)
			pr.With(auth.RequireRoles("WAKA", "BK", "GURU", "PEMBINA_OSIS")).Post("/prestasi", h.CreatePrestasi)
			pr.With(auth.RequireRoles("WAKA", "BK", "GURU", "PEMBINA_OSIS")).Delete("/prestasi/{id}", h.DeletePrestasi)
			pr.With(auth.RequireRoles("WAKA", "BK", "WALAS")).Get("/pemanggilan", h.ListPemanggilan)
			pr.With(auth.RequireRoles("WAKA", "BK")).Post("/pemanggilan/{id}/resolve", h.ResolvePemanggilan)

			// Layanan Siswa
			pr.With(auth.RequireRoles("BK", "WAKA", "WALAS")).Get("/penanganan", h.ListPenanganan)
			pr.With(auth.RequireRoles("BK", "WAKA")).Post("/penanganan", h.CreatePenanganan)
			pr.With(auth.RequireRoles("BK", "WAKA", "WALAS", "GURU")).Get("/rujukan", h.ListRujukan)
			pr.With(auth.RequireRoles("BK", "WAKA", "WALAS", "GURU")).Post("/rujukan", h.CreateRujukan)
			pr.With(auth.RequireRoles("BK", "WAKA")).Put("/rujukan/{id}/status", h.UpdateRujukanStatus)
			pr.With(auth.RequireRoles("BK", "WAKA", "WALAS")).Get("/bimbingan", h.ListBimbingan)
			pr.With(auth.RequireRoles("BK", "WAKA")).Post("/bimbingan", h.CreateBimbingan)

			// Jadwal & Jurnal
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU", "PIKET")).Get("/jadwal", h.ListScheduleBundle)
			pr.With(auth.RequireRoles("WAKA")).Post("/jam-pelajaran", h.SaveJamPelajaran)
			pr.With(auth.RequireRoles("WAKA")).Delete("/jam-pelajaran/{id}", h.DeleteJamPelajaran)
			pr.With(auth.RequireRoles("WAKA")).Post("/mata-pelajaran", h.SaveMataPelajaran)
			pr.With(auth.RequireRoles("WAKA")).Delete("/mata-pelajaran/{id}", h.DeleteMataPelajaran)
			pr.With(auth.RequireRoles("WAKA")).Post("/jadwal", h.SaveJadwal)
			pr.With(auth.RequireRoles("WAKA")).Delete("/jadwal/{id}", h.DeleteJadwal)
			pr.With(auth.RequireRoles("WAKA")).Post("/jadwal/import", h.ImportJadwalExcel)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Get("/jurnal/session", h.GetJurnalSessionData)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Post("/jurnal/draft", h.SaveJurnalDraft)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU", "PIKET")).Get("/jurnal", h.ListJurnalHistory)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Post("/jurnal", h.SaveJurnal)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Delete("/jurnal/{id}", h.DeleteJurnal)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU", "PIKET")).Get("/jurnal/matriks-harian", h.DailyJurnalMatrix)

			// Penilaian, TP & Administrasi Guru
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Get("/penilaian/context", h.GetTeacherClassesSubjects)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Get("/tp", h.ListTujuanPembelajaran)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Post("/tp", h.SaveTujuanPembelajaran)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Delete("/tp/{id}", h.DeleteTujuanPembelajaran)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Get("/penilaian", h.ListPenilaianKelas)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Post("/penilaian", h.SavePenilaianKelas)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Delete("/penilaian/{id}", h.DeletePenilaianKelas)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Get("/penilaian/{id}/scores", h.GetPenilaianScores)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Post("/penilaian/{id}/scores", h.SavePenilaianScores)
			pr.With(auth.RequireRoles("WAKA", "WALAS", "GURU")).Get("/administrasi", h.GetAdministrasiGuru)

			// Alumni & PPID Admin
			pr.With(auth.RequireRoles("WAKA", "BK", "WALAS", "GURU")).Get("/alumni/admin", h.ListAlumniTracer)
			pr.With(auth.RequireRoles("WAKA", "BK")).Get("/ppid/admin", h.AdminListPpid)
			pr.With(auth.RequireRoles("WAKA", "BK")).Put("/ppid/admin/{type}/{id}", h.AdminUpdatePpidStatus)
			pr.With(auth.RequireRoles("WAKA")).Delete("/ppid/admin/{type}/{id}", h.AdminDeletePpid)

			// Master Data & Pengaturan (WAKA only)
			pr.With(auth.RequireRoles("WAKA")).Group(func(waka chi.Router) {
				waka.Get("/master/overview", h.GetMasterOverview)
				waka.Post("/master/users", h.SaveUser)
				waka.Put("/master/users/{id}", h.SaveUser)
				waka.Delete("/master/users/{id}", h.DeleteUser)
				waka.Post("/master/users/{id}/reset-session", h.ResetUserSession)
				waka.Post("/master/kelas", h.SaveKelas)
				waka.Put("/master/kelas/{id}", h.SaveKelas)
				waka.Delete("/master/kelas/{id}", h.DeleteKelas)
				waka.Post("/master/kelas/{id}/graduate", h.GraduateClassStudents)
				waka.Post("/master/siswa", h.SaveSiswa)
				waka.Put("/master/siswa/{id}", h.SaveSiswa)
				waka.Delete("/master/siswa/{id}", h.DeleteSiswa)
				waka.Post("/master/tahun-ajaran", h.SaveTahunAjaran)
				waka.Put("/master/tahun-ajaran/{id}", h.SaveTahunAjaran)
				waka.Post("/master/tahun-ajaran/{id}/activate", h.ActivateTahunAjaran)
				waka.Post("/master/libur", h.SaveHoliday)
				waka.Delete("/master/libur/{id}", h.DeleteHoliday)
				waka.Post("/master/pelanggaran", h.SaveViolationMaster)
				waka.Put("/master/pelanggaran/{id}", h.SaveViolationMaster)
				waka.Patch("/master/pelanggaran/{id}/toggle", h.ToggleViolationMasterActive)
				waka.Post("/master/remisi", h.SaveMasterRemisi)
				waka.Put("/master/remisi/{id}", h.SaveMasterRemisi)
				waka.Patch("/master/remisi/{id}/toggle", h.ToggleMasterRemisiActive)
				waka.Put("/master/settings", h.SaveSettings)
				waka.Post("/master/import", h.BulkImportMaster)
			})
		})
	})

	// Frontend SPA
	r.Handle("/*", web.Handler())

	srv := &http.Server{
		Addr:         ":" + cfg.Port,
		Handler:      r,
		ReadTimeout:  30 * time.Second,
		WriteTimeout: 60 * time.Second,
	}

	go func() {
		log.Printf("Kawal Go server listening on http://localhost:%s", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server error: %v", err)
		}
	}()

	<-ctx.Done()
	shutCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutCtx)
}
