// Sunset Speedway — a two-lap kart racer against seven rival karts.
// Opens already rolling: steer, drift for boost, grab item boxes and coins,
// and beat the pack home. No menu, no build step, no network.
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const W = 1280, H = 720;
canvas.width = W; canvas.height = H;

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const TIME_SCALE = Math.min(10, Math.max(1, Number(params.get('fast')) || 1));
let seed = (Number(params.get('seed')) || 20261223) >>> 0;
function rng() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const fmtTime = (t) => {
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
};

// ---------- track ----------
const SEG = 200;                 // segment length (world units)
const RUMBLE = 3;                // segments per rumble strip
const ROAD_W = 2000;             // road half-width
const LANES = 3;
const CAM_H = 1050;
const CAM_DEPTH = 0.84;          // 1 / tan(fov/2)
const DRAW_DIST = 150;
const PLAYER_Z = CAM_H * CAM_DEPTH;
const MAX_SPEED = 12200;
const BOOST_SPEED = 15600;
const OFFROAD_MAX = 5400;
const LAPS = 2;

const segments = [];
function lastY() { return segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y; }
function addSegment(curve, y) {
  const n = segments.length;
  segments.push({
    index: n, curve,
    p1: { world: { y: lastY(), z: n * SEG }, camera: {}, screen: {} },
    p2: { world: { y, z: (n + 1) * SEG }, camera: {}, screen: {} },
    sprites: [], objects: [], boostPad: false,
    color: Math.floor(n / RUMBLE) % 2,
  });
}
function addRoad(enter, hold, leave, curve, y) {
  const startY = lastY(), endY = startY + y * SEG, total = enter + hold + leave;
  for (let n = 0; n < enter; n++) addSegment(curve * (n / enter), lerp(startY, endY, n / total));
  for (let n = 0; n < hold; n++) addSegment(curve, lerp(startY, endY, (enter + n) / total));
  for (let n = 0; n < leave; n++) addSegment(curve * (1 - n / leave), lerp(startY, endY, (enter + hold + n) / total));
}
const CURVE = { easy: 2, med: 4, hard: 6 };
const HILL = { low: 20, med: 40, high: 60 };
function buildTrack() {
  addRoad(40, 40, 40, 0, 0);                       // start straight
  addRoad(50, 50, 50, CURVE.easy, HILL.low);
  addRoad(50, 50, 50, -CURVE.med, -HILL.low);
  addRoad(40, 40, 40, 0, HILL.med);
  addRoad(60, 60, 60, CURVE.hard, 0);             // the big sweeper
  addRoad(40, 40, 40, -CURVE.easy, -HILL.med);
  addRoad(50, 50, 50, -CURVE.hard, HILL.low);      // hairpin left
  addRoad(40, 40, 40, CURVE.med, 0);
  addRoad(50, 50, 50, CURVE.med, HILL.high);       // climb
  addRoad(40, 40, 40, 0, -HILL.high);              // crest and drop
  addRoad(60, 60, 60, -CURVE.med, 0);
  addRoad(50, 50, 50, CURVE.hard, -HILL.low);
  addRoad(40, 40, 40, -CURVE.easy, HILL.low);
  addRoad(50, 50, 50, 0, 0);                       // home straight
  // close the loop smoothly back to y=0
  const total = segments.length;
  const yEnd = lastY();
  for (let i = 0; i < total; i++) {
    const t = i / total;
    segments[i].p1.world.y -= yEnd * t;
    segments[i].p2.world.y -= yEnd * ((i + 1) / total);
  }
  decorate();
}
const TRACK_LEN = () => segments.length * SEG;
function findSegment(z) {
  const n = segments.length;
  return segments[((Math.floor(z / SEG) % n) + n) % n];
}
function decorate() {
  const n = segments.length;
  for (let i = 10; i < n; i += 4) {
    const side = i % 8 === 0 ? -1 : 1;
    const kind = rng();
    segments[i].sprites.push({
      kind: kind < 0.55 ? 'tree' : kind < 0.75 ? 'pine' : kind < 0.9 ? 'sign' : 'balloon',
      offset: side * (2.1 + rng() * 2.6),
      hue: Math.floor(rng() * 360),
    });
    if (rng() < 0.4) segments[i + 2 < n ? i + 2 : i].sprites.push({
      kind: rng() < 0.7 ? 'tree' : 'pine',
      offset: -side * (2.4 + rng() * 3),
      hue: Math.floor(rng() * 360),
    });
  }
  // grandstands + flags near the start/finish
  for (let i = 0; i < 26; i += 2) {
    segments[i].sprites.push({ kind: 'stand', offset: -2.9, hue: i * 14 % 360 });
    segments[i].sprites.push({ kind: 'flag', offset: 1.9, hue: (i * 47) % 360 });
  }
  // coins in arcs, item boxes in rows, boost pads on straights
  for (let base = 130; base < n - 60; base += 150 + Math.floor(rng() * 90)) {
    const lane = [-0.55, 0, 0.55][Math.floor(rng() * 3)];
    for (let k = 0; k < 6; k++) {
      segments[base + k * 3].objects.push({ kind: 'coin', offset: lane + Math.sin(k / 5 * Math.PI) * 0.35, takenLap: -1 });
    }
  }
  for (let base = 260; base < n - 40; base += 330) {
    for (const lane of [-0.6, 0, 0.6]) {
      segments[base].objects.push({ kind: 'box', offset: lane, takenLap: -1 });
    }
  }
  for (const base of [90, 560, 1010, 1420]) {
    if (base < n) for (let k = 0; k < 3; k++) segments[base + k].boostPad = true;
  }
}
buildTrack();
const trackLength = TRACK_LEN();

// ---------- racers ----------
const RIVALS = [
  { name: 'Ruby', body: '#e63b3b', helmet: '#ffd23f', skill: 0.885 },
  { name: 'Bolt', body: '#2f7de1', helmet: '#ffffff', skill: 0.87 },
  { name: 'Mint', body: '#2ec46a', helmet: '#123c2a', skill: 0.855 },
  { name: 'Plum', body: '#8b46c7', helmet: '#ffd7f2', skill: 0.84 },
  { name: 'Peach', body: '#ff8a3d', helmet: '#5b2a00', skill: 0.825 },
  { name: 'Sky', body: '#37c8d9', helmet: '#0b3b4d', skill: 0.81 },
  { name: 'Rose', body: '#ff5fa2', helmet: '#ffffff', skill: 0.795 },
];
const player = {
  name: 'You', body: '#ffd23f', helmet: '#e63b3b',
  x: 0, dist: 0, speed: 0, lap: 1,
};
let rivals = [];
let race = null;

