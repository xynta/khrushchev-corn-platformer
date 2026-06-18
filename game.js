/* ============================================================================
   ТОВАРИЩ КУКУРУЗА — аркадный платформер про Н. С. Хрущёва
   Чистый Canvas 2D, без зависимостей и сборки. Запускается из браузера.
   Управление: ←→/AD бег, Space/W прыжок (двойной), J/Enter огонь,
   ↑ целиться вверх, 1-6 смена кукурузы, P пауза.
   ========================================================================== */
'use strict';

(() => {

// ----------------------------------------------------------------------------
// Канва и масштаб
// ----------------------------------------------------------------------------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width;   // 960
const H = canvas.height;  // 540
ctx.imageSmoothingEnabled = false;

// ----------------------------------------------------------------------------
// Палитра (из арт-дирекшна)
// ----------------------------------------------------------------------------
const PAL = {
  skin: '#E8C9A0', skinHi: '#F2D9B6', skinSh: '#CFA178', cheek: '#D8B488',
  suit: '#4A5E86', suitSh: '#33425E', suitMid: '#3A4A6B', sleeve: '#42547A',
  shirt: '#E8E2D2', tie: '#9A1B14', tieHi: '#B83228',
  shoes: '#221A14',
  corn: '#F4C20D', cornHi: '#FFE066', cornSh: '#E8A82E', cob: '#C98A2E',
  husk: '#7FAE3A', huskHi: '#9BC24E',
  red: '#E2392E', redDark: '#7A1410', gold: '#F4C20D', cream: '#F2E4C2',
  ground: '#C98A2E', groundTop: '#8A5A1A', dirt: '#6B4A1A',
  ink: '#2E2A24', white: '#FFFFFF',
  hpGreen: '#5BA62E', hpRed: '#E2392E',
};

// ----------------------------------------------------------------------------
// Физика (из спека "game feel"), всё в px/кадр при 60 FPS
// ----------------------------------------------------------------------------
const GRAV = 0.65, MAX_FALL = 14;
const JUMP_V = -12.2, DJUMP_V = -10.0;
const COYOTE = 6, JUMP_BUF = 6;
const RUN_MAX = 4.2, ACCEL = 0.55, AIR_ACCEL = 0.35;
const GFRIC = 0.45, AFRIC = 0.08;
const STEP_MS = 1000 / 60;

// ----------------------------------------------------------------------------
// Утилиты
// ----------------------------------------------------------------------------
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
function aabb(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}
function dist2(x1, y1, x2, y2) { const dx = x1 - x2, dy = y1 - y2; return dx * dx + dy * dy; }
const msToFrames = ms => Math.max(1, Math.round(ms / STEP_MS));

// ----------------------------------------------------------------------------
// Звук (минимальные WebAudio-биперы, включается после первого нажатия)
// ----------------------------------------------------------------------------
const Sound = (() => {
  let ac = null, enabled = true;
  function ensure() { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { enabled = false; } } }
  function blip(freq, dur, type, vol) {
    if (!enabled) return; ensure(); if (!ac) return;
    try {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'square'; o.frequency.value = freq;
      g.gain.value = vol || 0.05;
      o.connect(g); g.connect(ac.destination);
      const t = ac.currentTime;
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); o.stop(t + dur);
    } catch (e) {}
  }
  return {
    shoot: () => blip(rand(520, 600), 0.06, 'square', 0.035),
    cob:   () => blip(180, 0.12, 'sawtooth', 0.05),
    hit:   () => blip(rand(300, 360), 0.05, 'square', 0.04),
    kill:  () => blip(rand(140, 200), 0.16, 'triangle', 0.06),
    jump:  () => blip(rand(420, 480), 0.09, 'sine', 0.04),
    djump: () => blip(rand(600, 680), 0.08, 'sine', 0.04),
    coin:  () => blip(880, 0.07, 'triangle', 0.045),
    hurt:  () => blip(120, 0.22, 'sawtooth', 0.06),
    power: () => { blip(660, 0.07, 'square', 0.05); setTimeout(() => blip(990, 0.1, 'square', 0.05), 70); },
    win:   () => { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => blip(f, 0.18, 'triangle', 0.06), i * 130)); },
    boss:  () => blip(90, 0.3, 'sawtooth', 0.07),
  };
})();

// ----------------------------------------------------------------------------
// Ввод
// ----------------------------------------------------------------------------
const keys = {};
const pressed = {}; // одноразовые нажатия (фиксируем в update)
window.addEventListener('keydown', e => {
  if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault();
  const k = e.key.toLowerCase();   // всё в нижний регистр: 'arrowup', 'enter', ' ', 'a'...
  if (!keys[k]) pressed[k] = true;
  keys[k] = true;
}, { passive: false });
window.addEventListener('keyup', e => {
  keys[e.key.toLowerCase()] = false;
});
function consume(k) { if (pressed[k]) { pressed[k] = false; return true; } return false; }
const held = {
  get left()  { return keys['arrowleft'] || keys['a']; },
  get right() { return keys['arrowright'] || keys['d']; },
  get up()    { return keys['arrowup'] || keys['w']; },
  get jump()  { return keys[' '] || keys['arrowup'] || keys['w']; },
  get fire()  { return keys['j'] || keys['enter'] || keys['x']; },
};

// ----------------------------------------------------------------------------
// Арсенал кукурузы
// ----------------------------------------------------------------------------
const WEAPONS = [
  { id: 'kernelSpray', name: 'ЗЁРНЫШКИ', tag: 'Сыпь горстями, не жалей!',
    behavior: 'spray', dmg: 5, speed: 11, cd: 120, count: 3, size: 6, color: '#F6C915', life: 46 },
  { id: 'bigCob', name: 'БОЛЬШОЙ ПОЧАТОК', tag: 'Тяжело, но убедительно.',
    behavior: 'arc', dmg: 45, speed: 9.5, cd: 850, count: 1, size: 24, color: '#EBB411', grav: 0.2, splash: 56, life: 200 },
  { id: 'homingCob', name: 'САМОНАВОДЯЩИЙСЯ', tag: 'Найдёт каждого врага кукурузы.',
    behavior: 'homing', dmg: 24, speed: 6.2, cd: 650, count: 1, size: 18, color: '#F0C21A', turn: 0.09, acq: 420, life: 165 },
  { id: 'popcornBurst', name: 'ПОПКОРН-ГРАНАТА', tag: 'БАХ! И всё в масле.',
    behavior: 'lob', dmg: 18, speed: 8.5, cd: 1050, count: 1, size: 15, color: '#E9A93A', grav: 0.18, fuse: 55, fragR: 78, fragDmg: 14, life: 200 },
  { id: 'bouncyKernel', name: 'СКАЧУЩЕЕ ЗЕРНО', tag: 'Рикошет по-колхозному!',
    behavior: 'bounce', dmg: 14, speed: 9, cd: 420, count: 1, size: 10, color: '#FFCC1F', maxBounce: 4, life: 150 },
  { id: 'spearCob', name: 'ПОЧАТОК-КОПЬЁ', tag: 'Нанижем всех на один колос!',
    behavior: 'pierce', dmg: 28, speed: 13, cd: 720, count: 1, size: 30, color: '#E3B016', maxPierce: 5, life: 90 },
];

// ----------------------------------------------------------------------------
// Типы врагов
// ----------------------------------------------------------------------------
const ENEMY_TYPES = {
  beetle:     { name: 'Колорадский жук', behavior: 'walker',  hp: 30, speed: 1.2, w: 40, h: 30, score: 50, gravity: true },
  frost:      { name: 'Заморозок',       behavior: 'flyer',   hp: 20, speed: 1.6, w: 34, h: 34, score: 60, gravity: false, amp: 46, freq: 0.045 },
  agronomist: { name: 'Скептик-агроном', behavior: 'shooter', hp: 46, speed: 0.0, w: 30, h: 50, score: 90, gravity: true, fireEvery: 110 },
  wheat:      { name: 'Конкурент-пшеница', behavior: 'jumper', hp: 35, speed: 1.6, w: 26, h: 48, score: 80, gravity: true, jumpEvery: 70 },
  bureaucrat: { name: 'Бюрократ с печатью', behavior: 'charger', hp: 64, speed: 1.0, w: 38, h: 50, score: 120, gravity: true, dashRange: 240 },
  locust:     { name: 'Саранча', behavior: 'flyer', hp: 14, speed: 2.6, w: 30, h: 18, score: 40, gravity: false, amp: 28, freq: 0.08 },
};

// ----------------------------------------------------------------------------
// Состояние игры
// ----------------------------------------------------------------------------
const G = {
  state: 'title',         // title | play | levelclear | dead | win
  levelIndex: 0,
  score: 0,
  best: Number(localStorage.getItem('corn_best') || 0),
  hearts: 3, maxHearts: 3,
  harvest: 0,
  shake: 0, hitstop: 0,
  flash: 0, hurtFlash: 0,
  t: 0,                   // глобальный счётчик кадров
  titleSel: 0,
};

let level = null;
let player = null;
let cam = { x: 0, y: 0 };
let projectiles = [];   // снаряды игрока
let eprojectiles = [];  // снаряды врагов
let enemies = [];
let particles = [];
let pickups = [];
let floats = [];        // всплывающий текст
let boss = null;
let bannerTimer = 0;
let bannerText = '';

// ----------------------------------------------------------------------------
// Конструкторы сущностей
// ----------------------------------------------------------------------------
function spawnParticle(x, y, vx, vy, color, life, size, opts) {
  particles.push(Object.assign({
    x, y, vx, vy, color, life, maxLife: life, size: size || 3,
    grav: 0.3, shrink: true, ring: false, friction: 1,
  }, opts || {}));
}
function burstPopcorn(x, y, n, spread) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), s = rand(2, spread || 6);
    const white = Math.random() < 0.5;
    spawnParticle(x, y, Math.cos(a) * s, Math.sin(a) * s - 1,
      white ? PAL.white : (Math.random() < 0.5 ? PAL.corn : PAL.cornHi),
      randi(22, 34), white ? rand(4, 6) : rand(3, 5), { puff: white });
  }
  // ударное кольцо
  particles.push({ x, y, vx: 0, vy: 0, color: PAL.white, life: 14, maxLife: 14, size: 4, ring: true, grav: 0, shrink: false, friction: 1, rmax: 22 });
}
function addFloat(x, y, text, color) {
  floats.push({ x, y, text, color: color || PAL.gold, life: 44, vy: -0.7 });
}
function addShake(m) { G.shake = Math.max(G.shake, m); }

function makeEnemy(typeId, x, bottomY, patrol) {
  const t = ENEMY_TYPES[typeId];
  const e = {
    type: typeId, def: t,
    x: x - t.w / 2, y: bottomY - t.h, w: t.w, h: t.h,
    vx: 0, vy: 0, hp: t.hp, maxhp: t.hp,
    dir: -1, onGround: false, t: randi(0, 100),
    baseY: bottomY - t.h, timer: randi(0, 120),
    patrolMin: patrol ? patrol[0] : x - 90,
    patrolMax: patrol ? patrol[1] : x + 90,
    state: 'idle', flash: 0, charge: 0,
  };
  return e;
}

// ----------------------------------------------------------------------------
// Уровни
// ----------------------------------------------------------------------------
function gp(x, y, w, h, oneWay, style) { return { x, y, w, h, oneWay: !!oneWay, style: style || 'plank' }; }

