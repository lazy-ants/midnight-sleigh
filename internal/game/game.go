// Package game is the rules of Midnight Sleigh: a night flight over a snowy
// village in the last 90 seconds before the New Year. It has no rendering and
// no clock of its own; the caller feeds it time steps and input, so the same
// seed and the same input always give the same game.
package game

import (
	"math"
	"math/rand/v2"
)

// Playfield size in pixels. The renderer scales it to the window.
const (
	Width   = 960.0
	Height  = 540.0
	GroundY = 480.0
)

const (
	// Duration is how long the night lasts, in seconds of play.
	Duration = 90.0
	// MaxLives is the number of hits the sleigh survives.
	MaxLives = 5
	// MaxAmmo is the size of the sack of presents.
	MaxAmmo = 8

	sleighScreenX = 220.0
	sleighMinY    = 70.0
	sleighMaxY    = 300.0
	sleighSpeedY  = 260.0
	gravity       = 520.0
	maxStep       = 0.05 // longest time step accepted, so a stalled tab cannot teleport the sleigh
	dropCooldown  = 0.4
	ammoRegen     = 2.5 // seconds to refill one present
	hitInvulnTime = 1.6
	chimneyHeight = 28.0
	presentRadius = 6.0
	hazardHitDist = 30.0 // sleigh body radius used for hazard collisions
	grinchRadius  = 26.0
	grinchCentreY = GroundY - 36.0 // the centre of a Grinch standing on the snow
	jumpGravity   = 900.0
)

// Phase is where the game is in its life.
type Phase string

const (
	Playing Phase = "playing"
	Won     Phase = "won"
	Lost    Phase = "lost"
)

// Input is what the player is doing right now.
type Input struct {
	Up, Down bool
	// Drop asks for a present. It is honoured at most once per cooldown.
	Drop bool
}

// Event is something the renderer may want to celebrate. Events live for one step.
type Event struct {
	Kind   string  `json:"kind"` // "delivery", "perfect", "miss", "hit", "grinch", "drop"
	X      float64 `json:"x"`    // screen position
	Y      float64 `json:"y"`
	Points int     `json:"points,omitempty"`
}

type house struct {
	x, w, h   float64 // world x of the left wall, width, wall height
	chimneyX  float64 // offset of the chimney's left edge from x
	chimneyW  float64
	delivered bool
}

func (h house) roofY() float64      { return GroundY - h.h }
func (h house) chimneyTop() float64 { return h.roofY() - chimneyHeight }

type present struct{ x, y, vx, vy float64 }

// hazard is the Grinch. He runs along the snow towards the sleigh and, when he
// is close enough to arrive under it at the top of his jump, leaps.
type hazard struct {
	x, y, vx float64 // world x, centre y, ground speed in world pixels per second
	vy       float64
	r        float64
	jumped   bool
}

// Game is one run of the night.
type Game struct {
	rng *rand.Rand

	phase                       Phase
	t                           float64
	cam                         float64 // world x of the left screen edge
	sleighY                     float64
	sleighVY                    float64
	cooldown                    float64
	ammo                        float64
	invuln                      float64
	lives                       int
	score                       int
	combo                       int
	best                        int
	delivered, missed, grinches int

	nextHouseX float64
	nextHazard float64
	houses     []house
	presents   []present
	hazards    []hazard
	events     []Event
}

// New starts a game. The same seed always gives the same village.
func New(seed uint64) *Game {
	g := &Game{
		rng:     rand.New(rand.NewPCG(seed, seed^0x9e3779b97f4a7c15)),
		phase:   Playing,
		sleighY: 160,
		lives:   MaxLives,
		ammo:    MaxAmmo,
	}
	g.nextHouseX = 700 // a quiet stretch before the first roof
	g.nextHazard = 5
	g.fill()
	return g
}

// Speed is how fast the village scrolls past, in pixels per second. The night
// gets faster as midnight approaches.
func (g *Game) Speed() float64 { return 180 + 130*math.Min(g.t/Duration, 1) }

