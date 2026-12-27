package game

import (
	"reflect"
	"testing"
)

// quiet returns a game with no houses and no hazards, so a test can place exactly what it needs.
func quiet() *Game {
	g := New(1)
	g.houses = nil
	g.hazards = nil
	g.nextHouseX = 1e9
	g.nextHazard = 1e9
	return g
}

// roof puts a house under the sleigh's drop line: chimney spans world x 500..530.
func roof(g *Game) {
	g.houses = []house{{x: 450, w: 120, h: 100, chimneyX: 50, chimneyW: 30}}
}

func TestPresentThroughTheChimneyScores(t *testing.T) {
	g := quiet()
	roof(g)
	g.presents = []present{{x: 505, y: g.houses[0].chimneyTop() - 1}} // off-centre, inside
	g.stepPresents(0.05)
	if g.score != 100 || g.combo != 1 || g.delivered != 1 || !g.houses[0].delivered {
		t.Fatalf("score=%d combo=%d delivered=%d", g.score, g.combo, g.delivered)
	}
	if len(g.presents) != 0 {
		t.Fatal("the present should be gone")
	}
}

func TestPerfectDeliveryBonusAndRestock(t *testing.T) {
	g := quiet()
	roof(g)
	g.ammo = 2
	g.presents = []present{{x: 515, y: g.houses[0].chimneyTop() - 1}} // dead centre
	g.stepPresents(0.05)
	if g.score != 150 {
		t.Fatalf("score = %d, want 150", g.score)
	}
	if g.ammo != 5 {
		t.Fatalf("ammo = %v, want 5 (2 + 3 back from the elves)", g.ammo)
	}
	if got := g.events[len(g.events)-1].Kind; got != "perfect" {
		t.Fatalf("event = %q", got)
	}
}

func TestComboRaisesTheMultiplier(t *testing.T) {
	g := quiet()
	g.combo = 4
	if g.Multiplier() != 3 {
		t.Fatalf("multiplier = %d, want 3", g.Multiplier())
	}
	g.combo = 99
	if g.Multiplier() != 5 {
		t.Fatalf("multiplier = %d, want the cap of 5", g.Multiplier())
	}
	roof(g)
	g.combo = 2 // multiplier 2
	g.presents = []present{{x: 505, y: g.houses[0].chimneyTop() - 1}}
	g.stepPresents(0.05)
	if g.score != 200 {
		t.Fatalf("score = %d, want 200", g.score)
	}
}

func TestRoofMissBreaksTheCombo(t *testing.T) {
	g := quiet()
	roof(g)
	g.combo = 3
	g.presents = []present{{x: 470, y: g.houses[0].roofY() - 1}} // beside the chimney
	g.stepPresents(0.05)
	if g.combo != 0 || g.missed != 1 || g.score != 0 {
		t.Fatalf("combo=%d missed=%d score=%d", g.combo, g.missed, g.score)
	}
}

func TestGroundMissBreaksTheCombo(t *testing.T) {
	g := quiet()
	g.combo = 2
	g.presents = []present{{x: 100, y: GroundY - 1, vy: 100}}
	g.stepPresents(0.05)
	if g.combo != 0 || g.missed != 1 {
		t.Fatalf("combo=%d missed=%d", g.combo, g.missed)
	}
}

func TestSecondPresentInTheSameChimneyScoresNothing(t *testing.T) {
	g := quiet()
	roof(g)
	g.houses[0].delivered = true
	g.presents = []present{{x: 515, y: g.houses[0].chimneyTop() - 1}}
	g.stepPresents(0.05)
	if g.score != 0 || g.combo != 0 {
		t.Fatalf("score=%d combo=%d", g.score, g.combo)
	}
	if len(g.presents) != 0 {
		t.Fatal("the present should still be used up")
	}
}

func TestDropIsLimitedByCooldownAndAmmo(t *testing.T) {
	g := quiet()
	g.Step(0.016, Input{Drop: true})
	g.Step(0.016, Input{Drop: true}) // still cooling down
	if len(g.presents) != 1 {
		t.Fatalf("presents = %d, want 1", len(g.presents))
	}
	g.cooldown, g.ammo = 0, 0.5
	g.Step(0.016, Input{Drop: true})
	if len(g.presents) != 1 {
		t.Fatalf("an empty sack must not drop anything, presents = %d", len(g.presents))
	}
}

