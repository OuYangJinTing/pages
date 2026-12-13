// scene3d.js — 3D 卡丁车视角渲染层：Three.js 场景、环礁世界、鹈鹕自行车模型、追逐相机
// 物理与比赛逻辑仍在 2D 平面（x,y）演化，本层映射到 3D（x, z=y, y 为高度）
import * as THREE from '../vendor/three.module.min.js';
import { mulberry32, clamp, lerp, TAU } from './util.js';

// 平面坐标 (x,y) -> 3D (x, height, y)
function v3(x, y, h = 0) {
  return new THREE.Vector3(x, h, y);
}

// ---------- 变宽条带几何体 ----------
function buildRibbonGeometry(track, offsetFn, height, uvLen = 48) {
  const M = track.M;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= M; i++) {
    const s = track.samples[i % M];
    const off = offsetFn(s, i % M);
    // 左 / 右边缘（法线 nx,ny 为 2D 左侧法线）
    positions.push(s.x + s.nx * off, height, s.y + s.ny * off);
    positions.push(s.x - s.nx * off, height, s.y - s.ny * off);
    const u = (i === M ? track.length : s.s) / uvLen;
    uvs.push(u, 0, u, 1);
    if (i < M) {
      const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ---------- 纹理画布 ----------
function makeCanvas(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function roadTexture() {
  return makeCanvas(512, 256, (ctx, w, h) => {
    // 沥青底
    ctx.fillStyle = '#3f434d';
    ctx.fillRect(0, 0, w, h);
    // 噪点
    const rng = mulberry32(7);
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.09)';
      ctx.fillRect(rng() * w, rng() * h, 2, 2);
    }
    // 上下路缘（v 方向两端）：红白相间
    const curbH = 20;
    const segW = w / 6;
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#f2f2f2' : '#d83a2e';
      ctx.fillRect(i * segW, 0, segW, curbH);
      ctx.fillRect(i * segW, h - curbH, segW, curbH);
    }
    // 中央虚线
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (let i = 0; i < 3; i++) {
      ctx.fillRect(i * (w / 3) + 18, h / 2 - 3, w / 3 - 60, 6);
    }
  });
}

function sandTexture() {
  return makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#ecd3a0';
    ctx.fillRect(0, 0, w, h);
    const rng = mulberry32(11);
    for (let i = 0; i < 1500; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(180,140,90,0.18)' : 'rgba(255,240,200,0.25)';
      ctx.beginPath();
      ctx.arc(rng() * w, rng() * h, 0.8 + rng() * 1.6, 0, TAU);
      ctx.fill();
    }
  });
}

function waterTexture() {
  return makeCanvas(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#1a86b0';
    ctx.fillRect(0, 0, w, h);
    const rng = mulberry32(23);
    // 深浅斑块
    for (let i = 0; i < 46; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(10,70,105,0.16)' : 'rgba(120,220,235,0.08)';
      ctx.beginPath();
      ctx.ellipse(rng() * w, rng() * h, 24 + rng() * 70, 16 + rng() * 40, rng() * TAU, 0, TAU);
      ctx.fill();
    }
    // 波纹弧线
    ctx.strokeStyle = 'rgba(200,240,250,0.18)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 90; i++) {
      const x = rng() * w, y = rng() * h, r = 5 + rng() * 14, a = rng() * TAU;
      ctx.beginPath();
      ctx.arc(x, y, r, a, a + 1 + rng());
      ctx.stroke();
    }
  });
}

function checkerTexture() {
  return makeCanvas(256, 64, (ctx, w, h) => {
    const cols = 8, rows = 2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 ? '#111' : '#f8f8f8';
        ctx.fillRect(c * w / cols, r * h / rows, w / cols, h / rows);
      }
    }
  });
}

