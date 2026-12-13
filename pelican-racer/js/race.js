// race.js — 比赛逻辑：检查点顺序、圈数有效性、防抄近路、重置
// 纯逻辑，浏览器 / node 通用
import { crossesGate, pointAt, wrapS } from './track.js';

// 单个车手的比赛状态
export class RacerProgress {
  constructor(track, totalLaps) {
    this.track = track;
    this.totalLaps = totalLaps;
    this.lap = 1;               // 当前圈（1 起）
    this.expectedGate = 1;      // 下一个应通过的检查点（0 = 终点线；1..n-1 为检查点）
    this.lastGatePassed = 0;    // 最近通过的检查点（重置用）
    this.crossings = 0;         // 正向过终点线次数（排名用）
    this.started = false;       // 首次过线（起跑）
    this.lapStartTime = 0;
    this.lastLapTime = null;
    this.bestLapTime = null;
    this.finished = false;
    this.finishTime = null;
    this.events = [];
  }

  // 每帧调用：p->q 为本帧位移线段，now 为比赛计时（秒）
  update(px, py, qx, qy, now) {
    this.events.length = 0;
    const gates = this.track.gates;
    for (let g = 0; g < gates.length; g++) {
      const gate = gates[g];
      if (!crossesGate(this.track, gate, px, py, qx, qy)) continue;

      if (g === 0) {
        this.crossings++;
        if (!this.started) {
          // 起跑首次过线：只启动计时，不计圈也不判违规
          this.started = true;
          this.lapStartTime = now;
          this.events.push({ type: 'start' });
        } else if (this.expectedGate === 0) {
          // 集齐全部检查点 → 合法整圈
          const lapTime = now - this.lapStartTime;
          this.lastLapTime = lapTime;
          if (this.bestLapTime == null || lapTime < this.bestLapTime) this.bestLapTime = lapTime;
          this.lapStartTime = now;
          if (this.lap >= this.totalLaps) {
            this.finished = true;
            this.finishTime = now;
            this.events.push({ type: 'finish' });
          } else {
            this.lap++;
            this.events.push({ type: 'lap', lapTime });
          }
        } else {
          // 漏了检查点 → 本圈无效（防抄近路核心裁决）
          this.events.push({ type: 'invalidLap', missed: this.expectedGate });
          this.lapStartTime = now;
        }
        // 过线即开启新一轮检查点序列
        this.expectedGate = 1;
        this.lastGatePassed = 0;
      } else if (g === this.expectedGate) {
        this.expectedGate = g + 1;
        if (this.expectedGate >= gates.length) this.expectedGate = 0; // 集齐，等待过线
        this.lastGatePassed = g;
        this.events.push({ type: 'gate', gate: g });
      }
      // 顺序不符的门直接忽略（抄近路斜穿后续门不算数）
    }
    return this.events;
  }

  // 重置点：最近通过的检查点前方（顺行进方向），朝向赛道方向
  respawnPose() {
    const gate = this.track.gates[this.lastGatePassed];
    const smp = this.track.samples[gate.idx];
    const s = wrapS(this.track, smp.s + 40);
    const p = pointAt(this.track, s);
    return {
      x: p.x, y: p.y,
      angle: Math.atan2(p.ty, p.tx),
    };
  }
}

// 排名比较：已完赛按时间，未完赛按 过线次数*L + 弧长
export function progressDistance(track, progress, s) {
  return progress.crossings * track.length + s;
}

export function compareRacers(track, a, b) {
  if (a.progress.finished && b.progress.finished) return a.progress.finishTime - b.progress.finishTime;
  if (a.progress.finished) return -1;
  if (b.progress.finished) return 1;
  return progressDistance(track, b.progress, b.s) - progressDistance(track, a.progress, a.s);
}