// Wind is the sideways acceleration on a falling present, in pixels per second squared.
func (g *Game) Wind() float64 {
	return 55*math.Sin(g.t*0.5) + 35*math.Sin(g.t*1.3+1)
}

func (g *Game) sleighWorldX() float64 { return g.cam + sleighScreenX }

// Multiplier is the score multiplier for the current combo, from 1 to 5.
func (g *Game) Multiplier() int { return 1 + min(g.combo/2, 4) }

// Step advances the game by dt seconds.
func (g *Game) Step(dt float64, in Input) {
	g.events = g.events[:0]
	if g.phase != Playing || dt <= 0 {
		return
	}
	dt = math.Min(dt, maxStep)

	g.t += dt
	g.cam += g.Speed() * dt
	g.invuln = math.Max(0, g.invuln-dt)
	g.cooldown = math.Max(0, g.cooldown-dt)
	g.ammo = math.Min(MaxAmmo, g.ammo+dt/ammoRegen)

	g.moveSleigh(dt, in)
	if in.Drop {
		g.drop()
	}
	g.stepPresents(dt)
	g.stepHazards(dt)
	g.fill()
	g.cull()

	if g.phase == Playing && g.t >= Duration {
		g.phase = Won
		g.score += g.lives * 500
	}
	if g.score > g.best {
		g.best = g.score
	}
}

func (g *Game) moveSleigh(dt float64, in Input) {
	g.sleighVY = 0
	if in.Up && !in.Down {
		g.sleighVY = -sleighSpeedY
	} else if in.Down && !in.Up {
		g.sleighVY = sleighSpeedY
	}
	g.sleighY = math.Min(sleighMaxY, math.Max(sleighMinY, g.sleighY+g.sleighVY*dt))
}

func (g *Game) drop() {
	if g.cooldown > 0 || g.ammo < 1 {
		return
	}
	g.cooldown = dropCooldown
	g.ammo--
	g.presents = append(g.presents, present{x: g.sleighWorldX(), y: g.sleighY + 30, vx: g.Speed()})
	g.emit("drop", sleighScreenX, g.sleighY+30, 0)
}

func (g *Game) stepPresents(dt float64) {
	wind := g.Wind()
	alive := g.presents[:0]
	for _, p := range g.presents {
		p.vx += wind * dt
		p.vy += gravity * dt
		p.x += p.vx * dt
		p.y += p.vy * dt
		if g.landed(p) {
			continue
		}
		if g.winOver(p) {
			continue
		}
		alive = append(alive, p)
	}
	g.presents = alive
}

// landed resolves a present against the houses and the ground. It reports
// whether the present is gone.
func (g *Game) landed(p present) bool {
	for i := range g.houses {
		h := &g.houses[i]
		if p.x < h.x || p.x > h.x+h.w {
			continue
		}
		left, right := h.x+h.chimneyX, h.x+h.chimneyX+h.chimneyW
		if p.y >= h.chimneyTop() && p.x >= left && p.x <= right {
			if !h.delivered {
				g.deliver(h, p, (p.x-left)/h.chimneyW)
			}
			return true
		}
		if p.y >= h.roofY() {
			g.miss(p)
			return true
		}
	}
	if p.y >= GroundY {
		g.miss(p)
		return true
	}
	return false
}

func (g *Game) deliver(h *house, p present, across float64) {
	h.delivered = true
	perfect := math.Abs(across-0.5) < 0.2
	points := 100
	kind := "delivery"
	if perfect {
		points += 50
		kind = "perfect"
		g.ammo = math.Min(MaxAmmo, g.ammo+3)
	} else {
		g.ammo = math.Min(MaxAmmo, g.ammo+2)
	}
	points *= g.Multiplier()
	g.combo++
	g.delivered++
	g.score += points
	g.emit(kind, p.x-g.cam, h.chimneyTop(), points)
}