function resetRace() {
  player.x = 0; player.dist = 0; player.speed = MAX_SPEED * 0.42; player.lap = 1;
  rivals = RIVALS.map((r, i) => ({
    ...r,
    x: [-0.55, 0.55, -0.3, 0.3, -0.6, 0.6, 0][i],
    dist: 900 + i * 620,                 // the pack starts ahead of you
    speed: MAX_SPEED * 0.46,
    wobble: rng() * Math.PI * 2,
    spin: 0, finishedAt: null,
  }));
  for (const s of segments) for (const o of s.objects) o.takenLap = -1;
  race = {
    mode: 'racing', time: 0, countdown: 1.7, lastCount: 4,
    place: 8, bestPlace: 8, coins: 0, drifts: 0, overtakes: 0, bumps: 0,
    driftCharge: 0, drifting: false, driftDir: 0, boost: 0, star: 0,
    item: null, banner: '', bannerT: 0, hintT: 7, lapStart: 0,
    lapTimes: [], finishPlace: null, finishTime: null, shake: 0,
    bananas: [], paused: false, muted: false, goFlash: 0,
  };
  announce('Race started. You are 8th of 8. Steer with arrow keys, drift with Space.');
}
function announce(msg) { statusEl.textContent = msg; }
function banner(text, t = 1.6) { race.banner = text; race.bannerT = t; }

// ---------- audio (synthesised, starts on first input) ----------
let audio = null, engineOsc = null, engineGain = null;
function ensureAudio() {
  if (audio) { if (audio.state === 'suspended') audio.resume(); return; }
  try {
    audio = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = audio.createOscillator();
    engineOsc.type = 'sawtooth';
    engineGain = audio.createGain();
    engineGain.gain.value = 0;
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 900;
    engineOsc.connect(filter).connect(engineGain).connect(audio.destination);
    engineOsc.start();
  } catch (e) { audio = null; }
}
function beep(freq, dur = 0.12, type = 'square', vol = 0.08, slide = 0) {
  if (!audio || race.muted) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.value = freq;
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), audio.currentTime + dur);
  g.gain.setValueAtTime(vol, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
  o.connect(g).connect(audio.destination);
  o.start(); o.stop(audio.currentTime + dur);
}
const sfx = {
  coin: () => beep(1320, 0.09, 'square', 0.05, 660),
  box: () => { beep(660, 0.1); setTimeout(() => beep(990, 0.14), 70); },
  boost: () => beep(300, 0.35, 'sawtooth', 0.07, 700),
  bump: () => beep(110, 0.16, 'triangle', 0.14, -50),
  overtake: () => { beep(880, 0.09); setTimeout(() => beep(1174, 0.12), 70); },
  count: () => beep(440, 0.14),
  go: () => beep(880, 0.4, 'square', 0.1),
  lap: () => { beep(784, 0.1); setTimeout(() => beep(1046, 0.16), 90); },
  fanfare: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.28, 'square', 0.09), i * 140)),
};

// ---------- input ----------
const keys = {};
const touch = { left: false, right: false, drift: false };
addEventListener('keydown', (e) => {
  ensureAudio();
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.preventDefault();
  if (e.repeat) return;
  keys[e.key.toLowerCase()] = true;
  if (e.key === ' ') keys.space = true;
  if (e.key.toLowerCase() === 'e' || e.key === 'Enter') useItem();
  if (e.key.toLowerCase() === 'm') { race.muted = !race.muted; banner(race.muted ? 'Sound off' : 'Sound on', 0.9); }
  if (e.key.toLowerCase() === 'p' || e.key === 'Escape') {
    if (race.mode === 'racing') { race.paused = !race.paused; banner(race.paused ? 'Paused — P to resume' : 'Go!', 0.9); }
  }
  if (e.key.toLowerCase() === 'r' && race.mode === 'finished') resetRace();
});
addEventListener('keyup', (e) => {
  keys[e.key.toLowerCase()] = false;
  if (e.key === ' ') keys.space = false;
});
let touchButtons = [];
canvas.addEventListener('pointerdown', (e) => {
  ensureAudio();
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width * W;
  const y = (e.clientY - r.top) / r.height * H;
  if (race.mode === 'finished') { resetRace(); return; }
  for (const b of touchButtons) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
      if (b.id === 'item') useItem(); else touch[b.id] = true;
      canvas.setPointerCapture(e.pointerId);
      return;
    }
  }
});
const clearTouch = () => { touch.left = touch.right = touch.drift = false; };
canvas.addEventListener('pointerup', clearTouch);
canvas.addEventListener('pointercancel', clearTouch);

function useItem() {
  if (!race || race.mode !== 'racing' || !race.item) return;
  const item = race.item; race.item = null;
  if (item === 'mushroom') { race.boost = Math.max(race.boost, 1.7); banner('🍄 Mushroom boost!', 1.1); sfx.boost(); }
  if (item === 'star') { race.star = 5; banner('⭐ Star power!', 1.1); sfx.box(); }
  if (item === 'banana') {
    race.bananas.push({ dist: player.dist - 500, x: player.x, lap: player.lap });
    banner('🍌 Banana dropped!', 1.1); beep(500, 0.15, 'triangle', 0.08, -250);
  }
}

// ---------- particles ----------
const particles = [];
function spawnParticles(x, y, n, colors, spread = 260, up = -160, life = 0.7, size = 5) {
  for (let i = 0; i < n; i++) {
    particles.push({
      x, y,
      vx: (Math.random() - 0.5) * spread,
      vy: up * Math.random() - 40,
      life: life * (0.5 + Math.random() * 0.8), maxLife: life,
      color: colors[Math.floor(Math.random() * colors.length)],
      size: size * (0.5 + Math.random()),
      grav: 520,
    });
  }
  if (particles.length > 700) particles.splice(0, particles.length - 700);
}

// ---------- race logic ----------
function playerSegment() { return findSegment(player.dist % trackLength); }

