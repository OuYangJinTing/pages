// car.js — 鹈鹕自行车物理：加速 / 转向 / 漂移 / 氮气冲刺
// 纯逻辑，浏览器 / node 通用。所有单位：世界单位、秒。
import { clamp } from './util.js';

export const TUNE = {
  MAX_SPEED: 720,        // 路面极速
  BOOST_MAX: 1030,       // 氮气极速
  MINI_MAX: 880,         // 小喷极速
  ACCEL: 580,            // 基础加速度
  BOOST_ACCEL: 560,      // 氮气额外加速度
  MINI_ACCEL: 420,       // 小喷额外加速度
  BRAKE: 950,
  REVERSE_MAX: 190,
  COAST_DRAG: 90,        // 松油门滑行阻力
  TURN_RATE: 2.75,       // 满速转向角速度 rad/s
  GRIP_ROAD: 9.5,        // 侧向速度衰减速率（越大越抓地）
  GRIP_DRIFT: 1.55,      // 漂移时抓地
  GRIP_SAND: 7.0,
  DRIFT_MIN_SPEED: 230,  // 起漂最低速度
  DRIFT_TURN_MULT: 1.42, // 漂移转向加成
  DRIFT_DRAG: 130,       // 漂移额外阻力
  NITRO_MAX: 100,
  NITRO_GAIN: 38,        // 漂移集气/秒（按强度缩放）
  BOOST_MIN: 20,         // 触发氮气最低气量
  BOOST_DRAIN: 30,       // 氮气消耗/秒
  MINI_TURBO_TIME: 0.55, // 小喷时长
  MINI_TURBO_DRIFT: 0.6, // 触发小喷所需漂移时长
};

// 不同地形的物理参数
export const SURFACES = {
  road: { maxSpeedMult: 1.0, accelMult: 1.0, extraDrag: 0, gripMult: 1.0 },
  sand: { maxSpeedMult: 0.34, accelMult: 0.6, extraDrag: 180, gripMult: 0.9 },
  water: { maxSpeedMult: 0.12, accelMult: 0.1, extraDrag: 800, gripMult: 0.5 },
};

export class Car {
  constructor() {
    this.x = 0; this.y = 0; this.angle = 0;
    this.vx = 0; this.vy = 0;
    this.steer = 0;            // 实际转向（平滑后）
    this.drifting = false;
    this.driftTime = 0;
    this.driftDir = 0;         // 漂移方向（左 +1 / 右 -1）
    this.nitro = 0;
    this.boosting = false;
    this.miniTimer = 0;        // 小喷剩余时间
    this.speed = 0;            // 标量速度（前向分量）
    this.vlat = 0;             // 侧向速度（供表现层用）
    this.surfaceType = 'road';
    this.slideAmount = 0;      // 打滑程度 0..1（表现层用）
  }

  reset(x, y, angle) {
    this.x = x; this.y = y; this.angle = angle;
    this.vx = 0; this.vy = 0;
    this.steer = 0;
    this.drifting = false; this.driftTime = 0; this.driftDir = 0;
    this.boosting = false; this.miniTimer = 0;
    this.speed = 0; this.vlat = 0; this.slideAmount = 0;
  }

