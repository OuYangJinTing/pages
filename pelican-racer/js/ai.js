// ai.js — AI 鹈鹕：沿赛道样条行驶，按弯速曲线加减速，直道偶尔氮气
// 纯逻辑，浏览器 / node 通用
import { pointAt, wrapS } from './track.js';
import { clamp, wrapAngle } from './util.js';

export class AIController {
  constructor(track, opts = {}) {
    this.track = track;
    this.skill = opts.skill ?? 0.9;      // 速度系数（越低越慢）
    this.lookaheadBase = 90;             // 前瞻距离基数
    this.boostTimer = 0;
    this.boostCooldown = 4 + Math.random() * 4;
  }

  // 根据当前状态生成 input
  // state: { x, y, angle, speed, s }
  computeInput(state, dt) {
    const track = this.track;
    const speed = Math.abs(state.speed);
    const lookahead = this.lookaheadBase + speed * 0.55;

    // 目标点：前方 lookahead 处的赛道中心
    const targetS = wrapS(track, state.s + lookahead);
    const tp = pointAt(track, targetS);

    // 期望方向 vs 当前车头方向
    const desired = Math.atan2(tp.y - state.y, tp.x - state.x);
    const diff = wrapAngle(desired - state.angle);
    const steer = clamp(diff * 2.2, -1, 1);

    // 目标速度：速度曲线上前方一段的最小值
    const M = track.M;
    const idx = Math.floor(wrapS(track, state.s) / track.ds);
    let targetSpeed = Infinity;
    const scanAhead = Math.min(60, Math.floor(lookahead / track.ds) + 8);
    for (let i = 0; i < scanAhead; i++) {
      const v = track.speedProfile[(idx + i) % M];
      if (v < targetSpeed) targetSpeed = v;
    }
    targetSpeed *= this.skill;

    // 直道氮气：目标速度接近极速且方向很直时偶尔冲刺
    this.boostCooldown -= dt;
    let boost = false;
    if (this.boostTimer > 0) {
      this.boostTimer -= dt;
      boost = this.boostTimer > 0;
    } else if (this.boostCooldown <= 0 && targetSpeed > 560 && Math.abs(diff) < 0.08 && speed > 500) {
      this.boostTimer = 1.6;
      this.boostCooldown = 6 + Math.random() * 6;
      boost = true;
    }

    const throttle = speed < targetSpeed ? 1 : 0;
    const brake = speed > targetSpeed + 40 ? 1 : 0;

    return { throttle, brake, steer, drift: false, boost };
  }
}