function buildLevels() {
  const levels = [];

  // ---------- Уровень 1: Колхозное поле ----------
  {
    const groundY = 460, width = 3200;
    const plats = [];
    // земля сегментами (с ямами)
    plats.push(gp(0, groundY, 900, 120, false, 'gryadka'));
    plats.push(gp(1000, groundY, 760, 120, false, 'gryadka'));     // яма 100px
    plats.push(gp(1880, groundY, 520, 120, false, 'gryadka'));     // яма с ручьём
    plats.push(gp(2520, groundY, 680, 120, false, 'gryadka'));
    // лесенка парящих платформ (учим двойной прыжок)
    plats.push(gp(1180, groundY - 96, 150, 22, true));
    plats.push(gp(1380, groundY - 168, 150, 22, true));
    plats.push(gp(1580, groundY - 232, 150, 22, true));
    // кочка над ручьём
    plats.push(gp(1700, groundY - 70, 90, 22, true));
    plats.push(gp(2160, groundY - 110, 160, 22, true));
    levels.push({
      name: 'КОЛХОЗНОЕ ПОЛЕ «ЗАРЯ»',
      intro: 'Выполним пятилетку по кукурузе!',
      width, height: H, groundY, killY: 640,
      sky: ['#FFE9A8', '#87CEEB'], mood: 'field',
      platforms: plats,
      hazards: [
        { x: 1760, y: groundY - 20, w: 120, h: 22, type: 'spikes' },
        { x: 1000, y: groundY + 30, w: 0, h: 0, type: 'none' },
      ],
      water: [{ x: 900, y: groundY, w: 100, h: 120 }, { x: 1760, y: groundY, w: 120, h: 120 }, { x: 2400, y: groundY, w: 120, h: 120 }],
      spawns: [
        { type: 'beetle', x: 520, patrol: [380, 760] },
        { type: 'beetle', x: 1350, patrol: [1180, 1520] },
        { type: 'locust', x: 1500, y: groundY - 180 },
        { type: 'beetle', x: 2050, patrol: [1900, 2360] },
        { type: 'frost', x: 2300, y: groundY - 160 },
        { type: 'wheat', x: 2750, patrol: [2560, 3050] },
      ],
      pickups: [
        ...cornRow(420, groundY - 40, 4),
        ...cornRow(1180, groundY - 130, 3),
        { type: 'triple', x: 1580, y: groundY - 270 },
        ...cornRow(1900, groundY - 40, 4),
        { type: 'heal', x: 2160, y: groundY - 150 },
        ...cornRow(2600, groundY - 40, 5),
      ],
      goalX: 3080,
    });
  }

  // ---------- Уровень 2: Целина ----------
  {
    const groundY = 470, width = 3600;
    const plats = [];
    plats.push(gp(0, groundY, 620, 120, false, 'celina'));
    plats.push(gp(760, groundY, 460, 120, false, 'celina'));
    plats.push(gp(1380, groundY, 360, 120, false, 'celina'));
    plats.push(gp(1980, groundY, 420, 120, false, 'celina'));
    plats.push(gp(2620, groundY, 980, 120, false, 'celina'));
    // уступы
    plats.push(gp(2620, groundY - 90, 300, 24, true));
    plats.push(gp(3000, groundY - 170, 300, 24, true));
    // статичные платформы над ямами
    plats.push(gp(660, groundY - 80, 80, 22, true));
    plats.push(gp(1280, groundY - 120, 120, 22, true));
    plats.push(gp(1800, groundY - 150, 120, 22, true));
    // подвижные платформы (комбайны/снопы)
    const movers = [
      { x: 1240, y: groundY - 50, w: 150, h: 24, axis: 'x', min: 1240, max: 1380, speed: 1.6, style: 'combine', t: 0 },
      { x: 2440, y: groundY - 60, w: 120, h: 22, axis: 'y', min: groundY - 220, max: groundY - 60, speed: 1.4, style: 'snop', t: 0 },
    ];
    levels.push({
      name: 'ЦЕЛИНА «ПОКОРИТЕЛИ СТЕПИ»',
      intro: 'Степь покорится кукурузе!',
      width, height: H, groundY, killY: 660,
      sky: ['#F5D76E', '#5DA9E9'], mood: 'steppe',
      platforms: plats, movers,
      hazards: [
        { x: 660, y: groundY - 20, w: 100, h: 22, type: 'spikes' },
        { x: 1740, y: groundY - 20, w: 100, h: 22, type: 'spikes' },
      ],
      water: [],
      spawns: [
        { type: 'beetle', x: 380, patrol: [200, 560] },
        { type: 'agronomist', x: 900, patrol: [880, 920] },
        { type: 'wheat', x: 1500, patrol: [1400, 1700] },
        { type: 'locust', x: 1850, y: groundY - 200 },
        { type: 'locust', x: 1950, y: groundY - 240 },
        { type: 'frost', x: 2100, y: groundY - 180 },
        { type: 'bureaucrat', x: 2800, patrol: [2660, 3080] },
        { type: 'agronomist', x: 3200, patrol: [3180, 3220] },
      ],
      pickups: [
        ...cornRow(260, groundY - 40, 4),
        { type: 'rapid', x: 660, y: groundY - 120 },
        ...cornRow(820, groundY - 40, 3),
        { type: 'shield', x: 1280, y: groundY - 160 },
        ...cornRow(2000, groundY - 40, 4),
        { type: 'heal', x: 2440, y: groundY - 250 },
        ...cornRow(3000, groundY - 210, 4),
      ],
      goalX: 3480,
    });
  }

  // ---------- Уровень 3: Трибуна ООН + БОСС ----------
  {
    const groundY = 480, width = 1700;
    const plats = [];
    plats.push(gp(0, groundY, 1700, 120, false, 'marble'));
    plats.push(gp(220, groundY - 130, 200, 24, true, 'marble'));
    plats.push(gp(640, groundY - 200, 200, 24, true, 'marble'));
    plats.push(gp(1080, groundY - 130, 200, 24, true, 'marble'));
    levels.push({
      name: 'ТРИБУНА ООН «КУЗЬКИНА МАТЬ»',
      intro: 'Покажем им кузькину мать... кукурузную!',
      width, height: H, groundY, killY: 700,
      sky: ['#2C3E66', '#34507A'], mood: 'un',
      platforms: plats, movers: [],
      hazards: [], water: [],
      spawns: [],
      pickups: [
        { type: 'heal', x: 320, y: groundY - 170 },
        { type: 'shield', x: 1180, y: groundY - 170 },
        ...cornRow(760, groundY - 240, 3),
      ],
      goalX: -1,        // нет флага — нужно победить босса
      bossArena: true,
    });
  }

  return levels;
}

function cornRow(x, y, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push({ type: 'corn', x: x + i * 42, y });
  return out;
}

const LEVELS = buildLevels();

// ----------------------------------------------------------------------------
// Загрузка уровня
// ----------------------------------------------------------------------------
function loadLevel(idx) {
  G.levelIndex = idx;
  level = LEVELS[idx];
  projectiles = []; eprojectiles = []; particles = []; floats = [];
  enemies = []; pickups = []; boss = null;
  // игрок
  player = {
    x: 60, y: level.groundY - 46, w: 30, h: 46,
    vx: 0, vy: 0, facing: 1, onGround: false,
    jumps: 0, coyote: 0, jumpBuf: 0,
    weapon: 0, shootCd: 0, iframes: 0,
    squash: 0, runPhase: 0, anim: 'idle', blink: 0,
    safeX: 60, safeY: level.groundY - 46,
    rapid: 0, triple: 0, shield: 0,
    kernelCounter: 0,
  };
  // враги
  for (const s of level.spawns) {
    const bottom = s.y != null ? s.y : level.groundY;
    enemies.push(makeEnemy(s.type, s.x, bottom, s.patrol));
  }
  // пикапы (копия, чтобы не мутировать данные уровня между перезапусками)
  for (const p of level.pickups) pickups.push({ type: p.type, x: p.x, y: p.y, t: randi(0, 60), taken: false });
  // подвижные платформы — сброс
  if (level.movers) for (const m of level.movers) { m.t = 0; m.cx = m.x; m.cy = m.y; }
  // босс
  if (level.bossArena) spawnBoss();
  cam.x = 0; cam.y = 0;
  bannerText = level.name; bannerTimer = 150;
  G.state = 'play';
}

function spawnBoss() {
  boss = {
    x: 1180, y: level.groundY - 240, w: 200, h: 240,
    vx: -1.0, hp: 360, maxhp: 360, phase: 1,
    t: 0, attackCd: 120, state: 'move', telegraph: 0,
    flash: 0, noseHit: 0,
  };
  Sound.boss();
}

// ----------------------------------------------------------------------------
// Коллизия тела с платформами (используется игроком и наземными врагами)
// ----------------------------------------------------------------------------
function solids() { return level.platforms.filter(p => !p.oneWay); }

function moveBody(b) {
  // подвижные платформы дают «пол»
  const movers = (level.movers || []).map(m => ({ x: m.cx, y: m.cy, w: m.w, h: m.h, oneWay: true, mover: m }));
  const all = level.platforms.concat(movers);

  // горизонталь
  b.x += b.vx;
  for (const p of all) {
    if (p.oneWay) continue;
    if (aabb(b.x, b.y, b.w, b.h, p.x, p.y, p.w, p.h)) {
      if (b.vx > 0) b.x = p.x - b.w; else if (b.vx < 0) b.x = p.x + p.w;
      b.vx = 0;
    }
  }
  // вертикаль
  const oldBottom = b.y + b.h;
  b.y += b.vy;
  b.onGround = false;
  b.standingOn = null;
  for (const p of all) {
    if (!aabb(b.x, b.y, b.w, b.h, p.x, p.y, p.w, p.h)) continue;
    if (p.oneWay) {
      if (b.vy >= 0 && oldBottom <= p.y + 6) {
        b.y = p.y - b.h; b.vy = 0; b.onGround = true; b.standingOn = p.mover || null;
      }
    } else {
      if (b.vy > 0) { b.y = p.y - b.h; b.vy = 0; b.onGround = true; }
      else if (b.vy < 0) { b.y = p.y + p.h; b.vy = 0; }
    }
  }
  // границы мира по X
  if (b.x < 0) { b.x = 0; if (b.vx < 0) b.vx = 0; }
  if (b.x + b.w > level.width) { b.x = level.width - b.w; if (b.vx > 0) b.vx = 0; }
}

// ----------------------------------------------------------------------------
// ОБНОВЛЕНИЕ
// ----------------------------------------------------------------------------
function update() {
  G.t++;
  if (G.shake > 0) G.shake *= 0.85, G.shake = G.shake < 0.3 ? 0 : G.shake;
  if (G.flash > 0) G.flash--;
  if (G.hurtFlash > 0) G.hurtFlash--;

  if (G.state === 'title') { updateTitle(); return; }
  if (G.state === 'levelclear') { if (consume('enter') || consume(' ')) nextLevel(); return; }
  if (G.state === 'dead') { if (consume('enter') || consume(' ') || consume('r')) restart(); return; }
  if (G.state === 'win') { if (consume('enter') || consume(' ') || consume('r')) { G.state = 'title'; } return; }

  // пауза
  if (consume('p')) { G.paused = !G.paused; }
  if (G.paused) return;

  if (G.hitstop > 0) { G.hitstop--; return; }
  if (bannerTimer > 0) bannerTimer--;

  updatePlayer();
  updateMovers();
  updateProjectiles();
  updateEnemies();
  if (boss) updateBoss();
  updateEnemyProjectiles();
  updatePickups();
  updateParticles();
  updateFloats();
  updateCamera();

  // условие победы/перехода
  if (!boss && level.bossArena) {
    // босс убит
    triggerWin();
  } else if (level.goalX > 0 && player.x + player.w / 2 >= level.goalX) {
    clearLevel();
  }
}

function updateTitle() {
  if (consume('arrowup')) G.titleSel = (G.titleSel + 2) % 3;
  if (consume('arrowdown')) G.titleSel = (G.titleSel + 1) % 3;
  if (consume('enter') || consume(' ')) {
    if (G.titleSel === 0) { startNewGame(); }
    else G.titleSel = 0, startNewGame();
  }
}

function startNewGame() {
  G.score = 0; G.hearts = 3; G.maxHearts = 3; G.harvest = 0;
  loadLevel(0);
}
function restart() { startNewGame(); }
function nextLevel() {
  if (G.levelIndex + 1 < LEVELS.length) loadLevel(G.levelIndex + 1);
  else triggerWin();
}
function clearLevel() {
  if (G.levelIndex + 1 < LEVELS.length) { G.state = 'levelclear'; }
  else triggerWin();
}
function triggerWin() {
  if (G.state === 'win') return;
  G.state = 'win';
  G.best = Math.max(G.best, G.score);
  localStorage.setItem('corn_best', G.best);
  Sound.win();
  // салют
  for (let i = 0; i < 40; i++) {
    const a = rand(-Math.PI, 0), s = rand(4, 9);
    spawnParticle(W / 2 + rand(-120, 120), H / 2,
      Math.cos(a) * s, Math.sin(a) * s,
      [PAL.corn, PAL.red, PAL.huskHi, PAL.white, PAL.gold][randi(0, 4)], randi(50, 80), rand(3, 6), { grav: 0.12 });
  }
}

