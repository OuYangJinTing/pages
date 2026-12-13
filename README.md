# 🐦 Pelican Pages

浏览器里的 3D 鹈鹕竞速小游戏合集，通过 GitHub Pages 部署，点开即玩。

## 🏁 在线试玩

**https://ouyangjinting.github.io/pages/**

## 游戏

| 目录 | 游戏 | 说明 |
| --- | --- | --- |
| [`pelican-rush/`](pelican-rush/) | 鹈鹕竞速 · Pelican Rush | 3D 第三人称竞速，单文件 Three.js 实现，海岸环道漂移 + 氮气 |
| [`pelican-racer/`](pelican-racer/) | 鹈鹕环礁大奖赛 · Pelican Lagoon GP | 环礁堤道竞速，物理/渲染分层，纯 ES Modules 零依赖 |

两个子目录是各自独立的静态站点，直接被子路径访问，无需构建。

## 本地运行

```bash
python3 -m http.server 8000
# 打开 http://localhost:8000           （合集首页）
# 打开 http://localhost:8000/pelican-rush/
# 打开 http://localhost:8000/pelican-racer/
```

> `pelican-racer` 使用 ES Modules，必须通过 http(s) 访问；
> `pelican-rush` 是单文件版本，双击 `pelican-rush/index.html` 也能玩。

## 历史

本仓库由 [pelican-rush](https://github.com/OuYangJinTing/pelican-rush) 与
[pelican-racer](https://github.com/OuYangJinTing/pelican-racer) 两个仓库经
`git subtree` 合并而来，各自提交历史保留在对应子目录中。
