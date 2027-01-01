"use strict";
// Rendering, input and sound for Midnight Sleigh. All rules live in the Go
// module (compiled to WebAssembly); this file only draws the view it returns.

// The playfield is 960x540 and always fully visible. A wider window shows more of
// the village to the right (W grows); a taller one shows more sky above (extra).
let W = 960, H = 540, extra = 0;
const WH = 540, GROUND = 480, SLEIGH_X = 220, GRAVITY = 520;
const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");
const overlay = document.getElementById("overlay");
const goButton = document.getElementById("go");

// A browser that blocks site data throws on any use of localStorage. The game goes on without it.
function load(key) { try { return localStorage.getItem(key); } catch { return null; } }
function save(key, value) { try { localStorage.setItem(key, value); } catch { /* not stored */ } }

let view = null;
let scale = 1;
function measureSafeAreas() {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;left:0;top:0;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  padT = parseFloat(cs.paddingTop) || 0; padR = parseFloat(cs.paddingRight) || 0;
  padB = parseFloat(cs.paddingBottom) || 0; padL = parseFloat(cs.paddingLeft) || 0;
  probe.remove();
}
let sized = "";
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), cw = document.documentElement.clientWidth || window.innerWidth, ch = document.documentElement.clientHeight || window.innerHeight;
  sized = `${cw}x${ch}@${window.devicePixelRatio}`;
  canvas.style.width = cw + "px"; canvas.style.height = ch + "px";
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  const aspect = cw / ch;
  if (aspect >= 16 / 9) { H = WH; W = Math.min(1500, WH * aspect); extra = 0; }
  else { W = 960; H = W / aspect; extra = H - WH; }
  scale = canvas.width / W;
  measureSafeAreas();
  if (window.setViewWidth) window.setViewWidth(W);
}
addEventListener("resize", resize);
addEventListener("orientationchange", resize);
document.addEventListener("fullscreenchange", resize);
if (window.visualViewport) window.visualViewport.addEventListener("resize", resize);
let running = false;
let last = 0;
let t = 0; // wall-clock seconds, for animation only
const keys = new Map(); // what is held down: physical key -> its name from keyName()
let pointerY = null;
let dropQueued = false;
let paused = false; // set while the night waits, for example in a background tab
let padUp = false, padDown = false, padDrop = false; // the on-screen buttons on touch screens
let padL = 0, padR = 0, padT = 0, padB = 0; // safe areas (notch, home bar) in CSS pixels
const touchUI = window.matchMedia("(pointer: coarse)").matches;
const portraitOnPhone = window.matchMedia("(pointer: coarse) and (orientation: portrait)");
let best = Number(load("midnight-sleigh-best") || 0);
let particles = [];
let popups = [];
let flash = 0;
let shake = 0;
let fireworkTimer = 0;
let shownScore = 0; // the number on screen rolls up towards the real score
let scorePulse = 0; // grows when points arrive, then settles
let lastScore = 0;
let scoreGain = null; // the last award, shown next to the score for a moment

// ---- sound -------------------------------------------------------------
var audio = null;
let muted = load("midnight-sleigh-muted") === "1";
function tone(freq, length, type = "sine", gain = 0.06, delay = 0) {
  if (!audio || muted) return;
  const o = audio.createOscillator(), g = audio.createGain();
  const start = audio.currentTime + delay;
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(gain, start);
  g.gain.exponentialRampToValueAtTime(0.0001, start + length);
  o.connect(g).connect(audio.destination);
  o.start(start); o.stop(start + length);
}
function sound(kind) {
  switch (kind) {
    case "drop": tone(330, 0.08, "triangle", 0.04); break;
    case "delivery": [784, 988, 1175].forEach((f, i) => tone(f, 0.18, "sine", 0.06, i * 0.07)); break;
    case "perfect": [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.22, "sine", 0.07, i * 0.07)); break;
    case "miss": tone(140, 0.15, "square", 0.025); break;
    case "hit": tone(110, 0.35, "sawtooth", 0.07); break;
    case "grinch": tone(520, 0.1, "square", 0.04); tone(390, 0.12, "square", 0.04, 0.08); break;
    case "won": [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.4, "sine", 0.07, i * 0.15)); break;
    case "lost": [392, 330, 262].forEach((f, i) => tone(f, 0.4, "triangle", 0.07, i * 0.2)); break;
  }
}

// ---- particles ---------------------------------------------------------
const CONFETTI = ["#ff5a5f", "#ffd34d", "#4dd0ff", "#7dff7a", "#ff8ad8", "#ffffff"];
function burst(x, y, n, spread = 220, life = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = Math.random() * spread;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life, max: life, c: CONFETTI[i % CONFETTI.length], g: 260 });
  }
}
function firework() {
  const x = 120 + Math.random() * (W - 240), y = 70 + Math.random() * 200;
  burst(x, y, 70, 260, 1.4);
  sound("delivery");
}
const flakes = Array.from({ length: 140 }, () => ({ x: Math.random() * 1500, y: Math.random() * 900 - 360, z: 0.4 + Math.random() * 0.9 }));
const stars = Array.from({ length: 160 }, (_, i) => ({ u: ((i * 197) % 1500) / 1500, v: ((i * 61) % 300) / 300, r: 0.6 + (i % 3) * 0.5, p: i }));