func TestAmmoRefillsOverTime(t *testing.T) {
	g := quiet()
	g.ammo = 0
	for range 100 { // 5 seconds
		g.Step(0.05, Input{})
	}
	if int(g.ammo) != 2 {
		t.Fatalf("ammo = %v, want 2 after 5 s", g.ammo)
	}
}

func TestHazardCostsALifeThenGivesGrace(t *testing.T) {
	g := quiet()
	g.hazards = []hazard{{x: g.sleighWorldX() + 5, y: g.sleighY, r: 16}}
	g.combo = 4
	g.Step(0.016, Input{})
	if g.lives != MaxLives-1 || g.combo != 0 || g.invuln <= 0 {
		t.Fatalf("lives=%d combo=%d invuln=%v", g.lives, g.combo, g.invuln)
	}
	g.hazards = []hazard{{x: g.sleighWorldX(), y: g.sleighY, r: 16}}
	g.Step(0.016, Input{})
	if g.lives != MaxLives-1 {
		t.Fatalf("a hit during the grace period must not count, lives=%d", g.lives)
	}
}

func TestLosingTheLastLifeEndsTheNight(t *testing.T) {
	g := quiet()
	g.lives = 1
	g.hazards = []hazard{{x: g.sleighWorldX(), y: g.sleighY, r: 16}}
	g.Step(0.016, Input{})
	if g.phase != Lost {
		t.Fatalf("phase = %q", g.phase)
	}
	before := g.t
	g.Step(0.016, Input{})
	if g.t != before {
		t.Fatal("a lost game must not advance")
	}
}

func TestPresentWinsOverTheGrinch(t *testing.T) {
	g := quiet()
	g.hazards = []hazard{{x: 800, y: 200, r: 16}}
	g.presents = []present{{x: 800, y: 205}}
	g.stepPresents(0.001)
	if len(g.hazards) != 0 || g.score != 25 || g.grinches != 1 {
		t.Fatalf("hazards=%d score=%d grinches=%d", len(g.hazards), g.score, g.grinches)
	}
}

func TestReachingMidnightWinsWithALifeBonus(t *testing.T) {
	g := quiet()
	g.t = Duration - 0.01
	g.lives = 3
	g.Step(0.05, Input{})
	if g.phase != Won || g.score != 1500 {
		t.Fatalf("phase=%q score=%d", g.phase, g.score)
	}
	g.Step(0.05, Input{})
	if g.score != 1500 {
		t.Fatal("the bonus must be paid once")
	}
}

func TestSleighStaysInTheSky(t *testing.T) {
	g := quiet()
	for range 200 {
		g.Step(0.05, Input{Up: true})
	}
	if g.sleighY != sleighMinY {
		t.Fatalf("y = %v, want %v", g.sleighY, sleighMinY)
	}
	for range 400 {
		g.Step(0.05, Input{Down: true})
	}
	if g.sleighY != sleighMaxY {
		t.Fatalf("y = %v, want %v", g.sleighY, sleighMaxY)
	}
	y := g.sleighY
	g.Step(0.05, Input{Up: true, Down: true})
	if g.sleighY != y {
		t.Fatal("up and down together must cancel out")
	}
}

func TestALongStallIsCappedToOneShortStep(t *testing.T) {
	g := quiet()
	g.Step(60, Input{})
	if g.t != maxStep {
		t.Fatalf("t = %v, want %v", g.t, maxStep)
	}
}

func TestSameSeedSameNight(t *testing.T) {
	run := func(seed uint64) View {
		g := New(seed)
		for i := range 600 {
			g.Step(0.016, Input{Down: i%90 < 30, Up: i%90 >= 60, Drop: i%25 == 0})
		}
		return g.View()
	}
	if !reflect.DeepEqual(run(7), run(7)) {
		t.Fatal("the same seed must give the same game")
	}
	if reflect.DeepEqual(run(7).Houses, run(8).Houses) {
		t.Fatal("different seeds should give different villages")
	}
}

func TestVillageAlwaysCoversTheScreen(t *testing.T) {
	g := New(3)
	for range 1800 {
		g.Step(0.05, Input{})
		if g.phase != Playing {
			break
		}
		if last := g.houses[len(g.houses)-1]; last.x < g.cam+Width {
			t.Fatalf("t=%.1f: the last house starts at %.0f, screen ends at %.0f", g.t, last.x, g.cam+Width)
		}
	}
}