// ---------- Игрок ----------
function updatePlayer() {
  const p = player;
  // смерть в яме
  if (p.y > level.killY) { hurtPlayer(1, p.x, p.y, true); return; }

  // горизонтальное управление
  const accel = p.onGround ? ACCEL : AIR_ACCEL;
  let moving = false;
  if (held.left)  { p.vx -= accel; p.facing = -1; moving = true; }
  if (held.right) { p.vx += accel; p.facing = 1; moving = true; }
  if (!moving) {
    const fric = p.onGround ? GFRIC : AFRIC;
    if (Math.abs(p.vx) <= fric) p.vx = 0; else p.vx -= Math.sign(p.vx) * fric;
  }
  // snappy pivot
  if ((held.left && p.vx > 0) || (held.right && p.vx < 0)) p.vx *= 0.7;
  const maxv = RUN_MAX * (p.speedBoost > 0 ? 1.45 : 1);
  p.vx = clamp(p.vx, -maxv, maxv);

  // прыжки
  if (p.onGround) { p.coyote = COYOTE; p.jumps = 2; }
  else if (p.coyote > 0) p.coyote--;
  if (consume(' ') || consume('arrowup') || consume('w')) p.jumpBuf = JUMP_BUF;
  if (p.jumpBuf > 0) p.jumpBuf--;
  if (p.jumpBuf > 0 && p.jumps > 0) {
    if (p.jumps === 2 && (p.onGround || p.coyote > 0)) {
      p.vy = JUMP_V; p.jumps = 1; p.coyote = 0; p.jumpBuf = 0;
      p.squash = 1; Sound.jump();
    } else if (p.jumps >= 1 && !p.onGround) {
      p.vy = DJUMP_V; p.jumps = 0; p.jumpBuf = 0; p.squash = 1; Sound.djump();
      // кукурузный пшик
      for (let i = 0; i < 6; i++) spawnParticle(p.x + p.w / 2, p.y + p.h, rand(-2, 2), rand(1, 3), PAL.corn, 24, 3);
    }
  }
  // переменная высота прыжка
  if (p.vy < 0 && !held.jump) p.vy += GRAV * 0.45;

  // гравитация
  p.vy += GRAV;
  if (p.vy > MAX_FALL) p.vy = MAX_FALL;

  moveBody(p);
  // едем вместе с подвижной платформой
  if (p.standingOn) { p.x += p.standingOn.dx || 0; }

  // запомнить безопасную точку
  if (p.onGround && p.y + p.h < level.killY - 40) { p.safeX = p.x; p.safeY = p.y; }

  // вода/шипы
  for (const h of (level.hazards || [])) {
    if (h.type === 'spikes' && aabb(p.x, p.y, p.w, p.h, h.x, h.y, h.w, h.h)) hurtPlayer(1, h.x + h.w / 2, h.y, false);
  }
  for (const w of (level.water || [])) {
    if (aabb(p.x + 6, p.y + p.h - 8, p.w - 12, 8, w.x, w.y, w.w, w.h)) hurtPlayer(1, p.x, p.y, true);
  }

  // таймеры
  if (p.iframes > 0) p.iframes--;
  if (p.shootCd > 0) p.shootCd--;
  if (p.squash > 0) p.squash -= 0.12; if (p.squash < 0) p.squash = 0;
  if (p.rapid > 0) p.rapid--;
  if (p.triple > 0) p.triple--;
  if (p.speedBoost > 0) p.speedBoost--;
  if (p.blink > 0) p.blink--; else if (Math.random() < 0.012) p.blink = 6;

  // анимация
  if (!p.onGround) p.anim = p.vy < 0 ? 'jump' : 'fall';
  else if (Math.abs(p.vx) > 0.6) { p.anim = 'run'; p.runPhase += Math.abs(p.vx) * 0.16; }
  else p.anim = 'idle';
  // пыль от бега
  if (p.onGround && Math.abs(p.vx) > 2 && G.t % 8 === 0)
    spawnParticle(p.x + p.w / 2 - p.facing * 8, p.y + p.h, rand(-0.5, 0.5), rand(-0.5, -1), PAL.groundTop, 18, 4, { grav: 0.05 });

  // стрельба
  let rapidCd = p.rapid > 0 ? 0.4 : 1;
  if (held.fire && p.shootCd <= 0) fireWeapon();

  // смена оружия
  for (let i = 1; i <= 6; i++) if (consume(String(i))) { p.weapon = i - 1; addFloat(p.x + p.w / 2, p.y - 8, WEAPONS[p.weapon].name, PAL.cornHi); }
}

function fireWeapon() {
  const p = player, w = WEAPONS[p.weapon];
  p.shootCd = msToFrames(w.cd) * (p.rapid > 0 ? 0.45 : 1);
  // направление: по взгляду, ↑ — вверх по диагонали
  let dx = p.facing, dy = 0;
  if (held.up) { dy = -0.85; dx = p.facing * 0.55; }
  const mlen = Math.hypot(dx, dy) || 1; dx /= mlen; dy /= mlen;
  const mx = p.x + p.w / 2 + p.facing * 16;
  const my = p.y + 18;

  const shots = [];
  const tripleSpread = p.triple > 0 ? [-0.26, 0, 0.26] : [0];
  for (const baseOff of tripleSpread) {
    if (w.behavior === 'spray') {
      for (let i = 0; i < w.count; i++) {
        const ang = Math.atan2(dy, dx) + baseOff + rand(-0.12, 0.12);
        p.kernelCounter++;
        const crit = p.kernelCounter % 8 === 0;
        shots.push(mkProj(mx, my, Math.cos(ang) * w.speed, Math.sin(ang) * w.speed, w, crit ? w.dmg * 2 : w.dmg, crit));
      }
    } else {
      const ang = Math.atan2(dy, dx) + baseOff;
      let vx = Math.cos(ang) * w.speed, vy = Math.sin(ang) * w.speed;
      if (w.behavior === 'arc' || w.behavior === 'lob') vy -= 3.2;     // навесная подача
      shots.push(mkProj(mx, my, vx, vy, w, w.dmg, false));
    }
  }
  projectiles.push(...shots);

  // отдача и сок
  p.vx -= p.facing * 0.8;
  G.flash = 2;
  addShake(w.behavior === 'arc' ? 3 : 1.5);
  if (w.behavior === 'arc' || w.behavior === 'lob') Sound.cob(); else Sound.shoot();
  // дульная вспышка-частицы
  for (let i = 0; i < 2; i++) spawnParticle(mx, my, -p.facing * rand(1, 2), rand(-1, 1), PAL.cornHi, 10, 3, { grav: 0 });
  particles.push({ x: mx, y: my, vx: 0, vy: 0, color: PAL.gold, life: 4, maxLife: 4, size: 16, flashStar: true, grav: 0, shrink: false, friction: 1 });
}

function mkProj(x, y, vx, vy, w, dmg, crit) {
  return {
    x, y, vx, vy, w, dmg, crit: !!crit,
    r: w.size / 2, behavior: w.behavior, color: w.color,
    life: w.life, spin: 0, angle: Math.atan2(vy, vx),
    bounces: 0, pierced: [], dead: false, fuse: w.fuse || 0,
  };
}

// ---------- Снаряды игрока ----------
function updateProjectiles() {
  for (const pr of projectiles) {
    const w = pr.w;
    // движение по поведению
    if (pr.behavior === 'arc' || pr.behavior === 'lob') pr.vy += w.grav;
    if (pr.behavior === 'homing') homingSteer(pr, w);
    pr.x += pr.vx; pr.y += pr.vy;
    pr.angle = Math.atan2(pr.vy, pr.vx);
    pr.spin += 0.3;
    pr.life--;
    if (pr.fuse > 0) { pr.fuse--; if (pr.fuse === 0 && pr.behavior === 'lob') explodePopcorn(pr); }

    // столкновение со сплошными платформами
    let hitWall = false;
    for (const pl of solids()) {
      if (aabb(pr.x - pr.r, pr.y - pr.r, pr.r * 2, pr.r * 2, pl.x, pl.y, pl.w, pl.h)) { hitWall = true; break; }
    }
    if (hitWall) {
      if (pr.behavior === 'bounce' && pr.bounces < w.maxBounce) {
        bounceProj(pr, w);
      } else if (pr.behavior === 'arc') {
        explodeCob(pr); pr.dead = true;
      } else if (pr.behavior === 'lob') {
        explodePopcorn(pr); pr.dead = true;
      } else {
        miniPuff(pr); pr.dead = true;
      }
    }
    // столкновение с врагами
    if (!pr.dead) checkProjVsEnemies(pr, w);
    if (pr.life <= 0 && !pr.dead) {
      if (pr.behavior === 'lob') explodePopcorn(pr);
      else if (pr.behavior === 'arc') explodeCob(pr);
      else miniPuff(pr);
      pr.dead = true;
    }
  }
  projectiles = projectiles.filter(p => !p.dead);
}

function homingSteer(pr, w) {
  // ближайший враг/босс в радиусе захвата
  let best = null, bd = w.acq * w.acq;
  const cx = pr.x, cy = pr.y;
  for (const e of enemies) {
    const d = dist2(cx, cy, e.x + e.w / 2, e.y + e.h / 2);
    if (d < bd) { bd = d; best = { x: e.x + e.w / 2, y: e.y + e.h / 2 }; }
  }
  if (boss) { const d = dist2(cx, cy, boss.x + boss.w / 2, boss.y + boss.h / 2); if (d < bd) { bd = d; best = { x: boss.x + boss.w / 2, y: boss.y + boss.h / 2 }; } }
  if (best) {
    const cur = Math.atan2(pr.vy, pr.vx);
    let want = Math.atan2(best.y - cy, best.x - cx);
    let diff = ((want - cur + Math.PI) % TAU) - Math.PI;
    const turn = clamp(diff, -w.turn, w.turn);
    const na = cur + turn, sp = w.speed;
    pr.vx = Math.cos(na) * sp; pr.vy = Math.sin(na) * sp;
  }
  // радар-частица
  if (G.t % 6 === 0) spawnParticle(pr.x, pr.y, 0, 0, '#7CFF9E', 12, 4, { grav: 0, ring: true, rmax: 12, shrink: false });
}

function bounceProj(pr, w) {
  // грубое отражение: найти ось наименьшего проникновения
  for (const pl of solids()) {
    if (!aabb(pr.x - pr.r, pr.y - pr.r, pr.r * 2, pr.r * 2, pl.x, pl.y, pl.w, pl.h)) continue;
    const overL = (pr.x + pr.r) - pl.x;
    const overR = (pl.x + pl.w) - (pr.x - pr.r);
    const overT = (pr.y + pr.r) - pl.y;
    const overB = (pl.y + pl.h) - (pr.y - pr.r);
    const m = Math.min(overL, overR, overT, overB);
    if (m === overL || m === overR) { pr.vx = -pr.vx; pr.x += pr.vx > 0 ? 2 : -2; }
    else { pr.vy = -pr.vy; pr.y += pr.vy > 0 ? 2 : -2; }
    pr.vx *= 0.96; pr.vy *= 0.96;
    pr.bounces++; pr.dmg *= 1.2;
    particles.push({ x: pr.x, y: pr.y, vx: 0, vy: 0, color: PAL.white, life: 10, maxLife: 10, size: 4, ring: true, rmax: 12, grav: 0, shrink: false, friction: 1 });
    Sound.hit();
    return;
  }
}

function checkProjVsEnemies(pr, w) {
  const targets = enemies.slice();
  for (const e of targets) {
    if (pr.pierced && pr.pierced.includes(e)) continue;
    if (!aabb(pr.x - pr.r, pr.y - pr.r, pr.r * 2, pr.r * 2, e.x, e.y, e.w, e.h)) continue;
    damageEnemy(e, pr.dmg, pr);
    onProjHit(pr, w, e.x + e.w / 2, e.y + e.h / 2);
    if (pr.dead) return;
  }
  if (boss && !pr.dead) {
    if (aabb(pr.x - pr.r, pr.y - pr.r, pr.r * 2, pr.r * 2, boss.x, boss.y, boss.w, boss.h)) {
      // нос — слабое место (верх-перед)
      const noseX = boss.x + boss.w / 2, noseY = boss.y + boss.h * 0.42;
      const isNose = dist2(pr.x, pr.y, noseX, noseY) < 36 * 36;
      damageBoss(pr.dmg * (isNose ? 2 : 1), isNose, pr.x, pr.y);
      onProjHit(pr, w, pr.x, pr.y);
    }
  }
}

function onProjHit(pr, w, hx, hy) {
  if (pr.behavior === 'pierce') {
    pr.pierced.push(enemies.find(e => aabb(pr.x - pr.r, pr.y - pr.r, pr.r * 2, pr.r * 2, e.x, e.y, e.w, e.h)));
    pr.dmg *= 0.85;
    burstPopcorn(hx, hy, 4, 4);
    if (pr.pierced.filter(Boolean).length >= w.maxPierce) pr.dead = true;
  } else if (pr.behavior === 'arc') {
    explodeCob(pr); pr.dead = true;
  } else if (pr.behavior === 'lob') {
    explodePopcorn(pr); pr.dead = true;
  } else if (pr.behavior === 'bounce') {
    burstPopcorn(hx, hy, 4, 4); pr.dead = true;
  } else {
    burstPopcorn(hx, hy, 5, 5); pr.dead = true;
  }
  G.hitstop = Math.max(G.hitstop, 2);
}