function bannerTexture(isFinish) {
  const tex = makeCanvas(256, 64, (ctx, w, h) => {
    if (isFinish) {
      // 终点：黑白棋盘格
      const cols = 8, rows = 2;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = (r + c) % 2 ? '#111' : '#f8f8f8';
          ctx.fillRect(c * w / cols, r * h / rows, w / cols, h / rows);
        }
      }
    } else {
      // 检查点：蓝白斜条纹
      ctx.fillStyle = '#1f8fd4';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#bfeaff';
      for (let x = -h; x < w + h; x += 42) {
        ctx.beginPath();
        ctx.moveTo(x, h);
        ctx.lineTo(x + h, 0);
        ctx.lineTo(x + h + 18, 0);
        ctx.lineTo(x + 18, h);
        ctx.closePath();
        ctx.fill();
      }
    }
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function arrowTexture() {
  const tex = makeCanvas(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#ffd21f';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#151515';
    // 左箭头纹
    for (const off of [-10, 44]) {
      ctx.beginPath();
      ctx.moveTo(off + 30, 20);
      ctx.lineTo(off + 66, 64);
      ctx.lineTo(off + 30, 108);
      ctx.lineTo(off + 48, 108);
      ctx.lineTo(off + 84, 64);
      ctx.lineTo(off + 48, 20);
      ctx.closePath();
      ctx.fill();
    }
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function softCircleTexture(color = '255,255,255') {
  const tex = makeCanvas(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, `rgba(${color},0.9)`);
    g.addColorStop(0.6, `rgba(${color},0.45)`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// ---------- 低多边形装饰 ----------
function makePalm(scale, rng) {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x8a6a42 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 12, 5), trunkMat);
  trunk.position.y = 6;
  trunk.rotation.z = (rng() - 0.5) * 0.25;
  g.add(trunk);
  const leafMat = new THREE.MeshLambertMaterial({ color: 0x2e8b47 });
  const leafMat2 = new THREE.MeshLambertMaterial({ color: 0x379e52 });
  const leaves = 6;
  for (let i = 0; i < leaves; i++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(4.4, 5, 3), i % 2 ? leafMat : leafMat2);
    leaf.scale.set(1.35, 0.18, 0.42);
    const a = (i / leaves) * TAU + rng() * 0.4;
    leaf.position.set(Math.cos(a) * 3.6, 12.2 - 0.4, Math.sin(a) * 3.6);
    leaf.rotation.y = -a;
    leaf.rotation.z = -0.32;
    g.add(leaf);
  }
  g.scale.setScalar(scale);
  return g;
}

function makeRock(scale, rng) {
  const rock = new THREE.Mesh(
    new THREE.IcosahedronGeometry(4, 0),
    new THREE.MeshLambertMaterial({ color: 0x8d9499, flatShading: true })
  );
  rock.scale.set(scale * (0.8 + rng() * 0.5), scale * 0.7, scale * (0.8 + rng() * 0.5));
  rock.rotation.y = rng() * TAU;
  return rock;
}

function makeUmbrella(scale) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 7, 4),
    new THREE.MeshLambertMaterial({ color: 0x5a4a3a })
  );
  pole.position.y = 3.5;
  g.add(pole);
  const top = new THREE.Mesh(
    new THREE.ConeGeometry(4.6, 2.6, 8),
    new THREE.MeshLambertMaterial({ color: 0xff6b5e })
  );
  top.position.y = 7.6;
  g.add(top);
  g.scale.setScalar(scale);
  return g;
}

// ---------- 腿部 IK 辅助 ----------
const _segDir = new THREE.Vector3();
const _segUp = new THREE.Vector3(0, 1, 0);
// 把单位长度圆柱摆到 a->b 之间
function placeSegment(mesh, ax, ay, az, bx, by, bz) {
  _segDir.set(bx - ax, by - ay, bz - az);
  const len = _segDir.length() || 0.001;
  mesh.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  mesh.quaternion.setFromUnitVectors(_segUp, _segDir.normalize());
  mesh.scale.set(1, len, 1);
}
// 平面二连杆 IK：返回膝盖位置（bendSign 控制膝盖弯折方向）
function solveKnee(hx, hy, fx, fy, L1, L2, bendSign) {
  const dx = fx - hx, dy = fy - hy;
  let d = Math.hypot(dx, dy);
  const maxD = (L1 + L2) * 0.999;
  const minD = Math.abs(L1 - L2) + 0.05;
  let cx = fx, cy = fy;
  if (d > maxD) {
    const t = maxD / d;
    cx = hx + dx * t; cy = hy + dy * t; d = maxD;
  } else if (d < minD) {
    const t = minD / (d || 1);
    cx = hx + dx * t; cy = hy + dy * t; d = minD;
  }
  const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const a = Math.acos(cosA);
  const kneeAng = Math.atan2(cy - hy, cx - hx) + a * bendSign;
  return { kx: hx + Math.cos(kneeAng) * L1, ky: hy + Math.sin(kneeAng) * L1, fx: cx, fy: cy };
}

