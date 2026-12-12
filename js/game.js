// game.js — 比赛主控：状态机、输入、相机、HUD、碰撞、落水救援、排名
import { Car, SURFACES, TUNE } from './car.js';
import { AIController } from './ai.js';
import { RacerProgress, compareRacers, progressDistance } from './race.js';
import { queryTrack, pointAt, wrapS } from './track.js';
import { renderMinimap } from './render.js';
import { Scene3D } from './scene3d.js';
import { clamp, lerp, formatTime, TAU } from './util.js';

const TOTAL_LAPS = 3;
const WATER_GRACE = 0.5;    // 落水宽限（秒内可挣扎上岸）
const SPLASH_TIME = 1.1;    // 落水救援动画时长

const RACER_DEFS = [
  { name: '阿蓝', color: '#2f7fe2', skill: 0.90, ai: true },
  { name: '阿绿', color: '#35a852', skill: 0.85, ai: true },
  { name: '阿紫', color: '#9a55c8', skill: 0.80, ai: true },
  { name: '你',   color: '#e23b2e', skill: 1.0,  ai: false },
];

export class Game {
  constructor(canvas, minimapCanvas, track, audio) {
    this.canvas = canvas;
    this.minimap = minimapCanvas;
    this.track = track;
    this.audio = audio;
    this.state = 'menu'; // menu | countdown | racing | finished | paused
    this.raceTime = 0;
    this.countdownT = 0;
    this.keys = new Set();
    this.messages = [];
    this.helpMode = false;

    this.scene3d = new Scene3D(canvas, track);
    this.fx = this.scene3d.particles;

    this._initRacers();
    this._bindInput();
    this._buildGateDots();
    this._resize();
  }

  _initRacers() {
    this.racers = RACER_DEFS.map((def, i) => {
      const car = new Car();
      const progress = new RacerProgress(this.track, TOTAL_LAPS);
      const slot = this.track.grid[i];
      const p = pointAt(this.track, slot.s);
      const x = p.x + p.nx * slot.lat;
      const y = p.y + p.ny * slot.lat;
      car.reset(x, y, Math.atan2(p.ty, p.tx));
      return {
        ...def,
        car,
        progress,
        controller: def.ai ? new AIController(this.track, { skill: def.skill }) : null,
        waterTimer: 0,
        splashing: 0,
        wrongWayTimer: 0,
        flash: 0,
        pedalPhase: 0,
        position: i + 1,
        input: { throttle: 0, brake: 0, steer: 0, drift: 0, boost: 0 },
      };
    });
    this.player = this.racers.find(r => !r.controller);
    this.scene3d.addRacerMeshes(this.racers);
    this.scene3d.snapCamera(this.player);
  }

