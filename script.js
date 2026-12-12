'use strict';

/* ===== الإعدادات ===== */
const PHRASES = ['لا تنسى صلاتك', 'صلي على النبي', 'أذكر ربك', 'سبح'];
const FRUITS = [['🍉', '#ff3d68'], ['🍎', '#ff4d4d'], ['🍊', '#ff9f1c'], ['🍓', '#ff3355'],
  ['🍍', '#ffd23f'], ['🥝', '#9bdc3f'], ['🍇', '#9b5de5'], ['🍋', '#ffe45e']];
const DURATION = 60;   // ثانية
const POINTS = 10;
const BEST_KEY = 'fruitTypingBest';

/* ===== العناصر والحالة ===== */
const $ = id => document.getElementById(id);
const app = $('app'), canvas = $('canvas'), ctx = canvas.getContext('2d');
const input = $('input'), panel = $('panel');

let W = 0, H = 0;
let playing = false, endAt = 0, nextSpawn = 0, ticker = 0;
let score = 0, count = 0, phrase = null, wasBad = false, needFocus = false, muted = false;
let fruits = [], halves = [], drops = [], texts = [], trail = [], pointer = null;

const rand = (a, b) => a + Math.random() * (b - a);
const pick = list => list[Math.floor(Math.random() * list.length)];

/* ===== أفضل نتيجة (LocalStorage) ===== */
function loadBest() {
  try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch { return 0; }
}
function saveBest(value) {
  try { localStorage.setItem(BEST_KEY, value); } catch { /* التخزين غير متاح */ }
}
let best = loadBest();
const showBest = () => document.querySelectorAll('.bestValue').forEach(el => el.textContent = best);

/* ===== الأصوات (Web Audio) ===== */
let audio = null;
function initAudio() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  audio = audio || new AudioCtx();
  if (audio.state === 'suspended') audio.resume();
}
function tone(from, to, duration, type = 'sine', delay = 0, volume = 0.18) {
  if (muted || !audio) return;
  const t = audio.currentTime + delay;
  const osc = audio.createOscillator(), gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + duration);
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + duration);
}
function swish() {
  if (muted || !audio) return;
  const buffer = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.18), audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
  source.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.value = 1800;
  gain.gain.value = 0.4;
  source.connect(filter).connect(gain).connect(audio.destination);
  source.start();
}
const sounds = {
  slice() { swish(); tone(600, 140, 0.15, 'triangle'); },
  good() { [660, 990, 1320].forEach((f, i) => tone(f, f, 0.2, 'sine', i * 0.09)); },
  wrong() { tone(180, 90, 0.25, 'sawtooth', 0, 0.12); },
  end() { [523, 392, 330, 262].forEach((f, i) => tone(f, f, 0.3, 'square', i * 0.18, 0.08)); }
};

/* ===== العبارات والكتابة ===== */
function showPhrase() {
  phrase = pick(PHRASES);
  wasBad = false;
  needFocus = true;
  $('phrase').textContent = phrase;
  input.value = '';
  input.classList.remove('bad');
  panel.classList.remove('hidden', 'wrong');
  input.focus({ preventScroll: true });
}
function hidePhrase() {
  phrase = null;
  needFocus = false;
  input.value = '';
  input.blur();
  panel.classList.add('hidden');
}
// نتجاهل التشكيل والتطويل والمسافات الزائدة فقط
const clean = text => text.normalize('NFC')
  .replace(/[\u064B-\u0652\u0640\u200E\u200F]/g, '')
  .replace(/\s+/g, ' ')
  .trimStart();

function checkAnswer(submitted) {
  if (!playing || !phrase) return;
  if (performance.now() >= endAt) return endGame();
  const typed = clean(input.value);
  const target = clean(phrase); // يسمح بإضافة التشكيل في PHRASES
  if (typed.trimEnd() === target) return success();
  const bad = !target.startsWith(typed);
  input.classList.toggle('bad', bad);
  if (submitted || (bad && !wasBad)) wrongAnswer();
  wasBad = bad;
}
function success() {
  hidePhrase(); // تصفير العبارة أولًا يمنع احتسابها مرتين
  score += POINTS;
  count++;
  $('score').textContent = score;
  const chip = $('score').parentElement;
  chip.classList.remove('pop');
  void chip.offsetWidth;
  chip.classList.add('pop');
  texts.push({ x: W / 2, y: H * 0.4, life: 1 });
  burst(W / 2, H * 0.4, '#2ec27e', 30);
  sounds.good();
}
function wrongAnswer() {
  sounds.wrong();
  panel.classList.remove('wrong');
  void panel.offsetWidth;
  panel.classList.add('wrong');
  setTimeout(() => panel.classList.remove('wrong'), 350);
}

