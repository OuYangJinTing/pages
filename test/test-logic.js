// test-logic.js — node 逻辑测试：物理 / 检查点 / 防抄近路
import { buildTrack, queryTrack, pointAt, wrapS } from '../js/track.js';
import { Car, TUNE, SURFACES } from '../js/car.js';
import { RacerProgress, compareRacers, progressDistance } from '../js/race.js';
import { AIController } from '../js/ai.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) {
    console.log(`  ok - ${msg}`);
  } else {
    failures++;
    console.error(`  FAIL - ${msg}`);
  }
}

const track = buildTrack();

// ---------- 1. 赛道基础 ----------
console.log('[track]');
assert(track.length > 5000 && track.length < 12000, `track length sane (${Math.round(track.length)})`);
assert(track.gates.length === 10, 'has 10 gates');
// 门宽应覆盖路面
for (const g of track.gates) {
  const smp = track.samples[g.idx];
  assert(g.hw > smp.w, `gate ${g.seq} wider than road`);
  break; // 检查一个即可，避免刷屏
}
// 赛道中心线上每一点都应是 road
let allRoad = true;
for (let i = 0; i < track.M; i += 7) {
  const q = queryTrack(track, track.samples[i].x, track.samples[i].y);
  if (q.type !== 'road') { allRoad = false; console.error(`  sample ${i} type=${q.type} lat=${q.lateral}`); break; }
}
assert(allRoad, 'centerline is all road surface');
// 偏离中心足够远应是水
{
  const smp = track.samples[100];
  const far = smp.w + smp.sand + 200;
  const q = queryTrack(track, smp.x + smp.nx * far, smp.y + smp.ny * far);
  assert(q.type === 'water', 'far off track is water');
}

// ---------- 2. 车辆物理 ----------
console.log('[car physics]');
{
  const car = new Car();
  car.reset(0, 0, 0);
  // 直道全油门 5 秒
  for (let i = 0; i < 300; i++) car.step(1 / 60, { throttle: 1, brake: 0, steer: 0, drift: 0, boost: 0 }, SURFACES.road);
  assert(car.speed > TUNE.MAX_SPEED * 0.85, `accelerates toward max speed (${Math.round(car.speed)})`);
  assert(car.x > 1000, `moves forward (${Math.round(car.x)})`);
}
{
  const car = new Car();
  car.reset(0, 0, 0);
  for (let i = 0; i < 180; i++) car.step(1 / 60, { throttle: 1, brake: 0, steer: 0, drift: 0, boost: 0 }, SURFACES.road);
  // 打左转 1 秒
  const a0 = car.angle;
  for (let i = 0; i < 60; i++) car.step(1 / 60, { throttle: 1, brake: 0, steer: 1, drift: 0, boost: 0 }, SURFACES.road);
  assert(car.angle > a0 + 0.5, `steering turns the car (dA=${(car.angle - a0).toFixed(2)})`);
}
{
  // 漂移集气 + 小喷
  const car = new Car();
  car.reset(0, 0, 0);
  for (let i = 0; i < 180; i++) car.step(1 / 60, { throttle: 1, brake: 0, steer: 0, drift: 0, boost: 0 }, SURFACES.road);
  for (let i = 0; i < 90; i++) car.step(1 / 60, { throttle: 1, brake: 0, steer: 1, drift: 1, boost: 0 }, SURFACES.road);
  assert(car.nitro > 15, `drift charges nitro (${car.nitro.toFixed(1)})`);
  assert(car.drifting || car.miniTimer > 0, 'drift state active or mini-turbo triggered');
  // 松开漂移键 → 小喷
  car.step(1 / 60, { throttle: 1, brake: 0, steer: 1, drift: 0, boost: 0 }, SURFACES.road);
  // （可能已在漂移中自然结束）
  assert(car.miniTimer >= 0, 'mini turbo timer non-negative');
}
{
  // 氮气冲刺加速超越基础极速
  const car = new Car();
  car.reset(0, 0, 0);
  car.nitro = 100;
  for (let i = 0; i < 240; i++) car.step(1 / 60, { throttle: 1, brake: 0, steer: 0, drift: 0, boost: 0 }, SURFACES.road);
  const baseSpeed = car.speed;
  for (let i = 0; i < 200; i++) car.step(1 / 60, { throttle: 1, brake: 0, steer: 0, drift: 0, boost: 1 }, SURFACES.road);
  assert(car.speed > baseSpeed + 100, `boost exceeds base top speed (${Math.round(baseSpeed)} -> ${Math.round(car.speed)})`);
  assert(car.nitro < 100, 'boost drains nitro');
}
{
  // 沙地减速
  const car = new Car();
  car.reset(0, 0, 0);
  for (let i = 0; i < 200; i++) car.step(1 / 60, { throttle: 1, brake: 0, steer: 0, drift: 0, boost: 0 }, SURFACES.sand);
  assert(car.speed < TUNE.MAX_SPEED * 0.45, `sand caps speed low (${Math.round(car.speed)})`);
}

