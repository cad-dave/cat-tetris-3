(() => {
'use strict';

/* ---------- Settings you can tweak ---------- */
const CONFIG = {
  WIN_SCORE: 4500,
  POINTS: [0, 100, 200, 500, 1500],   // for 1, 2, 3 and 4 lines at once (same as version 2)
  LINES_PER_LEVEL: 8,
  LEVEL_BONUS: 0.3,                   // each level adds 30% to every clear
  START_SPEED: 1000,                  // ms per row at level 1, divided by the level
  FAST_DROP: 42,                      // ms per row while Down is held
  REPEAT_DELAY: 170, REPEAT_EVERY: 48,// holding left or right
  LOCK_DELAY: 420, LOCK_RESETS: 12,
  CLEAR_TIME: 200,
  PET_BONUS: 1,                       // extra long cats in every set of 7 when the start cat gets petted (0 turns it off)
};
// The shared record book (Firebase Firestore). This key only names the project and is meant to be
// public: the database's own rules decide what anyone can read or save.
const SHARED = { project: 'feb17tetris', key: 'AIzaSyDn65M2YeDjSw3sSRKQfCsTLwY_pjMUFLI', list: 'catTetris4500' };
const THEMES = [['peach', 'Peach blush'], ['sage', 'Sage garden'], ['lavender', 'Lavender dusk'], ['night', 'Cozy night']];
const COLS = 10, ROWS = 20, ART = 80;

/* ---------- Helpers ---------- */
const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('cat-tetris:' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('cat-tetris:' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
};
const clock = (ms) => { const t = Math.floor(ms / 100); return Math.floor(t / 600) + ':' + String(Math.floor(t / 10) % 60).padStart(2, '0') + '.' + t % 10; };

/* ---------- Record book: best time per person, shared by everyone, with a copy on this phone ---------- */
const records = {
  all: store.get('records4500', {}), waiting: store.get('waiting4500', {}), online: false, busy: null,
  key: (name) => name.trim().toLowerCase(),
  list() { return Object.values(this.all).sort((a, b) => a.time - b.time); },
  best() { return this.list()[0] || null; },
  of(name) { return this.all[this.key(name)] || null; },
  keep() { store.set('records4500', this.all); store.set('waiting4500', this.waiting); },
  put(name, rec) { const k = this.key(name); if (rec) this.all[k] = rec; else delete this.all[k]; this.keep(); },
  add(name, time) {
    const old = this.of(name), k = this.key(name); if (old && time >= old.time) return;
    this.waiting[k] = { name: name.trim(), time }; this.put(name, this.waiting[k]);
  },
  unqueue(name) { delete this.waiting[this.key(name)]; this.keep(); },
  url: (path) => 'https://firestore.googleapis.com/v1/projects/' + SHARED.project + '/databases/(default)/documents/' + SHARED.list + path + 'key=' + SHARED.key,
  async fetchAll() {
    const all = {}; let page = '';
    for (let i = 0; i < 10; i++) {
      const res = await fetch(this.url('?pageSize=300' + (page && '&pageToken=' + encodeURIComponent(page)) + '&')); if (!res.ok) throw new Error('read ' + res.status);
      const d = await res.json();
      for (const doc of d.documents || []) {
        const n = doc.fields?.name?.stringValue, t = Number(doc.fields?.time_ms?.integerValue);
        if (n && t > 0) { const k = this.key(n); if (!all[k] || t < all[k].time) all[k] = { name: n.slice(0, 20), time: t }; }
      }
      page = d.nextPageToken; if (!page) break;
    }
    return all;
  },
  // Sends any times still waiting, then loads everyone's. Offline, the times stay on this phone until next time.
  sync() { return this.busy ||= this.run().finally(() => { this.busy = null; }); },
  async run() {
    const before = JSON.stringify(this.list());
    try {
      const all = await this.fetchAll();
      for (const [k, rec] of Object.entries(this.waiting)) {
        if (all[k] && all[k].time <= rec.time) { delete this.waiting[k]; continue; }
        const res = await fetch(this.url('/' + encodeURIComponent('p_' + k.replace(/\//g, '_')) + '?'), { method: 'PATCH', keepalive: true, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: { name: { stringValue: rec.name }, time_ms: { integerValue: String(rec.time) } } }) });
        if (res.status === 403) continue; // someone set a better time under this name a moment ago: settled on the next sync
        if (!res.ok) throw new Error('save ' + res.status);
        all[k] = rec; if (this.waiting[k] === rec) delete this.waiting[k];
      }
      for (const [k, rec] of Object.entries(this.waiting)) if (!all[k] || rec.time < all[k].time) all[k] = rec;
      this.all = all; this.online = true; this.keep();
    } catch (e) { this.online = false; console.warn('Shared record book not reached:', e.message); }
    $('state').textContent = this.online ? '' : 'Can\'t reach the shared book. Showing times from this phone only.';
    if (JSON.stringify(this.list()) === before) return;
    if (!$('finish').hidden) showFinishBook();
    if (!$('home').hidden) showRecords($('homeRecords'), name);
    if (!$('pet').hidden && !rub) showBeat();
  },
};
const longer = (el, n) => el.classList.toggle('long', n.length > 10); // smaller letters for long names
function showRecords(el, me) {
  const rows = records.list();
  el.replaceChildren(...(rows.length ? rows.map((r, i) => {
    const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('span'), c = document.createElement('b');
    a.textContent = i + 1; b.textContent = r.name; longer(b, r.name); c.textContent = clock(r.time); li.append(a, b, c);
    if (me && records.key(me) === records.key(r.name)) li.className = 'me';
    return li;
  }) : [Object.assign(document.createElement('li'), { className: 'none', textContent: 'No times yet. Finish a race to be first!' })]));
  const mine = el.querySelector('.me'); if (mine) el.scrollTop = mine.offsetTop - el.offsetTop - 60;
}

/* ---------- Sound ---------- */
const sound = {
  ctx: null, buf: {}, music: null, musicGain: null, fx: null, wantMusic: false,
  files: { music: 0.5, clear: 0.8, roar: 1, levelclear: 1, gameover: 0.6, cheer1: 1.3, purr: 1 },
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      this.ctx = new AC();
      this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = this.files.music; this.musicGain.connect(this.ctx.destination);
      for (const f of Object.keys(this.files)) {
        fetch('snd/' + f + '.mp3').then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
          .then((a) => new Promise((ok, no) => this.ctx.decodeAudioData(a, ok, no)))
          .then((b) => { this.buf[f] = b; if (f === 'music' && this.wantMusic) this.startMusic(); })
          .catch((e) => console.warn('Sound not loaded:', f, e));
      }
    }
    if (this.ctx.state !== 'running' && !(run && run.paused)) this.ctx.resume().catch(() => {});
  },
  startMusic() {
    this.wantMusic = true; if (!this.ctx || !this.buf.music || this.music) return;
    this.music = this.ctx.createBufferSource(); this.music.buffer = this.buf.music; this.music.loop = true;
    this.music.connect(this.musicGain); this.music.start();
  },
  stopMusic() { this.wantMusic = false; if (this.music) { try { this.music.stop(); } catch (e) { /* ended */ } this.music = null; } },
  play(f, after = 0) {
    if (!this.ctx || !this.buf[f]) return 0;
    const n = this.ctx.createBufferSource(), g = this.ctx.createGain(), t = this.ctx.currentTime + after, d = this.buf[f].duration, m = this.musicGain.gain;
    n.buffer = this.buf[f]; g.gain.value = this.files[f]; n.connect(g); g.connect(this.ctx.destination); n.start(t);
    this.fx = { n, g };
    m.cancelScheduledValues(t); m.setTargetAtTime(this.files.music * 0.3, t, 0.04); m.setTargetAtTime(this.files.music, t + d * 0.85, 0.15);
    return after + d;
  },
  hushFx() { if (this.fx && this.ctx) { const t = this.ctx.currentTime; this.fx.g.gain.setTargetAtTime(0, t, 0.12); try { this.fx.n.stop(t + 0.7); } catch (e) { /* ended */ } this.fx = null; } },
  hold() { if (this.ctx) this.ctx.suspend().catch(() => {}); },
  release() { if (this.ctx) this.ctx.resume().catch(() => {}); },
};
for (const ev of ['click', 'touchend', 'keydown']) document.addEventListener(ev, () => sound.unlock(), { capture: true, passive: true });

/* ---------- Cats ---------- */
const BOX = { I: 4, O: 2, T: 3, S: 3, Z: 3, J: 3, L: 3 };
const SHAPES = { // head, body, body, tail
  I: [[0, 1], [1, 1], [2, 1], [3, 1]], O: [[0, 0], [0, 1], [1, 1], [1, 0]], T: [[1, 0], [1, 1], [0, 1], [2, 1]],
  S: [[2, 0], [1, 0], [1, 1], [0, 1]], Z: [[0, 0], [1, 0], [1, 1], [2, 1]], J: [[0, 0], [0, 1], [1, 1], [2, 1]], L: [[2, 0], [2, 1], [1, 1], [0, 1]],
};
const KINDS = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
const EDGE = { I: '#42464f', O: '#7e4316', T: '#61513f', S: '#342618', Z: '#161416', J: '#5c6064', L: '#8d6d45' };
const TURNS = {};
for (const k of KINDS) {
  let c = SHAPES[k]; TURNS[k] = [];
  for (let r = 0; r < 4; r++) { TURNS[k].push(c); if (k !== 'O') c = c.map(([x, y]) => [BOX[k] - 1 - y, x]); }
}
// Small nudges tried when a turn doesn't fit (the standard set, x right and y up)
const KICK = {
  '01': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]], 10: [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  12: [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]], 21: [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  23: [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]], 32: [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  30: [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]], '03': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
};
const KICK_I = {
  '01': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]], 10: [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  12: [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]], 21: [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  23: [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]], 32: [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  30: [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]], '03': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
};
const art = new Image(); art.src = 'img/cats.webp';
art.onload = () => { drawThemes(); if (run) draw(); };

/* ---------- Game state ---------- */
let run = null, cell = 24, frameId = 0, petted = false; // petted: hearts showed, so this race gets extra long cats
const board = $('board'), bctx = board.getContext('2d'), nextC = $('next'), nctx = nextC.getContext('2d');

function newRun() {
  run = { grid: Array.from({ length: ROWS }, () => Array(COLS).fill(null)), bag: [], piece: null, next: null, uid: 1,
    score: 0, lines: 0, level: 1, ms: 0, fall: 0, lock: 0, resets: 0, clearing: null, down: false, paused: false, over: false, last: performance.now() };
  run.next = draw7(); spawn();
}
function draw7() {
  if (!run.bag.length) { run.bag = KINDS.slice(); if (petted) for (let i = 0; i < CONFIG.PET_BONUS; i++) run.bag.push('I'); for (let i = run.bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [run.bag[i], run.bag[j]] = [run.bag[j], run.bag[i]]; } }
  return run.bag.pop();
}
function spawn() {
  const k = run.next; run.next = draw7();
  run.piece = { k, r: 0, x: k === 'O' ? 4 : 3, y: k === 'I' ? -1 : 0, id: run.uid++ };
  run.fall = 0; run.lock = 0; run.resets = 0; drawNext();
  if (hits(run.piece)) { lose(); }
}
const cells = (p) => TURNS[p.k][p.r].map(([x, y]) => [x + p.x, y + p.y]);
const hits = (p) => cells(p).some(([x, y]) => x < 0 || x >= COLS || y >= ROWS || (y >= 0 && run.grid[y][x]));
const live = () => run && !run.paused && !run.over && !run.clearing && run.piece;

function tryPlace(p) {
  if (hits(p)) return false;
  run.piece = p;
  if (run.lock > 0 && run.resets < CONFIG.LOCK_RESETS) { run.lock = 0; run.resets++; }
  return true;
}
function move(dx) { return live() && tryPlace({ ...run.piece, x: run.piece.x + dx }); }
function turn(dir) {
  if (!live()) return false;
  const p = run.piece; if (p.k === 'O') return false;
  const r = (p.r + dir + 4) % 4;
  for (const [dx, dy] of (p.k === 'I' ? KICK_I : KICK)['' + p.r + r]) if (tryPlace({ ...p, r, x: p.x + dx, y: p.y - dy })) return true;
  return false;
}
function settle() {
  const p = run.piece, own = cells(p), has = (x, y) => own.some(([a, b]) => a === x && b === y);
  let above = false;
  own.forEach(([x, y], i) => {
    if (y < 0) { above = true; return; }
    const [sx, sy] = TURNS[p.k][p.r][i];
    run.grid[y][x] = { k: p.k, id: p.id, sx: (p.r * 4 + sx) * ART, sy: (KINDS.indexOf(p.k) * 4 + sy) * ART,
      n: has(x, y - 1), s: has(x, y + 1), w: has(x - 1, y), e: has(x + 1, y) };
  });
  run.piece = null;
  if (above) { lose(); return; }
  const full = []; run.grid.forEach((row, y) => { if (row.every(Boolean)) full.push(y); });
  if (full.length) { run.clearing = { rows: full, t: 0 }; scoreLines(full.length); } else spawn();
}
function scoreLines(n) {
  run.score += Math.round(CONFIG.POINTS[n] * (1 + (run.level - 1) * CONFIG.LEVEL_BONUS));
  run.lines += n;
  const was = run.level; run.level = Math.floor(run.lines / CONFIG.LINES_PER_LEVEL) + 1;
  showStats();
  if (run.score >= CONFIG.WIN_SCORE) { win(); return; }
  const len = sound.play(n === 4 ? 'roar' : 'clear');
  if (run.level > was) sound.play('levelclear', len * 0.8);
  if (n === 4) shout('Purrfect!'); else if (run.level > was) shout('Level ' + run.level);
}
function dropRows() {
  for (const y of run.clearing.rows) { run.grid.splice(y, 1); run.grid.unshift(Array(COLS).fill(null)); }
  run.clearing = null; spawn();
}
function shout(t) { const s = $('shout'); s.textContent = t; s.classList.remove('on'); void s.offsetWidth; s.classList.add('on'); }

function step(dt) {
  run.ms += dt;
  if (run.clearing) { run.clearing.t += dt; if (run.clearing.t >= CONFIG.CLEAR_TIME) dropRows(); return; }
  repeat(dt);
  if (!run.piece || run.over) return;
  const grounded = () => hits({ ...run.piece, y: run.piece.y + 1 });
  if (grounded()) {
    run.fall = 0; run.lock += run.down ? dt * 3 : dt;
    if (run.lock >= CONFIG.LOCK_DELAY) settle();
    return;
  }
  const gap = Math.max(45, CONFIG.START_SPEED / run.level); run.fall += dt;
  const every = run.down ? Math.min(CONFIG.FAST_DROP, gap) : gap;
  while (run.fall >= every && !grounded()) { run.fall -= every; run.piece.y++; run.lock = 0; }
}
function loop(now) {
  frameId = 0; if (!run || run.over || run.paused) return;
  let dt = Math.min(1000, now - run.last); run.last = now;
  while (dt > 0 && run && !run.over) { const d = Math.min(16, dt); step(d); dt -= d; }
  if (run.over) return;
  $('time').textContent = clock(run.ms); draw(); frameId = requestAnimationFrame(loop);
}
function go() { cancelAnimationFrame(frameId); run.last = performance.now(); frameId = requestAnimationFrame(loop); }

/* ---------- Drawing ---------- */
function drawCell(ctx, c, px, py, s) {
  ctx.drawImage(art, c.sx, c.sy, ART, ART, px, py, s, s);
}
function draw() {
  if (!run) return;
  const s = cell, css = getComputedStyle(document.body);
  bctx.fillStyle = css.getPropertyValue('--board'); bctx.fillRect(0, 0, COLS * s, ROWS * s);
  bctx.fillStyle = css.getPropertyValue('--grid');
  for (let x = 1; x < COLS; x++) bctx.fillRect(x * s, 0, 1, ROWS * s);
  for (let y = 1; y < ROWS; y++) bctx.fillRect(0, y * s, COLS * s, 1);
  if (!art.complete) return;
  const same = (c, x, y) => y >= 0 && y < ROWS && x >= 0 && x < COLS && run.grid[y][x] && run.grid[y][x].id === c.id;
  run.grid.forEach((row, y) => row.forEach((c, x) => {
    if (!c) return;
    drawCell(bctx, c, x * s, y * s, s);
    // a cat cut by a cleared line gets a clean edge where it was cut
    const w = Math.max(1.5, s * 0.06); bctx.fillStyle = EDGE[c.k];
    if (c.n && !same(c, x, y - 1)) bctx.fillRect(x * s, y * s, s, w);
    if (c.s && !same(c, x, y + 1)) bctx.fillRect(x * s, (y + 1) * s - w, s, w);
    if (c.w && !same(c, x - 1, y)) bctx.fillRect(x * s, y * s, w, s);
    if (c.e && !same(c, x + 1, y)) bctx.fillRect((x + 1) * s - w, y * s, w, s);
  }));
  if (run.piece) {
    const p = run.piece, ky = KINDS.indexOf(p.k);
    TURNS[p.k][p.r].forEach(([sx, sy]) => drawCell(bctx, { sx: (p.r * 4 + sx) * ART, sy: (ky * 4 + sy) * ART }, (p.x + sx) * s, (p.y + sy) * s, s));
  }
  if (run.clearing) {
    bctx.globalAlpha = Math.min(1, run.clearing.t / CONFIG.CLEAR_TIME + 0.25); bctx.fillStyle = '#fff';
    for (const y of run.clearing.rows) bctx.fillRect(0, y * s, COLS * s, s);
    bctx.globalAlpha = 1;
  }
}
function drawCat(ctx, k, x, y, s) {
  const c = SHAPES[k], ky = KINDS.indexOf(k), mx = Math.min(...c.map((a) => a[0])), my = Math.min(...c.map((a) => a[1]));
  for (const [cx, cy] of c) ctx.drawImage(art, cx * ART, (ky * 4 + cy) * ART, ART, ART, x + (cx - mx) * s, y + (cy - my) * s, s, s);
}
function drawNext() {
  const d = Math.min(3, window.devicePixelRatio || 1), W = 84, H = 38, s = 16;
  nextC.width = W * d; nextC.height = H * d; nctx.scale(d, d);
  const c = SHAPES[run.next], w = new Set(c.map((a) => a[0])).size, h = new Set(c.map((a) => a[1])).size;
  if (art.complete) drawCat(nctx, run.next, (W - w * s) / 2, (H - h * s) / 2, s);
}
function fit() {
  if ($('game').hidden) return;
  const w = $('well'), d = Math.min(3, window.devicePixelRatio || 1);
  const size = Math.max(10, Math.floor(Math.min((w.clientHeight - 10) / ROWS, (w.clientWidth - 12) / COLS) * d) / d); cell = size; // whole screen pixels, so the cats stay sharp
  board.width = Math.round(COLS * size * d); board.height = Math.round(ROWS * size * d); board.style.width = COLS * size + 'px'; board.style.height = ROWS * size + 'px';
  bctx.setTransform(d, 0, 0, d, 0, 0); draw();
}
const sizer = new ResizeObserver(fit); sizer.observe($('well'));

function showStats() {
  $('score').textContent = run.score.toLocaleString('en-CA'); $('level').textContent = run.level; $('lines').textContent = run.lines;
  $('bar').style.width = Math.min(100, run.score / CONFIG.WIN_SCORE * 100) + '%';
}

/* ---------- Controls ---------- */
const held = { dir: 0, t: 0, wait: 0 };
function repeat(dt) { if (!held.dir) return; held.t += dt; while (held.t >= held.wait) { held.t -= held.wait; held.wait = CONFIG.REPEAT_EVERY; if (!move(held.dir)) break; } }
function press(act) {
  if (act === 'left' || act === 'right') { held.dir = act === 'left' ? -1 : 1; held.t = 0; held.wait = CONFIG.REPEAT_DELAY; move(held.dir); }
  else if (act === 'cw') turn(1);
  else if (act === 'ccw') turn(-1);
  else if (act === 'down' && run) { if (live() && !run.down) run.fall = CONFIG.FAST_DROP; run.down = true; }
}
function letGo(act) {
  if ((act === 'left' && held.dir < 0) || (act === 'right' && held.dir > 0)) held.dir = 0;
  if (act === 'down' && run) run.down = false;
}
for (const b of document.querySelectorAll('[data-act]')) {
  const act = b.dataset.act;
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (err) { /* fine */ } b.classList.add('held'); press(act); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => { b.classList.remove('held'); letGo(act); });
  b.addEventListener('click', (e) => { if (e.detail === 0) { press(act); setTimeout(() => letGo(act), 60); } }); // keyboard and screen readers
}
const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'down', ArrowUp: 'cw', KeyW: 'cw', KeyX: 'cw', KeyQ: 'ccw', KeyZ: 'ccw' };
document.addEventListener('keydown', (e) => {
  if ($('game').hidden || !run || run.over) return;
  if (e.code === 'KeyP' || e.code === 'Escape' || (e.code === 'Space' && !run.paused)) { e.preventDefault(); if (!e.repeat) { if (run.paused) resume(); else pause(); } return; }
  if (KEYS[e.code] && !run.paused) { e.preventDefault(); if (!e.repeat) press(KEYS[e.code]); }
});
document.addEventListener('keyup', (e) => { if (KEYS[e.code]) letGo(KEYS[e.code]); });
document.addEventListener('contextmenu', (e) => { if (!e.target.closest('input')) e.preventDefault(); });