function explodeCob(pr) {
  const w = pr.w;
  burstPopcorn(pr.x, pr.y, 12, 8);
  addShake(4); Sound.kill();
  for (const e of enemies) {
    if (dist2(pr.x, pr.y, e.x + e.w / 2, e.y + e.h / 2) < w.splash * w.splash)
      damageEnemy(e, w.dmg * 0.5, pr);
  }
  if (boss && dist2(pr.x, pr.y, boss.x + boss.w / 2, boss.y + boss.h / 2) < (w.splash + 80) * (w.splash + 80))
    damageBoss(w.dmg * 0.5, false, pr.x, pr.y);
}
function explodePopcorn(pr) {
  const w = pr.w;
  burstPopcorn(pr.x, pr.y, 14, 9);
  addShake(3); Sound.kill();
  for (const e of enemies) {
    if (dist2(pr.x, pr.y, e.x + e.w / 2, e.y + e.h / 2) < w.fragR * w.fragR)
      damageEnemy(e, w.fragDmg, pr);
  }
  if (boss && dist2(pr.x, pr.y, boss.x + boss.w / 2, boss.y + boss.h / 2) < (w.fragR + 80) * (w.fragR + 80))
    damageBoss(w.fragDmg, false, pr.x, pr.y);
}
function miniPuff(pr) { burstPopcorn(pr.x, pr.y, 4, 4); }

function damageEnemy(e, dmg, pr) {
  e.hp -= dmg; e.flash = 6;
  Sound.hit();
  if (pr) { e.vx += Math.sign(pr.vx || 1) * 1.2; }
  G.hitstop = Math.max(G.hitstop, 2);
  if (e.hp <= 0) killEnemy(e);
}
function killEnemy(e) {
  e.dead = true;
  G.score += e.def.score;
  addFloat(e.x + e.w / 2, e.y, '+' + e.def.score, PAL.cornHi);
  addShake(3); Sound.kill();
  G.hitstop = Math.max(G.hitstop, 4);
  // осколки цвета врага + попкорн
  for (let i = 0; i < 6; i++) spawnParticle(e.x + e.w / 2, e.y + e.h / 2, rand(-3, 3), rand(-4, 0), e.def.color || PAL.ink, randi(26, 40), rand(3, 5), { grav: 0.3 });
  burstPopcorn(e.x + e.w / 2, e.y + e.h / 2, 6, 6);
}

// ---------- Враги ----------
function updateEnemies() {
  for (const e of enemies) {
    if (e.flash > 0) e.flash--;
    e.t++;
    const d = e.def;
    switch (d.behavior) {
      case 'walker': {
        e.vx = e.dir * d.speed;
        if (e.x <= e.patrolMin) e.dir = 1;
        if (e.x + e.w >= e.patrolMax) e.dir = -1;
        e.facing = e.dir;
        break;
      }
      case 'flyer': {
        // дрейф к игроку по X в пределах патруля + синус по Y
        const px = player.x + player.w / 2;
        e.dir = px > e.x + e.w / 2 ? 1 : -1;
        e.vx = e.dir * d.speed;
        if (e.x < e.patrolMin - 200) e.x = e.patrolMin - 200;
        if (e.x > e.patrolMax + 200) e.x = e.patrolMax + 200;
        e.y = e.baseY + Math.sin(e.t * d.freq) * d.amp;
        e.facing = e.dir;
        break;
      }
      case 'shooter': {
        e.vx *= 0.8;
        e.facing = (player.x > e.x) ? 1 : -1;
        e.timer++;
        if (e.timer >= d.fireEvery && Math.abs(player.x - e.x) < 460) {
          e.timer = 0;
          const sx = e.x + e.w / 2, sy = e.y + 14;
          const ang = Math.atan2((player.y + 10) - sy, (player.x) - sx);
          eprojectiles.push({ x: sx, y: sy, vx: Math.cos(ang) * 3.4, vy: Math.sin(ang) * 3.4, r: 7, life: 160, kind: 'paper', spin: 0 });
        }
        break;
      }
      case 'jumper': {
        e.facing = (player.x > e.x) ? 1 : -1;
        if (e.onGround) {
          e.vx *= 0.7;
          e.timer++;
          if (e.timer >= d.jumpEvery) { e.timer = 0; e.vy = -10; e.vx = e.facing * 3.2; }
        }
        break;
      }
      case 'charger': {
        const pdx = (player.x + player.w / 2) - (e.x + e.w / 2);
        e.facing = pdx > 0 ? 1 : -1;
        if (e.state === 'idle') {
          e.vx = e.dir * d.speed;
          if (e.x <= e.patrolMin) e.dir = 1;
          if (e.x + e.w >= e.patrolMax) e.dir = -1;
          if (Math.abs(pdx) < d.dashRange && Math.abs(player.y - e.y) < 60) { e.state = 'telegraph'; e.charge = 30; }
        } else if (e.state === 'telegraph') {
          e.vx = 0; e.charge--;
          if (e.charge <= 0) { e.state = 'dash'; e.charge = 40; e.dir = e.facing; }
        } else if (e.state === 'dash') {
          e.vx = e.dir * d.speed * 4; e.charge--;
          if (e.charge <= 0) e.state = 'idle';
        }
        break;
      }
    }
    // физика
    if (d.gravity) { e.vy += GRAV; if (e.vy > MAX_FALL) e.vy = MAX_FALL; moveBody(e); }
    else { e.x += e.vx; e.x = clamp(e.x, 0, level.width - e.w); }

    // контакт с игроком
    if (player.iframes <= 0 && aabb(player.x, player.y, player.w, player.h, e.x, e.y, e.w, e.h)) {
      hurtPlayer(1, e.x + e.w / 2, e.y, false);
    }
  }
  enemies = enemies.filter(e => !e.dead);
}

function updateEnemyProjectiles() {
  for (const ep of eprojectiles) {
    ep.x += ep.vx; ep.y += ep.vy; ep.life--; ep.spin += 0.2;
    if (ep.kind === 'paper') {} // прямой полёт
    if (player.iframes <= 0 && aabb(player.x, player.y, player.w, player.h, ep.x - ep.r, ep.y - ep.r, ep.r * 2, ep.r * 2)) {
      hurtPlayer(1, ep.x, ep.y, false); ep.life = 0;
    }
    for (const pl of solids()) if (aabb(ep.x - ep.r, ep.y - ep.r, ep.r * 2, ep.r * 2, pl.x, pl.y, pl.w, pl.h)) ep.life = 0;
  }
  eprojectiles = eprojectiles.filter(e => e.life > 0);
}

// ---------- Босс ----------
function updateBoss() {
  const b = boss;
  b.t++;
  if (b.flash > 0) b.flash--;
  if (b.noseHit > 0) b.noseHit--;
  // фазы
  b.phase = b.hp > b.maxhp * 0.66 ? 1 : b.hp > b.maxhp * 0.33 ? 2 : 3;
  const spd = b.phase === 3 ? 1.8 : 1.0;

  if (b.state === 'move') {
    b.x += b.vx * spd;
    if (b.x < 760) b.vx = Math.abs(b.vx);
    if (b.x + b.w > level.width - 60) b.vx = -Math.abs(b.vx);
    b.attackCd--;
    if (b.attackCd <= 0) {
      // выбор атаки по фазе
      const pick = randi(0, b.phase === 1 ? 1 : b.phase === 2 ? 2 : 3);
      b.state = 'attack'; b.atk = pick; b.telegraph = 36; b.atkStep = 0;
    }
  } else if (b.state === 'attack') {
    if (b.telegraph > 0) { b.telegraph--; if (b.telegraph === 0) doBossAttack(b); }
    else { b.atkStep--; if (b.atkStep <= 0) { b.state = 'move'; b.attackCd = b.phase === 3 ? 70 : 110; } }
  }
  // контакт с игроком
  if (player.iframes <= 0 && aabb(player.x, player.y, player.w, player.h, b.x + 20, b.y + 40, b.w - 40, b.h - 40))
    hurtPlayer(1, b.x + b.w / 2, b.y, false);
}

function doBossAttack(b) {
  b.atkStep = 60;
  if (b.atk === 0) {
    // сосульки-сталактиты по позиции игрока
    for (let i = 0; i < 3; i++) {
      const tx = player.x + player.w / 2 + (i - 1) * 70;
      eprojectiles.push({ x: tx, y: 20, vx: 0, vy: 7, r: 9, life: 120, kind: 'icicle', spin: 0 });
    }
    addShake(2);
  } else if (b.atk === 1) {
    // штамп — волна по земле
    addShake(8); Sound.boss();
    [-1, 1].forEach(dir => eprojectiles.push({ x: b.x + b.w / 2, y: level.groundY - 18, vx: dir * 5, vy: 0, r: 14, life: 120, kind: 'wave', spin: 0 }));
  } else if (b.atk === 2) {
    // призыв саранчи
    for (let i = 0; i < 2; i++) enemies.push(makeEnemy('locust', b.x + rand(-60, 60), level.groundY - 120));
  } else {
    // веер сосулек
    for (let i = -2; i <= 2; i++) {
      const ang = Math.PI * 0.5 + i * 0.32 + Math.PI * 0.5;
      const a = Math.atan2(player.y - b.y, player.x - b.x) + i * 0.28;
      eprojectiles.push({ x: b.x + b.w / 2, y: b.y + b.h * 0.5, vx: Math.cos(a) * 4.2, vy: Math.sin(a) * 4.2, r: 8, life: 150, kind: 'icicle', spin: 0 });
    }
  }
}

function damageBoss(dmg, isNose, hx, hy) {
  boss.hp -= dmg; boss.flash = 5;
  if (isNose) { boss.noseHit = 8; addFloat(hx, hy, 'x2!', PAL.red); }
  Sound.hit();
  burstPopcorn(hx, hy, 6, 6);
  G.hitstop = Math.max(G.hitstop, 2);
  // трещины-проталины
  for (let i = 0; i < 2; i++) spawnParticle(hx, hy, rand(-1, 1), rand(1, 3), '#BFE0F5', 30, 3, { grav: 0.2 });
  if (boss.hp <= 0) {
    G.score += 1000; addFloat(boss.x + boss.w / 2, boss.y, '+1000', PAL.gold);
    for (let i = 0; i < 30; i++) spawnParticle(boss.x + boss.w / 2, boss.y + boss.h / 2, rand(-5, 5), rand(-7, 2), [PAL.corn, PAL.white, PAL.huskHi][randi(0, 2)], randi(40, 70), rand(3, 6), { grav: 0.15 });
    boss = null;
  }
}

// ---------- Урон игроку ----------
function hurtPlayer(dmg, sx, sy, fell) {
  const p = player;
  if (p.iframes > 0 && !fell) return;
  if (p.shield > 0 && !fell) {
    p.shield = 0; p.iframes = 40; addFloat(p.x + p.w / 2, p.y, 'ЩИТ!', PAL.huskHi);
    burstPopcorn(p.x + p.w / 2, p.y + p.h / 2, 8, 7); Sound.power(); return;
  }
  if (fell) {
    // респаун на чекпойнте
    G.hearts -= dmg;
    if (G.hearts <= 0) { gameOver(); return; }
    p.x = p.safeX; p.y = p.safeY - 20; p.vx = 0; p.vy = 0; p.iframes = 70;
    addShake(6); G.hurtFlash = 18; Sound.hurt();
    return;
  }
  G.hearts -= dmg;
  p.iframes = 60; p.vx += (p.x + p.w / 2 < sx ? -1 : 1) * -6; p.vy = -4;
  addShake(6); G.hurtFlash = 18; Sound.hurt();
  if (G.hearts <= 0) gameOver();
}
function gameOver() {
  G.state = 'dead';
  G.best = Math.max(G.best, G.score);
  localStorage.setItem('corn_best', G.best);
}

// ---------- Пикапы ----------
function updatePickups() {
  const p = player;
  for (const pk of pickups) {
    if (pk.taken) continue;
    pk.t++;
    const by = pk.y + Math.sin(pk.t * 0.1) * 5;
    if (aabb(p.x, p.y, p.w, p.h, pk.x - 12, by - 12, 24, 24)) {
      pk.taken = true;
      applyPickup(pk);
    }
  }
  pickups = pickups.filter(p => !p.taken);
}
function applyPickup(pk) {
  const p = player;
  switch (pk.type) {
    case 'corn':
      G.score += 25; G.harvest++; addFloat(pk.x, pk.y, '+25', PAL.cornHi); Sound.coin();
      if (G.harvest % 20 === 0 && G.hearts < G.maxHearts) { G.hearts++; addFloat(p.x + p.w / 2, p.y - 10, '+СЕРДЦЕ', PAL.hpGreen); }
      break;
    case 'rapid': p.rapid = 480; addFloat(pk.x, pk.y, 'СКОРОСТРЕЛ!', PAL.cornHi); Sound.power(); break;
    case 'triple': p.triple = 600; addFloat(pk.x, pk.y, 'ТРОЙНОЙ КАЧАН!', PAL.cornHi); Sound.power(); break;
    case 'shield': p.shield = 1; addFloat(pk.x, pk.y, 'КОЧЕРЫЖКА-ЩИТ!', PAL.huskHi); Sound.power(); break;
    case 'heal':
      if (G.hearts < G.maxHearts) { G.hearts++; addFloat(pk.x, pk.y, '+1 HP', PAL.hpGreen); }
      else { G.score += 100; addFloat(pk.x, pk.y, '+100', PAL.gold); }
      Sound.power(); break;
  }
  for (let i = 0; i < 6; i++) spawnParticle(pk.x, pk.y, rand(-2, 2), rand(-3, -1), PAL.gold, 24, 3, { grav: 0.1 });
}