function update(dt) {
  if (race.paused) return;
  race.bannerT = Math.max(0, race.bannerT - dt);
  race.hintT = Math.max(0, race.hintT - dt);
  race.goFlash = Math.max(0, race.goFlash - dt);
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.grav * dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
  if (race.mode === 'finished') {
    if (Math.random() < 0.25) {
      spawnParticles(200 + Math.random() * (W - 400), 120, 3,
        ['#ffd23f', '#ff5fa2', '#37c8d9', '#2ec46a', '#ffffff'], 120, 30, 1.6, 6);
    }
    player.speed = Math.max(0, player.speed - MAX_SPEED * 0.25 * dt);
    player.dist += player.speed * dt;
    for (const r of rivals) r.dist += r.speed * dt * 0.6;
    return;
  }

  race.time += dt;
  if (race.countdown > 0) {
    race.countdown -= dt;
    const c = Math.ceil(race.countdown / 0.55);
    if (c !== race.lastCount && c >= 1 && c <= 3) { race.lastCount = c; sfx.count(); }
    if (race.countdown <= 0) { banner('GO!', 1.0); race.goFlash = 0.5; sfx.go(); }
  }
  const seg = playerSegment();
  const speedPct = player.speed / MAX_SPEED;
  const steerIn = ((keys.arrowright || keys.d || touch.right) ? 1 : 0) -
                  ((keys.arrowleft || keys.a || touch.left) ? 1 : 0);
  const braking = keys.arrowdown || keys.s;
  const wantDrift = (keys.space || keys.shift || touch.drift) && steerIn !== 0 && speedPct > 0.42;

  // drift: hold Space while steering, release for a boost
  if (wantDrift) {
    if (!race.drifting) { race.drifting = true; race.driftDir = steerIn; race.driftCharge = 0; }
    race.driftCharge += dt;
    const sparkColors = race.driftCharge > 1.1 ? ['#ff9f1a', '#ffd23f', '#ffffff']
      : race.driftCharge > 0.45 ? ['#37c8d9', '#ffffff'] : ['#cfd8ff', '#ffffff'];
    spawnParticles(W / 2 - race.driftDir * 120, H - 46, 3, sparkColors, 320, -60, 0.4, 4);
  } else if (race.drifting) {
    race.drifting = false;
    if (race.driftCharge > 1.1) { race.boost = Math.max(race.boost, 2.0); race.drifts++; banner('🔥 SUPER DRIFT BOOST!', 1.1); sfx.boost(); }
    else if (race.driftCharge > 0.45) { race.boost = Math.max(race.boost, 1.15); race.drifts++; banner('💨 Drift boost!', 0.9); sfx.boost(); }
    race.driftCharge = 0;
  }
  race.boost = Math.max(0, race.boost - dt);
  race.star = Math.max(0, race.star - dt);

  // steering + centrifugal pull
  const steerPower = race.drifting ? 3.1 : 2.25;
  player.x += steerIn * steerPower * speedPct * dt;
  player.x -= seg.curve * speedPct * dt * 0.42;
  player.x = clamp(player.x, -2.3, 2.3);
  const offroad = Math.abs(player.x) > 1.02;

  // speed
  const topSpeed = race.boost > 0 || race.star > 0 ? BOOST_SPEED
    : offroad ? OFFROAD_MAX : MAX_SPEED;
  if (braking) player.speed -= MAX_SPEED * 0.85 * dt;
  else if (player.speed < topSpeed) player.speed += (topSpeed - player.speed) * Math.min(1, dt * (race.boost > 0 ? 1.8 : 0.9)) + 520 * dt;
  else player.speed -= (player.speed - topSpeed) * Math.min(1, dt * (offroad ? 1.8 : 0.8));
  if (race.drifting) player.speed -= player.speed * 0.06 * dt;
  player.speed = clamp(player.speed, 0, BOOST_SPEED);
  if (offroad && speedPct > 0.3) {
    race.shake = 5;
    spawnParticles(W / 2 + (Math.random() - 0.5) * 220, H - 40, 2, ['#7ec850', '#a9743f', '#5da33c'], 200, -120, 0.5, 5);
  } else race.shake = Math.max(0, race.shake - dt * 26);

  const prevDist = player.dist;
  player.dist += player.speed * dt;

  // boost pads
  if (seg.boostPad && Math.abs(player.x) < 0.85 && race.boost < 0.4) {
    race.boost = 0.9; banner('⚡ Boost pad!', 0.8); sfx.boost();
  }
  // coins + item boxes on the segment we are crossing
  for (const o of seg.objects) {
    if (o.takenLap === player.lap) continue;
    if (Math.abs(player.x - o.offset) < 0.42) {
      o.takenLap = player.lap;
      if (o.kind === 'coin') {
        race.coins++; sfx.coin();
        spawnParticles(W / 2, H - 190, 8, ['#ffd23f', '#fff3b0'], 240, -200, 0.55, 5);
        if (race.coins % 10 === 0) { race.boost = Math.max(race.boost, 0.8); banner('🪙 10 coins — speed up!', 1.0); }
      } else if (!race.item) {
        race.item = ['mushroom', 'star', 'banana'][Math.floor(Math.random() * 3)];
        banner({ mushroom: '🍄 Mushroom! Press E', star: '⭐ Star! Press E', banana: '🍌 Banana! Press E' }[race.item], 1.3);
        sfx.box();
        spawnParticles(W / 2, H - 210, 14, ['#ff5fa2', '#37c8d9', '#ffd23f', '#2ec46a'], 340, -240, 0.7, 6);
      }
    }
  }

  // rivals
  for (const r of rivals) {
    const rSeg = findSegment(r.dist % trackLength);
    let target = MAX_SPEED * r.skill;
    // gentle rubber-banding keeps the pack in sight, never decides it
    const gap = r.dist - player.dist;
    if (gap > 9000) target *= 0.94;
    if (gap < -9000) target *= 1.045;
    if (Math.abs(rSeg.curve) > 4.5) target *= 0.9;
    if (r.spin > 0) { r.spin -= dt; target = MAX_SPEED * 0.25; }
    r.speed += clamp(target - r.speed, -MAX_SPEED * 0.5 * dt, MAX_SPEED * 0.5 * dt);
    r.dist += r.speed * dt;
    r.wobble += dt * 0.7;
    const laneTarget = Math.sin(r.wobble + r.dist * 0.00004) * 0.55 - rSeg.curve * 0.05;
    r.x += clamp(laneTarget - r.x, -dt * 0.8, dt * 0.8);
    if (r.finishedAt === null && r.dist >= LAPS * trackLength) r.finishedAt = race.time;
    // bananas
    for (const b of race.bananas) {
      if (!b.hit && Math.abs(r.dist - b.dist) < 260 && Math.abs(r.x - b.x) < 0.4) {
        b.hit = true; r.spin = 2.2; banner('🍌 ' + r.name + ' slipped!', 1.2); sfx.bump();
      }
    }
    // contact with the player
    if (Math.abs(r.dist - player.dist) < 340 && Math.abs(r.x - player.x) < 0.36) {
      if (race.star > 0 && r.spin <= 0) {
        r.spin = 2.4; banner('⭐ ' + r.name + ' spun out!', 1.2); sfx.bump();
        spawnParticles(W / 2, H - 200, 16, ['#ffd23f', '#ffffff'], 420, -260, 0.7, 6);
      } else if (!r.bumpCd || r.bumpCd <= 0) {
        r.bumpCd = 0.8; race.bumps++;
        player.speed *= 0.84;
        player.x += (player.x < r.x ? -1 : 1) * 0.22;
        race.shake = 7; sfx.bump();
        spawnParticles(W / 2, H - 170, 10, ['#ffffff', '#ffd23f'], 360, -200, 0.5, 5);
      }
    }
    if (r.bumpCd) r.bumpCd -= dt;
  }
  race.bananas = race.bananas.filter((b) => !b.hit && player.dist - b.dist < trackLength);

  // place + overtakes
  const place = 1 + rivals.filter((r) => r.dist > player.dist).length;
  if (place < race.place && race.time > 2) {
    if (place < race.bestPlace) { race.overtakes += race.bestPlace - place; race.bestPlace = place; }
    banner('🏁 P' + place + (place === 1 ? ' — you lead!' : '!'), 1.1);
    sfx.overtake();
  }
  race.place = place;

  // laps + finish
  const lapNow = Math.floor(player.dist / trackLength) + 1;
  if (lapNow > player.lap && player.dist < LAPS * trackLength) {
    race.lapTimes.push(race.time - race.lapStart);
    race.lapStart = race.time;
    player.lap = lapNow;
    banner(lapNow === LAPS ? '🔔 FINAL LAP!' : 'Lap ' + lapNow + ' / ' + LAPS, 1.6);
    sfx.lap();
    announce('Lap ' + lapNow + ' of ' + LAPS + '. Position ' + place + ' of 8.');
  }
  if (player.dist >= LAPS * trackLength && prevDist < LAPS * trackLength) {
    race.lapTimes.push(race.time - race.lapStart);
    race.mode = 'finished';
    race.finishTime = race.time;
    race.finishPlace = 1 + rivals.filter((r) => r.finishedAt !== null).length;
    const best = Number(localStorage.getItem('sunset-speedway-best') || 0);
    if (!best || race.finishTime < best) localStorage.setItem('sunset-speedway-best', String(race.finishTime));
    banner('', 0);
    sfx.fanfare();
    announce('Finished ' + race.finishPlace + ' of 8 in ' + fmtTime(race.finishTime) + '. Press R to race again.');
  }

  // engine sound
  if (audio && engineGain) {
    engineGain.gain.value = race.muted ? 0 : 0.016 + speedPct * 0.02;
    engineOsc.frequency.value = 55 + speedPct * 165 + (race.boost > 0 ? 40 : 0);
  }
}