// iPhone Safari: stop edge swipes, double taps and pinches from moving or zooming the page during a race
$('game').addEventListener('touchstart', (e) => { if (e.cancelable && !e.target.closest('#pause, .cover')) e.preventDefault(); }, { passive: false });
for (const ev of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(ev, (e) => { if (!e.target.closest?.('input')) e.preventDefault(); }, { passive: false });
// ...and put the page back where it belongs after the keyboard closes
document.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement?.matches('input')) window.scrollTo(0, 0); }, 100));

/* ---------- Pause ---------- */
function pause() {
  if (!run || run.over || run.paused) return;
  run.paused = true; run.down = false; held.dir = 0; cancelAnimationFrame(frameId); sound.hold(); $('paused').hidden = false;
}
function resume() { if (!run || !run.paused) return; run.paused = false; $('paused').hidden = true; sound.release(); go(); }
$('pause').onclick = pause; $('resume').onclick = resume;
$('restart').onclick = () => { sound.stopMusic(); $('paused').hidden = true; start(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) { sendNow(); if (run && !run.over && !$('game').hidden) pause(); else sound.hold(); } else if (!(run && run.paused)) sound.release(); });

/* ---------- Screens ---------- */
let name = store.get('name', ''), theme = store.get('theme', 'peach'), saved = null;
if (!THEMES.some((t) => t[0] === theme)) theme = 'peach';
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  if (id !== 'game' && run) { cancelAnimationFrame(frameId); if (!run.over) { sound.stopMusic(); run = null; sound.release(); } $('paused').hidden = true; }
  if (id === 'home' || id === 'pet') { saved = null; records.sync(); }
  if (id === 'home') { showRecords($('homeRecords'), name); $('player').value = name; nudge(false); }
  if (id === 'pet') {
    const n = name.trim();
    $('ready').textContent = n ? 'Ready, ' + n + '?' : 'Ready to race?'; longer($('ready'), n);
    showBeat(); purr(0);
  }
}
// Finish screen: the time goes to the shared book by itself, unless the player is changing the name
let sendTimer = 0;
function showFinishBook() {
  const won = !$('savedAs').hidden, b = records.best();
  showRecords($('finishRecords'), won ? name : null);
  if (won && $('finishTitle').textContent === 'New record!' && b && records.key(b.name) !== records.key(name)) $('finishTitle').textContent = 'You did it!';
}
function sendNow() { clearTimeout(sendTimer); if ($('finish').hidden || !$('renameForm').hidden) return; $('change').hidden = true; records.sync(); }
function showBeat() {
  const b = records.best(), t = document.createElement('b');
  t.textContent = b ? clock(b.time) : 'Be the first!'; $('beat').replaceChildren(b ? 'Time to beat' : '', t, b ? 'by ' + b.name : '');
}
function setTheme(id) {
  theme = id; store.set('theme', id); document.body.dataset.cat = id;
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.body).getPropertyValue('--bg').trim();
  for (const i of document.querySelectorAll('#app>section .perch')) i.src = 'img/perch-' + id + '.webp';
}
for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => { sound.hushFx(); show(b.dataset.go); };