  // ---------- 输入 ----------
  _bindInput() {
    const prevent = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);
    window.addEventListener('keydown', e => {
      if (prevent.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Enter') {
        if (this.state === 'menu' && !this.helpMode) {
          this.start();
        } else if (this.state === 'racing' || this.state === 'finished' || this.state === 'paused' || this.state === 'countdown') {
          this.restart();
        }
      }
      if (e.code === 'KeyH') this._toggleHelp();
      if (e.code === 'Escape') this._togglePause();
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  _playerInput() {
    const k = this.keys;
    const left = k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0;
    const right = k.has('ArrowRight') || k.has('KeyD') ? 1 : 0;
    return {
      throttle: (k.has('ArrowUp') || k.has('KeyW')) ? 1 : 0,
      brake: (k.has('ArrowDown') || k.has('KeyS')) ? 1 : 0,
      steer: right - left, // 平面角增大在屏幕上为右转，故左转为负
      drift: (k.has('ShiftLeft') || k.has('ShiftRight')) ? 1 : 0,
      boost: k.has('Space') || k.has('KeyJ') ? 1 : 0,
    };
  }

  // ---------- 状态控制 ----------
  start() {
    this.state = 'countdown';
    this.countdownT = 3.4;
    this.raceTime = 0;
    document.getElementById('menu').classList.add('hidden');
    document.getElementById('results').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');
    this.audio.init();
    this.audio.resume();
    this.audio.startEngine();
    this._cdShown = null;
  }

  restart() {
    this._initRacers();
    this._clearMessages();
    document.getElementById('results').classList.add('hidden');
    document.getElementById('pause').classList.add('hidden');
    document.getElementById('countdown').classList.add('hidden');
    document.getElementById('wrongway').classList.add('hidden');
    document.getElementById('hud').classList.add('hidden');
    // 回到准备界面：由玩家点击「开始比赛」才进入倒计时
    const btn = document.getElementById('start-btn');
    btn.textContent = '开始比赛';
    btn.onclick = () => this.start();
    document.getElementById('menu').classList.remove('hidden');
    this.state = 'menu';
    this.raceTime = 0;
    this._cdShown = null;
    this.helpMode = false;
    this.scene3d.snapCamera(this.player);
    this.audio.stopEngine();
    this.audio.setDrift(false);
    this.audio.setBoost(false);
  }

  _toggleHelp() {
    if (this.state === 'menu') return;
    if (this.helpMode) {
      this.helpMode = false;
      document.getElementById('menu').classList.add('hidden');
      if (this.state === 'paused') this.state = this._pausedFrom || 'racing';
      const btn = document.getElementById('start-btn');
      btn.textContent = '开始比赛';
      btn.onclick = () => this.start();
    } else {
      this.helpMode = true;
      if (this.state === 'racing' || this.state === 'countdown') {
        this._pausedFrom = this.state;
        this.state = 'paused';
      }
      const btn = document.getElementById('start-btn');
      btn.textContent = '继续比赛';
      btn.onclick = () => this._toggleHelp();
      document.getElementById('menu').classList.remove('hidden');
    }
  }

  _togglePause() {
    if (this.state === 'racing' || this.state === 'countdown') {
      this._pausedFrom = this.state;
      this.state = 'paused';
      document.getElementById('pause').classList.remove('hidden');
    } else if (this.state === 'paused' && !this.helpMode) {
      this.state = this._pausedFrom || 'racing';
      document.getElementById('pause').classList.add('hidden');
    } else if (this.helpMode) {
      this._toggleHelp();
    }
  }

  // ---------- HUD ----------
  _buildGateDots() {
    const wrap = document.getElementById('gate-dots');
    wrap.innerHTML = '';
    this.gateDots = [];
    for (let i = 1; i < this.track.gates.length; i++) {
      const d = document.createElement('div');
      d.className = 'gate-dot';
      wrap.appendChild(d);
      this.gateDots.push(d);
    }
  }

  showMessage(text, cls = 'info', dur = 1.8) {
    const center = document.getElementById('message-center');
    const el = document.createElement('div');
    el.className = `msg ${cls}`;
    el.textContent = text;
    center.appendChild(el);
    setTimeout(() => el.classList.add('fadeout'), dur * 1000);
    setTimeout(() => el.remove(), dur * 1000 + 600);
  }

  _clearMessages() {
    document.getElementById('message-center').innerHTML = '';
  }

  // ---------- 主更新 ----------
  update(dt) {
    if (this.state === 'menu' || this.state === 'paused' || this.state === 'finished') {
      if (this.state === 'finished') this.scene3d.particles.update(dt);
      return;
    }

    if (this.state === 'countdown') {
      this.countdownT -= dt;
      const cdEl = document.getElementById('countdown');
      const n = Math.ceil(this.countdownT);
      const label = this.countdownT > 3 ? '' : n >= 1 ? String(n) : 'GO!';
      const key = label + Math.floor(this.countdownT * 10);
      if (label && this._cdShown !== n + label[0]) {
        this._cdShown = n + label[0];
        cdEl.textContent = label;
        cdEl.classList.remove('hidden', 'zoom-in');
        void cdEl.offsetWidth; // 重触发动画
        cdEl.classList.add('zoom-in');
        this.audio.countBeep(label === 'GO!');
      }
      if (this.countdownT <= 0) {
        this.state = 'racing';
        this.raceTime = 0;
        // GO! 停留片刻再隐藏
        setTimeout(() => cdEl.classList.add('hidden'), 800);
      }
      return;
    }

    // ---- racing ----
    this.raceTime += dt;
    const frozen = this.state === 'countdown';

    for (const r of this.racers) {
      const car = r.car;

      // 落水救援中
      if (r.splashing > 0) {
        r.splashing -= dt;
        car.vx *= (1 - 4 * dt);
        car.vy *= (1 - 4 * dt);
        car.x += car.vx * dt;
        car.y += car.vy * dt;
        if (r.splashing <= 0) {
          const pose = r.progress.respawnPose();
          car.reset(pose.x, pose.y, pose.angle);
          r.flash = 1.2;
          r.waterTimer = 0;
          if (!r.controller) {
            this.scene3d.snapCamera(r);
            this.showMessage('🛟 救援回到检查点', 'info', 1.4);
          }
        }
        continue;
      }

      // 输入
      const q0 = queryTrack(this.track, car.x, car.y);
      let input;
      if (r.controller) {
        input = r.controller.computeInput({ x: car.x, y: car.y, angle: car.angle, speed: car.speed, s: q0.s }, dt);
      } else {
        input = this._playerInput();
      }
      if (r.progress.finished) {
        // 已跑完预定圈数：刹车滑停，不再绕圈
        input = { throttle: 0, brake: car.speed > 40 ? 1 : 0, steer: 0, drift: 0, boost: 0 };
      }
      r.input = input;

      // R 键手动重置（仅玩家）
      if (!r.controller && this.keys.has('KeyR')) {
        const pose = r.progress.respawnPose();
        car.reset(pose.x, pose.y, pose.angle);
        this.scene3d.snapCamera(r);
        r.flash = 0.8;
        this.keys.delete('KeyR');
        continue;
      }

      const surface = SURFACES[q0.type] || SURFACES.road;
      const px = car.x, py = car.y;
      car.step(dt, input, surface);
      car.surfaceType = q0.type;
      car.pedalPhase = (car.pedalPhase || 0) + Math.abs(car.speed) * dt * 0.022;

      // 落水判定（宽限时间内可挣扎回来）
      if (q0.type === 'water') {
        r.waterTimer += dt;
        if (r.waterTimer > WATER_GRACE) {
          r.splashing = SPLASH_TIME;
          this.fx.splash(car.x, car.y);
          if (!r.controller) {
            this.audio.splash();
            this.scene3d.shake = Math.max(this.scene3d.shake, 0.5);
          }
        }
      } else {
        r.waterTimer = 0;
        // 沙地扬尘
        if (q0.type === 'sand' && Math.abs(car.speed) > 100 && Math.random() < dt * 20) {
          this.fx.sandDust(car.x - Math.cos(car.angle) * 12, car.y - Math.sin(car.angle) * 12);
        }
      }

      // 漂移烟雾 + 音效
      if (car.drifting && Math.abs(car.vlat) > 60) {
        const bx = car.x - Math.cos(car.angle) * 14;
        const by = car.y - Math.sin(car.angle) * 14;
        if (Math.random() < dt * 40) this.fx.driftSmoke(bx, by, car.vx, car.vy);
      }
      // 氮气火焰
      if (car.boosting || car.miniTimer > 0) {
        const bx = car.x - Math.cos(car.angle) * 20;
        const by = car.y - Math.sin(car.angle) * 20;
        this.fx.boostFlame(bx, by, car.angle);
      }

      // 检查点 / 圈数
      const events = r.progress.update(px, py, car.x, car.y, this.raceTime);
      if (!r.controller) {
        for (const ev of events) {
          if (ev.type === 'gate') {
            this.audio.checkpoint();
            this.showMessage(`✓ 检查点 ${ev.gate}/${this.track.gates.length - 1}`, 'good', 0.9);
          } else if (ev.type === 'lap') {
            this.audio.lapDone();
            this.showMessage(`🏁 第 ${r.progress.lap - 1} 圈完成 ${formatTime(ev.lapTime * 1000)}`, 'good', 2.2);
          } else if (ev.type === 'invalidLap') {
            this.audio.invalid();
            this.showMessage('⚠️ 漏过检查点，本圈不计！', 'bad', 2.4);
          } else if (ev.type === 'finish') {
            this._onPlayerFinish();
          }
        }
      }

      // 玩家逆行检测
      if (!r.controller && q0.type !== 'water') {
        const dot = car.vx * q0.tx + car.vy * q0.ty;
        if (dot < -80 && Math.abs(car.speed) > 120) {
          r.wrongWayTimer += dt;
        } else {
          r.wrongWayTimer = 0;
        }
        document.getElementById('wrongway').classList.toggle('hidden', r.wrongWayTimer < 1.1);
      }

      if (r.flash > 0) r.flash -= dt;
    }

    // 车-车碰撞（圆形软碰撞）
    for (let i = 0; i < this.racers.length; i++) {
      for (let j = i + 1; j < this.racers.length; j++) {
        const a = this.racers[i].car, b = this.racers[j].car;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        const minD = 30;
        if (d2 < minD * minD && d2 > 0.01) {
          const d = Math.sqrt(d2);
          const nx = dx / d, ny = dy / d;
          const overlap = (minD - d) / 2;
          a.x -= nx * overlap; a.y -= ny * overlap;
          b.x += nx * overlap; b.y += ny * overlap;
          // 速度交换衰减
          const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
          const rel = rvx * nx + rvy * ny;
          if (rel < 0) {
            const imp = rel * 0.5;
            a.vx += nx * imp; a.vy += ny * imp;
            b.vx -= nx * imp; b.vy -= ny * imp;
          }
        }
      }
    }

    this._updatePositions();
    this._updateHUD();

    // 持续音效
    const pc = this.player.car;
    this.audio.updateEngine(pc.speed, this.player.input.throttle, pc.boosting);
    this.audio.setDrift(pc.drifting && Math.abs(pc.vlat) > 60);
    this.audio.setBoost(pc.boosting);
  }

  _updatePositions() {
    const arr = this.racers.map(r => {
      const q = queryTrack(this.track, r.car.x, r.car.y);
      return { r, progress: r.progress, s: q.s };
    });
    arr.sort((a, b) => compareRacers(this.track, a, b));
    arr.forEach((entry, idx) => { entry.r.position = idx + 1; });
  }

  _onPlayerFinish() {
    this.state = 'finished';
    this.audio.finish();
    this.audio.setDrift(false);
    this.audio.setBoost(false);
    const pc = this.player.car;
    this.fx.confetti(pc.x, pc.y);
    this.fx.confetti(pc.x + 30, pc.y - 20);

    // 结算表
    const sorted = [...this.racers].sort((a, b) => {
      if (a.position !== b.position) return a.position - b.position;
      return 0;
    });
    const table = document.getElementById('results-table');
    table.innerHTML = '';
    const medals = ['🥇', '🥈', '🥉', '4.'];
    sorted.forEach((r, idx) => {
      const row = document.createElement('div');
      row.className = 'result-row' + (r === this.player ? ' player' : '');
      const time = r.progress.finished ? formatTime(r.progress.finishTime * 1000) : '未完赛';
      row.innerHTML = `<span class="rank">${medals[idx]}</span><span class="name" style="color:${r.color}">${r.name}</span><span class="rtime">${time}</span>`;
      table.appendChild(row);
    });

    const p = this.player.progress;
    const win = this.player.position === 1;
    document.getElementById('results-title').textContent = win ? '🏆 冠军！' : '🏁 完赛';
    document.getElementById('results-detail').innerHTML =
      `总用时 <b>${formatTime(p.finishTime * 1000)}</b> · 最快单圈 <b>${formatTime(p.bestLapTime * 1000)}</b>` +
      (win ? '<br>🪶 环礁最强鹈鹕就是你！' : '<br>多用漂移集气，氮气冲刺超车！');
    document.getElementById('results').classList.remove('hidden');
  }

  // ---------- 渲染 ----------
  renderFrame(dt) {
    this.scene3d.sync(dt, this.player);
    this.scene3d.render();
    if (this.state !== 'menu') {
      renderMinimap(this.minimap, this.track, this.racers, this.player);
    }
  }

  _resize() {
    if (this.scene3d) this.scene3d.resize();
  }

  _updateHUD() {
    const p = this.player;
    // 速度表
    document.getElementById('speed-value').textContent = Math.round(Math.abs(p.car.speed) * 0.42);
    // 氮气
    const fill = document.getElementById('nitro-fill');
    fill.style.width = `${p.car.nitro}%`;
    fill.classList.toggle('full', p.car.nitro >= TUNE.BOOST_MIN);
    // 圈数与排名
    document.getElementById('lap-counter').textContent = `第 ${Math.min(p.progress.lap, TOTAL_LAPS)}/${TOTAL_LAPS} 圈`;
    document.getElementById('position-badge').textContent = `P${p.position}`;
    // 计时
    const curLapMs = (this.raceTime - p.progress.lapStartTime) * 1000;
    document.getElementById('cur-lap-time').textContent = formatTime(curLapMs);
    document.getElementById('last-lap-time').textContent = formatTime(p.progress.lastLapTime != null ? p.progress.lastLapTime * 1000 : null);
    document.getElementById('best-lap-time').textContent = formatTime(p.progress.bestLapTime != null ? p.progress.bestLapTime * 1000 : null);
    // 检查点圆点
    const eg = p.progress.expectedGate;
    for (let i = 1; i < this.track.gates.length; i++) {
      const passed = eg === 0 || i < eg;
      this.gateDots[i - 1].classList.toggle('passed', passed);
    }
  }
}
