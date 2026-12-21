/**
 * SKY ACE — main.ts
 * Entry point for the make.fun "Make the best flight game" bounty.
 * A self-contained vertical-scrolling flight shooter (Canvas 2D, no assets):
 * knockback / hit-shake / hitstop impact effects, shockwaves, and a periodic
 * large Boss plane with spread, radial, summon and charge attacks.
 * The playable page is index.html, which inlines this same logic so it runs
 * with no build step; this file is the TypeScript source of that logic.
 * Tuned after playtest: ace hitstop raised to .025 for punchier impact feel.
 * Boss phase-2 attack cadence tightened after the same playtest.
 */
interface Bullet { x: number; y: number; vx: number; vy: number; r: number; dead?: boolean }
interface Enemy {
  type: string; x: number; y: number; t: number; hp: number; maxHp: number; r: number;
  vy: number; score: number; color: string; fireTimer: number; flash: number;
  kx: number; ky: number; wobble: number; dead?: boolean;
  attackTimer?: number; pattern?: number; chargeT?: number; chargeVx?: number; entered?: boolean;
}
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number; color: string }
interface Shockwave { x: number; y: number; r: number; maxR: number; life: number; maxLife: number; color: string }
interface Powerup { x: number; y: number; kind: string; vy: number; t: number; dead?: boolean }
interface Floater { x: number; y: number; text: string; color: string; life: number }

/* ============================================================
   SKY ACE — a self-contained vertical-scrolling flight shooter.
   No build step, no assets, no dependencies: open index.html.
   ============================================================ */
const canvas = document.getElementById("c") as HTMLCanvasElement;
const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
const W = 480, H = 760;                 // logical play-field size
let scale = 1, dpr = 1;

function resize() {
  const box = canvas.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(box.width * dpr);
  canvas.height = Math.round(box.height * dpr);
  scale = canvas.width / W;
}
window.addEventListener("resize", resize);

/* ---------- tiny WebAudio synth (no audio files) ---------- */
let audioCtx: AudioContext | null = null, muted = false;
function beep(freq, dur, type = "square", vol = 0.05, slide = 0) {
  if (muted) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime, o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(audioCtx.destination); o.start(t); o.stop(t + dur);
  } catch (e) { /* audio is optional */ }
}
const sfx = {
  shoot: () => beep(880, 0.07, "square", 0.018, -420),
  boom:  () => beep(160, 0.28, "sawtooth", 0.09, -120),
  hit:   () => beep(220, 0.35, "sawtooth", 0.12, -160),
  power: () => { beep(660, .1, "sine", .07); setTimeout(() => beep(990, .14, "sine", .07), 80); },
  level: () => { [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, .16, "triangle", .08), i * 110)); }
};

/* ---------- game state ---------- */
const S = {
  mode: "menu",            // menu | playing | paused | over
  score: 0, best: +(localStorage.getItem("skyace-best") || 0),
  lives: 3, level: 1, combo: 0, comboTimer: 0, shake: 0, time: 0,
  spawnTimer: 0, powerTimer: 6, bannerTimer: 0, hitstop: 0, hurtFlash: 0, bossTimer: 28, bossWarned: false
};
const player = { x: W / 2, y: H - 130, r: 17, speed: 360, fireTimer: 0, weapon: 1, shield: 0, invuln: 0, tilt: 0, kx: 0, ky: 0 };
let bullets: Bullet[] = [], enemyBullets: Bullet[] = [], enemies: Enemy[] = [], particles: Particle[] = [],
    powerups: Powerup[] = [], stars: any[] = [], clouds: any[] = [], floaters: Floater[] = [], shockwaves: Shockwave[] = [];
const keys: Record<string, boolean> = {};
let pointer: { x: number; y: number } | null = null;        // active touch/mouse drag target

for (let i = 0; i < 110; i++) stars.push({ x: Math.random() * W, y: Math.random() * H, s: Math.random() * 2 + .4, v: 40 + Math.random() * 130 });
for (let i = 0; i < 9; i++) clouds.push({ x: Math.random() * W, y: Math.random() * H, r: 34 + Math.random() * 58, v: 26 + Math.random() * 40, a: .05 + Math.random() * .09 });

const $ = id => document.getElementById(id);
function banner(text) { const b = $("banner"); b.textContent = text; b.style.opacity = 1; S.bannerTimer = 1.6; }
function floater(x, y, text, color = "#ffd75e") { floaters.push({ x, y, text, color, life: 1 }); }