// ---- helpers -----------------------------------------------------------
function hash(n) { n = Math.imul(n ^ (n >>> 15), 2246822507); n = Math.imul(n ^ (n >>> 13), 3266489909); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }
function clock(left) {
  const s = Math.max(0, Math.ceil(left));
  const total = 86400 - s;
  const hh = String(Math.floor(total / 3600) % 24).padStart(2, "0");
  const mm = String(Math.floor(total / 60) % 60).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return left <= 0 ? "00:00:00" : `${hh}:${mm}:${ss}`;
}

// ---- scene -------------------------------------------------------------
function drawSky(scroll) {
  const g = ctx.createLinearGradient(0, -extra, 0, GROUND);
  g.addColorStop(0, "#1a0f7a"); g.addColorStop(0.4, "#5a2fd6"); g.addColorStop(0.75, "#ff5fa2"); g.addColorStop(1, "#ffb347");
  ctx.fillStyle = g; ctx.fillRect(0, -extra, W, WH + extra);
  // aurora ribbons
  for (let k = 0; k < 3; k++) {
    const hue = [150, 180, 290][k];
    const ag = ctx.createLinearGradient(0, 40, 0, 250);
    ag.addColorStop(0, `hsla(${hue},95%,62%,0)`); ag.addColorStop(0.5, `hsla(${hue},100%,60%,.22)`); ag.addColorStop(1, `hsla(${hue},95%,62%,0)`);
    ctx.fillStyle = ag; ctx.beginPath(); ctx.moveTo(0, 40);
    for (let x = 0; x <= W; x += 16) ctx.lineTo(x, 90 + k * 36 + 28 * Math.sin(x * 0.011 + t * 0.5 + k * 2) + 14 * Math.sin(x * 0.027 - t * 0.8));
    for (let x = W; x >= 0; x -= 16) ctx.lineTo(x, 190 + k * 36 + 34 * Math.sin(x * 0.009 + t * 0.4 + k) );
    ctx.closePath(); ctx.fill();
  }
  for (const s of stars) {
    ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 2 + s.p);
    ctx.fillStyle = s.p % 5 === 0 ? "#ffe9a8" : "#fff"; ctx.fillRect(s.u * W, s.v * (300 + extra) - extra, s.r + 0.4, s.r + 0.4);
  }
  ctx.globalAlpha = 1;
  // moon with a glow
  const mx = W - 180, mg = ctx.createRadialGradient(mx, 90, 10, mx, 90, 110);
  mg.addColorStop(0, "rgba(255,246,200,.55)"); mg.addColorStop(1, "rgba(255,246,200,0)");
  ctx.fillStyle = mg; ctx.fillRect(mx - 120, -20 - extra, 240, 220 + extra);
  ctx.fillStyle = "#fff6c8"; ctx.beginPath(); ctx.arc(mx, 90, 34, 0, 7); ctx.fill();
  ctx.fillStyle = "#e9dca0"; ctx.beginPath(); ctx.arc(mx - 10, 80, 6, 0, 7); ctx.arc(mx + 12, 100, 4, 0, 7); ctx.fill();
  hills(scroll * 0.08, "#6a3fd0", 350, 60, 0.011);
  forest(scroll * 0.3, 0.55, "#1d6b5a", 410, 96);
  hills(scroll * 0.2, "#3d2a9a", 420, 40, 0.017);
}
function hills(offset, color, base, amp, freq) {
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, WH);
  for (let x = 0; x <= W; x += 12) ctx.lineTo(x, base - amp * (0.5 + 0.5 * Math.sin((x + offset) * freq)) - amp * 0.3 * Math.sin((x + offset) * freq * 2.7));
  ctx.lineTo(W, WH); ctx.closePath(); ctx.fill();
}
// A row of distant fir trees that drifts slowly behind the village.
function forest(offset, scale, color, base, spacing) {
  const first = Math.floor(offset / spacing) - 1;
  for (let k = first; k < first + W / spacing + 3; k++) {
    const x = k * spacing - offset + hash(k * 31) * 30, h = (50 + hash(k * 17) * 50) * scale * 1.6;
    ctx.fillStyle = color;
    for (let tier = 0; tier < 3; tier++) {
      const ty = base - tier * h * 0.28, tw = h * (0.46 - tier * 0.1);
      ctx.beginPath(); ctx.moveTo(x, ty - h * 0.5); ctx.lineTo(x + tw, ty); ctx.lineTo(x - tw, ty); ctx.closePath(); ctx.fill();
    }
  }
}
function drawGround() {
  const g = ctx.createLinearGradient(0, GROUND, 0, WH);
  g.addColorStop(0, "#ffffff"); g.addColorStop(1, "#bcd4ff");
  ctx.fillStyle = g; ctx.fillRect(0, GROUND, W, WH - GROUND);
  ctx.fillStyle = "#9dbcf0"; ctx.fillRect(0, GROUND + 12, W, 2);
}
const LIGHTS = ["#ff4d6d", "#ffd34d", "#4dd0ff", "#7dff7a", "#ff8ad8"];
// A Christmas tree standing on the snow, with twinkling lights.
function drawTree(x, h, seed) {
  const tiers = 4;
  ctx.fillStyle = "#6b3f1d"; ctx.fillRect(x - 5, GROUND - 12, 10, 14);
  for (let i = 0; i < tiers; i++) {
    const w = h * (0.34 - i * 0.055), top = GROUND - 10 - h * 0.26 * (i + 1) - h * 0.1, bottom = top + h * 0.34;
    const g = ctx.createLinearGradient(x - w, 0, x + w, 0);
    g.addColorStop(0, "#0e7a3f"); g.addColorStop(0.5, "#22c05a"); g.addColorStop(1, "#0b6a38");
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + w, bottom); ctx.lineTo(x - w, bottom); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#f4f8ff"; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + w * 0.45, top + (bottom - top) * 0.45);
    ctx.quadraticCurveTo(x, top + (bottom - top) * 0.3, x - w * 0.45, top + (bottom - top) * 0.45); ctx.closePath(); ctx.fill();
    for (let j = 0; j < 3; j++) {
      const lx = x + (hash(seed + i * 5 + j) - 0.5) * w * 1.4, ly = bottom - 6 - hash(seed + i * 9 + j * 3) * (bottom - top) * 0.5;
      const on = Math.sin(t * 4 + seed + i * 2 + j * 1.7) > -0.3;
      ctx.fillStyle = LIGHTS[(seed + i + j) % LIGHTS.length]; ctx.globalAlpha = on ? 1 : 0.35;
      ctx.beginPath(); ctx.arc(lx, ly, 3, 0, 7); ctx.fill();
      if (on) { ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.arc(lx, ly, 7, 0, 7); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
  }
  const top = GROUND - 10 - h * 0.26 * tiers - h * 0.1;
  ctx.fillStyle = "#ffd34d"; ctx.beginPath();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 4 : 9, a = i * Math.PI / 5 - Math.PI / 2; ctx.lineTo(x + r * Math.cos(a), top + r * Math.sin(a)); }
  ctx.closePath(); ctx.fill();
}
function drawTrees(scroll, houses) {
  const spacing = 130, first = Math.floor(scroll / spacing) - 1;
  for (let k = first; k < first + W / spacing + 3; k++) {
    const x = k * spacing - scroll + 20 + hash(k * 7) * 70;
    if (hash(k * 13) < 0.2) continue;
    if (houses.some(h => x > h.x - 24 && x < h.x + h.w + 24)) continue;
    drawTree(x, 70 + hash(k * 19) * 55, k & 0xffff);
  }
}
function drawHouse(h, scroll) {
  const world = Math.round(scroll + h.x), r = hash(world);
  const wall = ["#c0392b", "#2e86de", "#8e44ad", "#16a085", "#e67e22", "#d63384"][Math.floor(r * 6)];
  const top = GROUND - h.h;
  ctx.fillStyle = wall; ctx.fillRect(h.x, top, h.w, h.h);
  // windows
  ctx.fillStyle = "#fff0a8";
  const cols = Math.max(1, Math.floor(h.w / 45));
  for (let i = 0; i < cols; i++) for (let row = 0; row < Math.floor((h.h - 20) / 38); row++)
    if (hash(world + i * 7 + row * 13) > 0.25) ctx.fillRect(h.x + 12 + i * (h.w - 24) / cols, top + 14 + row * 38, 16, 20);
  ctx.fillStyle = "#2a1a14"; ctx.fillRect(h.x + h.w / 2 - 7, GROUND - 26, 14, 26);
  // chimney
  const cx = h.x + h.chimneyX;
  ctx.fillStyle = "#6e3b30"; ctx.fillRect(cx, top - 28, h.chimneyW, 28);
  ctx.fillStyle = "#2a1410"; ctx.fillRect(cx + 3, top - 28, h.chimneyW - 6, 6);
  ctx.fillStyle = "#f4f8ff"; ctx.fillRect(cx - 3, top - 32, h.chimneyW + 6, 5);
  // snowy roof
  ctx.fillStyle = "#f4f8ff"; ctx.beginPath();
  ctx.roundRect(h.x - 6, top - 9, h.w + 12, 12, 6); ctx.fill();
  // string lights along the roof edge
  for (let x = h.x - 2, i = 0; x < h.x + h.w + 2; x += 14, i++) {
    const on = Math.sin(t * 5 + world + i) > -0.2;
    ctx.fillStyle = LIGHTS[(i + world) % LIGHTS.length]; ctx.globalAlpha = on ? 1 : 0.3;
    ctx.beginPath(); ctx.arc(x, top + 6 + (i % 2) * 2, 3, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  }
  if (h.delivered) {
    ctx.fillStyle = "rgba(255,217,138,.35)"; ctx.beginPath(); ctx.arc(cx + h.chimneyW / 2, top - 30, 26 + 3 * Math.sin(t * 5), 0, 7); ctx.fill();
  } else if (Math.random() < 0.05) {
    particles.push({ x: cx + h.chimneyW / 2, y: top - 32, vx: 8, vy: -26, life: 1.6, max: 1.6, c: "rgba(220,228,255,.55)", g: -4, smoke: true });
  }
}
const BOXES = [
  // x, y, size, rotation, box colour, ribbon colour
  [-30, -12, 15, -0.05, "#3aa0ff", "#ffd34d"], [-15, -12, 14, 0.06, "#2ecc71", "#ff4d6d"],
  [-24, -26, 13, 0.12, "#ff4d6d", "#ffffff"], [-10, -25, 12, -0.15, "#ffd34d", "#d62828"],
  [-20, -38, 11, -0.08, "#b36bff", "#ffd34d"], [-30, -30, 10, 0.3, "#ff9f43", "#ffffff"],
  [12, -12, 12, 0.05, "#ff6bd6", "#ffd34d"], [22, -10, 10, -0.1, "#4de1d2", "#d62828"],
];
function heap() {
  for (const [x, y, size, rot, col, rib] of BOXES) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.fillStyle = col; ctx.fillRect(-size / 2, -size / 2, size, size);
    ctx.fillStyle = "rgba(255,255,255,.22)"; ctx.fillRect(-size / 2, -size / 2, size, size * 0.22);
    ctx.fillStyle = rib; ctx.fillRect(-1.3, -size / 2, 2.6, size); ctx.fillRect(-size / 2, -1.3, size, 2.6);
    ctx.beginPath(); ctx.ellipse(-3, -size / 2 - 1.5, 3.2, 2, -0.4, 0, 7); ctx.ellipse(3, -size / 2 - 1.5, 3.2, 2, 0.4, 0, 7); ctx.fill();
    ctx.restore();
  }
}
function drawSleigh(v) {
  if (v.invuln > 0 && Math.floor(t * 14) % 2 === 0) return;
  const y = v.sleighY, bob = Math.sin(t * 8) * 2, tilt = Math.max(-0.25, Math.min(0.25, v.sleighVY / 900));
  ctx.save(); ctx.translate(SLEIGH_X, y + bob); ctx.rotate(tilt);
  // harness
  ctx.strokeStyle = "#caa24a"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(18, 6); ctx.lineTo(96, 4); ctx.stroke();
  // sleigh
  ctx.fillStyle = "#c9302c"; ctx.beginPath(); ctx.moveTo(-34, -14); ctx.lineTo(24, -8); ctx.lineTo(20, 16); ctx.lineTo(-30, 16); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#e9b949"; ctx.fillRect(-34, -16, 12, 4);
  ctx.strokeStyle = "#e9b949"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-36, 24); ctx.lineTo(26, 24); ctx.quadraticCurveTo(38, 24, 34, 12); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-18, 16); ctx.lineTo(-18, 24); ctx.moveTo(10, 16); ctx.lineTo(10, 24); ctx.stroke();
  // a heap of presents behind Santa and a few more at the front
  heap();
  // Santa
  ctx.fillStyle = "#e23b3b"; ctx.beginPath(); ctx.arc(-4, -16, 11, 0, 7); ctx.fill();
  ctx.fillStyle = "#ffd9b0"; ctx.beginPath(); ctx.arc(0, -26, 6, 0, 7); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(0, -21, 5, 0, Math.PI); ctx.fill();
  ctx.fillStyle = "#e23b3b"; ctx.beginPath(); ctx.moveTo(-6, -29); ctx.lineTo(3, -37); ctx.lineTo(6, -28); ctx.fill();
  // reindeer
  for (let i = 0; i < 2; i++) reindeer(52 + i * 46, (i ? -3 : 0) + Math.sin(t * 8 + i) * 3, i === 0);
  ctx.restore();
}
function reindeer(x, y, lead) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = "#8a5a2e"; ctx.beginPath(); ctx.ellipse(0, 0, 15, 8, 0, 0, 7); ctx.fill();
  ctx.fillRect(10, -14, 6, 12);
  ctx.beginPath(); ctx.arc(17, -16, 6, 0, 7); ctx.fill();
  ctx.strokeStyle = "#8a5a2e"; ctx.lineWidth = 2;
  const kick = Math.sin(t * 14 + x) * 6;
  ctx.beginPath(); ctx.moveTo(-8, 6); ctx.lineTo(-12 + kick, 15); ctx.moveTo(8, 6); ctx.lineTo(13 - kick, 15); ctx.stroke();
  ctx.strokeStyle = "#d9c9a0"; ctx.beginPath(); ctx.moveTo(16, -21); ctx.lineTo(14, -30); ctx.lineTo(19, -34); ctx.moveTo(14, -30); ctx.lineTo(10, -33); ctx.stroke();
  ctx.fillStyle = lead ? "#ff3b3b" : "#2a1a0a"; ctx.beginPath(); ctx.arc(23, -15, lead ? 3.2 : 1.4, 0, 7); ctx.fill();
  if (lead) { ctx.fillStyle = "rgba(255,59,59,.25)"; ctx.beginPath(); ctx.arc(23, -15, 9 + Math.sin(t * 6), 0, 7); ctx.fill(); }
  ctx.restore();
}
function drawPresent(p) {
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(t * 6 + p.x);
  ctx.fillStyle = "#3aa0ff"; ctx.fillRect(-7, -7, 14, 14);
  ctx.fillStyle = "#ffd34d"; ctx.fillRect(-1.5, -7, 3, 14); ctx.fillRect(-7, -1.5, 14, 3);
  ctx.restore();
}
// A small Grinch on a rocket pack, seen from the side and flying straight at the
// sleigh with his hands out, grabbing at the presents. A present dropped on him melts his heart.
// A grabbing hand: three hooked fingers that open and close. `open` is the spread in radians.
function claw(x, y, open) {
  ctx.strokeStyle = "#5fae3a"; ctx.lineWidth = 2.2;
  for (const k of [-1, 0, 1]) {
    const a = Math.PI + k * open;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6, x + Math.cos(a + 0.5 * -k) * 9, y + Math.sin(a + 0.5 * -k) * 9 + 1);
    ctx.stroke();
  }
  ctx.fillStyle = "#7ec850"; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill();
}
function drawGrinch(c) {
  const FUR = "#7ec850", DARK = "#4f9a30", LIGHT = "#b4e27a";
  ctx.save(); ctx.translate(c.x, c.y + Math.sin(t * 6 + c.x * 0.03) * 2.5); ctx.scale(1.15, 1.15);
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  // rocket flame, trailing behind him
  const fl = 14 + Math.sin(t * 40 + c.x) * 5;
  ctx.fillStyle = "#ff7a18"; ctx.beginPath(); ctx.moveTo(24, -3); ctx.lineTo(24 + fl, 1); ctx.lineTo(24, 5); ctx.fill();
  ctx.fillStyle = "#ffe14d"; ctx.beginPath(); ctx.moveTo(24, -1); ctx.lineTo(24 + fl * 0.55, 1); ctx.lineTo(24, 3); ctx.fill();
  // rocket pack
  ctx.fillStyle = "#9aa3b5"; ctx.beginPath(); ctx.roundRect(10, -9, 15, 15, 3); ctx.fill();
  ctx.fillStyle = "#d62828"; ctx.fillRect(10, -9, 5, 15);
  // legs trailing behind
  ctx.strokeStyle = DARK; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(8, 5); ctx.lineTo(22, 10 + Math.sin(t * 14) * 2); ctx.moveTo(4, 6); ctx.lineTo(17, 14 + Math.cos(t * 14) * 2); ctx.stroke();
  // body
  ctx.fillStyle = FUR; ctx.beginPath(); ctx.ellipse(2, 0, 16, 9, 0, 0, 7); ctx.fill();
  ctx.fillStyle = LIGHT; ctx.beginPath(); ctx.ellipse(-2, 3, 10, 5, 0, 0, 7); ctx.fill();
  // both arms stretched towards the sleigh, hands snapping open and shut: snip-snip-snip
  ctx.strokeStyle = FUR; ctx.lineWidth = 4.5;
  ctx.beginPath(); ctx.moveTo(-8, 3); ctx.lineTo(-26, 7); ctx.moveTo(-8, 1); ctx.lineTo(-25, 15); ctx.stroke();
  const snap = 0.08 + 0.5 * Math.abs(Math.sin(t * 15 + c.x * 0.02));
  claw(-26, 7, snap); claw(-25, 15, 0.58 - snap + 0.08);
  // head, facing the sleigh
  ctx.fillStyle = FUR; ctx.beginPath(); ctx.ellipse(-16, -3, 11, 10, 0, 0, 7); ctx.fill();
  ctx.fillStyle = LIGHT; ctx.beginPath(); ctx.ellipse(-24, -1, 7, 5.5, 0, 0, 7); ctx.fill();
  ctx.fillStyle = DARK; ctx.beginPath(); ctx.moveTo(-22, -11); ctx.lineTo(-18, -18); ctx.lineTo(-14, -11); ctx.lineTo(-9, -17); ctx.lineTo(-7, -9); ctx.fill();
  // eye with a red ring and an angry brow
  ctx.fillStyle = "#ffe14d"; ctx.beginPath(); ctx.ellipse(-19, -5, 4.6, 3.8, -0.2, 0, 7); ctx.fill();
  ctx.fillStyle = "#d00000"; ctx.beginPath(); ctx.arc(-20.5, -5, 2, 0, 7); ctx.fill();
  ctx.fillStyle = "#000"; ctx.beginPath(); ctx.arc(-21, -5, 0.9, 0, 7); ctx.fill();
  ctx.strokeStyle = "#1f3d12"; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-12, -11); ctx.lineTo(-24, -6); ctx.stroke();
  // nose and a toothy sneer
  ctx.fillStyle = DARK; ctx.beginPath(); ctx.ellipse(-30, -3, 2.4, 2, 0, 0, 7); ctx.fill();
  ctx.fillStyle = "#2a0d0d"; ctx.beginPath(); ctx.moveTo(-30, 1); ctx.quadraticCurveTo(-22, 8, -12, 0); ctx.quadraticCurveTo(-22, 3, -30, 1); ctx.fill();
  ctx.fillStyle = "#fff"; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(-28 + i * 4.2, 1.6); ctx.lineTo(-26.5 + i * 4.2, 4.6); ctx.lineTo(-25 + i * 4.2, 1.8); ctx.fill(); }
  // stolen Santa hat streaming behind
  ctx.fillStyle = "#e23b3b"; ctx.beginPath(); ctx.moveTo(-22, -9); ctx.quadraticCurveTo(-8, -22, 12, -12 + Math.sin(t * 12) * 2); ctx.quadraticCurveTo(-6, -11, -9, -7); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.ellipse(-16, -8.5, 8, 2.8, -0.35, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(12, -12 + Math.sin(t * 12) * 2, 3.6, 0, 7); ctx.fill();
  ctx.restore();
}
function drawSnow(dt) {
  ctx.fillStyle = "#fff";
  for (const f of flakes) {
    f.y += 40 * f.z * dt; f.x -= 30 * f.z * dt;
    if (f.y > WH) { f.y = -extra - 4; f.x = Math.random() * W; }
    if (f.x < -4) f.x = W + 4;
    if (f.x > W + 4) f.x = Math.random() * W;
    ctx.globalAlpha = 0.5 + f.z * 0.3; ctx.fillRect(f.x, f.y, 2 * f.z, 2 * f.z);
  }
  ctx.globalAlpha = 1;
}
function drawParticles(dt) {
  particles = particles.filter(p => (p.life -= dt) > 0);
  for (const p of particles) {
    p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.c;
    const s = p.smoke ? 6 + (1 - p.life / p.max) * 8 : 3;
    ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
}
function drawPopups(dt) {
  popups = popups.filter(p => (p.life -= dt) > 0);
  ctx.textAlign = "center"; ctx.font = "bold 22px system-ui";
  for (const p of popups) {
    ctx.globalAlpha = Math.min(1, p.life * 2); ctx.fillStyle = p.c;
    ctx.fillText(p.text, p.x, p.y - (1 - p.life) * 40);
  }
  ctx.globalAlpha = 1;
}
function heart(x, y, on) {
  ctx.fillStyle = on ? "#ff4d6d" : "rgba(255,255,255,.18)";
  ctx.beginPath(); ctx.moveTo(x, y + 5); ctx.bezierCurveTo(x - 12, y - 6, x - 4, y - 12, x, y - 4);
  ctx.bezierCurveTo(x + 4, y - 12, x + 12, y - 6, x, y + 5); ctx.fill();
}
function drawHud(v) {
  // Keep the HUD clear of a notch and the home bar. k converts CSS pixels to playfield pixels.
  const w = W, h = H, k = W / (document.documentElement.clientWidth || W);
  ctx.save(); ctx.translate(padL * k, padT * k);
  W = w - (padL + padR) * k; H = h - (padT + padB) * k;
  hudInner(v);
  W = w; H = h; ctx.restore();
}
function hudInner(v) {
  ctx.textAlign = "left"; ctx.fillStyle = "#fff"; ctx.font = "bold 30px system-ui";
  const pulse = 1 + scorePulse * 0.35;
  ctx.save(); ctx.translate(20, 48); ctx.scale(pulse, pulse);
  ctx.fillStyle = scorePulse > 0.05 ? "#ffe680" : "#fff";
  ctx.fillText(String(Math.round(shownScore)), 0, 0);
  ctx.restore();
  if (scoreGain && scoreGain.life > 0) {
    ctx.globalAlpha = Math.min(1, scoreGain.life * 2); ctx.fillStyle = "#7dff7a"; ctx.font = "bold 20px system-ui";
    ctx.fillText(`+${scoreGain.points}`, 40 + String(Math.round(shownScore)).length * 18, 44 - (1 - scoreGain.life) * 10);
    ctx.globalAlpha = 1; ctx.font = "bold 30px system-ui"; ctx.fillStyle = "#fff";
  }
  ctx.font = "bold 11px system-ui"; ctx.fillStyle = "#c9d4ff"; ctx.fillText("SCORE", 22, 17);
  ctx.font = "14px system-ui"; ctx.fillStyle = "#c9d4ff"; ctx.fillText(`Best ${Math.max(best, v.best)}`, 22, 68);
  if (v.combo > 1) { ctx.font = "bold 20px system-ui"; ctx.fillStyle = "#ffd34d"; ctx.fillText(`chain ${v.combo}  ×${v.multiplier}`, 22, 94); }
  ctx.textAlign = "center"; ctx.font = "bold 34px ui-monospace, Menlo, monospace";
  ctx.fillStyle = v.left < 10 ? (Math.floor(t * 4) % 2 ? "#ffd34d" : "#fff") : "#fff";
  ctx.fillText(clock(v.left), W / 2, 40);
  for (let i = 0; i < 5; i++) heart(W - (touchUI ? 250 : 96) - i * 30, 30, i < v.lives);
  // sack of presents, bottom left
  ctx.fillStyle = "rgba(8,12,36,.82)"; ctx.beginPath(); ctx.roundRect(14, H - 58, 8 * 22 + 12, 48, 10); ctx.fill();
  ctx.textAlign = "left"; ctx.font = "bold 11px system-ui"; ctx.fillStyle = "#c9d4ff"; ctx.fillText("PRESENTS LEFT", 24, H - 43);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i < v.ammo ? "#3aa0ff" : "rgba(255,255,255,.15)"; ctx.fillRect(22 + i * 22, H - 36, 16, 16);
    ctx.fillStyle = i < v.ammo ? "#ffd34d" : "rgba(255,255,255,.1)"; ctx.fillRect(29 + i * 22, H - 36, 2, 16);
  }
}