const nudge = (on) => { $('nameLabel').textContent = on ? 'Enter your name to play' : 'Your name'; $('nameLabel').classList.toggle('bad', on); $('player').classList.toggle('bad', on); };
$('player').oninput = () => { name = $('player').value.slice(0, 20); store.set('name', name.trim()); if (name.trim()) nudge(false); };
function play() { name = $('player').value.slice(0, 20); store.set('name', name.trim()); if (!name.trim()) { nudge(true); $('player').focus(); return; } name = name.trim(); $('player').blur(); show('themes'); drawThemes(); }
$('play').onclick = play;
// iPhone Safari can swallow the click after typing, so a finger lifting off the button counts too
$('play').addEventListener('touchend', (e) => {
  const t = e.changedTouches[0], b = $('play').getBoundingClientRect(); if (!e.cancelable) return;
  e.preventDefault(); if (t.clientX >= b.left && t.clientX <= b.right && t.clientY >= b.top && t.clientY <= b.bottom) play();
}, { passive: false });
// While typing on a phone, only the name box and Play show, so the keyboard never covers the button
let typingTimer = 0;
$('player').addEventListener('focus', () => { clearTimeout(typingTimer); if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('typing'); });
$('player').addEventListener('blur', () => { typingTimer = setTimeout(() => document.body.classList.remove('typing'), 300); });
$('player').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); play(); } };