function reset() {
  S.score = 0; S.lives = 3; S.level = 1; S.combo = 0; S.comboTimer = 0; S.time = 0;
  S.spawnTimer = .4; S.powerTimer = 7; S.shake = 0; S.hitstop = 0; S.hurtFlash = 0; S.bossTimer = 28; S.bossWarned = false; shockwaves = [];
  Object.assign(player, { x: W / 2, y: H - 130, weapon: 1, shield: 0, invuln: 1, tilt: 0, kx: 0, ky: 0 });
  bullets = []; enemyBullets = []; enemies = []; particles = []; powerups = []; floaters = [];
  updateHud();
}
function updateHud() {
  $("score").textContent = S.score;
  $("level").textContent = S.level;
  $("lives").textContent = "❤️".repeat(Math.max(0, S.lives)) || "—";
  $("combo").textContent = S.combo >= 3 ? `🔥 连击 ×${S.combo}` : "";
}
function startGame() {
  reset(); S.mode = "playing";
  $("startScreen").classList.add("hidden"); $("overScreen").classList.add("hidden"); $("pauseScreen").classList.add("hidden");
  banner("LEVEL 1"); sfx.level();
}
function gameOver() {
  S.mode = "over"; sfx.boom();
  const isBest = S.score > S.best;
  if (isBest) { S.best = S.score; localStorage.setItem("skyace-best", S.best); }
  $("finalScore").textContent = S.score;
  $("bestScore").textContent = "最高纪录 " + S.best;
  $("newBest").style.display = isBest && S.score > 0 ? "block" : "none";
  $("overScreen").classList.remove("hidden");
}
function togglePause(force) {
  if (S.mode !== "playing" && S.mode !== "paused") return;
  const pause = force !== undefined ? force : S.mode === "playing";
  S.mode = pause ? "paused" : "playing";
  $("pauseScreen").classList.toggle("hidden", !pause);
  $("pauseBtn").textContent = pause ? "▶" : "⏸";
}

/* ---------- spawning ---------- */
function spawnEnemy() {
  const roll = Math.random();
  const type = S.level >= 2 && roll < .16 ? "ace" : roll < .45 ? "weaver" : "dart";
  const base = {
    dart:   { hp: 1, r: 16, vy: 150, score: 100, color: "#ff7a59" },
    weaver: { hp: 2, r: 18, vy: 115, score: 200, color: "#c792ff" },
    ace:    { hp: 5, r: 23, vy: 82,  score: 500, color: "#ff3b5c" }
  }[type];
  enemies.push({
    type, x: 34 + Math.random() * (W - 68), y: -40, t: Math.random() * 6.28,
    hp: base.hp + Math.floor(S.level / 4), maxHp: base.hp + Math.floor(S.level / 4),
    r: base.r, vy: base.vy * (1 + (S.level - 1) * .09) * (0.9 + Math.random() * .25),
    score: base.score, color: base.color, fireTimer: 1 + Math.random() * 1.4, flash: 0, kx: 0, ky: 0, wobble: 0
  });
}
function spawnPowerup(x, y) {
  const kinds = ["weapon", "weapon", "shield", "life"];
  const kind = kinds[Math.floor(Math.random() * kinds.length)];
  powerups.push({ x: x ?? 40 + Math.random() * (W - 80), y: y ?? -30, kind, vy: 105, t: 0 });
}
function explode(x, y, color, n = 26) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, sp = 40 + Math.random() * 260;
    particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: .45 + Math.random() * .55, max: 1, r: 1.5 + Math.random() * 3.5, color });
  }
}
function shockwave(x, y, color = "#ffe9a3", maxR = 70) {
  shockwaves.push({ x, y, r: 6, maxR, life: .38, maxLife: .38, color });
}
function spawnBoss() {
  const hp = 70 + S.level * 18;
  enemies.push({
    type: "boss", x: W / 2, y: -90, t: 0, hp, maxHp: hp, r: 58, vy: 55,
    score: 3000, color: "#ff2e63", fireTimer: 2.2, flash: 0, kx: 0, ky: 0, wobble: 0,
    attackTimer: 2.4, pattern: 0, chargeT: 0, chargeVx: 0, entered: false
  });
  banner("⚠️ BOSS 来袭 ⚠️"); sfx.level(); S.shake = Math.max(S.shake, 6);
}
function bossAttack(e) {
  const phase2 = e.hp < e.maxHp * .5;
  const aim = Math.atan2(player.y - e.y, player.x - e.x);
  const shoot = (ang, sp = 240, x = e.x, y = e.y + 34) =>
    enemyBullets.push({ x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: 5 });
  const pat = e.pattern++ % 4;
  if (pat === 0) {                       // aimed spread fan
    const n = phase2 ? 9 : 7;
    for (let i = 0; i < n; i++) shoot(aim + (i - (n - 1) / 2) * .16, 255);
    beep(240, .18, "square", .05, -120);
  } else if (pat === 1) {                // radial bullet ring
    const n = phase2 ? 20 : 14, off = Math.random() * 6.283;
    for (let i = 0; i < n; i++) shoot(off + i / n * 6.283, 165);
    shockwave(e.x, e.y, "#ff8fb8", 95); beep(180, .25, "sawtooth", .06, -80);
  } else if (pat === 2) {                // summon escorts + twin aimed shots
    for (const dx of [-95, 95]) {
      enemies.push({ type: "dart", x: Math.max(30, Math.min(W - 30, e.x + dx)), y: e.y + 30, t: 0,
        hp: 1, maxHp: 1, r: 16, vy: 165, score: 100, color: "#ff7a59", fireTimer: 9, flash: 0, kx: 0, ky: 0, wobble: 0 });
    }
    shoot(aim - .07, 300, e.x - 42, e.y + 22); shoot(aim + .07, 300, e.x + 42, e.y + 22);
    floater(e.x, e.y - 74, "护卫出击!", "#ff8fb8");
  } else {                               // telegraphed charge dive
    e.chargeT = .78; e.chargeVx = Math.max(-260, Math.min(260, (player.x - e.x) * 1.6));
    floater(e.x, e.y - 74, "⚠️ 冲锋!", "#ffd75e"); beep(140, .4, "sawtooth", .08, 220);
  }
  e.attackTimer = phase2 ? 1.25 : 1.7;
}

