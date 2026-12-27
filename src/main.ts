// 大塚おつかいラン — a small TypeScript canvas runner.
// Sprites and BGM are embedded by build.py into a single HTML file.

declare global {
  interface Window {
    __SPRITES__: { cat: string; owl: string; tanuki: string };
  }
}

const W = 960;
const H = 540;
const GROUND = 462;

const canvas = document.getElementById("game") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const scoreEl = document.getElementById("score")!;
const booksEl = document.getElementById("books")!;
const heartsEl = document.getElementById("hearts")!;
const overlay = document.getElementById("overlay")!;
const overlayTitle = document.getElementById("overlayTitle")!;
const overlayText = document.getElementById("overlayText")!;
const startButton = document.getElementById("startButton") as HTMLButtonElement;
const pauseButton = document.getElementById("pauseButton") as HTMLButtonElement;
const muteButton = document.getElementById("muteButton") as HTMLButtonElement;
const bgm = document.getElementById("bgm") as HTMLAudioElement;
bgm.volume = 0.5;

function loadImage(src: string): HTMLImageElement {
  const img = new Image();
  img.src = src;
  return img;
}
const sprites = {
  cat: loadImage(window.__SPRITES__.cat),
  owl: loadImage(window.__SPRITES__.owl),
  tanuki: loadImage(window.__SPRITES__.tanuki),
};

// ---------- sound effects (WebAudio synth, same recipe as the demo pack) ----------
let audioCtx: AudioContext | null = null;
let muted = false;

function ensureAudio(): AudioContext {
  if (!audioCtx) audioCtx = new AudioContext();
  if (audioCtx.state === "suspended") void audioCtx.resume();
  return audioCtx;
}

function blip(from: number, to: number, dur: number, type: OscillatorType, vol = 0.16): void {
  if (muted) return;
  const ac = ensureAudio();
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  const t = ac.currentTime;
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(to, 1), t + dur);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

const se = {
  jump: () => blip(280, 980, 0.28, "square", 0.1),
  doubleJump: () => blip(520, 1320, 0.24, "square", 0.1),
  coin: () => {
    blip(988, 988, 0.08, "square", 0.1);
    setTimeout(() => blip(1319, 1319, 0.26, "square", 0.1), 80);
  },
  damage: () => blip(420, 90, 0.32, "sine", 0.22),
  success: () => {
    [523, 659, 784, 1047].forEach((f, i) =>
      setTimeout(() => blip(f, f, 0.32, "square", 0.1), i * 110),
    );
  },
};

// ---------- game state ----------
type Obstacle = { x: number; w: number; h: number; kind: "crate" | "puddle" | "stack" };
type Book = { x: number; y: number; taken: boolean; hue: number };
type Particle = { x: number; y: number; vx: number; vy: number; life: number; color: string };
type Npc = { x: number; kind: "owl" | "tanuki"; line: string };

let state: "title" | "playing" | "paused" | "over" = "title";
let playerY = GROUND;
let vy = 0;
let jumps = 0;
let speed = 330;
let score = 0;
let books = 0;
let hearts = 3;
let invincible = 0;
let shake = 0;
let elapsed = 0;
let spawnTimer = 1.2;
let bookTimer = 0.8;
let npcTimer = 6;
let npcFlip = false;
let obstacles: Obstacle[] = [];
let bookItems: Book[] = [];
let particles: Particle[] = [];
let npcs: Npc[] = [];
let best = 0;
try {
  best = Number(localStorage.getItem("otsuka-run-best") ?? 0) || 0;
} catch {
  best = 0;
}

const PLAYER_X = 150;
const PLAYER_W = 92;
const PLAYER_H = 137;

function reset(): void {
  playerY = GROUND;
  vy = 0;
  jumps = 0;
  speed = 330;
  score = 0;
  books = 0;
  hearts = 3;
  invincible = 0;
  shake = 0;
  elapsed = 0;
  spawnTimer = 1.2;
  bookTimer = 0.8;
  npcTimer = 6;
  obstacles = [];
  bookItems = [];
  particles = [];
  npcs = [];
  updateHud();
}

function updateHud(): void {
  scoreEl.textContent = `スコア ${Math.floor(score)}`;
  booksEl.textContent = `本 ${books} 冊`;
  heartsEl.textContent = "♥".repeat(hearts) + "♡".repeat(3 - hearts);
}