func TestEveryChimneyFitsInsideItsHouse(t *testing.T) {
	g := New(11)
	for range 3000 {
		g.Step(0.05, Input{})
		for _, h := range g.houses {
			if h.chimneyX < 0 || h.chimneyX+h.chimneyW > h.w {
				t.Fatalf("chimney %v+%v sticks out of a house %v wide", h.chimneyX, h.chimneyW, h.w)
			}
		}
	}
}

func TestViewUsesScreenCoordinates(t *testing.T) {
	g := quiet()
	g.cam = 1000
	g.houses = []house{{x: 1100, w: 100, h: 80, chimneyX: 10, chimneyW: 30}, {x: 5000, w: 100, h: 80, chimneyW: 30}}
	g.presents = []present{{x: 1300, y: 50}}
	v := g.View()
	if len(v.Houses) != 1 || v.Houses[0].X != 100 {
		t.Fatalf("houses = %+v", v.Houses)
	}
	if v.Presents[0].X != 300 {
		t.Fatalf("present x = %v", v.Presents[0].X)
	}
}

func TestGrinchesFlyInFromTheFront(t *testing.T) {
	g := New(5)
	g.houses, g.nextHouseX = nil, 1e9
	g.nextHazard = 0
	g.Step(0.016, Input{})
	if len(g.hazards) != 1 {
		t.Fatalf("hazards = %d", len(g.hazards))
	}
	h := g.hazards[0]
	if h.x < g.cam+Width || h.vx >= 0 {
		t.Fatalf("x=%v vx=%v: a Grinch must start beyond the right edge and fly left", h.x, h.vx)
	}
	if h.y < grinchMinY || h.y > grinchMaxY {
		t.Fatalf("y = %v, outside the flying band", h.y)
	}
}

func TestGrinchDriftsTowardsTheSleighHeight(t *testing.T) {
	g := quiet()
	g.sleighY = 100
	g.hazards = []hazard{{x: g.sleighWorldX() + 800, y: 350, vx: -100, r: grinchRadius}}
	g.Step(0.5, Input{}) // capped to one short step, then a few more
	for range 20 {
		g.Step(0.05, Input{})
	}
	if y := g.hazards[0].y; y >= 350 || y <= 100 {
		t.Fatalf("y = %v, want it to have moved up from 350 without overshooting", y)
	}
}

func TestGrinchHitsASleighThatStaysPut(t *testing.T) {
	g := quiet()
	g.hazards = []hazard{{x: g.sleighWorldX() + 900, y: g.sleighY, vx: -100, r: grinchRadius}}
	for range 800 {
		g.Step(0.01, Input{})
	}
	if g.lives != MaxLives-1 {
		t.Fatalf("lives = %d, a Grinch flying straight at a still sleigh must connect", g.lives)
	}
}

func TestSleighDodgesByChangingHeight(t *testing.T) {
	g := quiet()
	g.sleighY = 100
	g.hazards = []hazard{{x: g.sleighWorldX() + 900, y: 100, vx: -100, r: grinchRadius}}
	for range 800 {
		g.Step(0.01, Input{Down: true})
	}
	if g.lives != MaxLives {
		t.Fatalf("lives = %d, diving away should dodge him", g.lives)
	}
}

func TestPresentOnAGrinchWinsHimOver(t *testing.T) {
	g := quiet()
	g.hazards = []hazard{{x: 700, y: 300, vx: -100, r: grinchRadius}}
	g.presents = []present{{x: 700, y: 285}}
	g.stepPresents(0.001)
	if len(g.hazards) != 0 || g.grinches != 1 {
		t.Fatalf("hazards=%d grinches=%d", len(g.hazards), g.grinches)
	}
}

func TestWideScreenGetsAVillageThatReachesItsEdge(t *testing.T) {
	g := New(2)
	g.SetViewWidth(1400)
	if last := g.houses[len(g.houses)-1]; last.x < g.cam+1400 {
		t.Fatalf("last house at %.0f, screen ends at %.0f", last.x, g.cam+1400)
	}
	for range 400 {
		g.Step(0.05, Input{})
		if g.phase != Playing {
			break
		}
		if last := g.houses[len(g.houses)-1]; last.x < g.cam+1400 {
			t.Fatalf("t=%.1f: gap at the right edge", g.t)
		}
	}
}

func TestGrinchesAppearBeyondAWideScreensEdge(t *testing.T) {
	g := quiet()
	g.SetViewWidth(1400)
	g.nextHazard = 0
	g.Step(0.016, Input{})
	if h := g.hazards[0]; h.x < g.cam+1400 {
		t.Fatalf("a Grinch popped in at %.0f on a screen ending at %.0f", h.x, g.cam+1400)
	}
}

