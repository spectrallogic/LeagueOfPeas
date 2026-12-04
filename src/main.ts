import { BUILD } from './build';
import { drawText } from './font';
import { Game } from './game';
import { JOIN, VW, VH } from './layout';
import { preloadSheets, sheetProgress, sheetsReady } from './sheets';
import './style.css';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctxMaybe = canvas.getContext('2d', { alpha: false });
if (!ctxMaybe) throw new Error('Canvas unavailable');
const ctx = ctxMaybe;

const input = document.getElementById('code') as HTMLInputElement;
const game = new Game();

let lastW = 0;
let lastH = 0;
let lastShow = false;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const scale = Math.min(window.innerWidth / VW, window.innerHeight / VH);
  const cssW = Math.max(1, VW * scale);
  const cssH = Math.max(1, VH * scale);
  const bufW = Math.round(cssW * dpr);
  const bufH = Math.round(cssH * dpr);
  const show = game.screen === 'join' && !game.joinAuto;
  if (bufW !== lastW || bufH !== lastH) {
    lastW = bufW;
    lastH = bufH;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    canvas.width = bufW;
    canvas.height = bufH;
  }
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
  ctx.imageSmoothingEnabled = false;
  if (show !== lastShow || show) {
    lastShow = show;
    const rect = canvas.getBoundingClientRect();
    input.hidden = !show;
    if (show) {
      input.style.left = `${rect.left + JOIN.field.x * scale}px`;
      input.style.top = `${rect.top + JOIN.field.y * scale}px`;
      input.style.width = `${JOIN.field.w * scale}px`;
      input.style.height = `${JOIN.field.h * scale}px`;
      input.style.fontSize = `${Math.max(16, 18 * scale)}px`;
    }
  }
}

function virtual(e: PointerEvent) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / rect.width) * VW,
    y: ((e.clientY - rect.top) / rect.height) * VH,
  };
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  e.preventDefault();
  const p = virtual(e);
  game.pointerDown(p.x, p.y, e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (game['pointer'] !== e.pointerId && game['pointer'] !== -1) return;
  const p = virtual(e);
  game.pointerMove(p.x, p.y);
});
canvas.addEventListener('pointerup', (e) => {
  const p = virtual(e);
  game.pointerUp(p.x, p.y);
});
canvas.addEventListener('pointercancel', () => game.pointerUp(-1, -1));

input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    void game.join(input.value);
  }
});

canvas.addEventListener('pointerup', (e) => {
  const p = virtual(e);
  if (
    game.screen === 'join' &&
    !game.joinAuto &&
    p.x >= JOIN.go.x &&
    p.x < JOIN.go.x + JOIN.go.w &&
    p.y >= JOIN.go.y &&
    p.y < JOIN.go.y + JOIN.go.h
  ) {
    void game.join(input.value);
  }
});

document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.target === input) return;
    e.preventDefault();
  },
  { passive: false },
);

const params = new URLSearchParams(location.search);
const room = params.get('room');
if (room) game.openJoin(true, room);

window.addEventListener('resize', resize);
resize();

let started = false;
function paint() {
  resize();
  if (!sheetsReady()) {
    drawLoading(ctx);
    requestAnimationFrame(paint);
    return;
  }
  if (!started) {
    started = true;
    game.start();
  }
  game.draw(ctx);
  requestAnimationFrame(paint);
}
void preloadSheets();
void keepFresh();
requestAnimationFrame(paint);

async function keepFresh() {
  if (!import.meta.env.PROD) return;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
    if (res.ok) {
      const body = (await res.json()) as { build?: string };
      const key = `lop-bust-${body.build ?? ''}`;
      if (body.build && body.build !== BUILD && !sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        const url = new URL(location.href);
        url.searchParams.set('v', body.build);
        location.replace(url.toString());
        return;
      }
    }
  } catch {
    /* offline */
  }
  if (!('serviceWorker' in navigator)) return;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    if (sessionStorage.getItem('lop-sw') === BUILD) return;
    sessionStorage.setItem('lop-sw', BUILD);
    location.reload();
  });
  try {
    await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
  } catch {
    /* private mode */
  }
}

function drawLoading(ctx: CanvasRenderingContext2D) {
  const { done, total } = sheetProgress();
  const p = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0;
  ctx.fillStyle = '#102216';
  ctx.fillRect(0, 0, VW, VH);
  drawText(ctx, 'LEAGUE OF PEAS', VW / 2, 300, 3, '#ffc857', 'center');
  drawText(ctx, `BUILD ${BUILD}`, VW / 2, 470, 1, '#8fb89a', 'center');
  drawText(ctx, 'GROWING THE GARDEN', VW / 2, 360, 1, '#d8ffe6', 'center');
  ctx.fillStyle = '#1b4332';
  ctx.fillRect(48, 400, 294, 18);
  ctx.fillStyle = '#b6f04a';
  ctx.fillRect(50, 402, Math.round(290 * p), 14);
  drawText(ctx, `${Math.round(p * 100)}`, VW / 2, 440, 2, '#f4fff6', 'center');
}
