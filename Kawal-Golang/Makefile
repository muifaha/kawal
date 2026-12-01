.PHONY: dev-web dev-api build

dev-web:
	cd web && npm run dev

dev-api:
	go run ./cmd/kawal

build:
	cd web && npm run build
	CGO_ENABLED=0 go build -o bin/kawal ./cmd/kawal