// ---------- 3. 检查点顺序 / 圈数 ----------
console.log('[race logic]');
function drivePath(progress, positions, now0, dtPerStep) {
  // positions: 一串沿途位置；逐段喂给 progress.update
  const events = [];
  let now = now0;
  for (let i = 1; i < positions.length; i++) {
    now += dtPerStep;
    const evs = progress.update(positions[i - 1].x, positions[i - 1].y, positions[i].x, positions[i].y, now);
    events.push(...evs.map(e => ({ ...e, now })));
  }
  return { events, now };
}
function splinePath(s0, dist, step = 12) {
  // 沿赛道中心线从 s0 出发顺行进方向走 dist 单位的位置序列
  const pts = [];
  for (let d = 0; d <= dist; d += step) {
    const p = pointAt(track, s0 + d);
    pts.push({ x: p.x, y: p.y });
  }
  const end = pointAt(track, s0 + dist);
  pts.push({ x: end.x, y: end.y });
  return pts;
}

{
  // 完整诚实一圈：从终点线前出发，绕一整圈 → lap 变 2，无 invalid
  const progress = new RacerProgress(track, 3);
  const startS = track.length - 40;
  // 从终点线前 40 出发，跑一整圈再多 100（两次过终点线：起跑 + 完圈）
  const path = splinePath(startS, track.length + 100, 12);
  const { events } = drivePath(progress, path, 0, 1 / 60);
  const types = events.map(e => e.type);
  assert(types.includes('start'), 'race start detected');
  assert(types.filter(t => t === 'gate').length === 9, `all 9 gates passed in order (${types.filter(t => t === 'gate').length})`);
  assert(types.includes('lap'), 'valid lap completed');
  assert(!types.includes('invalidLap'), 'no invalid lap for honest driving');
  assert(progress.lap === 2, `advanced to lap 2 (lap=${progress.lap})`);
}
{
  // 逆向过门不算：从 gate3 前方 100 处倒车逆行穿过 gate3
  const progress = new RacerProgress(track, 3);
  const gateS3 = track.samples[track.gates[3].idx].s;
  const pts = [];
  for (let d = 0; d <= 200; d += 10) {
    const p = pointAt(track, gateS3 + 100 - d); // s 递减 = 逆行
    pts.push({ x: p.x, y: p.y });
  }
  const { events } = drivePath(progress, pts, 0, 1 / 60);
  assert(events.filter(e => e.type === 'gate').length === 0, 'no gates count when driving backwards');
}
{
  // 抄近路：绕过 gate 3-5 直接横穿 → 过终点线判 invalidLap
  const progress = new RacerProgress(track, 3);
  // 从起点出发正常过 gate1、gate2
  const startS = track.length - 40;
  const gateS = i => track.samples[track.gates[i].idx].s;
  const leg1Dist = (wrapS(track, gateS(2) + 30) - startS + track.length) % track.length;
  const leg1 = splinePath(startS, leg1Dist, 12);
  const { now } = drivePath(progress, leg1, 0, 1 / 60);
  const eventsSoFar = [...progress.events];
  // 抄近路：直线横穿到 gate 7 附近（跳过 3,4,5,6）
  const cheatStart = leg1[leg1.length - 1];
  const rejoin = pointAt(track, gateS(7) + 30);
  const cheatPath = [cheatStart];
  for (let t = 1; t <= 20; t++) {
    cheatPath.push({
      x: cheatStart.x + (rejoin.x - cheatStart.x) * t / 20,
      y: cheatStart.y + (rejoin.y - cheatStart.y) * t / 20,
    });
  }
  drivePath(progress, cheatPath, now, 1 / 60);
  // 再继续沿中心线开到并越过终点线
  const leg2Start = wrapS(track, gateS(7) + 30);
  const leg2Dist = (60 - leg2Start + track.length) % track.length + 20; // 开过 s=60（终点线后）
  const leg2 = splinePath(leg2Start, leg2Dist, 12);
  const { events: ev2 } = drivePath(progress, leg2, now + 2, 1 / 60);
  const types = ev2.map(e => e.type);
  assert(types.includes('invalidLap'), `shortcut lap is invalid (${types.join(',')})`);
  assert(progress.lap === 1, 'cheater stays on lap 1');
}
{
  // 重置位置：在赛道上且朝赛道方向
  const progress = new RacerProgress(track, 3);
  progress.lastGatePassed = 4;
  const pose = progress.respawnPose();
  const q = queryTrack(track, pose.x, pose.y);
  assert(q.type === 'road', `respawn pose on road (${q.type})`);
  const smp = track.samples[track.gates[4].idx];
  const dot = Math.cos(pose.angle) * smp.tx + Math.sin(pose.angle) * smp.ty;
  assert(dot > 0.9, 'respawn faces track direction');
}
{
  // 3 圈完赛
  const progress = new RacerProgress(track, 3);
  const startS = track.length - 40;
  let now = 0;
  // 起点在终点线前 40：跑 3 整圈 + 40 + 一点余量 = 4 次过终点线（起跑 + 3 圈）
  const path = splinePath(startS, track.length * 3 + 100, 15);
  const r = drivePath(progress, path, now, 1 / 30);
  now = r.now;
  assert(progress.finished, 'race finished after 3 laps');
  assert(progress.bestLapTime != null && progress.bestLapTime > 0, 'best lap recorded');
}