func (g *Game) miss(p present) {
	g.combo = 0
	g.missed++
	g.emit("miss", p.x-g.cam, math.Min(p.y, GroundY), 0)
}

// winOver lets a present melt the Grinch's heart: he floats away happy.
func (g *Game) winOver(p present) bool {
	for i, h := range g.hazards {
		if math.Hypot(h.x-p.x, h.y-p.y) < h.r+presentRadius {
			g.hazards = append(g.hazards[:i], g.hazards[i+1:]...)
			g.grinches++
			g.score += 25
			g.emit("grinch", h.x-g.cam, h.y, 25)
			return true
		}
	}
	return false
}

func (g *Game) stepHazards(dt float64) {
	g.nextHazard -= dt
	if g.nextHazard <= 0 {
		// Gaps shrink from about 3.6 s to 1.9 s over the night.
		g.nextHazard = 3.6 - 1.7*math.Min(g.t/Duration, 1) + g.rng.Float64()*0.8
		g.hazards = append(g.hazards, hazard{
			x:  g.cam + Width + 60,
			y:  grinchCentreY,
			vx: -(70 + g.rng.Float64()*90),
			r:  grinchRadius,
		})
	}
	sx, sy := g.sleighWorldX(), g.sleighY
	for i := range g.hazards {
		h := &g.hazards[i]
		h.x += h.vx * dt
		g.leap(h)
		if h.jumped {
			h.vy += jumpGravity * dt
			h.y += h.vy * dt
			if h.y >= grinchCentreY && h.vy > 0 {
				h.y, h.vy = grinchCentreY, 0 // landed, and keeps running
			}
		}
		if g.invuln == 0 && math.Hypot(h.x-sx, h.y-sy) < h.r+hazardHitDist {
			g.hit(h.x-g.cam, h.y)
			h.x = g.cam - 1000 // gone; culled below
		}
	}
}

// leap makes a Grinch jump once, at the moment that lets him reach the sleigh's
// current height just as he is below it. Moving the sleigh after he has leapt
// is how the player dodges.
func (g *Game) leap(h *hazard) {
	if h.jumped {
		return
	}
	rise := grinchCentreY - g.sleighY
	if rise <= 0 {
		return
	}
	speed := math.Sqrt(2 * jumpGravity * rise)
	toApex := speed / jumpGravity
	closing := g.Speed() - h.vx // how fast he approaches the sleigh on the screen
	if h.x-g.sleighWorldX() <= closing*toApex {
		h.jumped = true
		h.vy = -speed
	}
}

func (g *Game) hit(x, y float64) {
	g.lives--
	g.combo = 0
	g.invuln = hitInvulnTime
	g.emit("hit", x, y, 0)
	if g.lives <= 0 {
		g.phase = Lost
	}
}

// fill makes houses until there are enough to cover the screen and a bit more.
func (g *Game) fill() {
	for g.nextHouseX < g.cam+Width+400 {
		w := 90 + g.rng.Float64()*60
		// The chimney narrows from 36 to 24 pixels as the night goes on.
		cw := 36 - 12*math.Min(g.t/Duration, 1)
		g.houses = append(g.houses, house{
			x:        g.nextHouseX,
			w:        w,
			h:        60 + g.rng.Float64()*70,
			chimneyX: 12 + g.rng.Float64()*(w-24-cw),
			chimneyW: cw,
		})
		g.nextHouseX += w + 40 + g.rng.Float64()*100
	}
}

func (g *Game) cull() {
	keep := g.houses[:0]
	for _, h := range g.houses {
		if h.x+h.w > g.cam-100 {
			keep = append(keep, h)
		}
	}
	g.houses = keep
	hz := g.hazards[:0]
	for _, h := range g.hazards {
		if h.x > g.cam-100 {
			hz = append(hz, h)
		}
	}
	g.hazards = hz
}

func (g *Game) emit(kind string, x, y float64, points int) {
	g.events = append(g.events, Event{Kind: kind, X: x, Y: y, Points: points})
}
