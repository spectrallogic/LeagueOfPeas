import { Game } from './game';
import { JOIN, VW, VH } from './layout';
import { bootSheets } from './sheets';
import './style.css';

bootSheets();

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
game.start();

function paint() {
  resize();
  game.draw(ctx);
  requestAnimationFrame(paint);
}
requestAnimationFrame(paint);
