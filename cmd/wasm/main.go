//go:build js && wasm

// Command wasm exposes the game to the page. The page calls newGame(seed), setBest(score) with
// the best score of earlier nights, and setViewWidth(w) when the window changes, and step(dt, up, down, drop) once per frame; step returns the view as JSON.
package main

import (
	"encoding/json"
	"syscall/js"

	"github.com/lazy-ants/midnight-sleigh/internal/game"
)

func main() {
	var g *game.Game

	js.Global().Set("newGame", js.FuncOf(func(_ js.Value, args []js.Value) any {
		g = game.New(uint64(args[0].Float()))
		return nil
	}))
	js.Global().Set("setBest", js.FuncOf(func(_ js.Value, args []js.Value) any {
		if g != nil {
			g.SetBest(int(args[0].Float()))
		}
		return nil
	}))
	js.Global().Set("setViewWidth", js.FuncOf(func(_ js.Value, args []js.Value) any {
		if g != nil {
			g.SetViewWidth(args[0].Float())
		}
		return nil
	}))
	js.Global().Set("step", js.FuncOf(func(_ js.Value, args []js.Value) any {
		if g == nil {
			return "{}"
		}
		g.Step(args[0].Float(), game.Input{Up: args[1].Bool(), Down: args[2].Bool(), Drop: args[3].Bool()})
		out, err := json.Marshal(g.View())
		if err != nil {
			return "{}"
		}
		return string(out)
	}))

	js.Global().Call("onGameReady")
	select {} // keep the runtime alive for the callbacks above
}