// ---------- Подвижные платформы ----------
function updateMovers() {
  if (!level.movers) return;
  for (const m of level.movers) {
    m.t++;
    const prevx = m.cx, prevy = m.cy;
    if (m.axis === 'x') {
      const range = m.max - m.min;
      m.cx = m.min + (Math.sin(m.t * 0.012 * m.speed) * 0.5 + 0.5) * range;
      m.cy = m.y;
    } else {
      const range = m.max - m.min;
      m.cy = m.min + (Math.sin(m.t * 0.012 * m.speed) * 0.5 + 0.5) * range;
      m.cx = m.x;
    }
    m.dx = m.cx - prevx; m.dy = m.cy - prevy;
  }
}

// ---------- Частицы / текст / камера ----------
function updateParticles() {
  for (const pt of particles) {
    pt.life--;
    if (pt.ring) { pt.r = (pt.r || 4) + ((pt.rmax || 20) - (pt.r || 4)) * 0.25; continue; }
    if (pt.flashStar) continue;
    pt.x += pt.vx; pt.y += pt.vy;
    pt.vy += pt.grav; pt.vx *= pt.friction;
  }
  particles = particles.filter(p => p.life > 0);
}
function updateFloats() {
  for (const f of floats) { f.y += f.vy; f.life--; }
  floats = floats.filter(f => f.life > 0);
}
function updateCamera() {
  const targetX = player.x + player.w / 2 - W / 2;
  cam.x = lerp(cam.x, targetX, 0.1);
  cam.x = clamp(cam.x, 0, Math.max(0, level.width - W));
  const targetY = player.y + player.h / 2 - H * 0.58;
  cam.y = lerp(cam.y, targetY, 0.06);
  cam.y = clamp(cam.y, 0, Math.max(0, level.height - H));
}

// ============================================================================
// РЕНДЕР
// ============================================================================
let roundRectPath = (x, y, w, h, r) => {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

function render() {
  ctx.save();
  ctx.clearRect(0, 0, W, H);

  if (G.state === 'title') { drawTitle(); ctx.restore(); return; }

  // тряска экрана
  const sx = G.shake ? rand(-G.shake, G.shake) : 0;
  const sy = G.shake ? rand(-G.shake, G.shake) : 0;

  drawBackground();

  ctx.save();
  ctx.translate(-Math.round(cam.x) + sx, -Math.round(cam.y) + sy);

  drawWaterAndHazards();
  drawPlatforms();
  drawMovers();
  drawPickups();
  drawEnemyProjectiles();
  drawEnemies();
  if (boss) drawBoss();
  drawProjectiles();
  drawGoal();
  drawPlayer();
  drawParticles();
  drawFloats();

  ctx.restore();

  // винетка урона
  if (G.hurtFlash > 0) {
    const a = (G.hurtFlash / 18) * 0.5;
    const grd = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75);
    grd.addColorStop(0, 'rgba(226,57,46,0)');
    grd.addColorStop(1, `rgba(226,57,46,${a})`);
    ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
  }

  drawHUD();

  if (bannerTimer > 0) drawBanner();
  if (G.paused) drawPause();
  if (G.state === 'levelclear') drawLevelClear();
  if (G.state === 'dead') drawGameOver();
  if (G.state === 'win') drawWin();

  ctx.restore();
}