/* ---------- update ---------- */
function update(dt) {
  S.time += dt;
  // background always drifts, even in menus
  for (const s of stars) { s.y += s.v * dt * (S.mode === "playing" ? 2.1 : .6); if (s.y > H) { s.y = -4; s.x = Math.random() * W; } }
  for (const c of clouds) { c.y += c.v * dt * (S.mode === "playing" ? 1.8 : .7); if (c.y - c.r > H) { c.y = -c.r; c.x = Math.random() * W; } }
  if (S.bannerTimer > 0) { S.bannerTimer -= dt; $("banner").style.opacity = Math.max(0, Math.min(1, S.bannerTimer)); }
  if (S.mode !== "playing") { updateParticles(dt); return; }

  // difficulty: a level every 25 seconds
  const newLevel = 1 + Math.floor(S.time / 25);
  if (newLevel > S.level) { S.level = newLevel; banner("LEVEL " + S.level); sfx.level(); updateHud(); }

  /* player movement: keyboard, else drag-to-pointer */
  let mx = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
  let my = (keys.ArrowDown || keys.KeyS ? 1 : 0) - (keys.ArrowUp || keys.KeyW ? 1 : 0);
  if (mx || my) { const m = Math.hypot(mx, my); player.x += mx / m * player.speed * dt; player.y += my / m * player.speed * dt; }
  else if (pointer) {
    const k = 1 - Math.pow(0.0001, dt);           // smooth follow
    player.x += (pointer.x - player.x) * k;
    player.y += (pointer.y - 56 - player.y) * k;  // keep finger below the plane
  }
  player.x += player.kx * dt; player.y += player.ky * dt;
  player.kx *= Math.pow(.0015, dt); player.ky *= Math.pow(.0015, dt);
  player.tilt += ((mx * .38) - player.tilt) * Math.min(1, dt * 10);
  player.x = Math.max(24, Math.min(W - 24, player.x));
  player.y = Math.max(70, Math.min(H - 34, player.y));
  player.invuln = Math.max(0, player.invuln - dt);
  player.shield = Math.max(0, player.shield - dt);

  /* firing: space, or always while dragging (touch friendly) */
  player.fireTimer -= dt;
  if ((keys.Space || pointer) && player.fireTimer <= 0) {
    player.fireTimer = 0.16; sfx.shoot();
    const shots = [[0, -640]];
    if (player.weapon >= 2) shots.push([-13, -600], [13, -600]);
    if (player.weapon >= 3) shots.push([-90, -560], [90, -560]);
    if (player.weapon >= 4) shots.push([-180, -500], [180, -500]);
    for (const [vx, vy] of shots) bullets.push({ x: player.x + vx * .06, y: player.y - 22, vx, vy, r: 4 });
  }

  /* spawning */
  const bossAlive = enemies.some(e => e.type === "boss");
  if (!bossAlive) {
    S.bossTimer -= dt;
    if (S.bossTimer <= 2 && !S.bossWarned) { S.bossWarned = true; banner("⚠️ 巨大敌机接近中 ⚠️"); }
    if (S.bossTimer <= 0) { spawnBoss(); S.bossTimer = 55; S.bossWarned = false; }
  }
  S.spawnTimer -= dt;
  if (S.spawnTimer <= 0 && !bossAlive) {
    spawnEnemy();
    if (S.level >= 3 && Math.random() < .45) spawnEnemy();
    S.spawnTimer = Math.max(.34, 1.05 - S.level * .085) * (0.75 + Math.random() * .5);
  }
  S.powerTimer -= dt;
  if (S.powerTimer <= 0) { spawnPowerup(); S.powerTimer = 9 + Math.random() * 7; }

  /* combo decay */
  if (S.comboTimer > 0) { S.comboTimer -= dt; if (S.comboTimer <= 0) { S.combo = 0; updateHud(); } }

  /* bullets */
  for (const b of bullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
  bullets = bullets.filter(b => b.y > -20 && b.x > -20 && b.x < W + 20);
  for (const b of enemyBullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
  enemyBullets = enemyBullets.filter(b => b.y < H + 20 && b.x > -20 && b.x < W + 20);

  /* enemies */
  for (const e of enemies) {
    e.t += dt; e.flash = Math.max(0, e.flash - dt); e.wobble = Math.max(0, e.wobble - dt);
    e.x += e.kx * dt; e.y += e.ky * dt;               // knockback impulse
    e.kx *= Math.pow(.0008, dt); e.ky *= Math.pow(.0008, dt);
    if (e.type === "boss") {
      if (!e.entered) { e.y += 62 * dt; if (e.y >= 132) { e.entered = true; shockwave(e.x, e.y, "#ff2e63", 130); S.shake = Math.max(S.shake, 8); } }
      else if (e.chargeT > 0) {                        // charge dive, then climb back
        e.chargeT -= dt; e.x += e.chargeVx * dt; e.y += (e.chargeT > .34 ? 430 : -360) * dt;
        if (Math.random() < .7) particles.push({ x: e.x + (Math.random() - .5) * 90, y: e.y - 30, vx: 0, vy: -60, life: .4, max: 1, r: 3, color: "#ff8fb8" });
      } else {
        e.x += (W / 2 + Math.sin(e.t * .72) * 128 - e.x) * Math.min(1, dt * 2.2);
        e.y += (132 + Math.sin(e.t * 1.35) * 20 - e.y) * Math.min(1, dt * 2.2);
        e.attackTimer -= dt;
        if (e.attackTimer <= 0) bossAttack(e);
      }
      e.x = Math.max(64, Math.min(W - 64, e.x)); e.y = Math.max(70, Math.min(H - 180, e.y));
      continue;
    }
    e.y += e.vy * dt;
    if (e.type === "weaver") e.x += Math.sin(e.t * 3.4) * 130 * dt;
    if (e.type === "ace") {
      e.x += Math.max(-1, Math.min(1, (player.x - e.x) / 90)) * 55 * dt;   // tracks you
      e.fireTimer -= dt;
      if (e.fireTimer <= 0 && e.y > 10 && e.y < player.y - 60) {
        e.fireTimer = Math.max(.85, 1.7 - S.level * .1);
        const dx = player.x - e.x, dy = player.y - e.y, m = Math.hypot(dx, dy) || 1;
        enemyBullets.push({ x: e.x, y: e.y + 18, vx: dx / m * 255, vy: dy / m * 255, r: 5 });
        beep(330, .12, "square", .03, -140);
      }
    }
    e.x = Math.max(20, Math.min(W - 20, e.x));
  }
  enemies = enemies.filter(e => e.type === "boss" || e.y < H + 50);

  /* bullet vs enemy */
  for (const e of enemies) {
    for (const b of bullets) {
      if (b.dead) continue;
      if (Math.hypot(b.x - e.x, b.y - e.y) < e.r + b.r) {
        b.dead = true; e.hp--; e.flash = .13; e.wobble = .2;
        const bm = Math.hypot(b.vx, b.vy) || 1;
        const resist = e.type === "boss" ? .12 : e.type === "ace" ? .38 : 1;
        e.kx += b.vx / bm * 240 * resist; e.ky += b.vy / bm * 240 * resist;   // knockback
        explode(b.x, b.y, "#ffe9a3", 8);
        shockwave(b.x, b.y, "#fff3b0", e.type === "boss" ? 46 : 30);
        beep(520 + Math.random() * 160, .05, "square", .02, -200);
        if (e.type === "ace" && e.hp > 0) S.hitstop = Math.max(S.hitstop, .018);
        if (e.hp <= 0 && !e.dead) {
          e.dead = true; S.combo++; S.comboTimer = 2.4;
          const gained = e.score + Math.min(200, S.combo * 10);
          S.score += gained; floater(e.x, e.y, "+" + gained);
          const big = e.type === "boss", ace = e.type === "ace";
          explode(e.x, e.y, e.color, big ? 110 : ace ? 48 : 28);
          explode(e.x, e.y, "#ffffff", big ? 40 : 12);
          shockwave(e.x, e.y, e.color, big ? 190 : ace ? 95 : 62);
          S.hitstop = Math.max(S.hitstop, big ? .2 : ace ? .085 : .04);      // hitstop freeze
          S.shake = Math.max(S.shake, big ? 17 : ace ? 8 : 3.5); sfx.boom();
          if (big) {
            banner("🏆 BOSS 击破! +" + gained); floater(e.x, e.y - 46, "BOSS DOWN!", "#ffd75e");
            spawnPowerup(e.x - 34, e.y); spawnPowerup(e.x + 34, e.y);
            enemyBullets = [];                       // clear the bullet field as a reward
          } else if (Math.random() < .13) spawnPowerup(e.x, e.y);
          updateHud();
        }
      }
    }
  }
  bullets = bullets.filter(b => !b.dead);
  enemies = enemies.filter(e => !e.dead);

  /* powerups */
  for (const p of powerups) {
    p.t += dt; p.y += p.vy * dt; p.x += Math.sin(p.t * 2.6) * 26 * dt;
    if (Math.hypot(p.x - player.x, p.y - player.y) < player.r + 17) {
      p.dead = true; sfx.power();
      if (p.kind === "weapon") { player.weapon = Math.min(4, player.weapon + 1); floater(player.x, player.y - 34, "⭐ 火力强化!"); }
      if (p.kind === "shield") { player.shield = 7; floater(player.x, player.y - 34, "🛡️ 护盾!"); }
      if (p.kind === "life")   { S.lives = Math.min(5, S.lives + 1); floater(player.x, player.y - 34, "❤️ +1"); }
      explode(player.x, player.y, "#9fe8ff", 16); updateHud();
    }
  }
  powerups = powerups.filter(p => !p.dead && p.y < H + 40);

  /* player damage */
  const hurt = () => {
    if (player.invuln > 0) return;
    if (player.shield > 0) { player.shield = 0; player.invuln = 1.2; explode(player.x, player.y, "#9fe8ff", 22); floater(player.x, player.y - 34, "护盾抵挡!"); return; }
    S.lives--; S.combo = 0; player.weapon = Math.max(1, player.weapon - 1);
    player.invuln = 2; S.shake = 19; S.hurtFlash = .55; S.hitstop = Math.max(S.hitstop, .075);
    player.ky += 320; player.kx += (Math.random() - .5) * 260;   // knocked back
    shockwave(player.x, player.y, "#ff5b74", 105);
    sfx.hit(); explode(player.x, player.y, "#ffb3c2", 40); updateHud();
    if (S.lives <= 0) { explode(player.x, player.y, "#ffffff", 70); gameOver(); }
  };
  for (const e of enemies) if (Math.hypot(e.x - player.x, e.y - player.y) < e.r + player.r - 4) { e.dead = true; explode(e.x, e.y, e.color, 26); hurt(); }
  enemies = enemies.filter(e => !e.dead);
  for (const b of enemyBullets) if (Math.hypot(b.x - player.x, b.y - player.y) < b.r + player.r - 5) { b.dead = true; hurt(); }
  enemyBullets = enemyBullets.filter(b => !b.dead);

  updateParticles(dt);
  S.shake = Math.max(0, S.shake - dt * 26);
}
function updateParticles(dt) {
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= .92; p.vy = p.vy * .92 + 130 * dt; p.life -= dt; }
  particles = particles.filter(p => p.life > 0);
  for (const f of floaters) { f.y -= 46 * dt; f.life -= dt * .85; }
  floaters = floaters.filter(f => f.life > 0);
  for (const w of shockwaves) { w.life -= dt; w.r += (w.maxR - w.r) * Math.min(1, dt * 11); }
  shockwaves = shockwaves.filter(w => w.life > 0);
  S.hurtFlash = Math.max(0, S.hurtFlash - dt * 1.5);
}

/* ---------- drawing ---------- */
function drawPlane(x, y, tilt, invuln) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(tilt);
  if (invuln > 0 && Math.floor(S.time * 14) % 2 === 0) ctx.globalAlpha = .35;
  // engine flame
  const fl = 16 + Math.sin(S.time * 42) * 6;
  const fg = ctx.createLinearGradient(0, 18, 0, 18 + fl + 14);
  fg.addColorStop(0, "rgba(255,240,170,.95)"); fg.addColorStop(.5, "rgba(255,140,50,.8)"); fg.addColorStop(1, "rgba(255,80,40,0)");
  ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(-6, 18); ctx.lineTo(0, 18 + fl + 14); ctx.lineTo(6, 18); ctx.closePath(); ctx.fill();
  // wings (pink, to match the pilot 🦄)
  ctx.fillStyle = "#ff8fb8";
  ctx.beginPath(); ctx.moveTo(-6, 2); ctx.lineTo(-34, 20); ctx.lineTo(-30, 8); ctx.lineTo(-7, -4); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(6, 2); ctx.lineTo(34, 20); ctx.lineTo(30, 8); ctx.lineTo(7, -4); ctx.closePath(); ctx.fill();
  // fuselage
  const bg = ctx.createLinearGradient(-11, 0, 11, 0);
  bg.addColorStop(0, "#dbe9ff"); bg.addColorStop(.5, "#ffffff"); bg.addColorStop(1, "#a9c6f5");
  ctx.fillStyle = bg; ctx.beginPath();
  ctx.moveTo(0, -30); ctx.quadraticCurveTo(11, -12, 10, 8); ctx.lineTo(7, 20); ctx.lineTo(-7, 20); ctx.lineTo(-10, 8);
  ctx.quadraticCurveTo(-11, -12, 0, -30); ctx.fill();
  // canopy + unicorn horn
  ctx.fillStyle = "#57b6ff"; ctx.beginPath(); ctx.ellipse(0, -9, 6, 11, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.beginPath(); ctx.ellipse(-2, -13, 2.2, 5, -.3, 0, 6.283); ctx.fill();
  ctx.fillStyle = "#ffd75e"; ctx.beginPath(); ctx.moveTo(-3, -27); ctx.lineTo(0, -42); ctx.lineTo(3, -27); ctx.closePath(); ctx.fill();
  ctx.restore();
  if (player.shield > 0) {
    ctx.save(); ctx.globalAlpha = .55 + Math.sin(S.time * 6) * .2;
    ctx.strokeStyle = "#7fe3ff"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y, 36, 0, 6.283); ctx.stroke(); ctx.restore();
  }
}
function drawEnemy(e) {
  const jit = e.wobble > 0 ? e.wobble * 26 : 0;                 // hit shake jitter
  ctx.save(); ctx.translate(e.x + (Math.random() - .5) * jit, e.y + (Math.random() - .5) * jit);
  if (e.wobble > 0) { const sq = 1 + Math.sin(e.wobble * 55) * .13; ctx.scale(sq, 2 - sq > 0 ? 1 / sq : 1); }
  if (e.type === "boss") {
    const flash = e.flash > 0, phase2 = e.hp < e.maxHp * .5;
    ctx.fillStyle = flash ? "#ffffff" : "#5b1030";              // huge swept wings
    ctx.beginPath(); ctx.moveTo(-18, -6); ctx.lineTo(-118, 34); ctx.lineTo(-104, 2); ctx.lineTo(-112, -34); ctx.lineTo(-30, -30); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(18, -6); ctx.lineTo(118, 34); ctx.lineTo(104, 2); ctx.lineTo(112, -34); ctx.lineTo(30, -30); ctx.closePath(); ctx.fill();
    ctx.fillStyle = flash ? "#ffe9a3" : "#ff2e63";              // wing tips + cannons
    for (const sx of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(sx * 104, 2); ctx.lineTo(sx * 118, 34); ctx.lineTo(sx * 88, 26); ctx.closePath(); ctx.fill();
      ctx.fillRect(sx * 46 - 5, 18, 10, 30);
      ctx.fillStyle = flash ? "#ffffff" : "#ffd75e"; ctx.beginPath(); ctx.arc(sx * 46, 50, 5, 0, 6.283); ctx.fill();
      ctx.fillStyle = flash ? "#ffe9a3" : "#ff2e63";
    }
    const hull = ctx.createLinearGradient(-34, 0, 34, 0);       // armoured hull
    hull.addColorStop(0, flash ? "#fff" : "#8e1e46"); hull.addColorStop(.5, flash ? "#fff" : "#e83e6b"); hull.addColorStop(1, flash ? "#fff" : "#8e1e46");
    ctx.fillStyle = hull; ctx.beginPath();
    ctx.moveTo(0, 66); ctx.quadraticCurveTo(36, 30, 32, -22); ctx.lineTo(16, -52); ctx.lineTo(-16, -52); ctx.lineTo(-32, -22);
    ctx.quadraticCurveTo(-36, 30, 0, 66); ctx.fill();
    ctx.fillStyle = flash ? "#ffd75e" : "#2a0a18";              // glowing core
    ctx.beginPath(); ctx.ellipse(0, 2, 17, 26, 0, 0, 6.283); ctx.fill();
    const pulse = .65 + Math.sin(S.time * (phase2 ? 11 : 6)) * .35;
    ctx.fillStyle = `rgba(255,${phase2 ? 60 : 150},90,${pulse})`;
    ctx.beginPath(); ctx.arc(0, 4, phase2 ? 12 : 10, 0, 6.283); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(-3, 0, 3.4, 0, 6.283); ctx.fill();
    ctx.strokeStyle = phase2 ? "#ffd75e" : "#ff8fb8"; ctx.lineWidth = 2.5;   // rotating guard ring
    ctx.setLineDash([16, 12]); ctx.lineDashOffset = -S.time * 46;
    ctx.beginPath(); ctx.arc(0, 2, 74, 0, 6.283); ctx.stroke(); ctx.setLineDash([]);
    if (e.chargeT > .34) { ctx.fillStyle = "rgba(255,215,94,.9)"; ctx.font = "900 26px system-ui"; ctx.textAlign = "center"; ctx.fillText("!", 0, -66); }
    ctx.restore();
    // boss HP bar across the top
    ctx.fillStyle = "rgba(0,0,0,.55)"; ctx.fillRect(46, 52, W - 92, 13);
    ctx.fillStyle = phase2 ? "#ff4757" : "#ff2e63"; ctx.fillRect(48, 54, (W - 96) * Math.max(0, e.hp / e.maxHp), 9);
    ctx.strokeStyle = "rgba(255,255,255,.65)"; ctx.lineWidth = 1; ctx.strokeRect(46, 52, W - 92, 13);
    ctx.fillStyle = "#fff"; ctx.font = "800 11px system-ui"; ctx.textAlign = "center";
    ctx.fillText("👑 BOSS", W / 2, 48);
    return;
  }
  const flash = e.flash > 0;
  ctx.fillStyle = flash ? "#ffffff" : e.color;
  ctx.beginPath();                       // dart-shaped hostile, nose down
  ctx.moveTo(0, e.r + 8); ctx.lineTo(e.r, -e.r * .7); ctx.lineTo(e.r * .38, -e.r * .25);
  ctx.lineTo(-e.r * .38, -e.r * .25); ctx.lineTo(-e.r, -e.r * .7); ctx.closePath(); ctx.fill();
  ctx.fillStyle = flash ? "#ffd75e" : "rgba(20,10,30,.85)";
  ctx.beginPath(); ctx.ellipse(0, 1, e.r * .3, e.r * .42, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = "#ff4757";
  ctx.beginPath(); ctx.arc(-e.r * .16, 0, 2.4, 0, 6.283); ctx.arc(e.r * .16, 0, 2.4, 0, 6.283); ctx.fill();
  if (e.type === "ace") { ctx.strokeStyle = "#ffd75e"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, e.r + 5 + Math.sin(S.time * 5) * 2, 0, 6.283); ctx.stroke(); }
  ctx.restore();
  if (e.maxHp > 1) {                     // hp bar
    ctx.fillStyle = "rgba(255,255,255,.25)"; ctx.fillRect(e.x - 18, e.y - e.r - 13, 36, 4);
    ctx.fillStyle = "#7dff9a"; ctx.fillRect(e.x - 18, e.y - e.r - 13, 36 * Math.max(0, e.hp / e.maxHp), 4);
  }
}
function draw() {
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  if (S.shake > 0) ctx.translate((Math.random() - .5) * S.shake, (Math.random() - .5) * S.shake);
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#0b1440"); sky.addColorStop(.55, "#17306e"); sky.addColorStop(1, "#3a2a6e");
  ctx.fillStyle = sky; ctx.fillRect(-16, -16, W + 32, H + 32);
  // distant planet + moon glow
  const glow = ctx.createRadialGradient(W - 74, 104, 8, W - 74, 104, 120);
  glow.addColorStop(0, "rgba(255,214,240,.5)"); glow.addColorStop(1, "rgba(255,214,240,0)");
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, 280);
  ctx.fillStyle = "#ffe3f1"; ctx.beginPath(); ctx.arc(W - 74, 104, 27, 0, 6.283); ctx.fill();
  ctx.fillStyle = "rgba(255,170,205,.55)"; ctx.beginPath(); ctx.arc(W - 84, 96, 7, 0, 6.283); ctx.arc(W - 62, 114, 5, 0, 6.283); ctx.fill();
  for (const s of stars) { ctx.globalAlpha = .35 + (s.s / 2.4) * .65; ctx.fillStyle = "#dcecff"; ctx.fillRect(s.x, s.y, s.s, s.s * 2.6); }
  ctx.globalAlpha = 1;
  for (const c of clouds) {
    ctx.fillStyle = `rgba(210,228,255,${c.a})`;
    ctx.beginPath(); ctx.ellipse(c.x, c.y, c.r, c.r * .36, 0, 0, 6.283);
    ctx.ellipse(c.x - c.r * .5, c.y + 6, c.r * .62, c.r * .28, 0, 0, 6.283);
    ctx.ellipse(c.x + c.r * .5, c.y + 6, c.r * .62, c.r * .28, 0, 0, 6.283); ctx.fill();
  }
  // powerups
  const icons = { weapon: "⭐", shield: "🛡️", life: "❤️" };
  for (const p of powerups) {
    ctx.save(); ctx.translate(p.x, p.y);
    ctx.fillStyle = "rgba(255,215,94,.18)"; ctx.beginPath(); ctx.arc(0, 0, 20 + Math.sin(p.t * 6) * 3, 0, 6.283); ctx.fill();
    ctx.strokeStyle = "rgba(255,215,94,.8)"; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(0, 0, 17, 0, 6.283); ctx.stroke();
    ctx.font = "19px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(icons[p.kind], 0, 1);
    ctx.restore();
  }
  for (const e of enemies) drawEnemy(e);
  // bullets with glow trails
  ctx.lineCap = "round";
  for (const b of bullets) {
    ctx.strokeStyle = "rgba(255,220,110,.35)"; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(b.x - b.vx * .022, b.y - b.vy * .022); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.strokeStyle = "#fff3b0"; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(b.x - b.vx * .016, b.y - b.vy * .016); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  for (const b of enemyBullets) {
    ctx.fillStyle = "rgba(255,70,90,.35)"; ctx.beginPath(); ctx.arc(b.x, b.y, 10, 0, 6.283); ctx.fill();
    ctx.fillStyle = "#ff5b74"; ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, 6.283); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(b.x - 1.5, b.y - 1.5, 1.8, 0, 6.283); ctx.fill();
  }
  if (S.mode !== "over") drawPlane(player.x, player.y + Math.sin(S.time * 3) * 2.5, player.tilt, player.invuln);
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const w of shockwaves) {                                 // expanding impact rings
    ctx.globalAlpha = Math.max(0, w.life / w.maxLife) * .85;
    ctx.strokeStyle = w.color; ctx.lineWidth = 1 + 4 * (w.life / w.maxLife);
    ctx.beginPath(); ctx.arc(w.x, w.y, w.r, 0, 6.283); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = "center"; ctx.font = "800 16px system-ui,sans-serif";
  for (const f of floaters) { ctx.globalAlpha = Math.max(0, f.life); ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y); }
  ctx.globalAlpha = 1;
  // vignette
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * .34, W / 2, H / 2, H * .78);
  vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(2,4,18,.5)");
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  if (S.hurtFlash > 0) {                                        // red damage flash
    const hg = ctx.createRadialGradient(W / 2, H / 2, H * .22, W / 2, H / 2, H * .72);
    hg.addColorStop(0, "rgba(255,40,70,0)"); hg.addColorStop(1, `rgba(255,40,70,${S.hurtFlash * .75})`);
    ctx.fillStyle = hg; ctx.fillRect(0, 0, W, H);
  }
  if (S.hitstop > .03) { ctx.fillStyle = `rgba(255,255,255,${Math.min(.16, S.hitstop)})`; ctx.fillRect(0, 0, W, H); }
}

