// main.js — 入口：构建赛道、游戏实例、主循环
import { buildTrack } from './track.js';
import { Game } from './game.js';
import { AudioFX } from './audio.js';

const canvas = document.getElementById('game-canvas');
const minimap = document.getElementById('minimap');
const track = buildTrack();
const audio = new AudioFX();
const game = new Game(canvas, minimap, track, audio);
window.__game = game; // 调试钩子

document.getElementById('start-btn').onclick = () => game.start();
document.getElementById('restart-btn').onclick = () => game.restart();

window.addEventListener('resize', () => game._resize());

let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  game.update(dt);
  game.renderFrame(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