// ---------- rendering ----------
let skyOffset = 0, hillOffset = 0;
function project(p, cameraX, cameraY, cameraZ) {
  p.camera.x = (p.world.x || 0) - cameraX;
  p.camera.y = p.world.y - cameraY;
  p.camera.z = p.world.z - cameraZ;
  p.screen.scale = CAM_DEPTH / Math.max(1, p.camera.z);
  p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
  p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}
function poly(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}
function roundRect(x, y, w, h, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}
function drawBackground() {
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  sky.addColorStop(0, '#2b6fe0');
  sky.addColorStop(0.55, '#6fc3ff');
  sky.addColorStop(1, '#ffe3a3');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  // sun
  const sunX = W * 0.82 - (skyOffset % (W * 2)) * 0.06, sunY = 104;
  const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 130);
  glow.addColorStop(0, 'rgba(255,244,190,0.95)');
  glow.addColorStop(0.35, 'rgba(255,214,110,0.55)');
  glow.addColorStop(1, 'rgba(255,214,110,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 140, sunY - 140, 280, 280);
  ctx.fillStyle = '#fff3b0';
  ctx.beginPath(); ctx.arc(sunX, sunY, 42, 0, Math.PI * 2); ctx.fill();
  // clouds
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  for (let i = 0; i < 7; i++) {
    const cx = ((i * 337 + 90 - skyOffset * (14 + i * 3)) % (W + 320) + W + 320) % (W + 320) - 160;
    const cy = 52 + (i * 47) % 150, s = 0.7 + (i % 3) * 0.35;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 62 * s, 20 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - 38 * s, cy + 6 * s, 40 * s, 15 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 42 * s, cy + 5 * s, 44 * s, 16 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // distant mountains + hills (parallax)
  ctx.fillStyle = '#7d9fd6';
  ctx.beginPath(); ctx.moveTo(0, H * 0.52);
  for (let x = 0; x <= W; x += 40) {
    const y = H * 0.52 - 66 - Math.abs(Math.sin((x + hillOffset * 22) * 0.006)) * 96;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, H * 0.52); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#57b96a';
  ctx.beginPath(); ctx.moveTo(0, H * 0.58);
  for (let x = 0; x <= W; x += 40) {
    const y = H * 0.58 - 26 - Math.abs(Math.sin((x + hillOffset * 55) * 0.009 + 2)) * 52;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, H * 0.58); ctx.closePath(); ctx.fill();
}
function drawSegment(seg) {
  const p1 = seg.p1.screen, p2 = seg.p2.screen;
  const alt = seg.color === 0;
  ctx.fillStyle = alt ? '#69c24e' : '#5fb544';
  ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  const r1 = p1.w / 7, r2 = p2.w / 7;
  poly(p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, alt ? '#e63b3b' : '#ffffff');
  poly(p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, alt ? '#e63b3b' : '#ffffff');
  poly(p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, alt ? '#4a4f5e' : '#454a58');
  if (seg.index < 3) { // start/finish checker
    const cols = 8;
    for (let c = 0; c < cols; c++) {
      const fx1 = p1.x - p1.w + (2 * p1.w) * c / cols, fx2 = p1.x - p1.w + (2 * p1.w) * (c + 1) / cols;
      const gx1 = p2.x - p2.w + (2 * p2.w) * c / cols, gx2 = p2.x - p2.w + (2 * p2.w) * (c + 1) / cols;
      poly(fx1, p1.y, fx2, p1.y, gx2, p2.y, gx1, p2.y, (c + seg.index) % 2 ? '#111' : '#fff');
    }
  }
  if (seg.boostPad) {
    poly(p1.x - p1.w * 0.62, p1.y, p1.x + p1.w * 0.62, p1.y,
         p2.x + p2.w * 0.62, p2.y, p2.x - p2.w * 0.62, p2.y, 'rgba(55,200,217,0.85)');
    poly(p1.x - p1.w * 0.3, p1.y, p1.x + p1.w * 0.3, p1.y,
         p2.x + p2.w * 0.3, p2.y, p2.x - p2.w * 0.3, p2.y, 'rgba(255,255,255,0.9)');
  }
  if (alt) { // lane dashes
    const lw1 = p1.w * 0.018, lw2 = p2.w * 0.018;
    for (const laneX of [-1 / 3, 1 / 3]) {
      poly(p1.x + p1.w * laneX - lw1, p1.y, p1.x + p1.w * laneX + lw1, p1.y,
           p2.x + p2.w * laneX + lw2, p2.y, p2.x + p2.w * laneX - lw2, p2.y, 'rgba(255,255,255,0.85)');
    }
  }
}
function drawSprite(kind, x, y, scale, hue) {
  const s = scale * W / 2; // pixels per world unit at this depth
  if (kind === 'tree' || kind === 'pine') {
    const h = (kind === 'tree' ? 1500 : 1900) * s;
    if (h < 3) return;
    ctx.fillStyle = '#7a4a21';
    ctx.fillRect(x - h * 0.035, y - h * 0.34, h * 0.07, h * 0.34);
    if (kind === 'tree') {
      ctx.fillStyle = '#2e8b3a';
      for (const [dx, dy, r] of [[0, -0.72, 0.34], [-0.24, -0.55, 0.26], [0.24, -0.55, 0.26], [0, -0.48, 0.3]]) {
        ctx.beginPath(); ctx.arc(x + dx * h, y + dy * h, r * h, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#46b356';
      ctx.beginPath(); ctx.arc(x - h * 0.1, y - h * 0.78, h * 0.2, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#1f6e46';
      for (let i = 0; i < 3; i++) {
        const wTier = h * (0.42 - i * 0.1), yTier = y - h * (0.28 + i * 0.24);
        ctx.beginPath();
        ctx.moveTo(x - wTier / 2, yTier); ctx.lineTo(x + wTier / 2, yTier); ctx.lineTo(x, yTier - h * 0.34);
        ctx.closePath(); ctx.fill();
      }
    }
  } else if (kind === 'sign') {
    const h = 1100 * s;
    if (h < 3) return;
    ctx.fillStyle = '#8a8f9c';
    ctx.fillRect(x - h * 0.03, y - h * 0.62, h * 0.06, h * 0.62);
    roundRect(x - h * 0.42, y - h, h * 0.84, h * 0.42, h * 0.06, `hsl(${hue} 85% 55%)`);
    ctx.fillStyle = '#fff';
    ctx.font = `900 ${Math.max(4, h * 0.3)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('➤', x, y - h * 0.78);
  } else if (kind === 'balloon') {
    const h = 2600 * s;
    if (h < 4) return;
    const bob = Math.sin(performance.now() / 700 + hue) * h * 0.03;
    ctx.strokeStyle = 'rgba(60,60,80,0.6)';
    ctx.lineWidth = Math.max(1, h * 0.008);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h * 0.62 + bob); ctx.stroke();
    ctx.fillStyle = `hsl(${hue} 85% 58%)`;
    ctx.beginPath(); ctx.ellipse(x, y - h * 0.82 + bob, h * 0.24, h * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `hsl(${(hue + 140) % 360} 85% 58%)`;
    ctx.beginPath(); ctx.ellipse(x, y - h * 0.82 + bob, h * 0.1, h * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7a4a21';
    ctx.fillRect(x - h * 0.07, y - h * 0.6 + bob, h * 0.14, h * 0.1);
  } else if (kind === 'stand') {
    const w = 3400 * s, h = 1500 * s;
    if (h < 3) return;
    ctx.fillStyle = '#dfe6f2';
    ctx.fillRect(x - w / 2, y - h, w, h);
    ctx.fillStyle = '#e63b3b';
    ctx.fillRect(x - w / 2, y - h * 1.08, w, h * 0.12);
    for (let row = 0; row < 4; row++) {
      for (let c = 0; c < 14; c++) {
        ctx.fillStyle = `hsl(${(hue + row * 60 + c * 37) % 360} 80% 60%)`;
        ctx.fillRect(x - w / 2 + (c + 0.2) * w / 14, y - h * (0.82 - row * 0.2), w / 22, h * 0.11);
      }
    }
  } else if (kind === 'flag') {
    const h = 1700 * s;
    if (h < 3) return;
    ctx.fillStyle = '#e8ecf4';
    ctx.fillRect(x - h * 0.015, y - h, h * 0.03, h);
    const wave = Math.sin(performance.now() / 160 + hue) * h * 0.05;
    ctx.fillStyle = `hsl(${hue} 85% 55%)`;
    ctx.beginPath();
    ctx.moveTo(x, y - h);
    ctx.lineTo(x + h * 0.52, y - h * 0.9 + wave);
    ctx.lineTo(x, y - h * 0.76);
    ctx.closePath(); ctx.fill();
  }
}
function drawKart(x, y, w, body, helmet, opts = {}) {
  const h = w * 0.62;
  ctx.save();
  ctx.translate(x, y);
  if (opts.angle) ctx.rotate(opts.angle);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(0, -h * 0.02, w * 0.52, h * 0.09, 0, 0, Math.PI * 2); ctx.fill();
  // boost flames
  if (opts.flame) {
    for (const fx of [-0.22, 0.22]) {
      const fl = h * (0.34 + Math.random() * 0.3);
      const grad = ctx.createLinearGradient(0, -h * 0.16, 0, fl);
      grad.addColorStop(0, '#fff3b0'); grad.addColorStop(0.4, '#ff9f1a'); grad.addColorStop(1, 'rgba(230,59,59,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(w * fx - w * 0.07, -h * 0.16);
      ctx.lineTo(w * fx + w * 0.07, -h * 0.16);
      ctx.lineTo(w * fx, fl);
      ctx.closePath(); ctx.fill();
    }
  }
  // rear wheels
  for (const wx of [-0.44, 0.44]) {
    ctx.fillStyle = '#1c1e26';
    roundRect(w * wx - w * 0.11, -h * 0.34, w * 0.22, h * 0.34, w * 0.06, '#1c1e26');
    ctx.fillStyle = '#c8cedd';
    ctx.beginPath(); ctx.arc(w * wx, -h * 0.17, w * 0.055, 0, Math.PI * 2); ctx.fill();
  }
  // body
  roundRect(-w * 0.4, -h * 0.46, w * 0.8, h * 0.34, w * 0.1, body);
  roundRect(-w * 0.46, -h * 0.3, w * 0.92, h * 0.14, w * 0.06, body);
  // spoiler
  ctx.fillStyle = '#23252f';
  ctx.fillRect(-w * 0.3, -h * 0.62, w * 0.06, h * 0.2);
  ctx.fillRect(w * 0.24, -h * 0.62, w * 0.06, h * 0.2);
  roundRect(-w * 0.48, -h * 0.72, w * 0.96, h * 0.13, w * 0.05, body);
  // exhausts
  ctx.fillStyle = '#9aa2b5';
  for (const fx of [-0.22, 0.22]) ctx.fillRect(w * fx - w * 0.045, -h * 0.24, w * 0.09, h * 0.1);
  // driver
  roundRect(-w * 0.17, -h * 0.78, w * 0.34, h * 0.36, w * 0.09, '#2b3a67'); // suit
  for (const ax of [-0.26, 0.26]) { // arms to the wheel
    ctx.strokeStyle = '#2b3a67';
    ctx.lineWidth = w * 0.085; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(w * ax * 0.6, -h * 0.72); ctx.lineTo(w * ax, -h * 0.52); ctx.stroke();
  }
  ctx.fillStyle = helmet;
  ctx.beginPath(); ctx.arc(0, -h * 0.92, w * 0.155, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.ellipse(-w * 0.06, -h * 1.02, w * 0.07, w * 0.045, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = body; // helmet stripe
  ctx.fillRect(-w * 0.03, -h * 1.08, w * 0.06, h * 0.17);
  if (opts.star) {
    ctx.strokeStyle = 'rgba(255,210,63,0.9)';
    ctx.lineWidth = Math.max(2, w * 0.02);
    ctx.beginPath(); ctx.arc(0, -h * 0.55, w * 0.58, 0, Math.PI * 2); ctx.stroke();
  }
  if (opts.spin) {
    ctx.fillStyle = '#ffd23f';
    ctx.font = `900 ${w * 0.22}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('💫', 0, -h * 1.3);
  }
  ctx.restore();
}

function render() {
  drawBackground();
  const position = player.dist % trackLength;
  const baseSegment = findSegment(position);
  const basePct = (position % SEG) / SEG;
  const playerSegment = findSegment((position + PLAYER_Z) % trackLength);
  const playerPct = ((position + PLAYER_Z) % SEG) / SEG;
  const playerY = lerp(playerSegment.p1.world.y, playerSegment.p2.world.y, playerPct);
  let maxY = H;
  let x = 0, dx = -(baseSegment.curve * basePct);

  const drawn = [];
  for (let n = 0; n < DRAW_DIST; n++) {
    const seg = segments[(baseSegment.index + n) % segments.length];
    seg.looped = seg.index < baseSegment.index;
    seg.fog = Math.pow(n / DRAW_DIST, 2) * 0.55;
    seg.clip = maxY;
    const camZ = position - (seg.looped ? trackLength : 0);
    project(seg.p1, player.x * ROAD_W - x, playerY + CAM_H, camZ);
    project(seg.p2, player.x * ROAD_W - x - dx, playerY + CAM_H, camZ);
    x += dx; dx += seg.curve;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
    drawSegment(seg);
    if (seg.fog > 0.02) {
      ctx.fillStyle = `rgba(190,225,255,${seg.fog.toFixed(3)})`;
      ctx.fillRect(0, seg.p2.screen.y, W, seg.p1.screen.y - seg.p2.screen.y);
    }
    drawn.push(seg);
    maxY = seg.p1.screen.y;
  }
  // sprites, objects and rival karts, far to near
  for (let i = drawn.length - 1; i >= 0; i--) {
    const seg = drawn[i];
    const scale = seg.p1.screen.scale;
    const destX = seg.p1.screen.x, destY = seg.p1.screen.y;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, seg.clip); ctx.clip();
    for (const spr of seg.sprites) {
      drawSprite(spr.kind, destX + scale * spr.offset * ROAD_W * W / 2, destY, scale, spr.hue);
    }
    for (const o of seg.objects) {
      if (o.takenLap === player.lap) continue;
      const ox = destX + scale * o.offset * ROAD_W * W / 2;
      const size = scale * W / 2;
      if (o.kind === 'coin') {
        const r = 340 * size;
        if (r > 1.5) {
          const squash = Math.abs(Math.sin(performance.now() / 240 + seg.index));
          ctx.fillStyle = '#ffd23f';
          ctx.beginPath(); ctx.ellipse(ox, destY - r * 1.5, r * (0.25 + squash * 0.75), r, 0, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#d99a00'; ctx.lineWidth = Math.max(1, r * 0.14); ctx.stroke();
          ctx.fillStyle = '#fff3b0';
          ctx.beginPath(); ctx.ellipse(ox, destY - r * 1.5, r * 0.32 * squash, r * 0.55, 0, 0, Math.PI * 2); ctx.fill();
        }
      } else { // item box
        const s = 620 * size;
        if (s > 3) {
          const bob = Math.sin(performance.now() / 300 + seg.index) * s * 0.12;
          const hue = (performance.now() / 6 + seg.index * 20) % 360;
          roundRect(ox - s / 2, destY - s * 1.25 + bob, s, s, s * 0.18, `hsl(${hue} 90% 60%)`);
          ctx.strokeStyle = 'rgba(255,255,255,0.9)';
          ctx.lineWidth = Math.max(1, s * 0.07);
          ctx.strokeRect(ox - s / 2, destY - s * 1.25 + bob, s, s);
          ctx.fillStyle = '#fff';
          ctx.font = `900 ${s * 0.72}px system-ui, sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('?', ox, destY - s * 0.72 + bob);
        }
      }
    }
    // bananas dropped on this segment
    for (const b of race.bananas) {
      if (findSegment(b.dist % trackLength) === seg) {
        const bx = destX + scale * b.x * ROAD_W * W / 2;
        const s = 480 * scale * W / 2;
        if (s > 3) {
          ctx.font = `${s}px system-ui, sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillText('🍌', bx, destY);
        }
      }
    }
    // rivals whose kart sits on this segment (and ahead of the camera)
    for (const r of rivals) {
      const rel = r.dist - player.dist;
      if (rel < 260 || rel > DRAW_DIST * SEG) continue;
      if (findSegment(r.dist % trackLength) !== seg) continue;
      const pct = (r.dist % SEG) / SEG;
      const rScale = lerp(seg.p1.screen.scale, seg.p2.screen.scale, pct);
      const rX = lerp(seg.p1.screen.x, seg.p2.screen.x, pct) + rScale * r.x * ROAD_W * W / 2;
      const rY = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
      const kartW = rScale * 1250 * W / 2;
      if (kartW < 4) continue;
      drawKart(rX, rY, kartW, r.body, r.helmet, { spin: r.spin > 0, angle: r.spin > 0 ? Math.sin(performance.now() / 60) * 0.4 : 0 });
      if (kartW > 46) {
        ctx.font = `800 ${Math.min(19, kartW * 0.16)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(10,16,40,0.55)';
        const label = r.name;
        const tw = ctx.measureText(label).width;
        roundRect(rX - tw / 2 - 7, rY - kartW * 0.82 - 20, tw + 14, 22, 8, 'rgba(10,16,40,0.55)');
        ctx.fillStyle = '#fff';
        ctx.fillText(label, rX, rY - kartW * 0.82 - 4);
      }
    }
    ctx.restore();
  }

  // player kart, big in the foreground
  const speedPct = player.speed / MAX_SPEED;
  const steerIn = ((keys.arrowright || keys.d || touch.right) ? 1 : 0) -
                  ((keys.arrowleft || keys.a || touch.left) ? 1 : 0);
  const bounce = Math.sin(performance.now() / 55) * 2.2 * speedPct +
    (race.shake ? (Math.random() - 0.5) * race.shake * 2 : 0);
  const kartX = W / 2 + steerIn * 26 + (race.drifting ? race.driftDir * 34 : 0);
  const angle = race.drifting ? race.driftDir * 0.34 : steerIn * 0.07;
  if (race.boost > 0) {
    spawnParticles(kartX - 80, H - 30, 2, ['#37c8d9', '#ffffff'], 120, 160, 0.35, 5);
    spawnParticles(kartX + 80, H - 30, 2, ['#37c8d9', '#ffffff'], 120, 160, 0.35, 5);
  }
  drawKart(kartX, H - 16 + bounce, 372, player.body, player.helmet, {
    angle, flame: race.boost > 0 || race.star > 0, star: race.star > 0,
  });

  // particles
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;

  if (race.goFlash > 0) {
    ctx.fillStyle = `rgba(120,255,150,${(race.goFlash * 0.35).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  }
  drawHUD();
}

function drawHUD() {
  ctx.textBaseline = 'alphabetic';
  // position, big top-left
  roundRect(22, 20, 196, 108, 18, 'rgba(10,16,40,0.62)');
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd23f';
  ctx.font = '900 62px system-ui, sans-serif';
  ctx.fillText('P' + (race.mode === 'finished' ? race.finishPlace : race.place), 40, 86);
  ctx.fillStyle = '#fff';
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillText('/ 8', 138, 86);
  ctx.font = '700 21px system-ui, sans-serif';
  ctx.fillText('LAP ' + Math.min(player.lap, LAPS) + ' / ' + LAPS, 40, 116);
  // time + coins top-right
  roundRect(W - 252, 20, 230, 108, 18, 'rgba(10,16,40,0.62)');
  ctx.textAlign = 'right';
  ctx.fillStyle = '#fff';
  ctx.font = '800 34px system-ui, sans-serif';
  ctx.fillText(fmtTime(race.mode === 'finished' ? race.finishTime : race.time), W - 42, 64);
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillStyle = '#ffd23f';
  ctx.fillText('🪙 ' + race.coins, W - 42, 102);
  ctx.fillStyle = '#fff';
  const kmh = Math.round(player.speed / MAX_SPEED * 148);
  ctx.fillText(kmh + ' km/h', W - 128, 102);
  // progress bar with every racer
  const barX = 330, barW = W - 660, barY = 40;
  roundRect(barX, barY, barW, 14, 7, 'rgba(10,16,40,0.55)');
  roundRect(barX, barY, barW * clamp(player.dist / (LAPS * trackLength), 0, 1), 14, 7, '#ffd23f');
  for (const r of rivals) {
    const fx = barX + barW * clamp(r.dist / (LAPS * trackLength), 0, 1);
    ctx.fillStyle = r.body;
    ctx.beginPath(); ctx.arc(fx, barY + 7, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  ctx.font = '800 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('🏁', barX + barW + 18, barY + 14);
  // item slot bottom-left
  roundRect(24, H - 118, 92, 92, 16, race.item ? 'rgba(255,210,63,0.92)' : 'rgba(10,16,40,0.5)');
  ctx.textAlign = 'center';
  if (race.item) {
    ctx.font = '54px system-ui, sans-serif';
    ctx.fillText({ mushroom: '🍄', star: '⭐', banana: '🍌' }[race.item], 70, H - 52);
    ctx.fillStyle = '#5b4300';
    ctx.font = '800 16px system-ui, sans-serif';
    ctx.fillText('E to use', 70, H - 34);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '900 40px system-ui, sans-serif';
    ctx.fillText('?', 70, H - 58);
  }
  // drift charge meter
  if (race.drifting || race.driftCharge > 0) {
    const frac = clamp(race.driftCharge / 1.1, 0, 1);
    roundRect(W / 2 - 150, H - 176, 300, 18, 9, 'rgba(10,16,40,0.55)');
    roundRect(W / 2 - 150, H - 176, 300 * frac, 18, 9, frac >= 1 ? '#ff9f1a' : frac > 0.4 ? '#37c8d9' : '#cfd8ff');
    ctx.fillStyle = '#fff';
    ctx.font = '800 16px system-ui, sans-serif';
    ctx.fillText(frac >= 1 ? 'SUPER BOOST READY — RELEASE!' : 'DRIFTING…', W / 2, H - 186);
  }
  // countdown
  if (race.countdown > 0 && race.mode === 'racing') {
    const c = Math.ceil(race.countdown / 0.55);
    ctx.fillStyle = 'rgba(10,16,40,0.35)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffd23f';
    ctx.font = '900 170px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(clamp(c, 1, 3)), W / 2, H / 2 + 40);
    ctx.fillStyle = '#fff';
    ctx.font = '800 34px system-ui, sans-serif';
    ctx.fillText('Sunset Speedway — 2 laps, 8 karts', W / 2, H / 2 + 104);
  }
  // banner
  if (race.bannerT > 0 && race.banner) {
    ctx.globalAlpha = clamp(race.bannerT / 0.35, 0, 1);
    ctx.font = '900 52px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const tw = ctx.measureText(race.banner).width;
    roundRect(W / 2 - tw / 2 - 30, 128, tw + 60, 76, 20, 'rgba(10,16,40,0.66)');
    ctx.fillStyle = '#ffd23f';
    ctx.fillText(race.banner, W / 2, 182);
    ctx.globalAlpha = 1;
  }
  // one-line hint, fades away
  if (race.hintT > 0 && race.mode === 'racing') {
    ctx.globalAlpha = clamp(race.hintT, 0, 1);
    ctx.font = '700 23px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const hint = '← → steer   ·   hold SPACE in a corner to drift, release to boost   ·   E use item';
    const tw = ctx.measureText(hint).width;
    roundRect(W / 2 - tw / 2 - 22, H - 52, tw + 44, 40, 14, 'rgba(10,16,40,0.6)');
    ctx.fillStyle = '#fff';
    ctx.fillText(hint, W / 2, H - 24);
    ctx.globalAlpha = 1;
  }
  // touch controls (drawn always, small and translucent)
  touchButtons = [
    { id: 'left', x: 24, y: H - 232, w: 92, h: 92, label: '◀' },
    { id: 'right', x: 132, y: H - 232, w: 92, h: 92, label: '▶' },
    { id: 'drift', x: W - 240, y: H - 232, w: 104, h: 92, label: 'DRIFT' },
    { id: 'item', x: W - 120, y: H - 232, w: 96, h: 92, label: 'ITEM' },
  ];
  if ('ontouchstart' in window) {
    for (const b of touchButtons) {
      roundRect(b.x, b.y, b.w, b.h, 18, 'rgba(10,16,40,0.42)');
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = '900 30px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 11);
    }
  }
  if (race.paused) {
    ctx.fillStyle = 'rgba(10,16,40,0.5)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.font = '900 64px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⏸ Paused', W / 2, H / 2);
  }
  if (race.mode === 'finished') drawFinish();
}
function drawFinish() {
  const place = race.finishPlace;
  const medal = place === 1 ? '🏆' : place === 2 ? '🥈' : place === 3 ? '🥉' : '🏁';
  const title = place === 1 ? 'YOU WIN!' : 'P' + place + ' — ' + (place <= 3 ? 'on the podium!' : 'race complete');
  const best = Number(localStorage.getItem('sunset-speedway-best') || 0);
  const grade = place === 1 ? 'S' : place <= 3 ? 'A' : place <= 5 ? 'B' : 'C';
  roundRect(W / 2 - 330, 120, 660, 430, 28, 'rgba(10,16,40,0.86)');
  ctx.textAlign = 'center';
  ctx.font = '92px system-ui, sans-serif';
  ctx.fillText(medal, W / 2, 238);
  ctx.fillStyle = '#ffd23f';
  ctx.font = '900 58px system-ui, sans-serif';
  ctx.fillText(title, W / 2, 308);
  ctx.fillStyle = '#fff';
  ctx.font = '700 28px system-ui, sans-serif';
  ctx.fillText('Time ' + fmtTime(race.finishTime) + (best ? '   ·   Best ' + fmtTime(best) : ''), W / 2, 358);
  ctx.font = '600 24px system-ui, sans-serif';
  const laps = race.lapTimes.map((t, i) => 'Lap ' + (i + 1) + ' ' + fmtTime(t)).join('   ·   ');
  ctx.fillText(laps, W / 2, 398);
  ctx.fillText('🪙 ' + race.coins + ' coins   ·   💨 ' + race.drifts + ' drift boosts   ·   🏁 ' + race.overtakes + ' overtakes', W / 2, 438);
  ctx.fillStyle = '#ffd23f';
  ctx.font = '900 40px system-ui, sans-serif';
  ctx.fillText('Grade ' + grade, W / 2, 492);
  ctx.fillStyle = '#fff';
  ctx.font = '800 26px system-ui, sans-serif';
  ctx.fillText('Press R or tap to race again', W / 2, 532);
}

// ---------- shot staging (deterministic screenshots) ----------
function stageShot() {
  if (!SHOT) return;
  race.countdown = 0; race.hintT = 0;
  if (SHOT === 'cover') {
    player.dist = trackLength * 0.035;
    player.speed = MAX_SPEED * 0.96;
    player.x = -0.25;
    rivals.forEach((r, i) => { r.dist = player.dist + 2300 + i * 1250; r.x = [0.58, -0.48, 0.05, 0.68, -0.68, 0.25, -0.2][i]; });
    race.place = 4; race.time = 9.4; race.coins = 6; race.item = 'mushroom';
    race.boost = 1;
    banner('🏁 P4!', 9);
  } else if (SHOT === 'play') {
    // mid-sweeper drift with orange sparks
    player.dist = trackLength * 0.315;
    player.speed = MAX_SPEED * 0.92;
    player.x = 0.35;
    rivals.forEach((r, i) => { r.dist = player.dist + 1900 + i * 1450; r.x = [-0.5, 0.4, 0, 0.7, -0.7, 0.2, -0.2][i]; });
    race.place = 3; race.time = 38.2; race.coins = 14; race.item = 'star';
    race.drifting = true; race.driftDir = 1; race.driftCharge = 1.25;
    for (let i = 0; i < 90; i++) {
      spawnParticles(W / 2 - 130 + Math.random() * 60, H - 50, 1, ['#ff9f1a', '#ffd23f', '#ffffff'], 420, -140, 0.8, 6);
    }
    banner('🔥 SUPER DRIFT!', 9);
  } else if (SHOT === 'end') {
    player.dist = LAPS * trackLength + 400;
    player.speed = MAX_SPEED * 0.5;
    rivals.forEach((r, i) => { r.dist = player.dist - 2500 - i * 1800; });
    race.mode = 'finished';
    player.lap = LAPS;
    race.finishPlace = 1; race.finishTime = 74.36; race.time = 74.36;
    race.lapTimes = [38.12, 36.24]; race.coins = 23; race.drifts = 6; race.overtakes = 7;
    for (let i = 0; i < 160; i++) {
      particles.push({
        x: Math.random() * W, y: Math.random() * H * 0.7,
        vx: (Math.random() - 0.5) * 60, vy: 40 + Math.random() * 80,
        life: 2, maxLife: 2,
        color: ['#ffd23f', '#ff5fa2', '#37c8d9', '#2ec46a', '#ffffff'][i % 5],
        size: 5 + Math.random() * 5, grav: 30,
      });
    }
  }
}

// ---------- main loop ----------
resetRace();
stageShot();
let lastTs = performance.now();
function frame(ts) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  if (SHOT) { render(); return; }
  const steps = TIME_SCALE;
  for (let i = 0; i < steps; i++) {
    update(dt);
    const seg = playerSegment();
    skyOffset += seg.curve * (player.speed / MAX_SPEED) * dt * 0.6;
    hillOffset += seg.curve * (player.speed / MAX_SPEED) * dt * 0.35;
  }
  render();
}
requestAnimationFrame(frame);

// test hooks (playtest drives real keys; these only read state / set up)
window.__kart = {
  state: () => ({
    mode: race.mode, place: race.place, lap: player.lap, laps: LAPS,
    time: race.time, speed: player.speed, x: player.x, dist: player.dist,
    trackLength, coins: race.coins, item: race.item, drifts: race.drifts,
    overtakes: race.overtakes, boost: race.boost, drifting: race.drifting,
    finishPlace: race.finishPlace, finishTime: race.finishTime,
    title: document.title,
  }),
  warp: (frac) => { player.dist = frac * LAPS * trackLength; },
  giveItem: (item) => { race.item = item; },
};
