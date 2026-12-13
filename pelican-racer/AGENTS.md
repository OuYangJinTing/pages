# AGENTS.md

## 项目结构

- `js/util.js` `js/track.js` `js/car.js` `js/race.js` `js/ai.js` —— 纯逻辑，浏览器 / node 通用，**禁止**在顶层引用 window/document。
- `js/scene3d.js` —— 3D 渲染层（Three.js r180，本地打包在 `vendor/`）。平面坐标 (x,y) 映射为 3D (x, 高度, z=y)；车模朝 +x 建，yaw = -angle。
- `js/game.js` —— 比赛主控（状态机 / 输入 / HUD / 碰撞 / 落水救援）。
- `js/audio.js` —— WebAudio 合成音效。
- `js/render.js` —— 仅 2D 小地图。
- `test/test-logic.js` —— node 逻辑测试。

## 验证命令

- `npm test` —— 逻辑测试，改物理/赛道/比赛逻辑后必跑。
- `python3 -m http.server 8321` 本地运行，浏览器打开 `http://localhost:8321`。
- 页面暴露 `window.__game` 调试钩子；可以用 `new AIController(track, {skill})` 接管玩家自动驾驶来截图验证视觉效果。

## 注意事项

- 修改 `car.js` 的 TUNE 或 `track.js` 的速度曲线模型时保持同步：AI 速度曲线依赖转向角速度约束（OMEGA ≈ TURN_RATE × 0.88）。
- 追逐相机：位置由「平滑朝向向量」确定性计算（camFwd），不要改回对位置做指数平滑 —— 高速时滞后量 = 速度/平滑率，会把设计俯角（约 30°）拉成几乎平视。重生/重置时调用 `snapCamera` 避免相机飞越。
- 不要在 Three.js 材质上每帧设置 `needsUpdate = true`（触发 shader 重编译，会崩 GPU 进程）。粒子精灵构造时就带 map，之后只换 uniform。
- `addRacerMeshes` 会在重开局时重复调用，新增 racer 网格前必须先清理旧模型。
