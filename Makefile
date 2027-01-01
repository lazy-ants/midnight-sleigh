# Build the playable page into dist/. Needs Go only.
GO ?= go

.PHONY: web test test-page smoke serve clean

web:
	rm -rf dist && mkdir -p dist
	cp web/index.html web/game.js web/manifest.webmanifest dist/
	cp -r web/icons dist/icons
	cp "$$($(GO) env GOROOT)/lib/wasm/wasm_exec.js" dist/
	GOOS=js GOARCH=wasm $(GO) build -trimpath -ldflags="-s -w" -o dist/game.wasm ./cmd/wasm
	@# Version the file names with a checksum. Browsers keep scripts for ten minutes on GitHub Pages and
	@# a reload only revalidates the page, so without this a phone can run an old script on a new page.
	@V=$$(cat dist/game.js dist/game.wasm dist/wasm_exec.js | cksum | cut -d' ' -f1); \
	sed -e "s#src=\"game.js\"#src=\"game.js?v=$$V\"#" -e "s#src=\"wasm_exec.js\"#src=\"wasm_exec.js?v=$$V\"#" -e "s#build dev#build $$V#" dist/index.html > dist/index.html.tmp && mv dist/index.html.tmp dist/index.html; \
	sed -e "s#fetch(\"game.wasm\")#fetch(\"game.wasm?v=$$V\")#" dist/game.js > dist/game.js.tmp && mv dist/game.js.tmp dist/game.js

test:
	$(GO) vet ./...
	$(GO) test -race ./...

# Tests the page script against a stub page. Needs Node 18 or newer.
test-page:
	node --test scripts/page.test.mjs

# Plays a few frames of the built wasm in Node. Needs Node 18 or newer.
smoke: web
	node scripts/smoke.mjs

serve: web
	cd dist && python3 -m http.server 8080

clean:
	rm -rf dist