function start(): void {
  reset();
  state = "playing";
  overlay.hidden = true;
  ensureAudio();
  if (!muted) void bgm.play().catch(() => undefined);
}

function gameOver(): void {
  state = "over";
  bgm.pause();
  se.success();
  const finalScore = Math.floor(score);
  if (finalScore > best) {
    best = finalScore;
    try {
      localStorage.setItem("otsuka-run-best", String(best));
    } catch {
      // storage may be unavailable for local files; ignore
    }
  }
  overlayTitle.textContent = "おつかい完了！";
  overlayText.textContent = `スコア ${finalScore}、集めた本 ${books} 冊、ベスト ${best}。もう一度走りますか？`;
  startButton.textContent = "もう一度";
  overlay.hidden = false;
}

function jump(): void {
  if (state === "title" || state === "over") return;
  if (state === "paused") {
    togglePause();
    return;
  }
  if (jumps === 0) {
    vy = -880;
    jumps = 1;
    se.jump();
  } else if (jumps === 1) {
    vy = -760;
    jumps = 2;
    se.doubleJump();
    burst(PLAYER_X + PLAYER_W / 2, playerY - 6, "#7ac74f", 10);
  }
}

function burst(x: number, y: number, color: string, count: number): void {
  for (let i = 0; i < count; i++) {
    particles.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 260,
      vy: -Math.random() * 220 - 40,
      life: 0.55 + Math.random() * 0.3,
      color,
    });
  }
}

function togglePause(): void {
  if (state === "playing") {
    state = "paused";
    bgm.pause();
    pauseButton.textContent = "再開";
  } else if (state === "paused") {
    state = "playing";
    if (!muted) void bgm.play().catch(() => undefined);
    pauseButton.textContent = "一時停止";
  }
}

// ---------- scenery ----------
const buildingColors = ["#f6d8a8", "#f2b8a0", "#cfe3c0", "#bcd6e8", "#f4e3b2", "#e8c8d8"];
const awningColors = ["#e4572e", "#2a9d8f", "#e9c46a", "#457b9d", "#c75146"];

function drawScenery(offset: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#a8dcf0");
  sky.addColorStop(0.65, "#fdf0d5");
  sky.addColorStop(1, "#fbe3bb");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // sun and clouds
  ctx.fillStyle = "#ffd66e";
  ctx.beginPath();
  ctx.arc(852, 74, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.9)";
  for (let i = 0; i < 5; i++) {
    const cx = ((i * 263 - offset * 0.12) % (W + 220) + W + 220) % (W + 220) - 110;
    const cy = 52 + (i % 3) * 34;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 52, 17, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 34, cy + 5, 38, 13, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // shopping street buildings (parallax)
  const bw = 168;
  const start = -((offset * 0.45) % bw);
  for (let x = start - bw, i = Math.floor((offset * 0.45) / bw) - 1; x < W + bw; x += bw, i++) {
    const idx = ((i % buildingColors.length) + buildingColors.length) % buildingColors.length;
    const bh = 190 + ((idx * 47) % 90);
    ctx.fillStyle = buildingColors[idx];
    ctx.fillRect(x + 4, GROUND - bh, bw - 8, bh);
    ctx.fillStyle = "rgba(255,255,255,.55)";
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        ctx.fillRect(x + 22 + c * 48, GROUND - bh + 22 + r * 46, 30, 32);
      }
    }
    // awning
    ctx.fillStyle = awningColors[idx % awningColors.length];
    ctx.beginPath();
    ctx.moveTo(x + 8, GROUND - 64);
    ctx.lineTo(x + bw - 8, GROUND - 64);
    ctx.lineTo(x + bw - 22, GROUND - 38);
    ctx.lineTo(x + 22, GROUND - 38);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(90,55,35,.85)";
    ctx.fillRect(x + 30, GROUND - 38, bw - 60, 38);
  }

  // tram wires and poles
  ctx.strokeStyle = "rgba(70,70,80,.55)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 118);
  ctx.lineTo(W, 104);
  ctx.moveTo(0, 140);
  ctx.lineTo(W, 126);
  ctx.stroke();
  const poleGap = 320;
  const poleStart = -((offset * 0.8) % poleGap);
  ctx.fillStyle = "#6b5a4e";
  for (let x = poleStart; x < W + poleGap; x += poleGap) {
    ctx.fillRect(x, 108, 7, GROUND - 108);
    ctx.fillRect(x - 26, 108, 60, 6);
  }

  // ground and tram track
  ctx.fillStyle = "#d9b98c";
  ctx.fillRect(0, GROUND, W, H - GROUND);
  ctx.fillStyle = "#c8a878";
  ctx.fillRect(0, GROUND, W, 8);
  ctx.fillStyle = "#8a8f98";
  ctx.fillRect(0, GROUND + 34, W, 5);
  ctx.fillRect(0, GROUND + 58, W, 5);
  ctx.fillStyle = "#a9805a";
  const tieGap = 56;
  const tieStart = -(offset % tieGap);
  for (let x = tieStart; x < W + tieGap; x += tieGap) {
    ctx.fillRect(x, GROUND + 30, 26, 38);
  }
}

