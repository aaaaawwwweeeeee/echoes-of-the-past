# 旧日回声（某年今日的你）

> 一个本地优先的个人日记应用：写日记、记录情绪、回看“那年今日”，并把某一年（或某一天）的日记还原成一个“过去的自己”，和 TA 聊聊现在的事。

A local-first personal diary app with mood tracking, memory-aware AI emotion analysis, and a "past self" you can talk to — built with React + Express + Node.js built-in SQLite. Your data never leaves your computer unless you explicitly configure a model service.

## 功能特性

- **写日记 & 情绪记录**：手动标记最多 3 个心情（喜悦、满足、感激、期待、平静、迷茫、疲惫、焦虑、孤独、难过、愧疚、愤怒），也可以留空让 AI 判断。
- **有记忆的深度情绪分析**：保存或重新分析时，自动挑选相关的过往日记（往年今日、内容/情绪有呼应的旧日记、最近几篇）交给模型，输出：
  - 主导情绪占比、综合心情分（0–100）、一句话概括、关键词、语气；
  - **给此刻的你**：一段 2–4 句、像深夜朋友回消息一样自然有温度的安慰与分析；
  - **记忆里的回声**：把今天的心情和过去对照，指出反复出现的主题、变化或往年今日的呼应（没有明显联系时留空，不硬凑）。
- **那年今日**：写日记时侧栏自动显示往年同月同日的日记，可直接进入和那时的自己对话。
- **回看**：统计卡片、心情曲线、关键词与情绪筛选、按月分组的日记列表。
- **封存规则**：只有**今天**的日记可以重新分析或修改；过去的日记保存后自动封存，只能回看、对话或删除（需二次确认）。
- **和过去的自己对话**：按年份选择“2024 年的你”等，或从某篇日记进入某一天。系统先从日记生成人物画像（在意的事、放不下的事、当时的近况、原文摘句等），再结合当时的处境、情绪和真实记忆自然回话——**不会刻意模仿口头禅**，也不会写动作/神态描写。对话记录自动保存。
- **二次确认弹窗**：保存日记、补记封存、重新分析、删除、切换对话对象、开启新对话、发送消息、保存设置、测试连接、导出/导入、载入示例、清空数据等操作都会先弹出确认框。
- **离线可用**：不配置大模型也能完整使用（本地情绪词典 + 离线模拟对话），界面会明确标注“本地分析 / 离线模拟”；配置失败时也会自动降级并说明原因。
- **隐私优先**：数据存本机 SQLite，服务默认只监听 `127.0.0.1` 并校验来源；没有账号、云端同步或统计埋点。详见 [SECURITY.md](SECURITY.md)。

## 一键启动

