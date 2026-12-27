package game

import "math"

// View is everything the renderer needs, in screen coordinates.
type View struct {
	Phase      Phase       `json:"phase"`
	Time       float64     `json:"time"` // seconds played
	Left       float64     `json:"left"` // seconds until midnight
	Score      int         `json:"score"`
	Best       int         `json:"best"`
	NewBest    bool        `json:"newBest"` // the score beats the best of earlier nights (and there was one)
	Combo      int         `json:"combo"`
	Multiplier int         `json:"multiplier"`
	Lives      int         `json:"lives"`
	Ammo       int         `json:"ammo"`
	Delivered  int         `json:"delivered"`
	Missed     int         `json:"missed"`
	Grinches   int         `json:"grinches"`
	Perfect    int         `json:"perfect"`
	BestCombo  int         `json:"bestCombo"`
	Scroll     float64     `json:"scroll"` // world x of the left edge, for parallax
	SleighY    float64     `json:"sleighY"`
	SleighVY   float64     `json:"sleighVY"`
	Invuln     float64     `json:"invuln"`
	Houses     []HouseView `json:"houses"`
	Presents   []Point     `json:"presents"`
	Hazards    []Point     `json:"hazards"`
	Events     []Event     `json:"events"`
}

// Point is a position on screen.
type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// HouseView is one house on screen.
type HouseView struct {
	X         float64 `json:"x"`
	W         float64 `json:"w"`
	H         float64 `json:"h"`
	ChimneyX  float64 `json:"chimneyX"`
	ChimneyW  float64 `json:"chimneyW"`
	Delivered bool    `json:"delivered"`
}

// View returns the current state for drawing.
func (g *Game) View() View {
	v := View{
		Phase: g.phase, Time: g.t, Left: math.Max(0, Duration-g.t),
		Score: g.score, Best: g.best, NewBest: g.startBest > 0 && g.score > g.startBest, Combo: g.combo, Multiplier: g.Multiplier(),
		Lives: g.lives, Ammo: int(g.ammo), Delivered: g.delivered, Missed: g.missed, Grinches: g.grinches, Perfect: g.perfect, BestCombo: g.bestCombo,
		Scroll: g.cam, SleighY: g.sleighY, SleighVY: g.sleighVY, Invuln: g.invuln,
		Houses: []HouseView{}, Presents: []Point{}, Hazards: []Point{}, Events: append([]Event{}, g.events...),
	}
	for _, h := range g.houses {
		if h.x-g.cam > g.viewW || h.x+h.w-g.cam < 0 {
			continue
		}
		v.Houses = append(v.Houses, HouseView{X: h.x - g.cam, W: h.w, H: h.h, ChimneyX: h.chimneyX, ChimneyW: h.chimneyW, Delivered: h.delivered})
	}
	for _, p := range g.presents {
		v.Presents = append(v.Presents, Point{p.x - g.cam, p.y})
	}
	for _, h := range g.hazards {
		v.Hazards = append(v.Hazards, Point{h.x - g.cam, h.y})
	}
	return v
}