/* ===== الفواكه والتقطيع ===== */
function spawn(progress) {
  const [emoji, color] = pick(FRUITS);
  const size = Math.max(56, Math.min(100, Math.min(W, H) * 0.18));
  const speed = 1 + progress * 0.6;
  const g = H * 0.6 * speed * speed;
  const x = rand(size, W - size);
  fruits.push({
    emoji, color, size, g, x, y: H + size / 2,
    vx: (W / 2 - x) * rand(0.1, 0.4) * speed,
    vy: -Math.sqrt(2 * g * H * rand(0.5, 0.75)),
    rot: 0, spin: rand(-3, 3)
  });
}
function burst(x, y, color, amount) {
  for (let i = 0; i < amount; i++) {
    drops.push({ x, y, color, vx: rand(-280, 280), vy: rand(-320, 160), r: rand(2, 7), life: rand(0.4, 1) });
  }
}
function slice(fruit, angle) {
  for (const side of [-1, 1]) {
    halves.push({
      ...fruit, side, angle, turn: 0, spin: side * 3,
      vx: fruit.vx - Math.sin(angle) * side * 130,
      vy: fruit.vy * 0.3 + Math.cos(angle) * side * 130
    });
  }
  burst(fruit.x, fruit.y, fruit.color, 20);
  sounds.slice();
  if (!phrase) showPhrase(); // عبارة واحدة في كل مرة
}
function distanceToSegment(x, y, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
}

/* ===== بداية اللعبة ونهايتها ===== */
function startGame() {
  initAudio();
  clearInterval(ticker);
  fruits = []; halves = []; drops = []; texts = []; trail = [];
  score = 0; count = 0; nextSpawn = 0; pointer = null;
  hidePhrase();
  $('score').textContent = 0;
  $('time').textContent = DURATION;
  $('start').classList.add('hidden');
  $('end').classList.add('hidden');
  playing = true;
  endAt = performance.now() + DURATION * 1000;
  ticker = setInterval(tick, 100);
}
function tick() {
  const left = endAt - performance.now();
  $('time').textContent = Math.max(0, Math.ceil(left / 1000));
  if (left <= 0) endGame();
}
function endGame() {
  if (!playing) return;
  playing = false;
  clearInterval(ticker);
  pointer = null;
  trail = [];
  hidePhrase();
  $('time').textContent = 0;
  const previous = best;
  if (score > best) { best = score; saveBest(best); }
  $('final').textContent = score;
  $('count').textContent = count;
  $('prev').textContent = previous;
  $('record').classList.toggle('hidden', score <= previous);
  showBest();
  $('end').classList.remove('hidden');
  FRUITS.forEach(([, color]) => burst(rand(0, W), rand(0, H / 2), color, 15));
  sounds.end();
}