// ---- frame -------------------------------------------------------------
function handleEvents(v) {
  for (const e of v.events) {
    sound(e.kind);
    if (e.kind === "delivery" || e.kind === "perfect") {
      burst(e.x, e.y, e.kind === "perfect" ? 46 : 24);
      popups.push({ x: e.x, y: e.y - 20, text: `+${e.points}${e.kind === "perfect" ? " PERFECT" : ""}`, c: e.kind === "perfect" ? "#ffd34d" : "#9bffb0", life: 1 });
    } else if (e.kind === "grinch") {
      burst(e.x, e.y, 14, 140, 0.7);
      popups.push({ x: e.x, y: e.y, text: `his heart grew! +${e.points}`, c: "#7dff7a", life: 1.1 });
    } else if (e.kind === "hit") { shake = 0.4; flash = 0.35; burst(e.x, e.y, 18, 160, 0.8); }
    else if (e.kind === "miss") { burst(e.x, e.y, 6, 60, 0.4); }
  }
}
function inputFor(v) {
  const held = new Set(keys.values());
  let up = held.has("ArrowUp") || held.has("w");
  let down = held.has("ArrowDown") || held.has("s");
  if (pointerY !== null && v) {
    if (pointerY < v.sleighY - 8) up = true; else if (pointerY > v.sleighY + 8) down = true;
  }
  up = up || padUp; down = down || padDown;
  const drop = dropQueued || held.has(" ") || padDrop;
  dropQueued = false;
  return [up, down, drop];
}
function frame(now) {
  // Some browsers skip the resize event while a window is being moved or restored.
  if (sized !== `${document.documentElement.clientWidth}x${document.documentElement.clientHeight}@${window.devicePixelRatio}`) resize();
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; t += dt;
  if (running && !paused && !portraitOnPhone.matches) {
    const [up, down, drop] = inputFor(view);
    view = JSON.parse(window.step(dt, up, down, drop));
    handleEvents(view);
    if (view.score !== lastScore) {
      const gained = view.score - lastScore;
      if (gained > 0) {
        scorePulse = 1;
        scoreGain = { points: (scoreGain && scoreGain.life > 0 ? scoreGain.points : 0) + gained, life: 1 };
      }
      lastScore = view.score;
    }
    if (view.phase !== "playing") finish();
  }
  render(dt);
  requestAnimationFrame(frame);
}
function render(dt) {
  if (view) {
    const gap = view.score - shownScore;
    shownScore += Math.abs(gap) < 1 ? gap : gap * Math.min(1, dt * 9) + Math.sign(gap) * 30 * dt;
    if (Math.sign(view.score - shownScore) !== Math.sign(gap)) shownScore = view.score;
  }
  scorePulse = Math.max(0, scorePulse - dt * 3);
  if (scoreGain) scoreGain.life -= dt * 0.9;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.save();
  ctx.translate(0, extra);
  if (shake > 0) { shake -= dt; ctx.translate((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10); }
  const v = view || { scroll: t * 120, houses: [], presents: [], hazards: [], sleighY: 160, sleighVY: 0, invuln: 0, lives: 5, ammo: 8, score: 0, best: 0, combo: 0, multiplier: 1, left: 90, time: 0, phase: "idle", events: [] };
  drawSky(v.scroll); drawGround();
  for (const h of v.houses) drawHouse(h, v.scroll);
  drawTrees(v.scroll, v.houses);
  for (const c of v.hazards) drawGrinch(c);
  for (const p of v.presents) drawPresent(p);
  drawSleigh(v);
  drawParticles(dt); drawSnow(dt); drawPopups(dt);
  ctx.restore();
  if (flash > 0) { ctx.fillStyle = `rgba(255,60,60,${flash})`; ctx.fillRect(0, 0, W, H); flash -= dt; }
  if (view) drawHud(view);
  if (view && view.phase === "won") { fireworkTimer -= dt; if (fireworkTimer <= 0) { firework(); fireworkTimer = 0.35; } }
}

// ---- flow --------------------------------------------------------------
function ensureAudio() {
  if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; } }
  if (audio && audio.state === "suspended") audio.resume();
}
let endCard; // the timer that shows the end card
function start() {
  clearTimeout(endCard);
  ensureAudio();
  if (window.matchMedia("(pointer: coarse)").matches) { lockLandscape(); if (canFullscreen && !isFullscreen()) toggleFullscreen(); }
  window.newGame(Math.floor(Math.random() * 2 ** 32));
  window.setBest(best);
  window.setViewWidth(W);
  particles = []; popups = []; keys.clear();
  shownScore = 0; lastScore = 0; scorePulse = 0; scoreGain = null;
  view = JSON.parse(window.step(0, false, false, false));
  paused = false; running = true; overlay.hidden = true;
}
function finish() {
  running = false; paused = false;
  const won = view.phase === "won";
  const record = view.newBest;
  best = Math.max(best, view.score);
  save("midnight-sleigh-best", String(best));
  sound(won ? "won" : "lost");
  document.getElementById("title").textContent = won ? "Happy New Year!" : "The sleigh went down";
  document.getElementById("lead").textContent = won
    ? "Midnight struck with the sleigh still in the air."
    : "The night ended before midnight. The village will be waiting.";
  document.getElementById("stats").textContent =
    `${record ? "New best! " : ""}Score ${view.score} · best ${best} · ${view.delivered} chimneys (${view.perfect} dead centre) · longest chain ${view.bestCombo} · ${view.grinches} Grinches won over`;
  goButton.textContent = "Fly again";
  endCard = setTimeout(() => { overlay.hidden = false; }, won ? 2500 : 600);
}
function pauseGame() {
  if (!running || paused) return;
  paused = true; keys.clear(); padUp = padDown = padDrop = false;
  document.getElementById("title").textContent = "Paused";
  document.getElementById("lead").textContent = "The night waits for you.";
  document.getElementById("stats").textContent = "";
  goButton.textContent = "Resume"; overlay.hidden = false;
}
function resumeGame() { paused = false; overlay.hidden = true; last = performance.now(); }
// A game must not run on while nobody is looking at it.
document.addEventListener("visibilitychange", () => { if (document.hidden) pauseGame(); });
addEventListener("blur", pauseGame);
addEventListener("pagehide", pauseGame);
goButton.addEventListener("click", () => (paused ? resumeGame() : start()));