// ---------- 鹈鹕自行车 3D 模型（朝 +x） ----------
export function buildPelicanBike(frameColor) {
  const group = new THREE.Group();      // 位姿（ yaw ）
  const lean = new THREE.Group();       // 转向侧倾
  group.add(lean);

  const white = new THREE.MeshLambertMaterial({ color: 0xf7fafc });
  const gray = new THREE.MeshLambertMaterial({ color: 0xb9c4cc });
  const orange = new THREE.MeshLambertMaterial({ color: 0xff9b2f });
  const pouch = new THREE.MeshLambertMaterial({ color: 0xff7f50 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x1c1e22 });
  const frame = new THREE.MeshLambertMaterial({ color: frameColor });
  const helmet = new THREE.MeshLambertMaterial({ color: frameColor });

  // 车轮
  const wheels = [];
  for (const wx of [8.5, -7.5]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.62, 6, 12), dark);
    wheel.position.set(wx, 3.6, 0);
    lean.add(wheel);
    wheels.push(wheel);
    // 轮圈辐条盘（亮色，侧面可见）
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(2.9, 2.9, 0.5, 10), gray);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(wx, 3.6, 0);
    lean.add(rim);
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.8, 6, 5), orange);
    hub.position.set(wx, 3.6, 0);
    lean.add(hub);
  }
  // 车架
  const frameBar = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 13, 5), frame);
  frameBar.position.set(0.5, 5.4, 0);
  frameBar.rotation.z = Math.PI / 2 - 0.25;
  lean.add(frameBar);
  const seatPost = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 3.6, 5), frame);
  seatPost.position.set(-6.2, 7, 0);
  lean.add(seatPost);
  // 车把
  const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 6.4, 5), dark);
  handlebar.position.set(8.2, 9.6, 0);
  handlebar.rotation.x = Math.PI / 2;
  lean.add(handlebar);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 4.6, 5), frame);
  stem.position.set(8.2, 7.4, 0);
  stem.rotation.z = 0.2;
  lean.add(stem);

  // 鹈鹕身体
  const body = new THREE.Mesh(new THREE.SphereGeometry(4.6, 10, 8), white);
  body.scale.set(1.45, 1.05, 0.95);
  body.position.set(-2.2, 10.6, 0);
  body.rotation.z = -0.28;
  lean.add(body);
  // 尾羽
  const tail = new THREE.Mesh(new THREE.SphereGeometry(2.2, 7, 5), gray);
  tail.scale.set(1.5, 0.6, 0.9);
  tail.position.set(-8.2, 10.8, 0);
  tail.rotation.z = 0.5;
  lean.add(tail);

  // 脖子 + 头
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.0, 4.6, 7), white);
  neck.position.set(2.6, 13.6, 0);
  neck.rotation.z = -0.5;
  lean.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(2.55, 10, 8), white);
  head.position.set(5.2, 15.6, 0);
  lean.add(head);
  // 头盔（半球）
  const helm = new THREE.Mesh(new THREE.SphereGeometry(2.75, 10, 6, 0, TAU, 0, Math.PI * 0.55), helmet);
  helm.position.set(4.9, 15.9, 0);
  helm.rotation.z = -0.35;
  lean.add(helm);
  // 眼睛
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.42, 5, 4), dark);
    eye.position.set(6.9, 15.9, side * 1.7);
    lean.add(eye);
  }
  // 大橙喙
  const beak = new THREE.Mesh(new THREE.ConeGeometry(1.35, 8.5, 7), orange);
  beak.position.set(10.6, 15.0, 0);
  beak.rotation.z = -Math.PI / 2 - 0.1;
  lean.add(beak);
  const pouchM = new THREE.Mesh(new THREE.SphereGeometry(1.5, 7, 5), pouch);
  pouchM.scale.set(2.2, 0.85, 0.9);
  pouchM.position.set(8.6, 14.2, 0);
  lean.add(pouchM);

  // 翅膀（枢轴组便于扇动；常态向后收拢贴身体）
  const wings = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(-1.2, 11.6, side * 2.0);
    // 收拢姿态：向后折 + 略向下
    pivot.rotation.y = side * 0.62;
    pivot.rotation.z = 0.12;
    const wing = new THREE.Mesh(new THREE.SphereGeometry(3.4, 8, 6), white);
    wing.scale.set(1.65, 0.3, 0.5);
    wing.position.set(-2.8, -0.2, side * 0.4);
    pivot.add(wing);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(1.7, 6, 5), gray);
    tip.scale.set(1.4, 0.28, 0.5);
    tip.position.set(-6.0, -0.5, side * 0.6);
    pivot.add(tip);
    lean.add(pivot);
    wings.push({ pivot, side });
  }

  // 牙盘 + 曲柄 + 踏板（绕 z 轴旋转，每帧由 pedalPhase 驱动）
  const crankCenter = { x: 0.5, y: 4.8 };
  const crankR = 2.1;
  const crank = new THREE.Group();
  crank.position.set(crankCenter.x, crankCenter.y, 0);
  lean.add(crank);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.3, 10), gray);
  ring.rotation.x = Math.PI / 2;
  crank.add(ring);
  for (const side of [-1, 1]) {
    // 两臂相差 180°：side +1 在 +x，side -1 在 -x
    const arm = new THREE.Mesh(new THREE.BoxGeometry(crankR, 0.35, 0.3), dark);
    arm.position.set(side * crankR / 2, 0, side * 1.4);
    crank.add(arm);
    const pedal = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.5, 5), dark);
    pedal.rotation.x = Math.PI / 2;
    pedal.position.set(side * crankR, 0, side * 2.1);
    crank.add(pedal);
  }

  // 双腿：大腿 + 小腿 + 蹼足，每帧 IK 贴合踏板（单段长度 1，运行时拉伸）
  const legs = [];
  for (const side of [-1, 1]) {
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.42, 1, 5), orange);
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.3, 1, 5), orange);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.85, 6, 4), orange);
    foot.scale.set(1.7, 0.45, 1.15); // 扁平蹼足
    lean.add(thigh); lean.add(shank); lean.add(foot);
    legs.push({
      side, thigh, shank, foot,
      hipX: -0.8, hipY: 8.8, hipZ: side * 1.9,
      L1: 3.0, L2: 3.4,
    });
  }

  // 整体放大（卡丁车式存在感）
  lean.scale.setScalar(1.42);

  // 团块阴影
  const shadowTex = softCircleTexture('0,0,0');
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(11, 16),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.45, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.25;
  group.add(shadow);

  return { group, lean, wheels, wings, crank, crankCenter, crankR, legs };
}

