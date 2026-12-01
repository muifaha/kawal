package auth

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"time"

	"kawal/internal/db"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

const CookieName = "kawal_session"

type SessionUser struct {
	ID        string `json:"id"`
	Username  string `json:"username"`
	Role      string `json:"role"`
	Nama      string `json:"nama"`
	SessionID string `json:"sessionId,omitempty"`
}

type Claims struct {
	ID        string `json:"id"`
	Username  string `json:"username"`
	Role      string `json:"role"`
	Nama      string `json:"nama"`
	SessionID string `json:"sessionId,omitempty"`
	jwt.RegisteredClaims
}

type ctxKey struct{}

func HashPassword(password string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(password), 10)
	return string(b), err
}

func CheckPassword(hash, password string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
}

func SignToken(user SessionUser, secret string) (string, error) {
	claims := Claims{
		ID:        user.ID,
		Username:  user.Username,
		Role:      user.Role,
		Nama:      user.Nama,
		SessionID: user.SessionID,
		RegisteredClaims: jwt.RegisteredClaims{
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(24 * time.Hour)),
			IssuedAt:  jwt.NewNumericDate(time.Now()),
		},
	}
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return tok.SignedString([]byte(secret))
}

func VerifyToken(tokenStr, secret string) (*SessionUser, error) {
	tok, err := jwt.ParseWithClaims(tokenStr, &Claims{}, func(t *jwt.Token) (any, error) {
		return []byte(secret), nil
	})
	if err != nil || !tok.Valid {
		return nil, err
	}
	c, ok := tok.Claims.(*Claims)
	if !ok {
		return nil, jwt.ErrTokenInvalidClaims
	}
	return &SessionUser{
		ID:        c.ID,
		Username:  c.Username,
		Role:      c.Role,
		Nama:      c.Nama,
		SessionID: c.SessionID,
	}, nil
}

func SetSessionCookie(w http.ResponseWriter, r *http.Request, token string) {
	isSecure := false
	if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
		isSecure = true
	}
	http.SetCookie(w, &http.Cookie{
		Name:     CookieName,
		Value:    token,
		Path:     "/",
		MaxAge:   86400,
		HttpOnly: true,
		Secure:   isSecure,
		SameSite: http.SameSiteLaxMode,
	})
}

func ClearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     CookieName,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
	})
}

func Middleware(pool *pgxpool.Pool, secret string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cookie, err := r.Cookie(CookieName)
			if err != nil || cookie.Value == "" {
				db.WriteError(w, http.StatusUnauthorized, "Silakan login terlebih dahulu.")
				return
			}
			user, err := VerifyToken(cookie.Value, secret)
			if err != nil {
				ClearSessionCookie(w)
				db.WriteError(w, http.StatusUnauthorized, "Sesi tidak valid atau telah berakhir.")
				return
			}

			// Refresh role & name from DB + enforce SEKRETARIS activeSessions
			var dbRole, dbNama, dbUsername string
			var activeSessions []string
			err = pool.QueryRow(r.Context(), `SELECT username, nama, role::text, COALESCE("activeSessions", '{}') FROM "User" WHERE id = $1`, user.ID).
				Scan(&dbUsername, &dbNama, &dbRole, &activeSessions)
			if err != nil {
				ClearSessionCookie(w)
				db.WriteError(w, http.StatusUnauthorized, "Akun tidak ditemukan.")
				return
			}
			user.Username = dbUsername
			user.Nama = dbNama
			user.Role = dbRole

			if user.Role == "SEKRETARIS" && user.SessionID != "" {
				var limitVal string
				limitErr := pool.QueryRow(r.Context(), `SELECT value FROM "AppSetting" WHERE key = 'limit_sekretaris_login'`).Scan(&limitVal)
				isLimitEnabled := limitErr != nil || limitVal != "false"
				if isLimitEnabled && !slices.Contains(activeSessions, user.SessionID) {
					ClearSessionCookie(w)
					db.WriteError(w, http.StatusUnauthorized, "Sesi perangkat telah direset atau logout oleh admin.")
					return
				}
			}

			ctx := context.WithValue(r.Context(), ctxKey{}, user)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

func UserFromContext(ctx context.Context) *SessionUser {
	u, _ := ctx.Value(ctxKey{}).(*SessionUser)
	return u
}

func RequireRoles(roles ...string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			u := UserFromContext(r.Context())
			if u == nil {
				db.WriteError(w, http.StatusUnauthorized, "Silakan login terlebih dahulu.")
				return
			}
			if !slices.Contains(roles, u.Role) {
				db.WriteError(w, http.StatusForbidden, "Akses ditolak. Peran Anda tidak memiliki izin untuk aksi ini.")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
