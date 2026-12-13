// track.js — 原创赛道「鹈鹕环礁」：闭合样条、弧长重采样、检查点门、地形查询
// 纯逻辑，浏览器 / node 通用
import { catmullRom, clamp, lerp, TAU } from './util.js';

// 控制点：x, y, w=路面半宽, sand=沙滩缓冲区宽度
// 赛道主题：环礁上的沙洲堤道，内侧是泻湖，跑出沙滩就落水
export const CONTROL_POINTS = [
  // 起点/终点大直道（底部，行进方向 +x）
  { x: 620,  y: 2010, w: 88,  sand: 90 },
  { x: 1150, y: 2030, w: 88,  sand: 90 },
  { x: 1750, y: 2010, w: 88,  sand: 85 },
  { x: 2280, y: 1955, w: 85,  sand: 80 },
  // T1 右手弯，出弯上右侧堤道
  { x: 2750, y: 1780, w: 85,  sand: 70 },
  { x: 3040, y: 1480, w: 82,  sand: 60 },
  // 右侧高速段
  { x: 3150, y: 1100, w: 82,  sand: 55 },
  { x: 3080, y: 760,  w: 82,  sand: 60 },
  // 右上高速弯
  { x: 2780, y: 520,  w: 85,  sand: 75 },
  // S 弯连续段（窄一点，考验转向）
  { x: 2380, y: 560,  w: 75,  sand: 70 },
  { x: 2060, y: 830,  w: 75,  sand: 70 },
  { x: 1720, y: 650,  w: 75,  sand: 70 },
  // 顶部直道
  { x: 1380, y: 460,  w: 85,  sand: 80 },
  // 发卡弯（宽路面 + 大缓冲区，漂移秀场）
  { x: 980,  y: 480,  w: 95,  sand: 110 },
  { x: 620,  y: 700,  w: 100, sand: 120 },
  // 左侧下坡段
  { x: 560,  y: 1080, w: 85,  sand: 75 },
  { x: 610,  y: 1480, w: 85,  sand: 80 },
  // 终点前左弯回到大直道
  { x: 545,  y: 1770, w: 85,  sand: 85 },
];

const RESAMPLE_DS = 8;      // 弧长重采样间距（世界单位）
export const NUM_GATES = 10; // 检查点数量（含终点线门）

export function buildTrack(controlPoints = CONTROL_POINTS) {
  const cps = controlPoints;
  const n = cps.length;
  const SUB = 48; // 每个控制段细分

  // 1) 密集采样 Catmull-Rom（参数空间均匀）
  const dense = [];
  for (let i = 0; i < n; i++) {
    const p0 = cps[(i - 1 + n) % n], p1 = cps[i], p2 = cps[(i + 1) % n], p3 = cps[(i + 2) % n];
    for (let j = 0; j < SUB; j++) {
      const t = j / SUB;
      const pos = catmullRom(p0, p1, p2, p3, t);
      dense.push({
        x: pos.x, y: pos.y,
        w: lerp(p1.w, p2.w, t),
        sand: lerp(p1.sand, p2.sand, t),
      });
    }
  }

  // 2) 累计弧长
  const nd = dense.length;
  const cum = new Float64Array(nd + 1);
  for (let i = 0; i < nd; i++) {
    const a = dense[i], b = dense[(i + 1) % nd];
    cum[i + 1] = cum[i] + Math.hypot(b.x - a.x, b.y - a.y);
  }
  const L = cum[nd];

  // 3) 按弧长均匀重采样
  const M = Math.round(L / RESAMPLE_DS);
  const ds = L / M;
  const samples = [];
  let cursor = 0;
  for (let i = 0; i < M; i++) {
    const s = i * ds;
    while (cursor < nd - 1 && cum[cursor + 1] < s) cursor++;
    const segLen = cum[cursor + 1] - cum[cursor] || 1;
    const t = clamp((s - cum[cursor]) / segLen, 0, 1);
    const a = dense[cursor], b = dense[(cursor + 1) % nd];
    samples.push({
      x: lerp(a.x, b.x, t),
      y: lerp(a.y, b.y, t),
      w: lerp(a.w, b.w, t),
      sand: lerp(a.sand, b.sand, t),
      s,
    });
  }

  // 4) 切线 / 法线 / 曲率
  for (let i = 0; i < M; i++) {
    const prev = samples[(i - 1 + M) % M], next = samples[(i + 1) % M];
    let dx = next.x - prev.x, dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const smp = samples[i];
    smp.tx = dx; smp.ty = dy;
    smp.nx = -dy; smp.ny = dx; // 左侧法线
  }
  // 曲率：相邻切线角差 / ds，做一点平滑
  const rawKappa = new Float64Array(M);
  for (let i = 0; i < M; i++) {
    const prev = samples[(i - 1 + M) % M], next = samples[(i + 1) % M];
    const cross = prev.tx * next.ty - prev.ty * next.tx;
    const dot = prev.tx * next.tx + prev.ty * next.ty;
    rawKappa[i] = Math.atan2(cross, dot) / (2 * ds);
  }
  for (let i = 0; i < M; i++) {
    let k = 0;
    for (let o = -2; o <= 2; o++) k += rawKappa[(i + o + M) % M];
    samples[i].kappa = k / 5;
  }

  // 5) 检查点门：沿弧长均匀分布，gate[0] 为终点线
  const gates = [];
  for (let g = 0; g < NUM_GATES; g++) {
    const idx = Math.round((g * M) / NUM_GATES) % M;
    const smp = samples[idx];
    const hw = smp.w + 6; // 门半宽略大于路面
    gates.push({
      idx,
      seq: g,
      x: smp.x, y: smp.y,
      ax: smp.x - smp.nx * hw, ay: smp.y - smp.ny * hw,
      bx: smp.x + smp.nx * hw, by: smp.y + smp.ny * hw,
      hw,
    });
  }

  // 6) AI 目标速度曲线：转弯半径约束 v/omega <= r，再向后传播制动限制
  // 车辆满速转向角速度约 2.75 rad/s（见 car.js TURN_RATE），留安全余量
  const VMAX = 640, OMEGA = 2.75 * 0.88, BRAKE_DECEL = 520;
  const speedProfile = new Float64Array(M);
  for (let i = 0; i < M; i++) {
    const k = Math.abs(samples[i].kappa);
    speedProfile[i] = k < 1e-6 ? VMAX : Math.min(VMAX, OMEGA / k);
  }
  // 向后传播：提前减速入弯（环形多跑几趟确保收敛）
  for (let pass = 0; pass < 4; pass++) {
    for (let i = M - 1; i >= 0; i--) {
      const next = (i + 1) % M;
      const maxHere = Math.sqrt(speedProfile[next] * speedProfile[next] + 2 * BRAKE_DECEL * ds);
      if (speedProfile[i] > maxHere) speedProfile[i] = maxHere;
    }
  }

  // 7) 起跑网格：终点线后方，两列交错
  const grid = [];
  for (let i = 0; i < 8; i++) {
    const row = Math.floor(i / 2), col = i % 2;
    const sBehind = L - 40 - row * 55;
    const lat = (col === 0 ? -1 : 1) * 32;
    grid.push({ s: sBehind, lat });
  }

  const track = {
    samples, length: L, ds, M,
    gates, grid, speedProfile,
    controlPoints: cps,
  };

  return track;
}

