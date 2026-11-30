# AgentVault · 多平台 Agent 资料库

**把各个 AI 助手产出的文件和长期记忆，收拢到一个你能用鼠标点开的地方。不用会知识库，不用敲命令行，不用注册账号。**

![AgentVault 总览界面](docs/screenshot-overview.png)

[English](README.md) · [简体中文](README.zh-CN.md)

更详细的玩法见 [使用说明.md](使用说明.md)。

---

## 界面预览

| 总览 — 归档状态一目了然，每日产出波浪图 | 我的资料库 — 项目和记忆变成书架上的书 |
|---|---|
| ![总览](docs/screenshot-overview.png) | ![资料库](docs/screenshot-library.png) |

| 全文搜索 — 搜每篇文档的内容 | 时间线 — 产出思维导图，点节点直接开文件 |
|---|---|
| ![搜索](docs/screenshot-search.png) | ![时间线](docs/screenshot-timeline.png) |

| Skill 注入 — 一键给 9 个 Agent 平台装上触发式技能 | 设置 — 界面语言与 5 套主题 |
|---|---|
| ![Skill 注入](docs/screenshot-skill-injection.png) | ![设置](docs/screenshot-settings.png) |

---

## 适合谁

- 你用**不止一个 AI 助手**（Claude Code、Cursor、WorkBuddy、Codex、Pi、DSH、Qoder、OpenCode、ZCode），想把它们产出的东西放一起；
- 你**不想为了记住这些东西去学 Obsidian、Git 或命令行**；
- 你希望文件留在**自己电脑或 U 盘**里，而不是某个云端；
- 你更习惯**点一点**，而不是敲命令。

如果你是天天泡在终端里的开发者，软件里也附带了命令行和 MCP 服务——但图形界面才是主角。

## 怎么用

1. **下载**对应系统的包（Windows / macOS / Linux），解压即用，无需安装。
2. 打开「**Skill 注入**」→「**开始全局搜索**」。软件会扫描你的电脑，找到已装的 AI 助手，一键把 `agent-vault` **触发式技能**装进去。
3. **照常干活。** 当你说「归档到本地资料库」时，Agent 会自动加载这个技能，直接知道资料库的绝对路径，把交付文件写进去。
4. 打开「**我的资料库**」就能看到一本本书。点书打开，点项目进去看里面还有什么。

软件会**自动按系统语言**显示中文或英文，也可以在「设置 → 界面语言」里随时切换。

### 触发语

装好的技能在这些说法下会自动触发：

- 「归档到本地资料库」「把这次的产物归档」
- 「保存到资料库」「存到 AgentVault」
- 「记一下：我喜欢用中文回复」（长期偏好、约定、事实）

技能文件里写死了资料库绝对路径和执行步骤，Agent 不用再到处找资料库在哪。写进 `CLAUDE.md` / `AGENTS.md` 的只是一个轻量入口标记块，用来提示 Agent 去加载技能，不再塞冗长规则。

> 软件移动位置后，请重新注入一次，刷新技能里的绝对路径。

## 功能

- **可视化书架**——项目和记忆变成书，点开即看，项目里面还能继续点进去；
- **触发式技能注入**——一键给 9 个 Agent 平台装上真正的自动触发 Skill（不止是记忆规则）；
- **全文搜索**——搜文档**内容**而不只是文件名，点结果直接跳到那一行；
- **内置 Markdown 编辑器**——带实时预览，不用另装编辑器；
- **导入长期记忆**——把其他平台的记忆拿过来，已有内容不会被覆盖；
- **时间线与思维导图**——按日期浏览产出记录，可编辑、可映射到文件；
- **每日产出波动图**——首页平滑波浪图展示每日产出量；
- **自动封面**——每本书离线生成封面；
- **绿色便携**——资料库就在软件旁边，整个文件夹拷到 U 盘就能带走；
- **进阶工具**——内置命令行 `av`、MCP 服务、Git 同步、5 套主题、Ctrl+K 命令面板、桌面快捷方式。

## 隐私

全部是本地纯文本文件。核心功能不需要账号、不联网、不上传。封面在本地生成；可选的 AI 封面只有你自己配置了才会运行。

## 下载与构建

| 系统 | 包 |
|---|---|
| Windows | [AgentVault-Setup.exe](https://github.com/huangyuyue798/AgentVault/releases/download/v1.0.0/AgentVault-Setup.exe)（安装包）或 [AgentVault-win32-portable.zip](https://github.com/huangyuyue798/AgentVault/releases/download/v1.0.0/AgentVault-win32-portable.zip)（便携版） |
| macOS | `dist/AgentVault-darwin/AgentVault.app`（正式使用请在 Mac 上用 `build/build-mac.sh` 重建） |
| Linux | `dist/AgentVault-linux/AgentVault` |

已发布版本：[v1.0.0 Releases](https://github.com/huangyuyue798/AgentVault/releases/tag/v1.0.0)。从源码构建：

```bash
npm install          # 需要 Node.js + npm
npm run build:win    # 或 build:mac / build:linux / build:all
```

图形界面无需安装运行时（已打包 Electron）。**软件内已内置 CLI 模式**：点标题栏 `>_ CLI` 按钮即可在软件里运行 `av` 命令，无需另外安装 Node.js。只有以独立脚本方式在外部终端调用 `av` / MCP 服务时，才需要本机安装 Node.js。

## 项目结构

```
AgentVault/
  src/core/     核心逻辑（路径/配置/平台适配/注入/归档/搜索）
  src/ui/       Electron 渲染层（图形界面）
  src/cli/      av 命令行工具
  src/mcp/      MCP 服务
  build/        三平台构建脚本
  assets/       应用图标
dist/           构建产物（不入库）
```

## 许可

[MIT](LICENSE)。第三方组件：marked（MIT）；可选 DreamLite 封面使用 CC BY-NC 4.0 模型权重，需自行获取。
