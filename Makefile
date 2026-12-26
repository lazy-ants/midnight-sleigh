# Build the playable page into dist/. Needs Go only.
GO ?= go

.PHONY: web test serve clean

web:
	rm -rf dist && mkdir -p dist
	cp web/index.html web/game.js web/manifest.webmanifest dist/
	cp -r web/icons dist/icons
	cp "$$($(GO) env GOROOT)/lib/wasm/wasm_exec.js" dist/
	GOOS=js GOARCH=wasm $(GO) build -trimpath -ldflags="-s -w" -o dist/game.wasm ./cmd/wasm

test:
	$(GO) vet ./...
	$(GO) test -race ./...

serve: web
	cd dist && python3 -m http.server 8080

clean:
	rm -rf dist