// 包裹弧长到 [0, L)
export function wrapS(track, s) {
  const L = track.length;
  s %= L;
  if (s < 0) s += L;
  return s;
}

// 按弧长取插值点（O(1)，因为均匀采样）
export function pointAt(track, s) {
  s = wrapS(track, s);
  const fidx = s / track.ds;
  const i0 = Math.floor(fidx) % track.M;
  const i1 = (i0 + 1) % track.M;
  const t = fidx - Math.floor(fidx);
  const a = track.samples[i0], b = track.samples[i1];
  return {
    x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t),
    tx: lerp(a.tx, b.tx, t), ty: lerp(a.ty, b.ty, t),
    nx: lerp(a.nx, b.nx, t), ny: lerp(a.ny, b.ny, t),
    w: lerp(a.w, b.w, t), sand: lerp(a.sand, b.sand, t),
    kappa: lerp(a.kappa, b.kappa, t),
    idx: i0,
  };
}

// 最近点查询（暴力扫描，M~1000，成本可忽略）
export function queryTrack(track, x, y) {
  let best = -1, bestD2 = Infinity;
  const samples = track.samples;
  for (let i = 0; i < track.M; i++) {
    const dx = x - samples[i].x, dy = y - samples[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  }
  const smp = samples[best];
  const rx = x - smp.x, ry = y - smp.y;
  const lateral = rx * smp.nx + ry * smp.ny; // 左正右负
  const along = rx * smp.tx + ry * smp.ty;
  const s = wrapS(track, smp.s + along);
  const absLat = Math.abs(lateral);
  let type;
  if (absLat <= smp.w) type = 'road';
  else if (absLat <= smp.w + smp.sand) type = 'sand';
  else type = 'water';
  return {
    idx: best, lateral, along, s, type,
    tx: smp.tx, ty: smp.ty, nx: smp.nx, ny: smp.ny,
    w: smp.w, sand: smp.sand, kappa: smp.kappa,
    cx: smp.x, cy: smp.y,
  };
}

// 线段 p->q 是否穿过某道门（要求行进方向与赛道方向同向）
export function crossesGate(track, gate, px, py, qx, qy) {
  // 方向校验：移动方向必须与门的切向一致
  const smp = track.samples[gate.idx];
  const moveDot = (qx - px) * smp.tx + (qy - py) * smp.ty;
  if (moveDot <= 0) return false;
  // 线段相交测试
  const d1x = qx - px, d1y = qy - py;
  const d2x = gate.bx - gate.ax, d2y = gate.by - gate.ay;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-12) return false;
  const t = ((gate.ax - px) * d2y - (gate.ay - py) * d2x) / denom;
  const u = ((gate.ax - px) * d1y - (gate.ay - py) * d1x) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}