需要先安装 [Node.js](https://nodejs.org/) **22.13 或更高版本**（推荐 24 LTS）。首次启动会自动安装依赖、构建页面并打开浏览器，之后再次双击即可直接启动。

| 系统 | 方式 |
| --- | --- |
| Windows | 双击项目根目录的 `start.bat` |
| macOS | 双击 `start.command`（首次可能需要在「系统设置 → 隐私与安全性」中允许；或在终端运行 `./start.sh`） |
| Linux | 在项目目录运行 `./start.sh` |

启动后打开 <http://localhost:8787>。关闭终端窗口或按 `Ctrl+C` 即可停止服务。首次启动会自动载入一组虚构的 2023–2025 年示例日记（14 篇），可在「设置 → 清空全部数据」中一键清空。

> 从旧版本更新后，如果修改了前端代码，请重新执行 `npm run build` 再启动。

## 手动启动与开发

```bash
npm install        # 安装依赖
npm run build      # 构建前端（输出到 dist/）
npm start          # 启动服务，默认 http://localhost:8787
```

开发模式（后端 + Vite 热更新）：

```bash
npm run dev        # 前端 http://localhost:5173，API 代理到 8787
npm run typecheck  # TypeScript 类型检查
```

## 配置大模型

不配置也能用；配置后会获得更细腻的情绪分析、安慰文字、人物画像和对话。支持任何 OpenAI 兼容的 `POST /chat/completions` 接口，两种配置方式任选其一：

**1）在页面右上角「设置」里填写**（保存到本机 `data/settings.json`）

- **Base URL**：如 `https://api.deepseek.com/v1`
- **模型名称**：如 `deepseek-chat`
- **API Key**：仅保存在本机；本地 Ollama 地址无需填写

内置预设：DeepSeek、OpenAI、Kimi、智谱 GLM、Ollama 本地。填写后可以点「测试连接」验证。

**2）通过环境变量 / `.env`**

复制 `.env.example` 为 `.env` 后填写（`.env` 已被 Git 忽略），或直接在终端设置环境变量（优先级高于设置页中的 Key）：

| 变量 | 说明 | 示例 |
| --- | --- | --- |
| `LLM_BASE_URL` | OpenAI 兼容接口地址 | `https://api.deepseek.com/v1` |
| `LLM_API_KEY` | API Key（本地 Ollama 可留空） | `sk-...` |
| `LLM_MODEL` | 模型名 | `deepseek-chat` |
| `PORT` | 服务端口，默认 `8787` | `8787` |
| `HOST` | 监听地址，默认 `127.0.0.1` | `127.0.0.1` |
| `ALLOW_REMOTE` | 设为 `1` 允许局域网/其他设备访问（高风险，见下文） | `0` |
| `OPEN_BROWSER` | 设为 `1` 启动后自动打开浏览器（一键脚本已自动设置） | `0` |

### 使用本地 Ollama（推荐）

```bash
LLM_BASE_URL=http://localhost:11434/v1 LLM_MODEL=qwen3.5:0.8b npm start
```

Qwen3 / Qwen3.5 等属于思考模型，默认会先输出很长的思考过程，容易耗尽输出长度，表现为“连接成功但分析失败（模型返回内容为空）”。在设置页保持勾选 **「关闭 Ollama 思考模式」**（默认开启）后，应用会对 Ollama 传入 `reasoning_effort: "none"` 跳过思考，更快也更稳定。

> 小模型（如 0.8B）输出 JSON 和文风不稳定，应用做了容错解析与自动降级；想要更自然、准确的安慰与对话，建议使用 4B/8B 以上的本地模型或在线模型。

## 使用说明

1. **今天**：选择日期（可补记过去日期），写正文，选择心情（可选），点「保存并分析情绪」，确认弹窗后保存。右侧会立刻展示情绪分析、“给此刻的你”和“记忆里的回声”，以及“那年今日”。
2. **回看**：查看统计、心情曲线，按关键词或情绪筛选。今天的日记可「重新分析情绪」；过去日期的日记显示“已封存 · 不可修改或重新分析”，仅保留对话与删除。
3. **对话**：从左侧选择某个时期的自己，或在回看/今天页点击「和那时的自己聊聊」。发送消息和切换对象等操作都有确认弹窗；对话记录保存在左侧，可继续或删除。
4. **设置**：配置模型、测试连接、导出/导入 JSON 备份、载入示例日记、清空全部数据。

## 隐私与安全

- **本地存储**：日记、对话、人物画像保存在 `data/past-self.db`（SQLite，表 `entries`、`conversations`、`personas`、`meta`；使用 Node.js 内置 `node:sqlite`，无需额外依赖）。模型设置与 API Key 保存在 `data/settings.json`。
- **默认仅本机可访问**：服务绑定 `127.0.0.1`，并校验 API 的 `Host` 与 `Origin`，阻止外部网页跨站读取或 DNS rebinding。**不要**把端口直接暴露到公网；应用没有登录鉴权，如确需局域网访问才设置 `ALLOW_REMOTE=1` 并自行承担风险。
- **减少外发**：不配置大模型或使用本地 Ollama 时，数据不会离开本机。配置在线模型后，保存/重新分析日记、生成画像、对话和测试连接时会把相关文本发送给你填写的模型服务。
- **开源发布安全**：`data/`、`*.db`、`*.bak`、`.env` 已被 `.gitignore` 忽略；示例日记为虚构内容。`npm install` 时会自动安装本地 Git 钩子（也可以手动执行 `npm run hooks:install`）：之后每次 `git commit` 会检查暂存区，`git push` 会检查工作区、已跟踪文件与提交历史，一旦发现 `data/`、数据库、`.env`、密钥或本机用户路径就会**直接阻止提交/推送**。

  推送前也可以手动检查：

  ```bash
  npm run check:secrets
  git status
  git ls-files | grep -E '^(data|dist|node_modules)/' || echo "没有本地数据被跟踪"
  ```

  确认待提交列表中没有 `data/`、`.env` 或真实日记/密钥。**不要**使用 `git add -f data/` 这类强制添加命令。完整说明、数据外发范围、误提交后的处理方式见 [SECURITY.md](SECURITY.md)。
- **旧版本数据迁移**：如果目录中存在旧版的 `data/db.json`，首次启动会自动迁移进 SQLite，并将旧文件重命名为 `data/db.json.migrated-<时间戳>.bak` 备份。设置页可随时导出/导入 JSON 备份。

## 项目结构

```
start.bat / start.sh / start.command   一键启动脚本（Windows / Linux·macOS / macOS 双击）
server/
  index.js      Express 接口、本机访问校验、静态资源服务、.env 读取与自动打开浏览器
  store.js      SQLite 存储（entries / conversations / personas / meta）、旧 JSON 自动迁移、模型配置
  llm.js        OpenAI 兼容接口调用、Ollama 思考模式开关、结构化输出与容错 JSON 解析
  analyze.js    相关记忆筛选、情绪词典、本地分析、AI 深度分析与安慰段落
  persona.js    时期列表、人物画像生成（AI / 本地）与缓存
  chat.js       扮演过去的自己生成回复（AI / 离线模拟）
  seed.js       虚构示例日记
src/
  App.tsx       顶部导航与四个页面切换
  components/   今天、回看、对话、设置、确认弹窗及共用组件
  emotions.ts   情绪定义、心情分与日期工具
  api.ts        前端接口封装
  styles.css    纸张质感的界面样式
scripts/
  check-secrets.mjs   开源/推送前的隐私与密钥扫描脚本
data/           运行时生成的本地数据（已被 Git 忽略，不会进入仓库）
```

## 常见问题

- **模型测试连接成功，但分析情绪失败？** 多为 Ollama 思考模型耗尽输出长度导致，请确认设置页已勾选「关闭 Ollama 思考模式」；其他情况界面会在分析卡片下方显示具体降级原因，应用也会自动回退到本地分析。
- **端口被占用？** 使用 `PORT=8790 npm start`（Windows PowerShell：`$env:PORT=8790; npm start`）或修改 `.env`。
- **启动报 `node:sqlite` 相关错误？** 请升级到 Node.js 22.13+（推荐 24 LTS）。
- **如何彻底删除数据？** 在「设置 → 清空全部数据」，或停止服务后删除 `data/` 目录。
- **AI 的安慰和分析可靠吗？** 它们由模型生成，仅用于自我记录与反思，不构成心理、医疗或法律建议。

## 贡献

欢迎提交 Issue 和 Pull Request。提交前请：

1. 运行 `npm run typecheck` 和 `npm run build` 确认通过；
2. 运行 `npm run check:secrets` 并检查 `git status`，确保没有把 `data/`、`.env`、真实日记或密钥带入提交；
3. 描述改动时不要附带个人隐私信息。

## 许可与免责声明

本项目基于 [MIT License](LICENSE) 开源。你可以自由使用、修改和分发，但需保留版权与许可声明。

情绪分析、安慰文字与“和过去的自己对话”均由程序或 AI 模型生成，可能不准确或不符合你的真实情况，仅用于个人记录与自我对话，不构成心理、医疗、法律或投资建议。如果你正经历严重情绪困扰，请及时向专业人员或可信赖的人求助。
