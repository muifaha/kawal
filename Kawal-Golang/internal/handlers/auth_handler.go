package handlers

import (
	"net/http"
	"strings"

	"kawal/internal/auth"
	"kawal/internal/db"

	"github.com/google/uuid"
)

func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		db.WriteError(w, http.StatusBadRequest, "Format permintaan tidak valid.")
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	if req.Username == "" || req.Password == "" {
		db.WriteError(w, http.StatusBadRequest, "Username dan Password wajib diisi.")
		return
	}

	var id, username, passwordHash, nama, role string
	var activeSessions []string
	err := h.Pool.QueryRow(r.Context(), `
		SELECT id, username, "passwordHash", nama, role::text, COALESCE("activeSessions", '{}')
		FROM "User" WHERE username = $1
	`, req.Username).Scan(&id, &username, &passwordHash, &nama, &role, &activeSessions)
	if err != nil || !auth.CheckPassword(passwordHash, req.Password) {
		db.WriteError(w, http.StatusUnauthorized, "Username atau Password salah.")
		return
	}

	var sessionID string
	if role == "SEKRETARIS" {
		var limitVal string
		limitErr := h.Pool.QueryRow(r.Context(), `SELECT value FROM "AppSetting" WHERE key = 'limit_sekretaris_login'`).Scan(&limitVal)
		isLimitEnabled := limitErr != nil || limitVal != "false"
		if isLimitEnabled {
			if len(activeSessions) >= 2 {
				db.WriteError(w, http.StatusForbidden, "Login ditolak. Akun Pengurus/Sekretaris Kelas ini sudah aktif di 2 perangkat sekaligus. Silakan logout atau minta Waka reset sesi.")
				return
			}
			sessionID = uuid.NewString()
			updated := append(activeSessions, sessionID)
			_, _ = h.Pool.Exec(r.Context(), `UPDATE "User" SET "activeSessions" = $1 WHERE id = $2`, updated, id)
		}
	}

	user := auth.SessionUser{
		ID:        id,
		Username:  username,
		Role:      role,
		Nama:      nama,
		SessionID: sessionID,
	}
	token, err := auth.SignToken(user, h.Cfg.JWTSecret)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal membuat sesi login.")
		return
	}
	auth.SetSessionCookie(w, r, token)
	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"user":    user,
	})
}

func (h *Handler) Logout(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie(auth.CookieName)
	if err == nil && cookie.Value != "" {
		if u, err := auth.VerifyToken(cookie.Value, h.Cfg.JWTSecret); err == nil {
			if u.Role == "SEKRETARIS" && u.SessionID != "" {
				_, _ = h.Pool.Exec(r.Context(), `
					UPDATE "User" SET "activeSessions" = array_remove("activeSessions", $1) WHERE id = $2
				`, u.SessionID, u.ID)
			}
		}
	}
	auth.ClearSessionCookie(w)
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true})
}

func (h *Handler) Me(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var nip, wa, ttd *string
	var kelasWalasID, kelasWalasNama, kelasSekID, kelasSekNama *string
	_ = h.Pool.QueryRow(r.Context(), `
		SELECT u.nip, u."whatsappNumber", u.ttd,
		       kw.id, kw.nama, ks.id, ks.nama
		FROM "User" u
		LEFT JOIN "Kelas" kw ON kw."walasId" = u.id
		LEFT JOIN "Kelas" ks ON ks."sekretarisId" = u.id
		WHERE u.id = $1
	`, u.ID).Scan(&nip, &wa, &ttd, &kelasWalasID, &kelasWalasNama, &kelasSekID, &kelasSekNama)

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"user": map[string]any{
			"id":             u.ID,
			"username":       u.Username,
			"nama":           u.Nama,
			"role":           u.Role,
			"nip":            nip,
			"whatsappNumber": wa,
			"ttd":            ttd,
			"kelasWalas":     map[string]any{"id": kelasWalasID, "nama": kelasWalasNama},
			"kelasSekretaris": map[string]any{"id": kelasSekID, "nama": kelasSekNama},
		},
	})
}

