package game

import (
	"math"
	"testing"
)

// autopilot is a small bot: it drops a present when a chimney is about to pass
// under the falling present and flies out of the way of Grinches. It exists to prove that a night
// can be won with ordinary play, so a change that makes the game impossible
// fails a test instead of a player.
func autopilot(g *Game) Input {
	in := Input{}
	sx := g.sleighWorldX()

	// A present keeps the sleigh's forward speed while it falls, so it lands ahead of
	// where it was let go. Drop when a chimney is exactly that far ahead.
	for _, h := range g.houses {
		if h.delivered {
			continue
		}
		fall := math.Sqrt(2 * (h.chimneyTop() - (g.sleighY + 30)) / gravity)
		centre := h.x + h.chimneyX + h.chimneyW/2
		if math.Abs(centre-sx-g.Speed()*fall) < g.Speed()*0.008+1 {
			in.Drop = true
		}
	}

	// Dodge: when a Grinch is close ahead, move to the height whose nearest threat is farthest away.
	threats := 0
	best, bestGap := g.sleighY, -1.0
	for y := sleighMinY; y <= sleighMaxY; y += 10 {
		gap := math.Inf(1)
		for _, hz := range g.hazards {
			if ahead := hz.x - sx; ahead > -40 && ahead < 520 {
				gap = math.Min(gap, math.Abs(hz.y-y))
			}
		}
		if gap > bestGap || (gap == bestGap && math.Abs(y-g.sleighY) < math.Abs(best-g.sleighY)) {
			best, bestGap = y, gap
		}
	}
	for _, hz := range g.hazards {
		if ahead := hz.x - sx; ahead > -40 && ahead < 520 && math.Abs(hz.y-g.sleighY) < 90 {
			threats++
		}
	}
	if threats > 0 {
		if best < g.sleighY-8 {
			in.Up = true
		} else if best > g.sleighY+8 {
			in.Down = true
		}
	}
	return in
}

func TestAnOrdinaryPlayerCanReachMidnight(t *testing.T) {
	won := 0
	for seed := uint64(1); seed <= 20; seed++ {
		g := New(seed)
		for g.phase == Playing {
			g.Step(0.016, autopilot(g))
		}
		if g.phase == Won {
			won++
		}
		if g.phase == Won && g.delivered < 10 {
			t.Fatalf("seed %d: reached midnight with only %d deliveries", seed, g.delivered)
		}
	}
	// The bot never fights back and dodges crudely, so a clear minority of wins is the bar.
	if won < 4 {
		t.Fatalf("the autopilot won only %d of 20 nights, the game is too hard", won)
	}
}

func TestDoingNothingDoesNotWin(t *testing.T) {
	for seed := uint64(1); seed <= 10; seed++ {
		g := New(seed)
		for g.phase == Playing {
			g.Step(0.016, Input{})
		}
		if g.phase == Won && g.delivered > 0 {
			t.Fatalf("seed %d: delivered %d presents without dropping any", seed, g.delivered)
		}
	}
}
