"use strict";
// Rendering, input and sound for Midnight Sleigh. All rules live in the Go
// module (compiled to WebAssembly); this file only draws the view it returns.

const W = 960, H = 540, GROUND = 480, SLEIGH_X = 220, GRAVITY = 520;
const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");
const overlay = document.getElementById("overlay");
const goButton = document.getElementById("go");

let view = null;
let scale = 1;
function resize() {
  const dpr = window.devicePixelRatio || 1, r = canvas.getBoundingClientRect();
  canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
  scale = canvas.width / W;
}
addEventListener("resize", resize);
let running = false;
let last = 0;
let t = 0; // wall-clock seconds, for animation only
const keys = new Set();
let pointerY = null;
let dropQueued = false;
let best = Number(localStorage.getItem("midnight-sleigh-best") || 0);
let particles = [];
let popups = [];
let flash = 0;
let shake = 0;
let fireworkTimer = 0;

// ---- sound -------------------------------------------------------------
let audio = null;
function tone(freq, length, type = "sine", gain = 0.06, delay = 0) {
  if (!audio) return;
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
const flakes = Array.from({ length: 90 }, () => ({ x: Math.random() * W, y: Math.random() * H, z: 0.4 + Math.random() * 0.9 }));
const stars = Array.from({ length: 80 }, (_, i) => ({ x: (i * 197) % W, y: (i * 61) % 300, r: 0.6 + (i % 3) * 0.5, p: i }));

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
  const g = ctx.createLinearGradient(0, 0, 0, GROUND);
  g.addColorStop(0, "#1a0f7a"); g.addColorStop(0.4, "#5a2fd6"); g.addColorStop(0.75, "#ff5fa2"); g.addColorStop(1, "#ffb347");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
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
    ctx.fillStyle = s.p % 5 === 0 ? "#ffe9a8" : "#fff"; ctx.fillRect(s.x, s.y, s.r + 0.4, s.r + 0.4);
  }
  ctx.globalAlpha = 1;
  // moon with a glow
  const mg = ctx.createRadialGradient(780, 90, 10, 780, 90, 110);
  mg.addColorStop(0, "rgba(255,246,200,.55)"); mg.addColorStop(1, "rgba(255,246,200,0)");
  ctx.fillStyle = mg; ctx.fillRect(660, -20, 240, 220);
  ctx.fillStyle = "#fff6c8"; ctx.beginPath(); ctx.arc(780, 90, 34, 0, 7); ctx.fill();
  ctx.fillStyle = "#e9dca0"; ctx.beginPath(); ctx.arc(770, 80, 6, 0, 7); ctx.arc(792, 100, 4, 0, 7); ctx.fill();
  hills(scroll * 0.08, "#6a3fd0", 350, 60, 0.011);
  forest(scroll * 0.3, 0.55, "#1d6b5a", 410, 96);
  hills(scroll * 0.2, "#3d2a9a", 420, 40, 0.017);
}
function hills(offset, color, base, amp, freq) {
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 12) ctx.lineTo(x, base - amp * (0.5 + 0.5 * Math.sin((x + offset) * freq)) - amp * 0.3 * Math.sin((x + offset) * freq * 2.7));
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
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
  const g = ctx.createLinearGradient(0, GROUND, 0, H);
  g.addColorStop(0, "#ffffff"); g.addColorStop(1, "#bcd4ff");
  ctx.fillStyle = g; ctx.fillRect(0, GROUND, W, H - GROUND);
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
  // Santa and a sack
  ctx.fillStyle = "#e23b3b"; ctx.beginPath(); ctx.arc(-4, -16, 11, 0, 7); ctx.fill();
  ctx.fillStyle = "#ffd9b0"; ctx.beginPath(); ctx.arc(0, -26, 6, 0, 7); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(0, -21, 5, 0, Math.PI); ctx.fill();
  ctx.fillStyle = "#e23b3b"; ctx.beginPath(); ctx.moveTo(-6, -29); ctx.lineTo(3, -37); ctx.lineTo(6, -28); ctx.fill();
  ctx.fillStyle = "#6b4a2b"; ctx.beginPath(); ctx.arc(-22, -8, 11, 0, 7); ctx.fill();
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
// The Grinch, seen from the side. He runs along the snow with a sack of stolen
// presents, and leaps at the sleigh. A present dropped on him melts his heart.
function drawGrinch(c) {
  const air = c.y < GROUND - 40;
  const p = t * 18 + c.x * 0.05;
  ctx.save(); ctx.translate(c.x, c.y + 36); ctx.scale(1.2, 1.2);
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (!air) { ctx.fillStyle = "rgba(10,10,40,.25)"; ctx.beginPath(); ctx.ellipse(0, 0, 20, 4, 0, 0, 7); ctx.fill(); }
  const FUR = "#7ec850", DARK = "#4f9a30", LIGHT = "#b4e27a";
  const bounce = air ? 0 : Math.abs(Math.sin(p)) * -3;
  ctx.translate(0, bounce);
  // sack of stolen presents on his back
  ctx.fillStyle = "#8a5a2b"; ctx.beginPath(); ctx.ellipse(17, -50, 17, 16, 0.3, 0, 7); ctx.fill();
  ctx.fillStyle = "#a8743a"; ctx.beginPath(); ctx.ellipse(13, -54, 8, 7, 0.3, 0, 7); ctx.fill();
  [["#ff4d6d", 10, -68, -0.3], ["#3aa0ff", 20, -70, 0.25], ["#ffd34d", 28, -64, 0.6]].forEach(([col, x, y, rot]) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.fillStyle = col; ctx.fillRect(-6, -6, 12, 12);
    ctx.fillStyle = "#fff"; ctx.fillRect(-1, -6, 2, 12); ctx.fillRect(-6, -1, 12, 2); ctx.restore();
  });
  ctx.fillStyle = "#c9302c"; ctx.fillRect(7, -62, 20, 4);
  // back arm holding the sack
  ctx.strokeStyle = DARK; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(4, -48); ctx.lineTo(12, -58); ctx.stroke();
  // legs
  const leg = (ph, col) => {
    ctx.strokeStyle = col; ctx.lineWidth = 7;
    const fx = air ? (ph ? -12 : 8) : 15 * Math.sin(p + ph), fy = air ? -12 : -3 - 8 * Math.max(0, Math.cos(p + ph));
    ctx.beginPath(); ctx.moveTo(0, -26); ctx.lineTo(fx * 0.55, (-26 + fy) / 2 - 2); ctx.lineTo(fx, fy); ctx.stroke();
    ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(fx - 3, fy + 1, 8, 4, 0, 0, 7); ctx.fill();
  };
  leg(Math.PI, DARK);
  // body
  ctx.fillStyle = FUR; ctx.beginPath(); ctx.ellipse(0, -42, 13, 19, 0.15, 0, 7); ctx.fill();
  ctx.fillStyle = LIGHT; ctx.beginPath(); ctx.ellipse(-4, -38, 8, 13, 0.15, 0, 7); ctx.fill();
  ctx.strokeStyle = DARK; ctx.lineWidth = 1.5; ctx.beginPath();
  for (let i = -3; i <= 3; i++) { ctx.moveTo(8, -42 + i * 5); ctx.lineTo(13, -40 + i * 5); }
  ctx.stroke();
  leg(0, FUR);
  // head, leaning into the run
  ctx.fillStyle = FUR; ctx.beginPath(); ctx.ellipse(-7, -68, 13, 12, -0.15, 0, 7); ctx.fill();
  ctx.fillStyle = LIGHT; ctx.beginPath(); ctx.ellipse(-18, -64, 9, 7, 0, 0, 7); ctx.fill();
  // fur tufts and ears
  ctx.fillStyle = DARK; ctx.beginPath();
  ctx.moveTo(-14, -77); ctx.lineTo(-11, -88); ctx.lineTo(-6, -79); ctx.lineTo(-2, -87); ctx.lineTo(2, -76); ctx.closePath(); ctx.fill();
  // eye: yellow with a red ring and an angry brow
  ctx.fillStyle = "#ffe14d"; ctx.beginPath(); ctx.ellipse(-13, -70, 5.5, 4.5, -0.25, 0, 7); ctx.fill();
  ctx.fillStyle = "#d00000"; ctx.beginPath(); ctx.arc(-15, -70, 2.4, 0, 7); ctx.fill();
  ctx.fillStyle = "#000"; ctx.beginPath(); ctx.arc(-15.5, -70, 1.1, 0, 7); ctx.fill();
  ctx.strokeStyle = "#1f3d12"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-6, -79); ctx.lineTo(-20, -72); ctx.stroke();
  // nose and a wide sneer full of teeth
  ctx.fillStyle = DARK; ctx.beginPath(); ctx.ellipse(-25, -67, 3, 2.4, 0, 0, 7); ctx.fill();
  ctx.fillStyle = "#2a0d0d"; ctx.beginPath(); ctx.moveTo(-26, -61); ctx.quadraticCurveTo(-16, -52, -5, -62); ctx.quadraticCurveTo(-16, -58, -26, -61); ctx.fill();
  ctx.fillStyle = "#fff"; for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(-23 + i * 3.6, -59.5 + (i % 2) * 0.6); ctx.lineTo(-21.5 + i * 3.6, -56); ctx.lineTo(-20 + i * 3.6, -59.5); ctx.fill(); }
  // stolen Santa hat, flopping behind him
  ctx.fillStyle = "#e23b3b"; ctx.beginPath(); ctx.moveTo(-17, -76); ctx.quadraticCurveTo(-6, -92, 14, -84); ctx.quadraticCurveTo(18, -82, 20, -76);
  ctx.quadraticCurveTo(6, -82, 0, -75); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.ellipse(-8, -75, 13, 3.4, -0.2, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(21, -75, 4.5, 0, 7); ctx.fill();
  // front arm: pumping while he runs, stretched up at the sleigh while he leaps
  ctx.strokeStyle = FUR; ctx.lineWidth = 5.5;
  const ax = air ? -24 : -16 + 8 * Math.sin(p), ay = air ? -80 : -38 + 5 * Math.cos(p);
  ctx.beginPath(); ctx.moveTo(-3, -50); ctx.lineTo((ax - 3) * 0.6 - 3, (ay - 50) * 0.5 - 50 * 0.5 - 0); ctx.lineTo(ax, ay); ctx.stroke();
  ctx.fillStyle = FUR; ctx.beginPath(); ctx.arc(ax, ay, 4, 0, 7); ctx.fill();
  ctx.restore();
}
// A dotted guide showing where a present dropped now would land. Seen from the
// sleigh the village stands still, so only gravity and the wind bend the path.
function drawAim(v) {
  if (v.phase !== "playing" || v.ammo < 1) return;
  let x = SLEIGH_X, y = v.sleighY + 30, vx = 0, vy = 0;
  ctx.fillStyle = "rgba(255,255,255,.4)";
  for (let i = 0; i < 90 && y < GROUND; i++) {
    vx += v.wind * 0.03; vy += GRAVITY * 0.03; x += vx * 0.03; y += vy * 0.03;
    if (i % 2 === 0) ctx.fillRect(x, y, 3, 3);
  }
}
function drawSnow(dt, wind) {
  ctx.fillStyle = "#fff";
  for (const f of flakes) {
    f.y += 40 * f.z * dt; f.x += (wind * 0.15 - 30) * f.z * dt;
    if (f.y > H) { f.y = -4; f.x = Math.random() * W; }
    if (f.x < -4) f.x = W + 4;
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
  ctx.textAlign = "left"; ctx.fillStyle = "#fff"; ctx.font = "bold 28px system-ui";
  ctx.fillText(String(v.score).padStart(6, "0"), 20, 38);
  ctx.font = "14px system-ui"; ctx.fillStyle = "#9fb0ff"; ctx.fillText(`best ${Math.max(best, v.best)}`, 22, 58);
  if (v.combo > 1) { ctx.font = "bold 20px system-ui"; ctx.fillStyle = "#ffd34d"; ctx.fillText(`chain ${v.combo}  ×${v.multiplier}`, 22, 86); }
  ctx.textAlign = "center"; ctx.font = "bold 34px ui-monospace, Menlo, monospace";
  ctx.fillStyle = v.left < 10 ? (Math.floor(t * 4) % 2 ? "#ffd34d" : "#fff") : "#fff";
  ctx.fillText(clock(v.left), W / 2, 40);
  for (let i = 0; i < 5; i++) heart(W - 28 - i * 30, 30, i < v.lives);
  // sack of presents, bottom left
  ctx.fillStyle = "rgba(8,12,36,.82)"; ctx.beginPath(); ctx.roundRect(14, H - 58, 8 * 22 + 12, 48, 10); ctx.fill();
  ctx.textAlign = "left"; ctx.font = "bold 11px system-ui"; ctx.fillStyle = "#c9d4ff"; ctx.fillText("PRESENTS LEFT", 24, H - 43);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i < v.ammo ? "#3aa0ff" : "rgba(255,255,255,.15)"; ctx.fillRect(22 + i * 22, H - 36, 16, 16);
    ctx.fillStyle = i < v.ammo ? "#ffd34d" : "rgba(255,255,255,.1)"; ctx.fillRect(29 + i * 22, H - 36, 2, 16);
  }
  // wind, bottom right: the arrow shows which way it pushes falling presents
  ctx.fillStyle = "rgba(8,12,36,.82)"; ctx.beginPath(); ctx.roundRect(W - 170, H - 58, 156, 48, 10); ctx.fill();
  ctx.textAlign = "left"; ctx.font = "bold 11px system-ui"; ctx.fillStyle = "#c9d4ff"; ctx.fillText("WIND", W - 160, H - 43);
  const cx = W - 92, len = 8 + Math.min(1, Math.abs(v.wind) / 90) * 44, dir = v.wind >= 0 ? 1 : -1;
  ctx.strokeStyle = "#7de3ff"; ctx.fillStyle = "#7de3ff"; ctx.lineWidth = 4; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(cx - dir * len, H - 24); ctx.lineTo(cx + dir * len, H - 24); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + dir * (len + 9), H - 24); ctx.lineTo(cx + dir * (len - 3), H - 31); ctx.lineTo(cx + dir * (len - 3), H - 17); ctx.fill();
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
  let up = keys.has("ArrowUp") || keys.has("w") || keys.has("W");
  let down = keys.has("ArrowDown") || keys.has("s") || keys.has("S");
  if (pointerY !== null && v) {
    if (pointerY < v.sleighY - 8) up = true; else if (pointerY > v.sleighY + 8) down = true;
  }
  const drop = dropQueued || keys.has(" ");
  dropQueued = false;
  return [up, down, drop];
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; t += dt;
  if (running) {
    const [up, down, drop] = inputFor(view);
    view = JSON.parse(window.step(dt, up, down, drop));
    handleEvents(view);
    if (view.phase !== "playing") finish();
  }
  render(dt);
  requestAnimationFrame(frame);
}
function render(dt) {
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.save();
  if (shake > 0) { shake -= dt; ctx.translate((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10); }
  const v = view || { scroll: t * 120, houses: [], presents: [], hazards: [], wind: 0, sleighY: 160, sleighVY: 0, invuln: 0, lives: 5, ammo: 8, score: 0, best: 0, combo: 0, multiplier: 1, left: 90, time: 0, phase: "idle", events: [] };
  drawSky(v.scroll); drawGround();
  for (const h of v.houses) drawHouse(h, v.scroll);
  drawTrees(v.scroll, v.houses);
  drawAim(v);
  for (const c of v.hazards) drawGrinch(c);
  for (const p of v.presents) drawPresent(p);
  drawSleigh(v);
  drawParticles(dt); drawSnow(dt, v.wind); drawPopups(dt);
  ctx.restore();
  if (flash > 0) { ctx.fillStyle = `rgba(255,60,60,${flash})`; ctx.fillRect(0, 0, W, H); flash -= dt; }
  if (view) drawHud(view);
  if (view && view.phase === "won") { fireworkTimer -= dt; if (fireworkTimer <= 0) { firework(); fireworkTimer = 0.35; } }
}

// ---- flow --------------------------------------------------------------
function start() {
  if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; } }
  window.newGame(Math.floor(Math.random() * 2 ** 32));
  particles = []; popups = []; keys.clear();
  view = JSON.parse(window.step(0, false, false, false));
  running = true; overlay.hidden = true;
}
function finish() {
  running = false;
  const won = view.phase === "won";
  best = Math.max(best, view.score);
  localStorage.setItem("midnight-sleigh-best", String(best));
  sound(won ? "won" : "lost");
  document.getElementById("title").textContent = won ? "Happy New Year!" : "The sleigh went down";
  document.getElementById("lead").textContent = won
    ? "Midnight struck with the sleigh still in the air."
    : "The night ended before midnight. The village will be waiting.";
  document.getElementById("stats").textContent =
    `Score ${view.score} · best ${best} · ${view.delivered} chimneys · ${view.grinches} Grinches won over`;
  goButton.textContent = "Fly again";
  setTimeout(() => { overlay.hidden = false; }, won ? 2500 : 600);
}
goButton.addEventListener("click", start);
addEventListener("keydown", e => {
  if ([" ", "ArrowUp", "ArrowDown"].includes(e.key)) e.preventDefault();
  if ((e.key === "Enter" || e.key === "r" || e.key === "R") && !running && !goButton.disabled) { start(); return; }
  keys.add(e.key);
});
addEventListener("keyup", e => keys.delete(e.key));
function pointerPos(e) { const r = canvas.getBoundingClientRect(); return (e.clientY - r.top) * H / r.height; }
canvas.addEventListener("pointerdown", e => { pointerY = pointerPos(e); dropQueued = true; });
canvas.addEventListener("pointermove", e => { if (e.pointerType !== "mouse" || e.buttons) pointerY = pointerPos(e); });
addEventListener("pointerup", () => { pointerY = null; });

window.onGameReady = () => { goButton.disabled = false; goButton.textContent = "Start the night"; };
resize();
const go = new Go();
WebAssembly.instantiateStreaming(fetch("game.wasm"), go.importObject)
  .then(r => go.run(r.instance))
  .catch(err => { goButton.textContent = "Could not load the game"; console.error(err); });
requestAnimationFrame(frame);