// ---------- 3D 粒子（精灵池） ----------
class SpriteParticles {
  constructor(scene) {
    this.scene = scene;
    this.pool = [];
    this.active = [];
    this.textures = {
      smoke: softCircleTexture('228,232,238'),
      flame: softCircleTexture('255,155,47'),
      flameBlue: softCircleTexture('126,215,255'),
      dust: softCircleTexture('210,180,130'),
      splash: softCircleTexture('170,225,245'),
      confetti: null,
    };
  }

  _get(tex) {
    let s = this.pool.pop();
    if (!s) {
      // 构造时就带上 map，保证 USE_MAP 编译宏稳定，之后换贴图只是 uniform 变化
      s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.textures.smoke, transparent: true, depthWrite: false }));
      this.scene.add(s);
    }
    s.material.map = tex;
    s.visible = true;
    return s;
  }

  spawn(kind, x, y, z, opts = {}) {
    if (this.active.length > 420) return;
    const texName = kind === 'flame' && Math.random() > 0.45 ? 'flameBlue' : kind;
    const sprite = this._get(this.textures[texName] || this.textures.smoke);
    const p = {
      sprite, kind,
      x, y, z,
      vx: opts.vx ?? 0, vy: opts.vy ?? 0, vz: opts.vz ?? 0,
      life: 0,
      maxLife: opts.maxLife ?? 0.6,
      size: opts.size ?? 5,
      grow: opts.grow ?? 0,
    };
    this.active.push(p);
  }

  driftSmoke(x, z, vx, vz) {
    this.spawn('smoke', x, 2.5, z, {
      vx: vx * 0.12 + (Math.random() - 0.5) * 20,
      vy: 8 + Math.random() * 10,
      vz: vz * 0.12 + (Math.random() - 0.5) * 20,
      maxLife: 0.55 + Math.random() * 0.3,
      size: 4 + Math.random() * 3,
      grow: 22,
    });
  }

  boostFlame(x, z, angle) {
    const spread = (Math.random() - 0.5) * 0.6;
    const sp = 90 + Math.random() * 90;
    this.spawn('flame', x, 3.2, z, {
      vx: -Math.cos(angle + spread) * sp,
      vy: 4 + Math.random() * 8,
      vz: -Math.sin(angle + spread) * sp,
      maxLife: 0.2 + Math.random() * 0.12,
      size: 3.5 + Math.random() * 3,
    });
  }

  sandDust(x, z) {
    this.spawn('dust', x, 1.8, z, {
      vx: (Math.random() - 0.5) * 40,
      vy: 5 + Math.random() * 8,
      vz: (Math.random() - 0.5) * 40,
      maxLife: 0.5 + Math.random() * 0.3,
      size: 3.5 + Math.random() * 2.5,
      grow: 14,
    });
  }

  splash(x, z) {
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * TAU;
      const sp = 40 + Math.random() * 110;
      this.spawn('splash', x, 2, z, {
        vx: Math.cos(a) * sp,
        vy: 30 + Math.random() * 80,
        vz: Math.sin(a) * sp,
        maxLife: 0.5 + Math.random() * 0.4,
        size: 3 + Math.random() * 3,
      });
    }
  }

  confetti(x, z) {
    const colors = ['255,215,106', '255,107,94', '126,215,255', '105,180,94', '255,155,47'];
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * TAU;
      const sp = 50 + Math.random() * 160;
      const key = 'confetti_' + i % 5;
      if (!this.textures[key]) this.textures[key] = softCircleTexture(colors[i % 5]);
      const sprite = this._get(this.textures[key]);
      this.active.push({
        sprite, kind: 'confetti',
        x, y: 10, z,
        vx: Math.cos(a) * sp, vy: 60 + Math.random() * 130, vz: Math.sin(a) * sp,
        life: 0, maxLife: 1.4 + Math.random() * 0.8,
        size: 2.5 + Math.random() * 2, grow: 0,
      });
    }
  }

  update(dt) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.sprite.visible = false;
        this.pool.push(p.sprite);
        this.active.splice(i, 1);
        continue;
      }
      if (p.kind === 'splash' || p.kind === 'confetti') p.vy -= 260 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.5) p.y = 0.5;
      if (p.grow) p.size += p.grow * dt;
      const t = p.life / p.maxLife;
      const fade = t < 0.12 ? t / 0.12 : 1 - (t - 0.12) / 0.88;
      p.sprite.position.set(p.x, p.y, p.z);
      p.sprite.scale.setScalar(Math.max(0.1, p.size));
      p.sprite.material.opacity = Math.max(0, fade) * 0.85;
    }
  }
}

