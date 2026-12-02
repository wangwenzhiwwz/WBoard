# WBoard

> 现代化的无限画布思维导图与灵感白板（Mind Map & Infinite Whiteboard）

WBoard 是一款轻量、丝滑的融合型思维导图与自由白板 Web 应用，受 Whimsical / FigJam 启发，支持无感拖拽排版、多主题导图、彩色便签、待办列表卡片、多媒体嵌入、双向剪贴板互通以及自托管云同步。

---

## ✨ 核心特性

- **🧠 思维导图（Mind Map）**
  - 左右双向分支展开，支持多种导图配色主题与线条风格（曲线 / 折线 / 直线 / 虚线）
  - **Whimsical 风格无感拖拽**：支持同级排序/跨分支同级插入、子节点挂载、任意多选节点与主节点批量拖动合并，实时周围节点平滑让位与虚拟落点预览
  - 支持节点折叠/展开、Emoji 图标、标签、优先级、外链、附件媒体及一键整理排版
- **📝 彩色便签 & 列表清单**
  - 自适应高度纸张质感便签，支持 Markdown 富文本、点赞投票、标签、置顶/星标及右侧/下方快速连贴
  - 独立 **列表清单组件（List Card）**：支持待办清单（带进度条与完成度统计）、项目符号与编号列表，支持回车续行、空行退格删除
- **🎨 无限白板画布**
  - `Ctrl + 滚轮` 缩放画布、普通滚轮/空格拖拽平移、小地图（Minimap）快速导航、多轴智能对齐辅助线
  - 支持快速文本块、本地图片拖入/粘贴、YouTube / 视频卡片（16:9 等比缩放）、网站书签卡片与自由箭头连线
- **📋 强大剪贴板与 Whimsical 双向互通**
  - 全元素支持 `Ctrl+C / X / V` 复制、剪切、跨画板粘贴
  - 支持与 **Whimsical** 等大纲/导图工具双向互相粘贴（自动解析嵌套 HTML 列表与 Markdown/缩进大纲）
- **☁️ 导出与自托管云同步**
  - 支持导出 PNG、SVG、Markdown 大纲与 JSON 备份，支持自定义画板模板
  - 内置零依赖 Node.js 云同步服务（`server/`），通过口令即可在多设备间同步画板与模板

---

## 🛠️ 技术栈

- **前端**：React + TypeScript + Vite + Tailwind CSS v4 + Lucide Icons
- **后端同步服务**：Node.js 原生 HTTP 服务（零外部依赖）
- **部署**：Docker + Docker Compose + Nginx

---

## 🚀 快速开始

### 本地开发

```bash
# 安装依赖
npm install

# 启动开发服务器
npm run dev
```

### 生产构建

```bash
npm run build
```

### Docker 自托管部署

```bash
# 可选：自定义云同步口令（默认为 changeme）
export WBOARD_SYNC_PASSWORD=your_sync_password

docker compose up -d --build
```

启动后访问 `http://localhost:679` 即可使用。

---

## ⌨️ 常用快捷键

| 快捷键 | 说明 |
| --- | --- |
| `V` / `H` | 选择工具 / 抓手工具（或按住空格拖拽） |
| `M` / `S` / `K` / `T` / `L` / `C` | 思维导图 / 彩色便签 / 列表清单 / 文字 / 链接 / 连线 |
| `Tab` / `Enter` | 选中导图节点时，添加子节点 / 添加同级节点 |
| `Ctrl + 滚轮` | 以光标为中心缩放画布（`Ctrl + 0` 重置，`F` 适应画布） |
| `Ctrl + C / X / V` | 复制 / 剪切 / 粘贴元素（支持跨画板及 Whimsical 互通） |
| `Ctrl + D` / `Ctrl + A` | 快速复制选中元素 / 全选 |
| `Ctrl + Z` / `Ctrl + Shift + Z` | 撤销 / 重做 |

---

## 📄 开源协议

[MIT License](./LICENSE)