/* ---------- main loop (fixed-ish timestep, capped) ---------- */
let last = performance.now();
function frame(now) {
  const rawDt = Math.min(.033, (now - last) / 1000); last = now;
  let dt = rawDt;
  if (S.hitstop > 0) { S.hitstop -= rawDt; dt = rawDt * .07; }  // hitstop: near-freeze, then release
  if (S.mode !== "paused") update(dt);
  draw();
  requestAnimationFrame(frame);
}

/* ---------- input ---------- */
window.addEventListener("keydown", e => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.code === "KeyP" || e.code === "Escape") togglePause();
  if ((e.code === "Enter" || e.code === "Space") && S.mode !== "playing" && S.mode !== "paused") startGame();
});
window.addEventListener("keyup", e => keys[e.code] = false);
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
}
canvas.addEventListener("pointerdown", e => { pointer = toGame(e); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener("pointermove", e => { if (pointer) pointer = toGame(e); });
const endPointer = () => pointer = null;
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);
document.addEventListener("visibilitychange", () => { if (document.hidden) togglePause(true); });

$("startBtn").addEventListener("click", startGame);
$("againBtn").addEventListener("click", startGame);
$("resumeBtn").addEventListener("click", () => togglePause(false));
$("pauseBtn").addEventListener("click", () => togglePause());
$("muteBtn").addEventListener("click", e => { muted = !muted; e.currentTarget.textContent = muted ? "🔇" : "🔊"; });

resize(); updateHud(); requestAnimationFrame(frame);