// ---------- Фон с параллаксом ----------
function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, level.sky[0]); g.addColorStop(1, level.sky[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  if (level.mood === 'field' || level.mood === 'steppe') {
    // солнце
    ctx.fillStyle = level.mood === 'steppe' ? '#FFF2C4' : '#FFD93D';
    ctx.beginPath(); ctx.arc(W * 0.8, H * 0.24, level.mood === 'steppe' ? 60 : 46, 0, TAU); ctx.fill();
    // дальние холмы (параллакс 0.2)
    const off1 = (cam.x * 0.2) % 600;
    ctx.fillStyle = level.mood === 'steppe' ? '#C2A35A' : '#9ACD68';
    for (let i = -1; i < W / 300 + 2; i++) {
      ctx.beginPath();
      ctx.ellipse(i * 360 - off1 + 180, H * 0.72, 240, 90, 0, 0, Math.PI, true);
      ctx.fill();
    }
    // средний слой — кукурузные ряды (параллакс 0.5)
    const off2 = (cam.x * 0.5) % 60;
    for (let i = -1; i < W / 30 + 2; i++) {
      const x = i * 40 - off2;
      ctx.fillStyle = '#5E8A2E';
      ctx.fillRect(x, H * 0.66, 5, 70);
      ctx.fillStyle = PAL.corn;
      ctx.fillRect(x - 2, H * 0.66 + 8, 9, 14);
    }
  } else if (level.mood === 'un') {
    // купол ООН
    ctx.strokeStyle = '#4A6FA5'; ctx.lineWidth = 3;
    for (let r = 60; r < 360; r += 50) { ctx.beginPath(); ctx.arc(W / 2, H * 0.95, r, Math.PI, TAU); ctx.stroke(); }
    // звёзды
    ctx.fillStyle = '#FFD700';
    for (let i = 0; i < 26; i++) {
      const x = (i * 137.5) % W, y = (i * 71) % (H * 0.7);
      star(x, y, 2.4, 5, PAL.gold);
    }
    // знамёна-параллакс
    const off = (cam.x * 0.4) % 80;
    const cols = ['#3457A8', '#C0392B', '#2E8B57', '#D4AF37'];
    for (let i = -1; i < W / 80 + 2; i++) {
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = cols[((i % 4) + 4) % 4];
      ctx.fillRect(i * 80 - off, 0, 60, H * 0.6);
      ctx.globalAlpha = 1;
    }
  }
}

function drawWaterAndHazards() {
  for (const w of (level.water || [])) {
    const g = ctx.createLinearGradient(0, w.y, 0, w.y + w.h);
    g.addColorStop(0, '#5AB6E8'); g.addColorStop(1, '#2E6FA8');
    ctx.fillStyle = g; ctx.fillRect(w.x, w.y, w.w, w.h);
    // блики-волны
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1.5;
    for (let i = 0; i < w.w; i += 14) {
      ctx.beginPath();
      ctx.moveTo(w.x + i, w.y + 4 + Math.sin((G.t * 0.05) + i) * 2);
      ctx.lineTo(w.x + i + 8, w.y + 4 + Math.cos((G.t * 0.05) + i) * 2);
      ctx.stroke();
    }
  }
  for (const h of (level.hazards || [])) {
    if (h.type !== 'spikes') continue;
    ctx.fillStyle = '#9AA0AA';
    const n = Math.floor(h.w / 16);
    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.moveTo(h.x + i * 16, h.y + h.h);
      ctx.lineTo(h.x + i * 16 + 8, h.y);
      ctx.lineTo(h.x + i * 16 + 16, h.y + h.h);
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1; ctx.stroke();
  }
}

function drawPlatforms() {
  for (const p of level.platforms) drawPlatform(p);
}
function drawPlatform(p) {
  if (p.style === 'gryadka') {
    ctx.fillStyle = PAL.ground; ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.fillStyle = PAL.dirt; ctx.fillRect(p.x, p.y + 14, p.w, p.h - 14);
    // зелёная ботва-зубчики
    ctx.fillStyle = PAL.husk;
    for (let i = 0; i < p.w; i += 18) {
      ctx.beginPath();
      ctx.moveTo(p.x + i, p.y); ctx.lineTo(p.x + i + 9, p.y - 10); ctx.lineTo(p.x + i + 18, p.y);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = PAL.groundTop; ctx.fillRect(p.x, p.y, p.w, 4);
  } else if (p.style === 'celina') {
    ctx.fillStyle = '#A87E4A'; ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.fillStyle = '#8A6233';
    for (let i = 0; i < p.w; i += 24) ctx.fillRect(p.x + i, p.y, 12, p.h);
    ctx.fillStyle = PAL.groundTop; ctx.fillRect(p.x, p.y, p.w, 4);
  } else if (p.style === 'marble') {
    ctx.fillStyle = '#ECECEC'; ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.fillStyle = '#D4AF37'; ctx.fillRect(p.x, p.y + p.h - 4, p.w, 4);
    ctx.strokeStyle = '#C8C8C8'; ctx.lineWidth = 1;
    for (let i = 0; i < p.w; i += 40) { ctx.beginPath(); ctx.moveTo(p.x + i, p.y); ctx.lineTo(p.x + i, p.y + p.h); ctx.stroke(); }
  } else {
    // парящая «доска» — деревянная грядка-кочка
    ctx.fillStyle = PAL.cob; ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.fillStyle = PAL.husk; ctx.fillRect(p.x, p.y, p.w, 4);
  }
}
function drawMovers() {
  for (const m of (level.movers || [])) {
    const x = m.cx, y = m.cy;
    if (m.style === 'combine') {
      ctx.fillStyle = '#E8B22A'; ctx.fillRect(x, y, m.w, m.h);
      ctx.fillStyle = PAL.ink; ctx.fillRect(x + 8, y - 8, 6, 10);   // труба
      ctx.fillStyle = '#7A1410';
      ctx.beginPath(); ctx.arc(x + m.w - 18, y + m.h - 6, 9, 0, TAU); ctx.fill(); // барабан
      ctx.fillStyle = PAL.cornHi; ctx.fillRect(x, y, m.w, 4);
    } else {
      ctx.fillStyle = '#C9A24A'; ctx.fillRect(x, y, m.w, m.h);
      ctx.fillStyle = PAL.husk; ctx.fillRect(x, y, m.w, 4);
      // снопик
      ctx.strokeStyle = '#8A6233'; ctx.lineWidth = 2;
      for (let i = 6; i < m.w; i += 12) { ctx.beginPath(); ctx.moveTo(x + i, y + 4); ctx.lineTo(x + i, y + m.h); ctx.stroke(); }
    }
  }
}

// ---------- Пикапы ----------
function drawPickups() {
  for (const pk of pickups) {
    const y = pk.y + Math.sin(pk.t * 0.1) * 5;
    // гало
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = PAL.gold;
    ctx.beginPath(); ctx.arc(pk.x, y, 16, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    if (pk.type === 'corn') drawCornIcon(pk.x, y, 1);
    else if (pk.type === 'rapid') { drawCloud(pk.x, y, PAL.white); }
    else if (pk.type === 'triple') { drawCornIcon(pk.x - 6, y, 0.8); drawCornIcon(pk.x + 6, y, 0.8); drawCornIcon(pk.x, y - 4, 0.9); }
    else if (pk.type === 'shield') { ctx.strokeStyle = PAL.husk; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(pk.x, y, 12, 0, TAU); ctx.stroke(); drawCornIcon(pk.x, y, 0.7); }
    else if (pk.type === 'heal') { drawCornIcon(pk.x, y, 1.3); ctx.fillStyle = PAL.hpGreen; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center'; ctx.fillText('+', pk.x, y - 16); }
  }
}
function drawCloud(x, y, c) {
  ctx.fillStyle = c;
  [[0, 0], [-6, 2], [6, 2], [-3, -4], [3, -4]].forEach(o => { ctx.beginPath(); ctx.arc(x + o[0], y + o[1], 6, 0, TAU); ctx.fill(); });
  ctx.fillStyle = PAL.corn; ctx.fillRect(x - 8, y + 4, 16, 4);
}
function drawCornIcon(x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  // листья
  ctx.fillStyle = PAL.husk;
  ctx.beginPath(); ctx.moveTo(-4, 6); ctx.lineTo(-12, 14); ctx.lineTo(-3, 12); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(4, 6); ctx.lineTo(12, 14); ctx.lineTo(3, 12); ctx.closePath(); ctx.fill();
  // тело
  ctx.fillStyle = PAL.corn;
  ctx.beginPath(); ctx.ellipse(0, -2, 8, 13, 0, 0, TAU); ctx.fill();
  // зёрна
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) {
    ctx.fillStyle = (r + c) % 2 ? PAL.cornHi : PAL.cornSh;
    ctx.beginPath(); ctx.arc(-4 + c * 4, -10 + r * 6, 1.8, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

// ---------- Снаряды ----------
function drawProjectiles() {
  for (const pr of projectiles) {
    ctx.save();
    ctx.translate(pr.x, pr.y);
    const w = pr.w;
    if (pr.behavior === 'spray' || pr.behavior === 'bounce') {
      // зерно-капля
      ctx.rotate(pr.angle + Math.PI / 2);
      const g = ctx.createRadialGradient(-1, -1, 0, 0, 0, pr.r + 1);
      g.addColorStop(0, pr.crit ? '#FFE259' : '#FFF1A8'); g.addColorStop(1, '#E8A60C');
      ctx.fillStyle = g;
      const r = pr.r;
      ctx.beginPath(); ctx.moveTo(0, -r); ctx.quadraticCurveTo(r, -r * 0.3, r * 0.7, r);
      ctx.lineTo(-r * 0.7, r); ctx.quadraticCurveTo(-r, -r * 0.3, 0, -r); ctx.fill();
      if (pr.behavior === 'bounce') { ctx.strokeStyle = '#FFE970'; ctx.lineWidth = 1.5; ctx.stroke(); }
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.arc(-1, -1, 1, 0, TAU); ctx.fill();
    } else {
      // початок (arc/homing/lob/pierce)
      ctx.rotate(pr.angle);
      drawCob(0, 0, w.size, pr.behavior);
      if (pr.behavior === 'homing') {
        // пламя
        ctx.fillStyle = G.t % 6 < 3 ? '#FF7A1A' : '#FFD24D';
        ctx.beginPath(); ctx.moveTo(-w.size / 2, -3); ctx.lineTo(-w.size / 2 - 8, 0); ctx.lineTo(-w.size / 2, 3); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
  }
}
function drawCob(x, y, size, behavior) {
  const L = size, Wd = behavior === 'pierce' ? size * 0.28 : size * 0.55;
  ctx.save(); ctx.translate(x, y);
  // тело
  const g = ctx.createLinearGradient(0, -Wd, 0, Wd);
  g.addColorStop(0, '#FFD955'); g.addColorStop(1, '#C8870A');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(0, 0, L / 2, Wd, 0, 0, TAU); ctx.fill();
  // нос
  if (behavior === 'pierce') { ctx.fillStyle = '#8A5A08'; ctx.beginPath(); ctx.moveTo(L / 2, 0); ctx.lineTo(L / 2 - 8, -Wd * 0.6); ctx.lineTo(L / 2 - 8, Wd * 0.6); ctx.closePath(); ctx.fill(); }
  // зёрна
  for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) {
    ctx.fillStyle = (i + j) % 2 ? PAL.cornHi : PAL.cornSh;
    ctx.beginPath(); ctx.arc(i * (L / 6), j * (Wd / 1.5), 1.6, 0, TAU); ctx.fill();
  }
  // листья сзади
  ctx.fillStyle = PAL.husk;
  ctx.beginPath(); ctx.moveTo(-L / 2, -Wd * 0.4); ctx.lineTo(-L / 2 - 6, -Wd); ctx.lineTo(-L / 2 + 2, 0); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-L / 2, Wd * 0.4); ctx.lineTo(-L / 2 - 6, Wd); ctx.lineTo(-L / 2 + 2, 0); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawEnemyProjectiles() {
  for (const ep of eprojectiles) {
    ctx.save(); ctx.translate(ep.x, ep.y); ctx.rotate(ep.spin);
    if (ep.kind === 'paper') {
      ctx.fillStyle = '#F0F0E0'; ctx.fillRect(-6, -5, 12, 10);
      ctx.strokeStyle = '#C0392B'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-4, -2); ctx.lineTo(4, 2); ctx.stroke();
    } else if (ep.kind === 'icicle') {
      ctx.fillStyle = '#CFE8FF';
      ctx.beginPath(); ctx.moveTo(0, ep.r); ctx.lineTo(ep.r * 0.7, -ep.r); ctx.lineTo(-ep.r * 0.7, -ep.r); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#8FD3FF'; ctx.lineWidth = 1; ctx.stroke();
    } else if (ep.kind === 'wave') {
      ctx.fillStyle = 'rgba(170,212,240,0.7)';
      ctx.beginPath(); ctx.arc(0, 0, ep.r, Math.PI, TAU); ctx.fill();
    }
    ctx.restore();
  }
}

// ---------- Враги (рисование) ----------
function drawEnemies() {
  for (const e of enemies) {
    ctx.save();
    ctx.translate(e.x + e.w / 2, e.y);
    if (e.flash > 0) ctx.globalAlpha = G.t % 2 ? 0.4 : 1;
    const f = e.facing || 1;
    ctx.scale(f, 1);
    switch (e.type) {
      case 'beetle': drawBeetle(e); break;
      case 'frost': drawFrost(e); break;
      case 'locust': drawLocust(e); break;
      case 'agronomist': drawAgronomist(e); break;
      case 'wheat': drawWheat(e); break;
      case 'bureaucrat': drawBureaucrat(e); break;
    }
    ctx.restore();
    drawHpBar(e);
  }
}
function drawHpBar(e) {
  if (e.hp >= e.maxhp) return;
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(e.x, e.y - 8, e.w, 4);
  ctx.fillStyle = PAL.hpGreen; ctx.fillRect(e.x, e.y - 8, e.w * (e.hp / e.maxhp), 4);
}
function drawBeetle(e) {
  const w = e.w, h = e.h;
  const wob = Math.sin(e.t * 0.3) * 3;
  // лапки
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 2;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath(); ctx.moveTo(i * 8, h - 8); ctx.lineTo(i * 8 - 6, h + wob); ctx.stroke();
  }
  // тело
  const g = ctx.createLinearGradient(0, h * 0.2, 0, h);
  g.addColorStop(0, '#F2D85A'); g.addColorStop(1, '#C9A82F');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(0, h * 0.55, w / 2, h * 0.42, 0, 0, TAU); ctx.fill();
  // полосы
  ctx.fillStyle = PAL.ink;
  for (let i = -2; i <= 2; i++) ctx.fillRect(i * 6 - 1, h * 0.25, 2.5, h * 0.5);
  // голова
  ctx.fillStyle = '#3A2E10'; ctx.beginPath(); ctx.arc(w / 2 - 4, h * 0.5, 8, 0, TAU); ctx.fill();
  ctx.fillStyle = PAL.white; ctx.beginPath(); ctx.arc(w / 2 - 2, h * 0.42, 3, 0, TAU); ctx.fill();
  ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(w / 2 - 1, h * 0.42, 1.4, 0, TAU); ctx.fill();
}
function drawFrost(e) {
  const r = 10, cx = 0, cy = e.h / 2;
  ctx.strokeStyle = '#DFF6FF'; ctx.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    const a = e.t * 0.02 + i * Math.PI / 3;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * 16, cy + Math.sin(a) * 16); ctx.stroke();
  }
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, PAL.white); g.addColorStop(1, '#8FD3FF');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
  ctx.fillStyle = PAL.ink;
  ctx.beginPath(); ctx.arc(cx - 3, cy - 1, 1.4, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + 3, cy - 1, 1.4, 0, TAU); ctx.fill();
  ctx.fillStyle = '#B8E8FF'; ctx.beginPath(); ctx.moveTo(cx, cy + 1); ctx.lineTo(cx - 2, cy + 5); ctx.lineTo(cx + 2, cy + 5); ctx.closePath(); ctx.fill();
}
function drawLocust(e) {
  const w = e.w, cy = e.h / 2;
  // крылья
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  const wf = (G.t % 4 < 2) ? 0.7 : 1;
  ctx.beginPath(); ctx.ellipse(0, cy - 2, w * 0.5, 7 * wf, 0, 0, TAU); ctx.fill();
  // тело
  ctx.fillStyle = '#9CA83B';
  ctx.beginPath(); ctx.ellipse(0, cy + 2, w * 0.45, 6, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#6E7A24'; ctx.lineWidth = 1;
  for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * 6, cy - 3); ctx.lineTo(i * 6, cy + 7); ctx.stroke(); }
  // голова + глаз
  ctx.fillStyle = '#9CA83B'; ctx.beginPath(); ctx.arc(w * 0.42, cy + 1, 6, 0, TAU); ctx.fill();
  ctx.fillStyle = '#2A2A10'; ctx.beginPath(); ctx.arc(w * 0.45, cy, 3.5, 0, TAU); ctx.fill();
  ctx.fillStyle = PAL.white; ctx.beginPath(); ctx.arc(w * 0.46, cy - 1, 1.2, 0, TAU); ctx.fill();
  // задние лапки
  ctx.strokeStyle = '#6E7A24'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-w * 0.3, cy + 4); ctx.lineTo(-w * 0.5, cy - 2); ctx.lineTo(-w * 0.4, cy + 9); ctx.stroke();
}
function drawAgronomist(e) {
  const h = e.h;
  // халат
  ctx.fillStyle = '#6B8E5A';
  ctx.beginPath(); ctx.moveTo(-12, h); ctx.lineTo(-9, h * 0.38); ctx.lineTo(9, h * 0.38); ctx.lineTo(12, h); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#EDEDE0'; ctx.fillRect(-4, h * 0.38, 8, 6);
  // планшет
  ctx.fillStyle = '#C9A24A'; ctx.fillRect(8, h * 0.55, 10, 14);
  ctx.fillStyle = PAL.white; ctx.fillRect(10, h * 0.57, 6, 10);
  // голова
  const hy = h * 0.22;
  ctx.fillStyle = PAL.skin; ctx.beginPath(); ctx.arc(0, hy, 11, 0, TAU); ctx.fill();
  // очки
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(-4, hy, 4, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.arc(4, hy, 4, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, hy); ctx.lineTo(0, hy); ctx.stroke();
  // усы
  ctx.fillStyle = '#5A4A3A'; ctx.fillRect(-5, hy + 5, 10, 3);
}
function drawWheat(e) {
  const h = e.h;
  // стебель
  const g = ctx.createLinearGradient(0, h, 0, h * 0.3);
  g.addColorStop(0, '#7DA34F'); g.addColorStop(1, '#E3B23C');
  ctx.fillStyle = g; ctx.fillRect(-4, h * 0.4, 8, h * 0.6);
  // листья-руки
  ctx.fillStyle = '#8DB35A';
  ctx.beginPath(); ctx.moveTo(-4, h * 0.6); ctx.lineTo(-14, h * 0.5); ctx.lineTo(-4, h * 0.7); ctx.closePath(); ctx.fill();
  // колос
  ctx.fillStyle = '#F0C846';
  ctx.beginPath(); ctx.ellipse(0, h * 0.25, 12, 18, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#C99A28'; ctx.lineWidth = 1;
  for (let i = 0; i < 4; i++) { const a = -0.6 + i * 0.4; ctx.beginPath(); ctx.moveTo(0, h * 0.08); ctx.lineTo(Math.sin(a) * 16, h * 0.08 - 12); ctx.stroke(); }
  // лицо
  ctx.fillStyle = PAL.ink;
  ctx.beginPath(); ctx.arc(-4, h * 0.25, 1.5, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(4, h * 0.25, 1.5, 0, TAU); ctx.fill();
}
function drawBureaucrat(e) {
  const h = e.h;
  // костюм
  ctx.fillStyle = '#8A8FA0'; roundRectPath(-19, h * 0.32, 38, h * 0.68, 6); ctx.fill();
  ctx.fillStyle = '#C0392B'; ctx.fillRect(-2, h * 0.34, 4, 16); // галстук
  // голова
  const hy = h * 0.18;
  ctx.fillStyle = PAL.skin; ctx.beginPath(); ctx.arc(0, hy, 13, 0, TAU); ctx.fill();
  ctx.fillStyle = '#9A9A9A'; ctx.beginPath(); ctx.arc(-11, hy, 4, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.arc(11, hy, 4, 0, TAU); ctx.fill();
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(-6, hy); ctx.lineTo(-2, hy); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(2, hy); ctx.lineTo(6, hy); ctx.stroke();
  // печать
  const up = e.state === 'telegraph' ? -10 : 0;
  ctx.strokeStyle = '#6B4A2A'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(16, h * 0.5 + up); ctx.lineTo(16, h * 0.75 + up); ctx.stroke();
  ctx.fillStyle = '#8E1B2E'; ctx.beginPath(); ctx.arc(16, h * 0.5 + up, 9, 0, TAU); ctx.fill();
  if (e.state === 'telegraph') { ctx.strokeStyle = PAL.red; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(16, h * 0.5 + up, 13, 0, TAU); ctx.stroke(); }
}

// ---------- Босс ----------
function drawBoss() {
  const b = boss;
  ctx.save();
  ctx.translate(b.x + b.w / 2, b.y);
  if (b.flash > 0) ctx.globalAlpha = G.t % 2 ? 0.5 : 1;
  const breath = 1 + Math.sin(b.t * 0.05) * 0.02;
  ctx.scale(breath, breath);
  const w = b.w, h = b.h;
  // шуба
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#DCEFFF'); g.addColorStop(1, '#6FB3E0');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(-w / 2, h); ctx.lineTo(-w / 3, h * 0.45); ctx.lineTo(w / 3, h * 0.45); ctx.lineTo(w / 2, h); ctx.closePath(); ctx.fill();
  // меховая оторочка
  ctx.fillStyle = PAL.white;
  for (let i = -w / 2; i < w / 2; i += 16) { ctx.beginPath(); ctx.arc(i + 8, h - 4, 9, 0, TAU); ctx.fill(); }
  // голова
  ctx.fillStyle = '#CFE8FF'; ctx.beginPath(); ctx.arc(0, h * 0.32, 56, 0, TAU); ctx.fill();
  // борода
  ctx.fillStyle = PAL.white;
  const beardLen = b.phase === 3 ? 0.6 : 1;
  for (let i = 0; i < 16; i++) {
    const a = -1.2 + i * 0.16, rr = (12 + (i % 3) * 8) * beardLen;
    ctx.beginPath(); ctx.arc(Math.cos(a) * 40, h * 0.5 + Math.sin(a) * 14, rr, 0, TAU); ctx.fill();
  }
  // шапка
  ctx.fillStyle = '#2C4A8C'; roundRectPath(-30, h * 0.32 - 86, 60, 44, 8); ctx.fill();
  ctx.fillStyle = PAL.white; for (let i = -30; i < 30; i += 12) { ctx.beginPath(); ctx.arc(i + 6, h * 0.32 - 42, 7, 0, TAU); ctx.fill(); }
  star(0, h * 0.32 - 64, 8, 5, PAL.red);
  // брови
  ctx.strokeStyle = '#AED4F0'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(-20, h * 0.26, 10, Math.PI, TAU); ctx.stroke();
  ctx.beginPath(); ctx.arc(20, h * 0.26, 10, Math.PI, TAU); ctx.stroke();
  // глаза
  ctx.fillStyle = PAL.white; ctx.beginPath(); ctx.arc(-18, h * 0.32, 10, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.arc(18, h * 0.32, 10, 0, TAU); ctx.fill();
  ctx.fillStyle = '#2C4A8C'; ctx.beginPath(); ctx.arc(-18, h * 0.33, 4, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.arc(18, h * 0.33, 4, 0, TAU); ctx.fill();
  // нос — слабое место
  const noseScale = b.noseHit > 0 ? 1.4 : (1 + Math.sin(b.t * 0.2) * 0.1);
  ctx.save(); ctx.translate(0, h * 0.42); ctx.scale(noseScale, noseScale);
  ctx.fillStyle = b.noseHit > 0 ? '#FF5A4A' : '#C0392B';
  ctx.beginPath(); ctx.moveTo(0, 14); ctx.lineTo(-7, 0); ctx.lineTo(7, 0); ctx.closePath(); ctx.fill();
  ctx.restore();
  // печать в руке
  const stampUp = (b.state === 'attack' && b.atk === 1) ? (b.telegraph > 0 ? -20 : 10) : 0;
  ctx.strokeStyle = '#BFE0F5'; ctx.lineWidth = 8;
  ctx.beginPath(); ctx.moveTo(w / 2 - 6, h * 0.5 + stampUp); ctx.lineTo(w / 2 - 6, h * 0.7 + stampUp); ctx.stroke();
  ctx.fillStyle = '#9AC4E0'; ctx.beginPath(); ctx.arc(w / 2 - 6, h * 0.5 + stampUp, 20, 0, TAU); ctx.fill();
  ctx.restore();

  // HP бар босса (в screen-space делается в HUD), здесь телеграф
  if (b.state === 'attack' && b.telegraph > 0 && b.atk === 0) {
    ctx.fillStyle = 'rgba(143,211,255,0.4)';
    for (let i = 0; i < 3; i++) ctx.fillRect(player.x + player.w / 2 + (i - 1) * 70 - 9, 0, 18, level.groundY);
  }
}

// ---------- Цель/флаг ----------
function drawGoal() {
  if (!level.goalX || level.goalX < 0) return;
  const x = level.goalX, y = level.groundY;
  ctx.strokeStyle = '#8A6233'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 120); ctx.stroke();
  // флаг с початком вместо звезды
  ctx.fillStyle = PAL.red;
  const wav = Math.sin(G.t * 0.1) * 6;
  ctx.beginPath(); ctx.moveTo(x, y - 120); ctx.lineTo(x + 50 + wav, y - 108); ctx.lineTo(x, y - 96); ctx.closePath(); ctx.fill();
  drawCornIcon(x + 24, y - 108, 0.7);
}

// ---------- Игрок (товарищ Кукурузин) ----------
function drawPlayer() {
  const p = player;
  if (p.iframes > 0 && G.t % 2 === 0 && p.iframes < 60) { /* мигание */ return; }
  const cx = p.x + p.w / 2, by = p.y + p.h;
  ctx.save();
  // тень
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  const shadowR = p.onGround ? 16 : 9;
  ctx.beginPath(); ctx.ellipse(cx, by, shadowR, 4, 0, 0, TAU); ctx.fill();

  ctx.translate(cx, by);
  ctx.scale(p.facing, 1);
  // squash/stretch
  let sxc = 1, syc = 1;
  if (p.squash > 0) { syc = 1 + p.squash * 0.18; sxc = 1 - p.squash * 0.12; }
  if (p.anim === 'fall') { syc = 1.06; sxc = 0.96; }
  ctx.scale(sxc, syc);

  if (p.shield > 0) {
    ctx.strokeStyle = 'rgba(123,174,58,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, -24, 28, 0, TAU); ctx.stroke();
  }

  drawKhrushchev(p);
  ctx.restore();
}

function drawKhrushchev(p) {
  // координаты: ноги в (0,0), вверх отрицательно
  const run = p.anim === 'run';
  const jump = p.anim === 'jump' || p.anim === 'fall';
  const ph = run ? Math.sin(p.runPhase) : 0;
  const bob = (p.anim === 'idle') ? Math.sin(G.t * 0.08) * 1.2 : 0;
  ctx.save();
  ctx.translate(0, bob);

  // === НОГИ ===
  const legSwing = run ? ph * 9 : 0;
  // дальняя нога
  drawLeg(-3, jump ? -6 : legSwing, PAL.suitSh);
  // ближняя нога
  drawLeg(3, jump ? 4 : -legSwing, PAL.suitMid);

  // === ТОРС ===
  ctx.fillStyle = PAL.suit;
  roundRectPath(-13, -44, 26, 30, 6); ctx.fill();
  // рубашка-треугольник
  ctx.fillStyle = PAL.shirt;
  ctx.beginPath(); ctx.moveTo(-4, -44); ctx.lineTo(0, -16); ctx.lineTo(4, -44); ctx.closePath(); ctx.fill();
  // галстук
  ctx.fillStyle = PAL.tie; ctx.fillRect(-2, -42, 4, 20);
  ctx.beginPath(); ctx.moveTo(-3, -22); ctx.lineTo(3, -22); ctx.lineTo(0, -16); ctx.closePath(); ctx.fill();

  // === ЗАДНЯЯ РУКА ===
  const armSwing = run ? ph * 12 : 0;
  drawArm(-8, -42, jump ? -34 : armSwing, PAL.sleeve, false);

  // === ГОЛОВА (лысина!) ===
  const hy = -56;
  ctx.fillStyle = PAL.skin;
  ctx.beginPath(); ctx.arc(0, hy, 13, 0, TAU); ctx.fill();
  // блик лысины
  ctx.fillStyle = PAL.skinHi;
  ctx.beginPath(); ctx.arc(0, hy - 1, 13, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
  ctx.beginPath(); ctx.ellipse(-4, hy - 7, 4, 2.5, -0.4, 0, TAU); ctx.fill();
  // щёки-валики (узкий подбородок -> читаемая лысая голова)
  ctx.fillStyle = PAL.cheek;
  ctx.beginPath(); ctx.arc(-8, hy + 5, 3, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(8, hy + 5, 3, 0, TAU); ctx.fill();
  // седые остатки над ушами
  ctx.strokeStyle = '#C8C8C8'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(-12, hy - 1); ctx.lineTo(-13, hy + 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(12, hy - 1); ctx.lineTo(13, hy + 2); ctx.stroke();
  // нос
  ctx.fillStyle = PAL.skinSh; ctx.beginPath(); ctx.ellipse(4, hy + 2, 4, 3, 0, 0, TAU); ctx.fill();
  // глаза
  const blink = p.blink > 0;
  ctx.fillStyle = PAL.white;
  if (!blink) {
    ctx.beginPath(); ctx.arc(-3, hy - 1, 3, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(6, hy - 1, 3, 0, TAU); ctx.fill();
    ctx.fillStyle = PAL.ink;
    ctx.beginPath(); ctx.arc(-2, hy - 1, 1.4, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(7, hy - 1, 1.4, 0, TAU); ctx.fill();
  } else {
    ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-6, hy - 1); ctx.lineTo(0, hy - 1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(3, hy - 1); ctx.lineTo(9, hy - 1); ctx.stroke();
  }
  // брови
  ctx.strokeStyle = '#6B4A2A'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-6, hy - 5); ctx.lineTo(-1, hy - 6); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(3, hy - 6); ctx.lineTo(9, hy - 5); ctx.stroke();
  // рот
  ctx.strokeStyle = PAL.tie; ctx.lineWidth = 2;
  ctx.beginPath();
  if (jump) ctx.arc(2, hy + 7, 2.5, 0, Math.PI);
  else { ctx.moveTo(-2, hy + 7); ctx.quadraticCurveTo(3, hy + 10, 8, hy + 6); }
  ctx.stroke();

  // === ПЕРЕДНЯЯ РУКА + КУКУРУЗО-СТВОЛ ===
  drawArmWithGun(p);

  ctx.restore();
}
function drawLeg(x, swing, color) {
  ctx.save(); ctx.translate(x, -22);
  ctx.rotate(swing * Math.PI / 180 * 1.2);
  ctx.fillStyle = color;
  roundRectPath(-4, 0, 8, 22, 2); ctx.fill();
  ctx.fillStyle = PAL.shoes; roundRectPath(-4, 18, 11, 6, 2); ctx.fill();
  ctx.restore();
}
function drawArm(x, y, swing, color, front) {
  ctx.save(); ctx.translate(x, y);
  ctx.rotate(swing * Math.PI / 180);
  ctx.fillStyle = color;
  roundRectPath(-4, 0, 8, 28, 4); ctx.fill();
  ctx.fillStyle = PAL.skin; ctx.beginPath(); ctx.arc(0, 28, 4, 0, TAU); ctx.fill();
  ctx.restore();
}
function drawArmWithGun(p) {
  const w = WEAPONS[p.weapon];
  ctx.save();
  ctx.translate(8, -38);
  const aim = held.up ? -45 : 0;
  ctx.rotate(aim * Math.PI / 180);
  // рука вперёд
  ctx.fillStyle = PAL.sleeve;
  roundRectPath(0, -4, 18, 9, 4); ctx.fill();
  ctx.fillStyle = PAL.skin; ctx.beginPath(); ctx.arc(18, 0, 4, 0, TAU); ctx.fill();
  // ствол-кукуруза по типу
  ctx.translate(20, 0);
  if (w.behavior === 'spray') {
    // силосомёт-бочонок
    ctx.fillStyle = PAL.cob; roundRectPath(0, -7, 16, 14, 4); ctx.fill();
    ctx.fillStyle = PAL.husk; ctx.beginPath(); ctx.moveTo(16, -8); ctx.lineTo(24, -4); ctx.lineTo(24, 4); ctx.lineTo(16, 8); ctx.closePath(); ctx.fill();
  } else {
    // початомёт
    drawCob(10, 0, 24, 'straight');
    ctx.fillStyle = PAL.husk; ctx.beginPath(); ctx.moveTo(22, -5); ctx.lineTo(30, -8); ctx.lineTo(28, 0); ctx.lineTo(30, 8); ctx.lineTo(22, 5); ctx.closePath(); ctx.fill();
  }
  // дульная вспышка
  if (G.flash > 0) { ctx.fillStyle = PAL.gold; star(26, 0, 8, 8, PAL.cornHi); }
  ctx.restore();
}

// ---------- Частицы ----------
function drawParticles() {
  for (const pt of particles) {
    const a = pt.shrink ? clamp(pt.life / pt.maxLife, 0, 1) : 1;
    ctx.globalAlpha = a;
    if (pt.ring) {
      ctx.strokeStyle = pt.color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r || 4, 0, TAU); ctx.stroke();
    } else if (pt.flashStar) {
      star(pt.x, pt.y, pt.size * (pt.life / pt.maxLife), 8, pt.color);
    } else if (pt.puff) {
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, TAU);
      ctx.arc(pt.x + 2, pt.y - 1, pt.size * 0.7, 0, TAU);
      ctx.arc(pt.x - 2, pt.y + 1, pt.size * 0.7, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = pt.color;
      const s = pt.shrink ? pt.size * a : pt.size;
      ctx.fillRect(pt.x - s / 2, pt.y - s / 2, s, s);
    }
  }
  ctx.globalAlpha = 1;
}
function drawFloats() {
  ctx.textAlign = 'center';
  for (const f of floats) {
    const a = clamp(f.life / 44, 0, 1);
    ctx.globalAlpha = a;
    ctx.font = 'bold 13px Menlo, monospace';
    ctx.fillStyle = PAL.ink; ctx.fillText(f.text, f.x + 1, f.y + 1);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
}

// ---------- Звезда (хелпер) ----------
function star(cx, cy, r, points, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rr = i % 2 ? r * 0.45 : r;
    const a = (i / (points * 2)) * TAU - Math.PI / 2;
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath(); ctx.fill();
}

// ============================================================================
// HUD
// ============================================================================
function panel(x, y, w, h) {
  ctx.fillStyle = PAL.cream; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = PAL.redDark; ctx.lineWidth = 3; ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
  ctx.strokeStyle = PAL.gold; ctx.lineWidth = 1; ctx.strokeRect(x + 4, y + 4, w - 8, h - 8);
}
function capText(text, x, y, size, color, align) {
  ctx.font = `bold ${size}px Menlo, monospace`;
  ctx.textAlign = align || 'left';
  ctx.fillStyle = PAL.white; ctx.fillText(text, x + 1, y + 1);
  ctx.fillStyle = color || PAL.redDark; ctx.fillText(text, x, y);
}

function drawHUD() {
  // здоровье — початки-сердечки
  panel(10, 10, 16 + G.maxHearts * 26, 36);
  capText('ЗДОРОВЬЕ', 18, 24, 9, PAL.redDark);
  for (let i = 0; i < G.maxHearts; i++) {
    const x = 22 + i * 26, y = 30;
    if (i < G.hearts) drawCornIcon(x, y + 4, 0.85);
    else { ctx.globalAlpha = 0.3; drawCornIcon(x, y + 4, 0.85); ctx.globalAlpha = 1; }
  }

  // счёт
  panel(W / 2 - 90, 10, 180, 40);
  capText('СЧЁТ: ' + String(G.score).padStart(6, '0'), W / 2, 30, 13, PAL.redDark, 'center');
  capText('РЕКОРД ' + String(G.best).padStart(6, '0'), W / 2, 44, 8, PAL.redDark, 'center');

  // урожай
  panel(W - 150, 10, 140, 30);
  capText('УРОЖАЙ: ' + G.harvest, W - 140, 30, 11, PAL.redDark);

  // активные баффы
  let bx = W - 150, by = 48;
  if (player) {
    if (player.rapid > 0) { capText('⚡СКОРОСТРЕЛ ' + Math.ceil(player.rapid / 60), bx, by, 9, PAL.red); by += 14; }
    if (player.triple > 0) { capText('☰ТРОЙНОЙ ' + Math.ceil(player.triple / 60), bx, by, 9, PAL.red); by += 14; }
    if (player.shield > 0) { capText('◯ЩИТ', bx, by, 9, PAL.hpGreen); by += 14; }
  }

  // выбор оружия (низ по центру)
  const cellW = 44, total = WEAPONS.length * cellW;
  const startX = W / 2 - total / 2;
  for (let i = 0; i < WEAPONS.length; i++) {
    const x = startX + i * cellW, y = H - 50;
    const active = player && player.weapon === i;
    ctx.fillStyle = active ? '#fff7e0' : 'rgba(20,16,12,0.55)';
    ctx.fillRect(x + 2, y - (active ? 4 : 0), cellW - 4, 40);
    ctx.strokeStyle = active ? PAL.gold : PAL.ink; ctx.lineWidth = active ? 3 : 1.5;
    ctx.strokeRect(x + 2, y - (active ? 4 : 0), cellW - 4, 40);
    // мини-иконка
    ctx.save(); ctx.translate(x + cellW / 2, y + 18 - (active ? 4 : 0));
    drawCornIcon(0, 0, 0.7);
    ctx.restore();
    capText(String(i + 1), x + 6, y + 12 - (active ? 4 : 0), 9, active ? PAL.redDark : PAL.cream);
  }
  if (player) {
    const w = WEAPONS[player.weapon];
    capText(w.name, W / 2, H - 56, 11, PAL.gold, 'center');
  }

  // HP босса
  if (boss) {
    const bw = 360, bx2 = W / 2 - bw / 2, by2 = H - 86;
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(bx2 - 2, by2 - 2, bw + 4, 16);
    ctx.fillStyle = '#8FD3FF'; ctx.fillRect(bx2, by2, bw * clamp(boss.hp / boss.maxhp, 0, 1), 12);
    ctx.strokeStyle = PAL.white; ctx.lineWidth = 1; ctx.strokeRect(bx2, by2, bw, 12);
    capText('МОРОЗ-ВОЕВОДА БЮРОКРАТЫЧ', W / 2, by2 - 6, 9, PAL.white, 'center');
  }
}

// ============================================================================
// ЭКРАНЫ
// ============================================================================
function drawBanner() {
  const a = bannerTimer > 120 ? (150 - bannerTimer) / 30 : Math.min(1, bannerTimer / 40);
  ctx.globalAlpha = clamp(a, 0, 1);
  panel(W / 2 - 240, H / 2 - 50, 480, 80);
  capText(level.name, W / 2, H / 2 - 14, 18, PAL.redDark, 'center');
  capText(level.intro, W / 2, H / 2 + 14, 11, PAL.red, 'center');
  ctx.globalAlpha = 1;
}
function dim(a) { ctx.fillStyle = `rgba(0,0,0,${a})`; ctx.fillRect(0, 0, W, H); }

function drawPause() {
  dim(0.5);
  panel(W / 2 - 120, H / 2 - 50, 240, 100);
  capText('ПАУЗА', W / 2, H / 2 - 6, 26, PAL.redDark, 'center');
  capText('P — продолжить', W / 2, H / 2 + 24, 11, PAL.red, 'center');
}
function drawLevelClear() {
  dim(0.55);
  panel(W / 2 - 240, H / 2 - 80, 480, 160);
  capText('УРОВЕНЬ ПРОЙДЕН!', W / 2, H / 2 - 36, 22, PAL.redDark, 'center');
  capText('Урожай собран. Счёт: ' + G.score, W / 2, H / 2 - 4, 13, PAL.red, 'center');
  capText('Догнать и перегнать Америку!', W / 2, H / 2 + 24, 11, PAL.red, 'center');
  capText('ENTER — дальше', W / 2, H / 2 + 56, 12, PAL.gold, 'center');
}
function drawGameOver() {
  dim(0.65);
  panel(W / 2 - 240, H / 2 - 90, 480, 180);
  capText('УРОЖАЙ ПОГИБ...', W / 2, H / 2 - 44, 24, PAL.red, 'center');
  capText('Но партия верит в кукурузу!', W / 2, H / 2 - 12, 12, PAL.redDark, 'center');
  capText('Счёт: ' + G.score + '   Рекорд: ' + G.best, W / 2, H / 2 + 18, 12, PAL.redDark, 'center');
  capText('ENTER / R — заново', W / 2, H / 2 + 54, 13, PAL.gold, 'center');
}
function drawWin() {
  dim(0.4);
  // салют рисуют частицы; плашка
  panel(W / 2 - 260, H / 2 - 100, 520, 200);
  capText('ПОБЕДА!', W / 2, H / 2 - 54, 30, PAL.red, 'center');
  capText('«Мир, дружба, кукуруза!»', W / 2, H / 2 - 18, 14, PAL.redDark, 'center');
  capText('Кузькина мать побеждена кукурузой.', W / 2, H / 2 + 10, 11, PAL.redDark, 'center');
  capText('Итоговый счёт: ' + G.score, W / 2, H / 2 + 38, 13, PAL.gold, 'center');
  capText('ENTER — на заставку', W / 2, H / 2 + 70, 12, PAL.gold, 'center');
}

// ---------- Заставка ----------
let titlePlayer = { x: 0, y: 0, w: 30, h: 46, facing: 1, anim: 'idle', weapon: 0, runPhase: 0, blink: 0, squash: 0, shield: 0, iframes: 0, rapid: 0, triple: 0 };
function drawTitle() {
  // фон
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#F2E4C2'); g.addColorStop(1, '#F4D98A');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sunburst
  ctx.save(); ctx.translate(W / 2, H * 0.42); ctx.rotate(G.t * 0.002);
  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = i % 2 ? '#E2392E' : '#C0312A';
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.arc(0, 0, 900, (i / 24) * TAU, ((i + 1) / 24) * TAU);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // кукурузное поле снизу
  const off = (G.t * 0.4) % 40;
  for (let i = -1; i < W / 30 + 2; i++) {
    const x = i * 36 - off;
    ctx.fillStyle = '#5E8A2E'; ctx.fillRect(x, H - 70, 5, 70);
    ctx.fillStyle = PAL.corn; ctx.fillRect(x - 2, H - 62, 9, 14);
  }
  // рамка
  ctx.strokeStyle = PAL.redDark; ctx.lineWidth = 6; ctx.strokeRect(8, 8, W - 16, H - 16);
  ctx.strokeStyle = PAL.gold; ctx.lineWidth = 2; ctx.strokeRect(16, 16, W - 32, H - 32);
  // звёзды по углам
  star(40, 40, 14, 5, PAL.gold); star(W - 40, 40, 14, 5, PAL.gold);
  star(40, H - 40, 14, 5, PAL.gold); star(W - 40, H - 40, 14, 5, PAL.gold);

  // название
  ctx.textAlign = 'center';
  ctx.font = '900 34px Menlo, monospace';
  ctx.fillStyle = PAL.ink; ctx.fillText('ТОВАРИЩ', W / 2 + 3, H * 0.26 + 3);
  ctx.fillStyle = PAL.redDark; ctx.fillText('ТОВАРИЩ', W / 2, H * 0.26);
  ctx.font = '900 76px Menlo, monospace';
  ctx.lineWidth = 4; ctx.strokeStyle = PAL.redDark;
  ctx.fillStyle = PAL.ink; ctx.fillText('КУКУРУЗА', W / 2 + 4, H * 0.42 + 4);
  ctx.fillStyle = PAL.gold; ctx.fillText('КУКУРУЗА', W / 2, H * 0.42);
  ctx.strokeText('КУКУРУЗА', W / 2, H * 0.42);
  ctx.font = 'bold 14px Menlo, monospace';
  ctx.fillStyle = PAL.cream;
  ctx.fillText('платформер про Никиту Сергеевича, что стреляет кукурузой', W / 2, H * 0.50);

  // персонаж справа (чтобы не перекрывал меню)
  ctx.save();
  ctx.translate(W * 0.78, H * 0.86);
  ctx.scale(1.9, 1.9);
  titlePlayer.runPhase = 0; titlePlayer.anim = 'idle';
  titlePlayer.blink = (G.t % 180 < 6) ? 6 : 0;
  if (G.t % 70 < 4) G.flash = 2;
  ctx.translate(0, 0);
  drawKhrushchevTitle();
  ctx.restore();

  // меню
  const items = ['ИГРАТЬ', 'ОБ ИГРЕ', 'РЕКОРД: ' + G.best];
  for (let i = 0; i < items.length; i++) {
    const y = H * 0.60 + i * 30;
    const sel = G.titleSel === i;
    ctx.font = `bold ${sel ? 18 : 15}px Menlo, monospace`;
    ctx.fillStyle = PAL.ink; ctx.fillText(items[i], W / 2 + 2, y + 2);
    ctx.fillStyle = sel ? PAL.gold : PAL.redDark; ctx.fillText(items[i], W / 2, y);
    if (sel) drawCornIcon(W / 2 - ctx.measureText(items[i]).width / 2 - 18, y - 5, 0.7);
  }
  // мигающая подсказка
  ctx.globalAlpha = 0.5 + Math.sin(G.t * 0.12) * 0.5;
  ctx.font = 'bold 13px Menlo, monospace'; ctx.fillStyle = PAL.redDark;
  ctx.fillText('НАЖМИ ENTER / ПРОБЕЛ', W / 2, H * 0.92);
  ctx.globalAlpha = 1;
  ctx.font = '10px Menlo, monospace'; ctx.fillStyle = PAL.ink;
  ctx.fillText('© НАРКОМ-ГЕЙМ 196X · ВСЕ ПОЛЯ ЗАСЕЯНЫ', W / 2, H - 22);
}
function drawKhrushchevTitle() {
  // тень
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath(); ctx.ellipse(0, 0, 16, 4, 0, 0, TAU); ctx.fill();
  const saved = player; player = titlePlayer;
  drawKhrushchev(titlePlayer);
  player = saved;
}

// ============================================================================
// ГЛАВНЫЙ ЦИКЛ (фиксированный шаг 60 Гц)
// ============================================================================
let last = 0, acc = 0;
function frame(t) {
  if (!last) last = t;
  let dt = t - last; last = t;
  if (dt > 250) dt = STEP_MS;      // защита от больших скачков (вкладка ушла в фон)
  acc += dt;
  let steps = 0;
  while (acc >= STEP_MS && steps < 5) { update(); acc -= STEP_MS; steps++; }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

})();
