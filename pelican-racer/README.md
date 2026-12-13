# 鹈鹕环礁大奖赛 · Pelican Lagoon GP

浏览器里的 3D 竞速小游戏：骑自行车的鹈鹕，在环礁堤道上漂移竞速。卡丁车式追尾视角，类似 QQ 飞车的玩法。

## 🏁 在线试玩

**https://ouyangjinting.github.io/pages/pelican-racer/**

![类型](https://img.shields.io/badge/type-browser%20game-blue) ![依赖](https://img.shields.io/badge/runtime%20deps-zero-green)

## 运行

无需构建，任意静态服务器即可：

```bash
# 任选其一
npm start                  # python3 -m http.server 8321
python3 -m http.server 8321
npx serve .
```

然后浏览器打开 `http://localhost:8321`。

> 注意：必须通过 http(s) 访问（ES Modules 限制），直接双击 index.html（file://）无法运行。

## 玩法

- 绕环礁赛道 **3 圈**，与 3 只 AI 鹈鹕同场竞技。
- **必须按顺序通过全部检查点**（蓝色门楼），漏掉检查点冲线**不计圈**。
- 沙滩很慢；冲进泻湖会落水，被救援送回最近检查点——所以抄近路没有意义。

### 操作

| 按键 | 作用 |
|------|------|
| ↑ / W | 加速 |
| ↓ / S | 刹车 / 倒车 |
| ← → / A D | 转向 |
| Shift | 漂移（过弯按住，积攒氮气；漂够久松开触发小喷） |
| 空格 | 氮气冲刺 |
| R | 回到最近检查点 |
| Enter | 重新开局 |
| H | 打开/关闭操作说明 |
| Esc | 暂停 |

## 技术

- 纯浏览器 ES Modules，零运行时依赖（Three.js r180 已本地打包在 `vendor/`，离线可玩）。
- 物理 / 赛道 / 比赛逻辑是平面数学（`js/track.js` `js/car.js` `js/race.js` `js/ai.js`），浏览器与 node 通用；
  3D 只是渲染层（`js/scene3d.js`）。
- 原创赛道「鹈鹕环礁」由 Catmull-Rom 闭合样条生成：大直道、连续 S 弯、发卡弯、高速弯，
  路面宽度与沙滩缓冲带沿赛道变化。
- 防抄近路两重裁决：① 10 道检查点门按序触发，漏门冲线不计圈；② 离开沙滩落水即救援重置。
- 音效全部由 WebAudio 实时合成，无音频资源文件。

## 测试

```bash
npm test    # node 逻辑测试：物理 / 检查点顺序 / 防抄近路 / AI 整圈模拟
```