function drawBook(book: Book, t: number): void {
  const bob = Math.sin(t * 4 + book.x * 0.05) * 5;
  ctx.save();
  ctx.translate(book.x, book.y + bob);
  ctx.rotate(Math.sin(t * 3 + book.x) * 0.12);
  ctx.fillStyle = `hsl(${book.hue} 65% 48%)`;
  ctx.fillRect(-13, -17, 26, 34);
  ctx.fillStyle = "#fff8ea";
  ctx.fillRect(-9, -13, 18, 26);
  ctx.fillStyle = `hsl(${book.hue} 65% 40%)`;
  ctx.fillRect(-13, -17, 5, 34);
  ctx.restore();
}

function drawObstacle(ob: Obstacle): void {
  if (ob.kind === "puddle") {
    ctx.fillStyle = "#7fc4e8";
    ctx.beginPath();
    ctx.ellipse(ob.x + ob.w / 2, GROUND + 6, ob.w / 2, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.65)";
    ctx.beginPath();
    ctx.ellipse(ob.x + ob.w / 2 - 14, GROUND + 3, 16, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const rows = ob.kind === "stack" ? 2 : 1;
  for (let r = 0; r < rows; r++) {
    const y = GROUND - 44 * (r + 1);
    ctx.fillStyle = "#b98046";
    ctx.fillRect(ob.x, y, 44, 44);
    ctx.strokeStyle = "#8a5a2b";
    ctx.lineWidth = 3;
    ctx.strokeRect(ob.x + 2, y + 2, 40, 40);
    ctx.beginPath();
    ctx.moveTo(ob.x + 2, y + 2);
    ctx.lineTo(ob.x + 42, y + 42);
    ctx.moveTo(ob.x + 42, y + 2);
    ctx.lineTo(ob.x + 2, y + 42);
    ctx.stroke();
  }
}

function drawNpc(npc: Npc): void {
  const img = sprites[npc.kind];
  const h = 118;
  const w = (img.naturalWidth / Math.max(img.naturalHeight, 1)) * h || 80;
  ctx.drawImage(img, npc.x, GROUND - h, w, h);
  // speech bubble
  ctx.font = "700 15px sans-serif";
  const tw = ctx.measureText(npc.line).width + 22;
  const bx = npc.x + w / 2 - tw / 2;
  const by = GROUND - h - 46;
  ctx.fillStyle = "rgba(255,255,255,.94)";
  ctx.beginPath();
  ctx.roundRect(bx, by, tw, 32, 14);
  ctx.fill();
  ctx.fillStyle = "#43302a";
  ctx.textAlign = "center";
  ctx.fillText(npc.line, npc.x + w / 2, by + 21);
  ctx.textAlign = "left";
}

// ---------- main loop ----------
let last = performance.now();
let worldOffset = 0;

function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  if (state === "playing") {
    elapsed += dt;
    speed = Math.min(330 + elapsed * 7, 640);
    score += dt * speed * 0.06;
    worldOffset += speed * dt;

    vy += 2200 * dt;
    playerY += vy * dt;
    if (playerY >= GROUND) {
      playerY = GROUND;
      vy = 0;
      jumps = 0;
    }
    invincible = Math.max(0, invincible - dt);
    shake = Math.max(0, shake - dt * 26);

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      const kinds: Obstacle["kind"][] = ["crate", "puddle", "crate", "stack"];
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      obstacles.push({
        x: W + 40,
        w: kind === "puddle" ? 92 : 44,
        h: kind === "puddle" ? 16 : kind === "stack" ? 88 : 44,
        kind,
      });
      spawnTimer = (1.05 + Math.random() * 0.75) * (380 / speed);
    }

    bookTimer -= dt;
    if (bookTimer <= 0) {
      const baseY = GROUND - 120 - Math.random() * 130;
      const count = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count; i++) {
        bookItems.push({
          x: W + 60 + i * 52,
          y: baseY - Math.sin((i / Math.max(count - 1, 1)) * Math.PI) * 46,
          taken: false,
          hue: Math.floor(Math.random() * 360),
        });
      }
      bookTimer = 2 + Math.random() * 1.6;
    }

    npcTimer -= dt;
    if (npcTimer <= 0) {
      npcFlip = !npcFlip;
      npcs.push({
        x: W + 80,
        kind: npcFlip ? "owl" : "tanuki",
        line: npcFlip ? "本、大事にね！" : "切符を拝見！",
      });
      npcTimer = 11 + Math.random() * 6;
    }

    for (const ob of obstacles) ob.x -= speed * dt;
    for (const book of bookItems) book.x -= speed * dt;
    for (const npc of npcs) npc.x -= speed * 0.82 * dt;
    obstacles = obstacles.filter((ob) => ob.x > -140);
    bookItems = bookItems.filter((book) => book.x > -60 && !book.taken);
    npcs = npcs.filter((npc) => npc.x > -220);

    // collisions (shrunk boxes, forgiving)
    const px0 = PLAYER_X + 24;
    const px1 = PLAYER_X + PLAYER_W - 24;
    const py0 = playerY - PLAYER_H + 26;
    const py1 = playerY - 8;
    for (const book of bookItems) {
      if (book.x > px0 - 16 && book.x < px1 + 16 && book.y > py0 - 16 && book.y < py1 + 16) {
        book.taken = true;
        books += 1;
        score += 100;
        se.coin();
        burst(book.x, book.y, "#ffd66e", 12);
      }
    }
    if (invincible <= 0) {
      for (const ob of obstacles) {
        const oy0 = GROUND - ob.h;
        if (px1 > ob.x + 6 && px0 < ob.x + ob.w - 6 && py1 > oy0 + 8) {
          hearts -= 1;
          invincible = 1.3;
          shake = 9;
          se.damage();
          burst(PLAYER_X + PLAYER_W / 2, playerY - 60, "#e4572e", 14);
          if (hearts <= 0) gameOver();
          break;
        }
      }
    }

    for (const p of particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 620 * dt;
      p.life -= dt;
    }
    particles = particles.filter((p) => p.life > 0);
    updateHud();
  } else if (state === "title") {
    worldOffset += 40 * dt;
  }

  // draw
  ctx.save();
  if (shake > 0) {
    ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  }
  drawScenery(worldOffset);
  for (const npc of npcs) drawNpc(npc);
  for (const book of bookItems) drawBook(book, now / 1000);
  for (const ob of obstacles) drawObstacle(ob);

  const bob = state === "playing" && playerY >= GROUND ? Math.abs(Math.sin(now / 90)) * 7 : 0;
  const blink = invincible > 0 && Math.floor(now / 90) % 2 === 0;
  if (!blink) {
    ctx.drawImage(sprites.cat, PLAYER_X, playerY - PLAYER_H - bob, PLAYER_W, PLAYER_H);
  }
  for (const p of particles) {
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  if (state === "paused") {
    ctx.fillStyle = "rgba(67,48,42,.45)";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#fff8ea";
    ctx.font = "700 36px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("一時停止中", W / 2, H / 2);
    ctx.textAlign = "left";
  }

  requestAnimationFrame(frame);
}

// ---------- input ----------
startButton.addEventListener("click", start);
pauseButton.addEventListener("click", togglePause);
muteButton.addEventListener("click", () => {
  muted = !muted;
  muteButton.textContent = muted ? "音を出す" : "音を消す";
  if (muted) bgm.pause();
  else if (state === "playing") void bgm.play().catch(() => undefined);
});
canvas.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  jump();
});
window.addEventListener("keydown", (event) => {
  if (event.code === "Space" || event.code === "ArrowUp") {
    event.preventDefault();
    if (!event.repeat) jump();
  } else if (event.code === "KeyP") {
    togglePause();
  } else if (event.code === "Enter" && (state === "title" || state === "over")) {
    start();
  }
});

updateHud();
requestAnimationFrame(frame);