/* ===== التحديث والرسم ===== */
function update(dt, now) {
  if (playing) {
    const progress = 1 - Math.max(0, endAt - now) / (DURATION * 1000);
    if (now >= nextSpawn) {
      spawn(progress);
      if (Math.random() < progress * 0.5) spawn(progress);
      nextSpawn = now + 1400 - progress * 800;
    }
    for (const f of [...fruits, ...halves]) {
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vy += f.g * dt;
      if (f.side) f.turn += f.spin * dt; else f.rot += f.spin * dt;
    }
    const alive = f => f.y < H + f.size || f.vy < 0;
    fruits = fruits.filter(alive);
    halves = halves.filter(alive);
  }
  for (const d of drops) { d.x += d.vx * dt; d.y += d.vy * dt; d.vy += 600 * dt; d.life -= dt; }
  for (const t of texts) { t.y -= 70 * dt; t.life -= dt; }
  drops = drops.filter(d => d.life > 0);
  texts = texts.filter(t => t.life > 0);
}
function drawFruit(f) {
  ctx.save();
  ctx.translate(f.x, f.y);
  if (f.side) { // نصف فاكهة: نقص الرسم على خط السكين
    ctx.rotate(f.turn + f.angle);
    ctx.beginPath();
    ctx.rect(-f.size, f.side < 0 ? -f.size : 0, f.size * 2, f.size);
    ctx.clip();
    ctx.rotate(f.rot - f.angle);
  } else {
    ctx.rotate(f.rot);
  }
  ctx.fillStyle = '#fff';
  ctx.font = `${f.size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  ctx.fillText(f.emoji, 0, 0);
  if (f.side) {
    ctx.rotate(f.angle - f.rot);
    ctx.fillStyle = f.color;
    ctx.fillRect(-f.size * 0.35, f.side < 0 ? -4 : 0, f.size * 0.7, 4);
  }
  ctx.restore();
}
function draw(now) {
  ctx.clearRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fruits.forEach(drawFruit);
  halves.forEach(drawFruit);
  for (const d of drops) {
    ctx.globalAlpha = Math.min(1, d.life * 2);
    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const t of texts) {
    ctx.globalAlpha = Math.min(1, t.life * 2);
    ctx.fillStyle = '#ffd23f';
    ctx.font = '56px Lalezar, Tahoma, sans-serif';
    ctx.direction = 'ltr';
    ctx.fillText('+' + POINTS, t.x, t.y);
  }
  ctx.globalAlpha = 1;
  // أثر السكين
  trail = trail.filter(p => now - p.t < 140);
  ctx.strokeStyle = '#fff';
  ctx.lineCap = 'round';
  for (let i = 1; i < trail.length; i++) {
    ctx.lineWidth = 1 + (i / trail.length) * 8;
    ctx.beginPath();
    ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
    ctx.lineTo(trail[i].x, trail[i].y);
    ctx.stroke();
  }
}
let last = performance.now();
function frame(now) {
  const dt = Math.max(0, Math.min(0.033, (now - last) / 1000));
  last = now;
  update(dt, now);
  draw(now);
  requestAnimationFrame(frame);
}

/* ===== الأحداث ===== */
function point(e) {
  const rect = canvas.getBoundingClientRect();
  return { id: e.pointerId, x: e.clientX - rect.left, y: e.clientY - rect.top, t: performance.now() };
}
canvas.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (!playing) return;
  canvas.setPointerCapture(e.pointerId);
  pointer = point(e);
  trail = [pointer];
});
canvas.addEventListener('pointermove', e => {
  if (!playing || !pointer || e.pointerId !== pointer.id) return;
  if (performance.now() >= endAt) return endGame();
  const next = point(e);
  const dx = next.x - pointer.x, dy = next.y - pointer.y;
  if (Math.hypot(dx, dy) < 3) return;
  for (let i = fruits.length - 1; i >= 0; i--) {
    const f = fruits[i];
    if (distanceToSegment(f.x, f.y, pointer, next) < f.size * 0.5) {
      fruits.splice(i, 1);
      slice(f, Math.atan2(dy, dx));
    }
  }
  pointer = next;
  trail.push(next);
});
canvas.addEventListener('pointerup', () => {
  pointer = null;
  if (needFocus && phrase) { // لوحة مفاتيح الهاتف تحتاج لمسة مباشرة كي تظهر
    needFocus = false;
    input.blur();
    input.focus({ preventScroll: true });
  }
});
canvas.addEventListener('pointercancel', () => { pointer = null; });

input.addEventListener('input', () => checkAnswer(false));
input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) checkAnswer(true); });
input.addEventListener('paste', e => e.preventDefault()); // منع الغش باللصق
input.addEventListener('drop', e => e.preventDefault());
document.addEventListener('keydown', () => {
  if (phrase && document.activeElement !== input) input.focus();
});

$('startBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', startGame);
$('mute').addEventListener('pointerdown', e => e.preventDefault()); // لا تغلق لوحة المفاتيح
$('mute').addEventListener('click', () => {
  muted = !muted;
  $('mute').textContent = muted ? '🔇' : '🔊';
});

function resize() {
  const view = window.visualViewport;
  app.style.height = (view ? view.height : window.innerHeight) + 'px';
  app.style.top = (view ? view.offsetTop : 0) + 'px';
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = canvas.clientWidth;
  H = canvas.clientHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', resize);
  window.visualViewport.addEventListener('scroll', resize);
}

resize();
showBest();
requestAnimationFrame(frame);