  // input: { throttle, brake, steer(-1..1), drift, boost }
  // surface: SURFACES[type]
  step(dt, input, surface) {
    const T = TUNE;
    const fx = Math.cos(this.angle), fy = Math.sin(this.angle);
    const lx = -fy, ly = fx; // 左法线

    // 分解速度
    let vf = this.vx * fx + this.vy * fy;
    let vl = this.vx * lx + this.vy * ly;

    // ---- 转向（平滑逼近输入）----
    const steerTarget = clamp(input.steer, -1, 1);
    const steerRate = this.drifting ? 9 : 5.5;
    this.steer += clamp(steerTarget - this.steer, -steerRate * dt, steerRate * dt);

    // ---- 漂移状态机 ----
    const wasDrifting = this.drifting;
    if (!this.drifting) {
      if (input.drift && vf > TUNE.DRIFT_MIN_SPEED && Math.abs(this.steer) > 0.12 && surface !== SURFACES.sand) {
        this.drifting = true;
        this.driftTime = 0;
        this.driftDir = Math.sign(this.steer) || 1;
      }
    } else {
      this.driftTime += dt;
      if (!input.drift || vf < TUNE.DRIFT_MIN_SPEED * 0.55) {
        this.drifting = false;
        // 漂移足够久 → 触发小喷
        if (this.driftTime >= TUNE.MINI_TURBO_DRIFT) {
          this.miniTimer = TUNE.MINI_TURBO_TIME;
        }
      }
    }

    // ---- 氮气 ----
    if (input.boost && !this.boosting && this.nitro >= TUNE.BOOST_MIN) {
      this.boosting = true;
    }
    if (this.boosting) {
      this.nitro -= TUNE.BOOST_DRAIN * dt;
      if (!input.boost || this.nitro <= 0) {
        this.boosting = false;
        this.nitro = Math.max(0, this.nitro);
      }
    }

    // ---- 纵向动力 ----
    let maxSpeed = TUNE.MAX_SPEED * surface.maxSpeedMult;
    let accel = TUNE.ACCEL * surface.accelMult;
    if (this.boosting) {
      maxSpeed = Math.max(maxSpeed, TUNE.BOOST_MAX * surface.maxSpeedMult);
      accel += TUNE.BOOST_ACCEL;
    } else if (this.miniTimer > 0) {
      maxSpeed = Math.max(maxSpeed, TUNE.MINI_MAX * surface.maxSpeedMult);
      accel += TUNE.MINI_ACCEL;
    }
    this.miniTimer = Math.max(0, this.miniTimer - dt);

    if (input.throttle) {
      if (vf < maxSpeed) {
        // 接近极速时加速度衰减，形成软顶
        const softCap = clamp(1 - (vf / maxSpeed) * (vf / maxSpeed) * 0.55, 0.25, 1);
        vf += accel * softCap * dt;
      }
    } else if (input.brake) {
      vf -= TUNE.BRAKE * dt;
      if (vf < -TUNE.REVERSE_MAX) vf = -TUNE.REVERSE_MAX;
    }
    // 超过地形极速时快速衰减（沙地/水中/氮气结束后）
    if (vf > maxSpeed) {
      vf += (maxSpeed - vf) * Math.min(1, 3.2 * dt);
    }
    // 恒定阻力：滑行阻力 + 地形阻力 + 漂移阻力，最多减到停，不会倒车
    let resistance = TUNE.COAST_DRAG * 0.4 + surface.extraDrag;
    if (!input.throttle && !input.brake) resistance += TUNE.COAST_DRAG;
    if (this.drifting) resistance += TUNE.DRIFT_DRAG;
    if (vf > 0) vf = Math.max(0, vf - resistance * dt);
    else if (vf < 0 && !input.brake) vf = Math.min(0, vf + resistance * dt);

    // ---- 侧向抓地 ----
    let grip = surface.gripMult * (this.drifting ? TUNE.GRIP_DRIFT : TUNE.GRIP_ROAD);
    vl *= Math.exp(-grip * dt);

    // 漂移时打方向会把车往外甩：给一点初始侧向速度
    if (this.drifting && !wasDrifting) {
      vl += this.driftDir * Math.min(vf * 0.28, 190);
    }

    // ---- 转向角速度 ----
    const speedFactor = clamp(Math.abs(vf) / 260, 0, 1) * (1 - 0.22 * clamp((Math.abs(vf) - 520) / 520, 0, 1));
    let turnRate = TUNE.TURN_RATE * speedFactor;
    if (this.drifting) turnRate *= TUNE.DRIFT_TURN_MULT;
    // 漂移中反打方向可调整滑行角度
    this.angle += this.steer * turnRate * dt * (vf >= 0 ? 1 : -1);

    // ---- 漂移集气 ----
    if (this.drifting) {
      const intensity = clamp(Math.abs(vl) / 170, 0.45, 1);
      this.nitro = Math.min(TUNE.NITRO_MAX, this.nitro + TUNE.NITRO_GAIN * intensity * dt);
    }

    // ---- 重新合成速度并积分 ----
    const cosA = Math.cos(this.angle), sinA = Math.sin(this.angle);
    const nlx = -sinA, nly = cosA;
    this.vx = cosA * vf + nlx * vl;
    this.vy = sinA * vf + nly * vl;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    this.speed = vf;
    this.vlat = vl;
    this.slideAmount = clamp(Math.abs(vl) / 190, 0, 1);
  }
}