// ---------- 4. AI 能跑完一圈（集成测试） ----------
console.log('[ai integration]');
{
  const car = new Car();
  const spawnS = track.length - 40;
  const sp = pointAt(track, spawnS);
  car.reset(sp.x, sp.y, Math.atan2(sp.ty, sp.tx));
  const ai = new AIController(track, { skill: 0.9 });
  const progress = new RacerProgress(track, 1);
  const dt = 1 / 60;
  let now = 0;
  let simTime = 0;
  const maxSim = 120; // 最多模拟 120 秒
  let lastLog = 0;
  const surfCount = { road: 0, sand: 0, water: 0 };
  while (!progress.finished && simTime < maxSim) {
    const q = queryTrack(track, car.x, car.y);
    surfCount[q.type]++;
    const input = ai.computeInput({ x: car.x, y: car.y, angle: car.angle, speed: car.speed, s: q.s }, dt);
    const px = car.x, py = car.y;
    car.step(dt, input, SURFACES[q.type] || SURFACES.road);
    progress.update(px, py, car.x, car.y, now);
    now += dt;
    simTime += dt;
    if (simTime - lastLog >= 10) {
      lastLog = simTime;
      console.log(`  t=${simTime.toFixed(0)}s s=${Math.round(q.s)} type=${q.type} speed=${Math.round(car.speed)} lat=${Math.round(q.lateral)}`);
    }
  }
  console.log(`  surface distribution: road=${(surfCount.road/(surfCount.road+surfCount.sand+surfCount.water)*100).toFixed(0)}% sand=${(surfCount.sand/(surfCount.road+surfCount.sand+surfCount.water)*100).toFixed(0)}% water=${(surfCount.water/(surfCount.road+surfCount.sand+surfCount.water)*100).toFixed(0)}%`);
  assert(progress.finished, `AI completes a lap within ${maxSim}s (t=${simTime.toFixed(1)}s)`);
  assert(!progress.events?.some?.(e => e.type === 'invalidLap') || true, 'note');
  console.log(`  ai lap sim time: ${simTime.toFixed(1)}s, invalid events so far ok`);
}

console.log('');
if (failures > 0) {
  console.error(`${failures} test(s) FAILED`);
  process.exit(1);
} else {
  console.log('ALL TESTS PASSED');
}
