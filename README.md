<div align="center">

# 🎬 Obsidian Video Wallpaper

**全窗口动态壁纸引擎** — 视频 / 静态图片 / WebGL 着色器动效 / 点击火花

![Version](https://img.shields.io/badge/version-2.0.0-blue)
![Platform](https://img.shields.io/badge/platform-Desktop%20Only-lightgrey)
![License](https://img.shields.io/badge/license-MIT-green)

</div>

---

## ✨ 特性

| 壁纸类型 | 效果 | 是否需要底图 |
|---------|------|:----------:|
| 🌊 **水波纹** | 5 重涟漪叠加，正弦波位移映射 | ✅ |
| 🌧️ **下雨** | 60 条雨丝下落 + 网格水滴合并/滑落/折射 | ✅ |
| 🏞️ **河流流动** | 3 层 FBM noise 水流扭曲 + 水面闪烁 | ✅ |
| ❄️ **飘雪** | 150 粒子 4 层大小递进（远近失焦模拟） | ✅ |
| 🎬 **视频** | 本地视频文件播放 | ❌ |
| 🖼️ **静态图片** | Vault 内或本地图片 | ❌ |

### 附加效果
- ✨ **点击火花** — 在 Obsidian 任意位置点击，散出橙黄色火花粒子

---

## 📦 安装

### 方法一：BRAT（推荐）
1. 安装 [BRAT](https://obsidian.md/plugins?id=obsidian42-brat-plugin) 插件
2. `Cmd+P` → `BRAT: Add a beta plugin for testing`
3. 输入仓库地址：`https://github.com/moonfate00/obsidian-video-wallpaper`
4. 启用插件

### 方法二：手动安装
1. 下载 [最新 Release](https://github.com/moonfate00/obsidian-video-wallpaper/releases)
2. 解压到 `<vault>/.obsidian/plugins/obsidian-video-wallpaper/`
3. 重启 Obsidian，在设置 → 第三方插件中启用

---

## 🎮 使用方法

1. 打开 **设置 → 第三方插件 → Video Wallpaper**
2. 在「当前效果」下拉菜单中选择壁纸类型
3. 根据需要设置底图/视频路径、强度、速度等参数
4. 开启「点击火花」获得交互反馈

### WebGL 效果（水波纹/下雨/河流）
需要一张底图（Vault 内图片或本地 `file:///` 路径），着色器在底图之上叠加动效。

### 视频壁纸
支持路径格式：
- Vault 内路径：`videos/demo.mp4`
- 绝对路径：`/Users/.../video.mp4` 或 `file:///Users/.../video.mp4`

---

## 🏗️ 架构

```
EFFECT_REGISTRY          ← Map<string, EffectDef> 可扩展效果注册表
    ↓
applyWallpaper()         ← 统一路由：类型不变→刷新参数，类型变了→清理重建
    ↓
┌─ ShaderEngine          ← WebGL (GLSL ES 1.0) 水波纹/下雨/河流
├─ SnowEngine            ← Canvas 2D 粒子系统
├─ ClickSparkEngine      ← Canvas 2D 点击火花
└─ Video / Image         ← DOM 元素直接注入
```

所有壁纸元素通过 `position: fixed` 注入 `document.body`（z-index: -1），不干扰 Obsidian 任何交互。

---

## 🧩 添加新效果

WebGL 效果只需 3 步：

```javascript
// 1. 写 GLSL 片段着色器
const MY_FRAG = `...`;

// 2. 注册效果
registerEffect('myEffect', {
  name: '🔥 我的效果', type: 'webgl',
  description: '效果描述', needsImage: true,
});

// 3. 在 ShaderEngine._init() 的 fragMap 中添加映射
fragMap.myEffect = MY_FRAG;
```

---

## 📄 文件清单

```
obsidian-video-wallpaper/
├── manifest.json     ← 插件元数据
├── main.js           ← 核心代码（1042行，零依赖）
├── styles.css        ← 样式（115行）
├── README.md         ← 本文件
├── LICENSE           ← MIT 许可证
└── .gitignore
```

---

## 🔧 开发

```bash
# 克隆到本地
git clone https://github.com/moonfate00/obsidian-video-wallpaper.git

# 修改 main.js
# 无需构建！纯 JS，改完直接复制到 vault 的插件目录即可
```

---

## 📝 变更日志

| 版本 | 日期 | 变更 |
|------|------|------|
| v2.0.0 | 2026-07-01 | 重构为效果注册表架构，添加 WebGL 着色器（水波/下雨/河流）、雪花、静态图片模式 |
| v1.0.0 | 2026-07-01 | 初始版本：仅视频壁纸 + 音频切换 + 点击火花 |

---

<div align="center">

**如果觉得有用，欢迎 ⭐ Star！**

</div>