func (h *Handler) UpdateProfile(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		Nama           string  `json:"nama"`
		Username       string  `json:"username"`
		Password       string  `json:"password"`
		WhatsappNumber string  `json:"whatsappNumber"`
		Nip            string  `json:"nip"`
		TtdData        *string `json:"ttdData"`
	}
	if err := decodeJSON(r, &req); err != nil {
		db.WriteError(w, http.StatusBadRequest, "Format data tidak valid.")
		return
	}

	req.Nama = strings.TrimSpace(req.Nama)
	req.Username = strings.TrimSpace(req.Username)
	if req.Nama == "" || req.Username == "" {
		db.WriteError(w, http.StatusBadRequest, "Nama dan Username wajib diisi.")
		return
	}

	if req.Username != u.Username {
		var exists bool
		_ = h.Pool.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM "User" WHERE username = $1 AND id <> $2)`, req.Username, u.ID).Scan(&exists)
		if exists {
			db.WriteError(w, http.StatusConflict, "Username sudah terdaftar di sistem.")
			return
		}
	}

	var currentTtd *string
	_ = h.Pool.QueryRow(r.Context(), `SELECT ttd FROM "User" WHERE id = $1`, u.ID).Scan(&currentTtd)
	finalTtd := currentTtd
	if req.TtdData != nil {
		if *req.TtdData == "" {
			finalTtd = nil
		} else if strings.HasPrefix(*req.TtdData, "data:image") {
			savedPath, err := h.saveBase64File(*req.TtdData, "ttd", "ttd_"+u.ID)
			if err != nil {
				db.WriteError(w, http.StatusInternalServerError, "Gagal menyimpan tanda tangan.")
				return
			}
			finalTtd = &savedPath
		} else {
			finalTtd = req.TtdData
		}
	}

	var waPtr, nipPtr *string
	if strings.TrimSpace(req.WhatsappNumber) != "" {
		v := strings.TrimSpace(req.WhatsappNumber)
		waPtr = &v
	}
	if strings.TrimSpace(req.Nip) != "" {
		v := strings.TrimSpace(req.Nip)
		nipPtr = &v
	}

	if strings.TrimSpace(req.Password) != "" {
		hash, err := auth.HashPassword(strings.TrimSpace(req.Password))
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal memproses kata sandi.")
			return
		}
		_, err = h.Pool.Exec(r.Context(), `
			UPDATE "User" SET nama = $1, username = $2, "passwordHash" = $3, "whatsappNumber" = $4, nip = $5, ttd = $6, "updatedAt" = NOW()
			WHERE id = $7
		`, req.Nama, req.Username, hash, waPtr, nipPtr, finalTtd, u.ID)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal memperbarui profil.")
			return
		}
	} else {
		_, err := h.Pool.Exec(r.Context(), `
			UPDATE "User" SET nama = $1, username = $2, "whatsappNumber" = $3, nip = $4, ttd = $5, "updatedAt" = NOW()
			WHERE id = $6
		`, req.Nama, req.Username, waPtr, nipPtr, finalTtd, u.ID)
		if err != nil {
			db.WriteError(w, http.StatusInternalServerError, "Gagal memperbarui profil.")
			return
		}
	}

	newSession := auth.SessionUser{
		ID:        u.ID,
		Username:  req.Username,
		Role:      u.Role,
		Nama:      req.Nama,
		SessionID: u.SessionID,
	}
	if tok, err := auth.SignToken(newSession, h.Cfg.JWTSecret); err == nil {
		auth.SetSessionCookie(w, r, tok)
	}

	db.WriteJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"message": "Profil berhasil diperbarui.",
		"ttd":     finalTtd,
	})
}

func (h *Handler) ListTahunAjaran(w http.ResponseWriter, r *http.Request) {
	rows, err := h.Pool.Query(r.Context(), `
		SELECT id, nama, "isActive", "semesterAktif",
		       "ganjilMulai"::text, "ganjilSelesai"::text, "genapMulai"::text, "genapSelesai"::text
		FROM "TahunAjaran" ORDER BY "isActive" DESC, nama DESC
	`)
	if err != nil {
		db.WriteError(w, http.StatusInternalServerError, "Gagal memuat tahun ajaran.")
		return
	}
	defer rows.Close()
	var list []map[string]any
	for rows.Next() {
		var id, nama, sem string
		var active bool
		var gm, gs, gpm, gps *string
		if err := rows.Scan(&id, &nama, &active, &sem, &gm, &gs, &gpm, &gps); err == nil {
			list = append(list, map[string]any{
				"id":            id,
				"nama":          nama,
				"isActive":      active,
				"semesterAktif": sem,
				"ganjilMulai":   gm,
				"ganjilSelesai": gs,
				"genapMulai":    gpm,
				"genapSelesai":  gps,
			})
		}
	}
	db.WriteJSON(w, http.StatusOK, map[string]any{"success": true, "data": list})
}
