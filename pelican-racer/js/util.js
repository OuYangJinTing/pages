// util.js — 纯数学工具，浏览器 / node 通用
export const TAU = Math.PI * 2;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function dist2(ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  return dx * dx + dy * dy;
}

// 把角度规范到 (-PI, PI]
export function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a <= -Math.PI) a += TAU;
  return a;
}

// Catmull-Rom 样条插值（闭合曲线）。points: [{x,y,...}], t in [0,1)
// 其余字段（宽度等）用同样的权重做线性插值由调用方处理。
export function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return {
    x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

// 线段 pq 是否与线段 ab 相交（不含端点接触的退化情况也算相交，宽松处理）
export function segmentsIntersect(px, py, qx, qy, ax, ay, bx, by) {
  const d1x = qx - px, d1y = qy - py;
  const d2x = bx - ax, d2y = by - ay;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-12) return false; // 平行
  const t = ((ax - px) * d2y - (ay - py) * d2x) / denom;
  const u = ((ax - px) * d1y - (ay - py) * d1x) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

// 确定性伪随机（用于装饰物摆放，每次加载一致）
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatTime(ms) {
  if (ms == null || !isFinite(ms)) return '--:--.---';
  const neg = ms < 0;
  if (neg) ms = -ms;
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const mm = Math.floor(ms % 1000);
  return `${neg ? '-' : ''}${m}:${String(s).padStart(2, '0')}.${String(mm).padStart(3, '0')}`;
}