$('themeGrid').innerHTML = THEMES.map(([id, label]) => `<button type="button" data-cat="${id}"><span class="mini"><img src="img/perch-${id}.webp" alt=""><div><canvas width="480" height="200"></canvas></div></span>${label}</button>`).join('');
for (const b of $('themeGrid').children) b.onclick = () => { setTheme(b.dataset.cat); show('pet'); };
function drawThemes() {
  if (!art.complete || !art.naturalWidth) return;
  for (const c of document.querySelectorAll('.mini canvas')) { const x = c.getContext('2d'); x.clearRect(0, 0, 480, 200); drawCat(x, 'O', 0, 14, 92); drawCat(x, 'T', 196, 14, 92); }
}

/* Pet to start: a tap or a rub both work */
const cat = $('petCat'); let rub = null, rubTimer = 0, startedAt = 0;
const SPOTS = [[72, 14], [14, 20], [45, 3], [80, 44], [6, 48]];
function purr(n) {
  $('petLabel').textContent = n ? 'Purrrr...' : 'or tap to start';
  const h = $('hearts'); while (h.children.length > n) h.lastChild.remove();
  while (h.children.length < n) { const [x, y] = SPOTS[h.children.length]; h.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 24 24" style="left:${x}%;top:${y}%"><path d="M12 21 C4 15 2 11 2 8 A5 5 0 0 1 12 6 A5 5 0 0 1 22 8 C22 11 20 15 12 21 Z"/></svg>`); }
}
function begin(byPet) { clearTimeout(rubTimer); rub = null; if ($('pet').hidden || Date.now() - startedAt < 400) return; startedAt = Date.now(); petted = byPet === true; start(); }
cat.addEventListener('pointerdown', (e) => { rub = { x: e.clientX, y: e.clientY, d: 0 }; clearTimeout(rubTimer); rubTimer = 0; try { cat.setPointerCapture(e.pointerId); } catch (err) { /* fine */ } });
cat.addEventListener('pointermove', (e) => {
  if (!rub) return;
  rub.d += Math.hypot(e.clientX - rub.x, e.clientY - rub.y); rub.x = e.clientX; rub.y = e.clientY;
  const n = Math.min(5, Math.floor(rub.d / 40)); if (n > $('hearts').children.length) {
    if (!$('hearts').children.length) { sound.play('purr'); sound.fx = null; } // keeps purring as the race starts
    purr(n);
  }
  if (n && !rubTimer) rubTimer = setTimeout(() => begin(true), 1200);
});
cat.addEventListener('pointerup', () => { const ok = rub && rub.d >= 40; clearTimeout(rubTimer); rub = null; if (ok) { sound.unlock(); begin(true); } });
cat.addEventListener('pointercancel', () => { clearTimeout(rubTimer); rub = null; purr(0); });
cat.addEventListener('click', () => begin(false));

function start() {
  sound.hushFx(); held.dir = 0; run = null; show('game');
  const b = records.best(); $('bestName').textContent = b ? 'Best: ' + b.name : 'Best'; $('best').textContent = b ? clock(b.time) : 'None yet';
  $('shout').classList.remove('on'); newRun(); showStats(); fit(); sound.release(); sound.stopMusic(); sound.startMusic(); go();
}

/* ---------- Endings ---------- */
function win() {
  run.over = true; cancelAnimationFrame(frameId); draw(); sound.stopMusic(); sound.play('cheer1');
  const time = Math.floor(run.ms / 100) * 100, top = records.best(), mine = records.of(name);
  saved = { time, name, before: mine }; records.add(name, time);
  finish(!top || time < top.time ? 'New record!' : !mine || time < mine.time ? 'Personal best!' : 'You did it!', clock(time),
    mine && mine.time <= time ? 'Your best is still ' + clock(mine.time) : 'Your time to 4,500 points', true);
}
function lose() {
  run.over = true; run.piece = null; cancelAnimationFrame(frameId); draw(); sound.stopMusic(); sound.play('gameover'); saved = null;
  finish('Cat pile-up!', run.score.toLocaleString('en-CA'), 'points before the cats reached the top', false);
}
function finish(title, big, sub, won) {
  const r = run;
  setTimeout(() => {
    if (run !== r || $('game').hidden) return;
    $('finishTitle').textContent = title; $('finishTime').textContent = big; $('finishSub').textContent = sub; $('savedAs').hidden = !won;
    $('savedName').textContent = name; longer($('savedName'), name); $('savedRow').hidden = false; $('change').hidden = false; $('renameForm').hidden = true; $('again').textContent = won ? 'Play again' : 'Try again';
    show('finish'); showFinishBook(); clearTimeout(sendTimer); sendTimer = setTimeout(sendNow, 3000);
  }, 900);
}
$('again').onclick = () => { sound.hushFx(); show('pet'); };
$('change').onclick = () => { clearTimeout(sendTimer); $('savedRow').hidden = true; $('renameForm').hidden = false; $('rename').value = name; $('rename').focus(); $('rename').select(); };
$('renameForm').onsubmit = (e) => {
  e.preventDefault(); const n = $('rename').value.trim().slice(0, 20); if (!n || !saved) return;
  if (records.key(n) !== records.key(saved.name)) { records.unqueue(saved.name); records.put(saved.name, saved.before); saved.before = records.of(n); saved.name = n; records.add(n, saved.time); }
  name = n; store.set('name', n); $('savedName').textContent = n; longer($('savedName'), n); $('renameForm').hidden = true; $('savedRow').hidden = false; showFinishBook(); sendNow();
};

// Keep the list fresh: when someone comes back to the game, and every 20 seconds while they wait on the home screen
const refresh = () => { if (!document.hidden && (!$('home').hidden || !$('pet').hidden || (!$('finish').hidden && ($('savedAs').hidden || $('change').hidden)))) records.sync(); };
document.addEventListener('visibilitychange', refresh); window.addEventListener('pageshow', refresh); window.addEventListener('focus', refresh); window.addEventListener('online', refresh);
setInterval(refresh, 20000);

setTheme(theme); show('home');
window.catReady = true;
})();
