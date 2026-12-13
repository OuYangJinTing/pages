// audio.js — WebAudio 合成音效：引擎、漂移、氮气、水花、提示音，无外部资源
export class AudioFX {
  constructor() {
    this.ctx = null;
    this.engineNodes = null;
    this.driftNode = null;
    this.boostNode = null;
    this.enabled = true;
  }

  // 必须在用户手势后调用
  init() {
    if (this.ctx) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      this.noiseBuf = this._makeNoiseBuffer();
    } catch (e) {
      this.enabled = false;
    }
  }

  _makeNoiseBuffer() {
    const len = this.ctx.sampleRate * 1;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  // ---- 引擎声（持续，按速度变调）----
  startEngine() {
    if (!this.ctx || this.engineNodes) return;
    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    const osc2 = this.ctx.createOscillator();
    osc2.type = 'square';
    const gain = this.ctx.createGain();
    gain.gain.value = 0.0;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    osc1.connect(lp); osc2.connect(lp);
    lp.connect(gain); gain.connect(this.master);
    osc1.start(); osc2.start();
    this.engineNodes = { osc1, osc2, gain, lp };
  }

  updateEngine(speed, throttle, boosting) {
    if (!this.engineNodes) return;
    const t = this.ctx.currentTime;
    const rpm = 55 + Math.abs(speed) * 0.16 + (boosting ? 40 : 0);
    this.engineNodes.osc1.frequency.setTargetAtTime(rpm, t, 0.05);
    this.engineNodes.osc2.frequency.setTargetAtTime(rpm * 1.5 + 3, t, 0.05);
    const vol = throttle ? 0.055 : 0.03;
    this.engineNodes.gain.gain.setTargetAtTime(vol, t, 0.08);
    this.engineNodes.lp.frequency.setTargetAtTime(500 + Math.abs(speed) * 1.4, t, 0.1);
  }

  stopEngine() {
    if (!this.engineNodes) return;
    const { osc1, osc2, gain } = this.engineNodes;
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    setTimeout(() => { try { osc1.stop(); osc2.stop(); } catch (e) {} }, 300);
    this.engineNodes = null;
  }

  // ---- 漂移摩擦声 ----
  setDrift(on) {
    if (!this.ctx) return;
    if (on && !this.driftNode) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2400;
      bp.Q.value = 1.4;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.06;
      src.connect(bp); bp.connect(gain); gain.connect(this.master);
      src.start();
      this.driftNode = { src, gain };
    } else if (!on && this.driftNode) {
      const { src, gain } = this.driftNode;
      gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      setTimeout(() => { try { src.stop(); } catch (e) {} }, 200);
      this.driftNode = null;
    }
  }

  // ---- 氮气喷射声 ----
  setBoost(on) {
    if (!this.ctx) return;
    if (on && !this.boostNode) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 500;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.09;
      src.connect(lp); lp.connect(gain); gain.connect(this.master);
      src.start();
      lp.frequency.setTargetAtTime(2600, this.ctx.currentTime, 0.35);
      this.boostNode = { src, gain, lp };
    } else if (!on && this.boostNode) {
      const { src, gain } = this.boostNode;
      gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06);
      setTimeout(() => { try { src.stop(); } catch (e) {} }, 250);
      this.boostNode = null;
    }
  }

  // ---- 一次性音效 ----
  _beep(freq, dur, type = 'sine', vol = 0.18, when = 0) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain); gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  countBeep(final = false) {
    this._beep(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.15);
  }

  checkpoint() {
    this._beep(660, 0.1, 'sine', 0.14);
    this._beep(990, 0.14, 'sine', 0.12, 0.07);
  }

  lapDone() {
    this._beep(523, 0.12, 'triangle', 0.16);
    this._beep(784, 0.2, 'triangle', 0.16, 0.1);
  }

  invalid() {
    this._beep(180, 0.3, 'sawtooth', 0.15);
    this._beep(140, 0.35, 'sawtooth', 0.13, 0.12);
  }

  splash() {
    if (!this.ctx) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, this.ctx.currentTime);
    lp.frequency.exponentialRampToValueAtTime(300, this.ctx.currentTime + 0.5);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.25, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.55);
    src.connect(lp); lp.connect(gain); gain.connect(this.master);
    src.start();
    src.stop(this.ctx.currentTime + 0.6);
  }

  finish() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => this._beep(f, 0.35, 'triangle', 0.16, i * 0.13));
  }
}
