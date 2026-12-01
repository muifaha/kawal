package config

import (
	"os"

	"github.com/joho/godotenv"
)

type Config struct {
	DatabaseURL      string
	JWTSecret        string
	WAAPIKey         string
	WASenderURL      string
	RencanaAksiToken string
	Port             string
	UploadDir        string
}

func Load() Config {
	_ = godotenv.Load(".env")
	cfg := Config{
		DatabaseURL:      getEnv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/kawal?schema=public"),
		JWTSecret:        getEnv("JWT_SECRET", "kawal-super-secret-key-12345!"),
		WAAPIKey:         getEnv("WA_API_KEY", ""),
		WASenderURL:      getEnv("WA_SENDER_URL", "https://api.fonnte.com/send"),
		RencanaAksiToken: getEnv("RENCANA_AKSI_TOKEN", "kawal-rencana-aksi-token-2026"),
		Port:             getEnv("PORT", "8080"),
		UploadDir:        getEnv("UPLOAD_DIR", "./uploads"),
	}
	return cfg
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
