// render.js — 2D 小地图（主画面为 3D，见 scene3d.js）
import { TAU } from './util.js';

export function renderMinimap(mmcv, track, racers, playerRef) {
  const ctx = mmcv.getContext('2d');
  const W = mmcv.width, H = mmcv.height;
  ctx.clearRect(0, 0, W, H);

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of track.samples) {
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
  }
  const pad = 14;
  const sx = (W - pad * 2) / (maxX - minX);
  const sy = (H - pad * 2) / (maxY - minY);
  const sc = Math.min(sx, sy);
  const ox = pad + ((W - pad * 2) - (maxX - minX) * sc) / 2;
  const oy = pad + ((H - pad * 2) - (maxY - minY) * sc) / 2;
  const tx = x => (x - minX) * sc + ox;
  const ty = y => (y - minY) * sc + oy;

  ctx.beginPath();
  for (let i = 0; i < track.M; i += 4) {
    const s = track.samples[i];
    i === 0 ? ctx.moveTo(tx(s.x), ty(s.y)) : ctx.lineTo(tx(s.x), ty(s.y));
  }
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(120, 200, 240, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const g0 = track.gates[0];
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath();
  ctx.arc(tx(g0.x), ty(g0.y), 3.5, 0, TAU);
  ctx.fill();

  for (const r of racers) {
    const isP = r === playerRef;
    ctx.fillStyle = r.color;
    ctx.beginPath();
    ctx.arc(tx(r.car.x), ty(r.car.y), isP ? 4.5 : 3.2, 0, TAU);
    ctx.fill();
    if (isP) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
}