// ---- touch controls --------------------------------------------------------
function hold(id, set) {
  const el = document.getElementById(id);
  const release = () => { set(false); el.classList.remove("on"); };
  el.addEventListener("pointerdown", e => { e.preventDefault(); el.setPointerCapture(e.pointerId); set(true); el.classList.add("on"); if (audio === null) ensureAudio(); });
  el.addEventListener("pointerup", release);
  el.addEventListener("pointercancel", release);
  el.addEventListener("lostpointercapture", release);
  el.addEventListener("contextmenu", e => e.preventDefault());
}
const muteBtn = document.getElementById("muteBtn");
function setMuted(m) {
  muted = m; save("midnight-sleigh-muted", m ? "1" : "0");
  muteBtn.textContent = m ? "🔇" : "🔊";
}
setMuted(muted);
muteBtn.addEventListener("click", () => setMuted(!muted));
document.getElementById("pauseBtn").addEventListener("click", pauseGame);
hold("up", v => { padUp = v; });
hold("down", v => { padDown = v; });
hold("drop", v => { padDrop = v; });

// ---- full screen and landscape ----------------------------------------------
const root = document.documentElement;
const canFullscreen = !!(root.requestFullscreen || root.webkitRequestFullscreen);
// Never give an element the id "fs": the browser would expose it as window.fs and break wasm_exec.js.
const fsButton = document.getElementById("fsBtn");
function isFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
function toggleFullscreen() {
  if (isFullscreen()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
  const req = root.requestFullscreen || root.webkitRequestFullscreen;
  if (!req) return;
  Promise.resolve(req.call(root)).then(lockLandscape).catch(() => {});
}
// Only works in full screen and on some browsers; the "turn your phone" screen covers the rest.
function lockLandscape() { try { screen.orientation.lock("landscape").catch(() => {}); } catch { /* unsupported */ } }
if (canFullscreen) fsButton.style.display = "grid";
fsButton.addEventListener("click", toggleFullscreen);
document.addEventListener("fullscreenchange", () => { fsButton.textContent = isFullscreen() ? "✕" : "⛶"; });
if (/iPhone|iPod/.test(navigator.userAgent) && !canFullscreen && !navigator.standalone) {
  const help = document.getElementById("iosHelp");
  const open = document.getElementById("iosBtn");
  open.hidden = false;
  open.addEventListener("click", () => { help.hidden = false; });
  document.getElementById("iosClose").addEventListener("click", () => { help.hidden = true; });
}
// The lower-case Latin letter of a key. A Cyrillic or Greek layout has none, so there the place of the key counts.
function keyName(e) {
  if (/^[a-z]$/i.test(e.key)) return e.key.toLowerCase();
  const place = e.key.length === 1 && /^Key([A-Z])$/.exec(e.code);
  return place ? place[1].toLowerCase() : e.key;
}
addEventListener("keydown", e => {
  const key = keyName(e);
  // A focused button on a card clicks itself on these keys. Acting here too would resume and then restart.
  if ((e.key === "Enter" || e.key === " ") && e.target?.closest?.("#overlay button, #iosHelp button")) return;
  if ([" ", "ArrowUp", "ArrowDown"].includes(e.key)) e.preventDefault();
  if ((e.key === "Enter" || key === "r") && !running && !goButton.disabled) { start(); return; }
  if (e.key === "Enter" && paused) { resumeGame(); return; }
  if (key === "m" && !e.repeat) { setMuted(!muted); return; }
  if ((key === "p" || e.key === "Escape") && !e.repeat) { if (paused) resumeGame(); else pauseGame(); return; }
  if (key === "f" && !e.repeat) { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); return; }
  keys.set(e.code || key, key);
});
addEventListener("keyup", e => keys.delete(e.code || keyName(e)));
function pointerPos(e) { const r = canvas.getBoundingClientRect(); return (e.clientY - r.top) * H / r.height - extra; }
canvas.addEventListener("pointerdown", e => { if (e.pointerType === "touch") return; pointerY = pointerPos(e); dropQueued = true; });
canvas.addEventListener("pointermove", e => { if (e.pointerType === "mouse" && e.buttons) pointerY = pointerPos(e); });
addEventListener("pointerup", () => { pointerY = null; });

window.onGameReady = () => {
  window.setViewWidth(W); goButton.disabled = false; goButton.textContent = "Start the night"; };
resize();
const go = new Go();
WebAssembly.instantiateStreaming(fetch("game.wasm"), go.importObject)
  .then(r => go.run(r.instance))
  .catch(err => { goButton.textContent = "Could not load the game"; console.error(err); });
requestAnimationFrame(frame);