func TestViewWidthIsClamped(t *testing.T) {
	g := New(1)
	g.SetViewWidth(100)
	if g.viewW != Width {
		t.Fatalf("viewW = %v, want the minimum %v", g.viewW, Width)
	}
	g.SetViewWidth(1e6)
	if g.viewW != MaxViewWidth {
		t.Fatalf("viewW = %v, want the maximum %v", g.viewW, MaxViewWidth)
	}
}

func TestViewShowsHousesOnlyWithinTheScreenWidth(t *testing.T) {
	g := quiet()
	g.cam = 1000
	g.houses = []house{{x: 2300, w: 100, h: 80, chimneyW: 30}} // 1300 px right of the left edge
	if n := len(g.View().Houses); n != 0 {
		t.Fatalf("a standard screen should not list a house 1300 px away, got %d", n)
	}
	g.SetViewWidth(1400)
	if n := len(g.View().Houses); n != 1 {
		t.Fatalf("a 1400 px wide screen should list it, got %d", n)
	}
}

func TestTheNightKeepsCountOfPerfectDeliveriesAndTheLongestChain(t *testing.T) {
	g := quiet()
	drop := func(x float64) {
		g.houses = []house{{x: 450, w: 120, h: 100, chimneyX: 50, chimneyW: 30}}
		g.presents = []present{{x: x, y: g.houses[0].chimneyTop() - 1}}
		g.stepPresents(0.05)
	}
	drop(515) // dead centre
	drop(505) // inside, off centre
	drop(515)
	if v := g.View(); v.Perfect != 2 || v.BestCombo != 3 || v.Delivered != 3 {
		t.Fatalf("perfect=%d bestCombo=%d delivered=%d, want 2, 3, 3", v.Perfect, v.BestCombo, v.Delivered)
	}
	// A miss ends the chain but the best one stays; a shorter chain afterwards does not lower it.
	g.presents = []present{{x: 5000, y: GroundY + 1}}
	g.stepPresents(0.05)
	drop(515)
	if v := g.View(); v.Perfect != 3 || v.BestCombo != 3 || g.combo != 1 {
		t.Fatalf("perfect=%d bestCombo=%d combo=%d, want 3, 3, 1", v.Perfect, v.BestCombo, g.combo)
	}
	if v := New(1).View(); v.Perfect != 0 || v.BestCombo != 0 {
		t.Fatalf("a new night starts from zero: %d, %d", v.Perfect, v.BestCombo)
	}
}

func TestNewBestOnlyWhenAnEarlierNightIsBeaten(t *testing.T) {
	g := quiet()
	if g.View().NewBest {
		t.Fatal("a fresh night is not a record")
	}
	g.score = 500
	if g.View().NewBest {
		t.Fatal("the first night ever has nothing to beat, so there is no record banner")
	}
	g.SetBest(800)
	if v := g.View(); v.NewBest || v.Best != 800 {
		t.Fatalf("500 does not beat 800: newBest=%v best=%d", v.NewBest, v.Best)
	}
	g.score = 800
	if g.View().NewBest {
		t.Fatal("equal is not a record")
	}
	g.score = 801
	if v := g.View(); !v.NewBest {
		t.Fatal("801 beats 800")
	}
	g.SetBest(-5)
	if g.startBest != 0 {
		t.Fatalf("a negative best is treated as none, got %d", g.startBest)
	}
}

func TestAFinishedNightStaysFrozen(t *testing.T) {
	for _, phase := range []Phase{Won, Lost} {
		g := quiet()
		roof(g)
		g.phase = phase
		g.score, g.ammo, g.lives = 1234, 3, 2
		before := g.View()
		before.Events = nil
		for i := 0; i < 120; i++ {
			g.Step(0.016, Input{Up: true, Drop: true})
		}
		after := g.View()
		if len(after.Events) != 0 {
			t.Fatalf("%s: a finished night emits no events, got %v", phase, after.Events)
		}
		after.Events = nil
		if !reflect.DeepEqual(before, after) {
			t.Fatalf("%s: the view changed after the end of the night:\n before %+v\n after  %+v", phase, before, after)
		}
		if len(g.presents) != 0 {
			t.Fatalf("%s: a present was dropped after the end", phase)
		}
	}
}