// ---------- 3D 场景主类 ----------
export class Scene3D {
  constructor(canvas, track) {
    this.canvas = canvas;
    this.track = track;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8fd4f0);
    this.scene.fog = new THREE.Fog(0x9fd8ee, 500, 2400);

    this.camera = new THREE.PerspectiveCamera(62, 1, 1, 6000);
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.camFwd = { x: 1, z: 0 }; // 平滑朝向：位置精确跟随，朝向滞后产生转向/漂移摆动
    this.fov = 62;
    this.shake = 0;
    // 追逐相机调参（可运行时调整）
    this.camTuning = {
      distBase: 58, distSpeed: 0.010,
      heightBase: 33, heightSpeed: 0.007,
      lookAhead: 30, lookY: 6,
      lateral: 2, // 小横向偏移，近似正后方的背身视角
    };

    // 灯光
    const hemi = new THREE.HemisphereLight(0xcfefff, 0xe8cf9a, 1.15);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff2dd, 1.6);
    sun.position.set(-500, 800, -300);
    this.scene.add(sun);

    this.particles = new SpriteParticles(this.scene);
    this.waterOffset = 0;
    this._buildWorld();
  }

  _buildWorld() {
    const track = this.track;
    const rng = mulberry32(20241212);

    // 1) 水面
    this.waterTex = waterTexture();
    this.waterTex.repeat.set(30, 30);
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(9000, 9000),
      new THREE.MeshLambertMaterial({ map: this.waterTex, color: 0x9fd4e8 })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(1800, 0, 1300);
    this.scene.add(water);

    // 2) 沙滩（内外两条，湿沙略深）
    const sandTex = sandTexture();
    sandTex.repeat.set(1, 1);
    const wetSand = new THREE.Mesh(
      buildRibbonGeometry(track, s => s.w + s.sand + 24, 0.55, 260),
      new THREE.MeshLambertMaterial({ color: 0xc9a877, map: sandTex })
    );
    this.scene.add(wetSand);
    const sand = new THREE.Mesh(
      buildRibbonGeometry(track, s => s.w + s.sand + 6, 0.8, 260),
      new THREE.MeshLambertMaterial({ color: 0xf3dcb0, map: sandTex })
    );
    this.scene.add(sand);

    // 3) 路面（带纹理：路缘 + 中央虚线）
    const roadTex = roadTexture();
    const road = new THREE.Mesh(
      buildRibbonGeometry(track, s => s.w - 1, 1.25, 48),
      new THREE.MeshLambertMaterial({ map: roadTex })
    );
    this.scene.add(road);

    // 4) 终点线棋盘格
    {
      const gate = track.gates[0];
      const smp = track.samples[gate.idx];
      const tex = checkerTexture();
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      const quad = new THREE.Mesh(
        new THREE.PlaneGeometry(14, smp.w * 2 - 2),
        new THREE.MeshLambertMaterial({ map: tex })
      );
      quad.rotation.x = -Math.PI / 2;
      quad.rotation.z = -Math.atan2(smp.ty, smp.tx);
      quad.position.set(smp.x, 1.45, smp.y);
      this.scene.add(quad);
    }

    // 5) 检查点门楼 + 终点大门
    for (let g = 0; g < track.gates.length; g++) {
      const gate = track.gates[g];
      const smp = track.samples[gate.idx];
      const isFinish = g === 0;
      const group = new THREE.Group();
      const poleMat = new THREE.MeshLambertMaterial({ color: isFinish ? 0xd83a2e : 0x35c7ff });
      const poleH = isFinish ? 30 : 24;
      for (const side of [1, -1]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.5, poleH, 6), poleMat);
        const lat = (smp.w + 5) * side;
        pole.position.set(smp.x + smp.nx * lat, poleH / 2 + 1.2, smp.y + smp.ny * lat);
        group.add(pole);
      }
      // 横梁横幅
      const bannerW = (smp.w + 5) * 2 + 4;
      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(3, isFinish ? 7 : 5, bannerW),
        new THREE.MeshLambertMaterial({ map: bannerTexture(isFinish) })
      );
      // 横幅方向与赛道垂直
      banner.position.set(smp.x, poleH + 1, smp.y);
      banner.rotation.y = -Math.atan2(smp.ty, smp.tx);
      group.add(banner);
      // 顶部三角旗串
      const flagN = 6;
      for (let f = 0; f < flagN; f++) {
        const lat = -bannerW / 2 + (f + 0.5) * (bannerW / flagN);
        const flag = new THREE.Mesh(
          new THREE.ConeGeometry(1.6, 4, 4),
          new THREE.MeshLambertMaterial({ color: f % 2 ? 0xffd76a : 0xff6b5e })
        );
        const fx = smp.x + smp.nx * lat;
        const fz = smp.y + smp.ny * lat;
        flag.position.set(fx, poleH + 6.5, fz);
        group.add(flag);
      }
      this.scene.add(group);
    }

    // 6) 泻湖小岛
    const islets = [
      { x: 1780, y: 1350, r: 130, palms: 4 },
      { x: 1450, y: 1150, r: 85, palms: 2 },
      { x: 2150, y: 1450, r: 95, palms: 3 },
      { x: 1050, y: 1500, r: 70, palms: 2 },
      { x: 2500, y: 1100, r: 75, palms: 2 },
      { x: 1500, y: 1650, r: 60, palms: 1 },
    ];
    for (const isl of islets) {
      // 水下浅滩晕
      const reef = new THREE.Mesh(
        new THREE.CircleGeometry(isl.r * 1.45, 20),
        new THREE.MeshLambertMaterial({ color: 0x2d9db5 })
      );
      reef.rotation.x = -Math.PI / 2;
      reef.position.set(isl.x, 0.15, isl.y);
      this.scene.add(reef);
      // 沙岛
      const mound = new THREE.Mesh(
        new THREE.SphereGeometry(isl.r, 18, 10),
        new THREE.MeshLambertMaterial({ color: 0xe5cd98 })
      );
      mound.scale.set(1, 0.16, 0.85);
      mound.position.set(isl.x, -2, isl.y);
      this.scene.add(mound);
      // 草地
      const grass = new THREE.Mesh(
        new THREE.SphereGeometry(isl.r * 0.7, 16, 8),
        new THREE.MeshLambertMaterial({ color: 0x69b45e })
      );
      grass.scale.set(1, 0.14, 0.8);
      grass.position.set(isl.x, 3.5, isl.y);
      this.scene.add(grass);
      // 棕榈
      for (let p = 0; p < isl.palms; p++) {
        const palm = makePalm(1.5 + rng() * 1.2, rng);
        palm.position.set(
          isl.x + (rng() - 0.5) * isl.r * 0.8,
          5,
          isl.y + (rng() - 0.5) * isl.r * 0.55
        );
        this.scene.add(palm);
      }
      if (rng() > 0.35) {
        const rock = makeRock(1.6, rng);
        rock.position.set(isl.x + (rng() - 0.5) * isl.r, 3, isl.y + isl.r * 0.3);
        this.scene.add(rock);
      }
      // 周边浮标
      for (let b = 0; b < 3; b++) {
        const a = rng() * TAU;
        const r = isl.r * 1.7 + rng() * 50;
        const buoy = new THREE.Mesh(
          new THREE.SphereGeometry(2.6, 8, 6),
          new THREE.MeshLambertMaterial({ color: 0xe33f2f })
        );
        buoy.position.set(isl.x + Math.cos(a) * r, 1.4, isl.y + Math.sin(a) * r);
        this.scene.add(buoy);
      }
    }

    // 7) 弯道警示箭头牌
    const arrowTex = arrowTexture();
    {
      let cooldown = 0;
      for (let i = 0; i < track.M; i++) {
        const s = track.samples[i];
        cooldown--;
        if (Math.abs(s.kappa) > 0.0042 && cooldown <= 0) {
          cooldown = 26;
          const outSide = s.kappa > 0 ? -1 : 1;
          for (let k = -1; k <= 1; k++) {
            const idx = (i + k * 6 + track.M) % track.M;
            const sm = track.samples[idx];
            const lat = (sm.w + 16) * outSide;
            const sign = new THREE.Mesh(
              new THREE.PlaneGeometry(14, 14),
              new THREE.MeshLambertMaterial({ map: arrowTex, side: THREE.DoubleSide })
            );
            sign.position.set(sm.x + sm.nx * lat, 8, sm.y + sm.ny * lat);
            // 面向来车方向
            sign.rotation.y = -Math.atan2(sm.ty, sm.tx) + Math.PI / 2 + (outSide === 1 ? Math.PI : 0);
            this.scene.add(sign);
            const post = new THREE.Mesh(
              new THREE.CylinderGeometry(0.5, 0.5, 8, 4),
              new THREE.MeshLambertMaterial({ color: 0x555555 })
            );
            post.position.set(sm.x + sm.nx * lat, 4, sm.y + sm.ny * lat);
            this.scene.add(post);
          }
        }
      }
    }

    // 8) 沙滩装饰
    for (let i = 0; i < track.M; i += 8) {
      const s = track.samples[i];
      if (rng() > 0.55 && s.sand > 30) {
        const side = rng() > 0.5 ? 1 : -1;
        const lat = (s.w + 16 + rng() * (s.sand - 24)) * side;
        const x = s.x + s.nx * lat, z = s.y + s.ny * lat;
        const pick = rng();
        let deco;
        if (pick < 0.5) deco = makePalm(1.3 + rng() * 1.1, rng);
        else if (pick < 0.78) deco = makeUmbrella(1.2 + rng() * 0.5);
        else deco = makeRock(1.2 + rng() * 0.9, rng);
        deco.position.set(x, 0.8, z);
        this.scene.add(deco);
      }
    }

    // 9) 云朵
    const cloudTex = softCircleTexture('255,255,255');
    for (let c = 0; c < 12; c++) {
      const cloud = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.75, depthWrite: false }));
      cloud.position.set(rng() * 4200 - 300, 220 + rng() * 160, rng() * 3200 - 200);
      cloud.scale.set(180 + rng() * 180, 60 + rng() * 50, 1);
      this.scene.add(cloud);
    }
  }

  // 竞速者模型注册（重复调用时先清理旧模型）
  addRacerMeshes(racers) {
    if (this.racerMeshes) {
      for (const m of this.racerMeshes) {
        this.scene.remove(m.group);
      }
    }
    this.racerMeshes = racers.map(r => {
      const model = buildPelicanBike(new THREE.Color(r.color));
      this.scene.add(model.group);
      return { racer: r, ...model, wingAnim: 0 };
    });
  }

  // 每帧同步
  sync(dt, playerRacer) {
    //  racer 位姿 + 动画
    for (const m of this.racerMeshes) {
      const car = m.racer.car;
      m.group.position.set(car.x, 2.1, car.y);
      m.group.rotation.y = -car.angle;
      // 转向侧倾（漂移时更夸张）
      const leanTarget = clamp(-car.steer * (0.25 + car.slideAmount * 0.5), -0.65, 0.65);
      m.lean.rotation.x = lerp(m.lean.rotation.x, leanTarget, 1 - Math.exp(-8 * dt));
      // 车轮转动
      const spin = car.speed * dt * 0.28;
      for (const w of m.wheels) w.rotation.z -= spin;
      // 翅膀扇动：氮气加速时张开扑动
      m.wingAnim += dt * (car.boosting ? 22 : car.drifting ? 10 : 4);
      const flapAmp = car.boosting ? 0.5 : car.drifting ? 0.35 : 0.12;
      const flapBase = car.boosting || car.drifting ? 0.5 : 0.1;
      for (const w of m.wings) {
        w.pivot.rotation.x = w.side * (flapBase + Math.sin(m.wingAnim) * flapAmp) * 0.8;
        // 漂移/冲刺时翅膀向外展开（抵消收拢角）
        const spread = (car.boosting || car.drifting) ? 0.25 : 0;
        w.pivot.rotation.y = w.side * (0.62 - spread);
      }
      // 踩踏：曲柄旋转 + 双腿 IK 跟随踏板
      if (m.crank) {
        const rho = -(car.pedalPhase || 0); // 曲柄角（与车轮同向感）
        m.crank.rotation.z = rho;
        for (const leg of m.legs) {
          const ang = rho + (leg.side > 0 ? 0 : Math.PI);
          const px = m.crankCenter.x + Math.cos(ang) * m.crankR;
          const py = m.crankCenter.y + Math.sin(ang) * m.crankR;
          const pz = leg.side * 2.1;
          // 鸟类膝关节向后弯（bendSign -1）
          const sol = solveKnee(leg.hipX, leg.hipY, px, py, leg.L1, leg.L2, -1);
          const kz = (leg.hipZ + pz) / 2;
          placeSegment(leg.thigh, leg.hipX, leg.hipY, leg.hipZ, sol.kx, sol.ky, kz);
          placeSegment(leg.shank, sol.kx, sol.ky, kz, sol.fx, sol.fy, pz);
          leg.foot.position.set(sol.fx, sol.fy + 0.45, pz);
        }
      }
      // 重置闪烁
      if (m.racer.flash > 0) {
        m.group.visible = Math.floor(m.racer.flash * 10) % 2 === 0;
      } else {
        m.group.visible = true;
      }
      // 落水下沉
      if (m.racer.splashing > 0) {
        m.group.position.y = 2.1 - (1.1 - m.racer.splashing) * 14;
      }
    }

    // 粒子
    this.particles.update(dt);

    // 水面流动
    if (this.waterTex) {
      this.waterTex.offset.x += dt * 0.008;
      this.waterTex.offset.y += dt * 0.005;
    }

    // 追逐相机：位置精确跟随（距离/俯角确定），朝向向量滞后平滑产生摆动
    if (playerRacer) {
      const car = playerRacer.car;
      const fx = Math.cos(car.angle), fz = Math.sin(car.angle);
      const speed = Math.abs(car.speed);
      const ct = this.camTuning;
      // 平滑朝向向量追赶车身朝向（转向/漂移时滞后 → 相机向外摆动）
      const rk = 1 - Math.exp(-5.5 * dt);
      this.camFwd.x = lerp(this.camFwd.x, fx, rk);
      this.camFwd.z = lerp(this.camFwd.z, fz, rk);
      const fl = Math.hypot(this.camFwd.x, this.camFwd.z) || 1;
      const ux = this.camFwd.x / fl, uz = this.camFwd.z / fl;
      const dist = ct.distBase + speed * ct.distSpeed;
      const height = ct.heightBase + speed * ct.heightSpeed;
      const lx = -uz * ct.lateral, lz = ux * ct.lateral;
      this.camPos.set(car.x - ux * dist + lx, height, car.y - uz * dist + lz);
      if (this.shake > 0) {
        this.camPos.x += (Math.random() - 0.5) * this.shake * 3;
        this.camPos.y += (Math.random() - 0.5) * this.shake * 2;
        this.shake = Math.max(0, this.shake - dt * 1.8);
      }
      this.camera.position.copy(this.camPos);
      this.camLook.set(car.x + ux * ct.lookAhead + lx * 0.6, ct.lookY, car.y + uz * ct.lookAhead + lz * 0.6);
      this.camera.lookAt(this.camLook);
      // 漂移侧倾
      const roll = car.drifting ? -car.steer * 0.06 : 0;
      this.camera.rotateZ(roll);
      // FOV 冲刺踢
      const targetFov = car.boosting ? 74 : 62;
      this.fov = lerp(this.fov, targetFov, 1 - Math.exp(-4 * dt));
      if (Math.abs(this.fov - this.camera.fov) > 0.05) {
        this.camera.fov = this.fov;
        this.camera.updateProjectionMatrix();
      }
    }
  }

  // 相机初始化就位（比赛开始瞬间避免飞越）
  snapCamera(playerRacer) {
    const car = playerRacer.car;
    const fx = Math.cos(car.angle), fz = Math.sin(car.angle);
    const ct = this.camTuning;
    this.camFwd.x = fx; this.camFwd.z = fz;
    const lx = -fz * ct.lateral, lz = fx * ct.lateral;
    this.camPos.set(car.x - fx * ct.distBase + lx, ct.heightBase, car.y - fz * ct.distBase + lz);
    this.camLook.set(car.x + fx * ct.lookAhead + lx * 0.6, ct.lookY, car.y + fz * ct.lookAhead + lz * 0.6);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
