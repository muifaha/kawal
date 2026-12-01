package handlers

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"kawal/internal/config"
	"kawal/internal/db"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Handler struct {
	Pool *pgxpool.Pool
	Cfg  config.Config
}

func New(pool *pgxpool.Pool, cfg config.Config) *Handler {
	return &Handler{Pool: pool, Cfg: cfg}
}

func decodeJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(r.Body)
	return dec.Decode(dst)
}

func (h *Handler) saveBase64File(dataURL, subDir, prefix string) (string, error) {
	if dataURL == "" || !strings.Contains(dataURL, ";base64,") {
		return "", nil
	}
	parts := strings.SplitN(dataURL, ";base64,", 2)
	if len(parts) != 2 {
		return "", nil
	}
	header := strings.ToLower(parts[0])
	ext := "jpg"
	switch {
	case strings.Contains(header, "image/png"):
		ext = "png"
	case strings.Contains(header, "image/webp"):
		ext = "webp"
	case strings.Contains(header, "application/pdf"):
		ext = "pdf"
	case strings.Contains(header, "image/jpeg"), strings.Contains(header, "image/jpg"):
		ext = "jpg"
	}

	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(parts[1]))
	if err != nil {
		return "", err
	}
	filename := fmt.Sprintf("%s_%d_%s.%s", prefix, time.Now().UnixMilli(), uuid.NewString()[:6], ext)
	return db.SaveFileBytes(h.Cfg.UploadDir, subDir, filename, raw)
}
