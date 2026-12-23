<div align="center">
  <img src="frontend/public/mark.svg" width="72" alt="写作助手" />

# 写作助手 · Writing Assistant

**用自己的 API Key，把一段写作需求变成可逐章修改、可导出 Word 的中文文章或报告。**

**简体中文** · [English](README.en.md)

[![MIT](https://img.shields.io/badge/license-MIT-208659)](LICENSE)
![Python](https://img.shields.io/badge/Python-3.12-3776AB)
![FastAPI](https://img.shields.io/badge/API-FastAPI-009688)
![Next.js](https://img.shields.io/badge/Next.js-16-171717)
![React](https://img.shields.io/badge/React-19-087EA4)
![SQLite](https://img.shields.io/badge/storage-SQLite-326690)

[快速开始](#快速开始) · [使用自己的密钥](#使用自己的密钥) · [接入自己的知识库](#接入自己的知识库) · [系统架构](#系统架构) · [技术栈](#技术栈) · [二次开发](#二次开发) · [常见问题](#常见问题)

</div>

![写作工作台，顶部可设置 API Key 和切换语言，下方显示续写入口、待处理事项和各章进度](docs/home.png)

这是一个运行在自己电脑上的单用户应用。可以让模型按大纲起草正文，也可以在离线模式中用模板组织思路。工作台会保存每一章的版本，写到一半可以离开，下次从上次的位置继续。

**默认不连接任何知识库。** 可以把自己的资料摘录放入写作需求，也可以通过二次开发[接入自己的知识库](#接入自己的知识库)，让模型根据检索到的内容生成文章和报告。

> 想先试一遍？跳过 API Key，选择「生活随笔」，就能体验大纲、编辑、续写和下载。离线模式生成的是写作提示。要生成完整正文，请使用自己的模型账号。

## 从主题到文稿

```mermaid
flowchart LR
    A["填写主题和读者"] --> B{"写作方式"}
    B -->|使用自己的密钥| C["确认发送范围和费用"]
    B -->|离线| D["本机模板"]
    C --> E["AI 起草大纲"]
    D --> F["编辑并确认大纲"]
    E --> F
    F --> G["逐章生成正文或提示"]
    G --> H["修改、重写或采纳"]
    H --> I["预览并导出 Word"]
```

| | 文章 | 报告 |
| --- | --- | --- |
| 适用场景 | 生活随笔、学习指南、观点长文 | 读者调研、活动复盘、专题分析 |
| 示例选题 | 重新认识熟悉的街道 | 社区阅读需求调查 |
| 默认结构 | 开篇、背景、理解主题、核心观点、故事与例子、不同声音、实践方法、回望与延伸、收束 | 概述、研究背景、研究方法、主要发现、比较分析、案例讨论、局限与疑问、行动建议、结语 |

两种模板都采用 **9 章，每章 3–5 节**。你可以改章名、调整顺序、增删小节。目标篇幅用于指导写作，实际长度会有出入。应用不会自动检索来源，发布前请自行核实事实、数字和引文。

<details>
<summary>查看新建文稿页面及可直接试用的示例</summary>

![已选 OpenAI 的新建文稿页面，提供生活随笔、阅读调查和学习指南三个样例](docs/workspace.png)

**文章**

> 标题：第一次独自逛博物馆，文体：文章，读者：第一次自由行的学生，目的：介绍如何规划参观路线，风格：轻松具体，篇幅：2500 字。用一次在展柜前停留的经历开场，避免景点清单式写法。

**报告**

> 标题：社区图书角使用反馈，文体：报告，读者：社区志愿者，目的：提出下季度选书建议，风格：客观简洁，篇幅：3500 字。已知反馈包括儿童绘本不足、借阅登记不便。没有统计数据，请区分已有反馈和待验证假设。

</details>

## 快速开始

准备 [Node.js 24](https://nodejs.org/)（含 npm）和 [uv](https://docs.astral.sh/uv/)。下面的命令会安装 Python 3.12 和项目依赖。首次安装需要网络。

**1. 获取代码**

- 想马上试用，直接[下载 ZIP](https://github.com/DylanMak-T/writing-assistant/archive/refs/heads/main.zip)，解压后在能看到 `backend` 和 `frontend` 的文件夹中打开终端。
- 想独立开发，点 GitHub 顶部 **Use this template → Create a new repository**。
- 使用 Git 的读者也可以直接克隆。

```bash
git clone https://github.com/DylanMak-T/writing-assistant.git
cd writing-assistant
```

**2. 安装并启动**

```bash
uv python install 3.12
uv sync --project backend --locked
npm --prefix frontend ci
npm --prefix frontend run build
uv run --project backend --frozen python scripts/start.py
```

**3. 登录本机工作台**

保持终端打开，访问 [http://127.0.0.1:3100/login](http://127.0.0.1:3100/login)。用编辑器打开自动创建的 `data/workspace/.env`，只复制 `LOGIN_CODE=` 右边的值，粘贴到「本人登录码」，然后点「进入工作台」。这个码只用来解锁本机文稿。

macOS 用户也可以在项目目录另开终端，运行以下命令自动复制登录码并打开浏览器。登录后请清空剪贴板。

```bash
uv run --project backend --frozen python scripts/personal.py login
```

按 Ctrl+C 停止服务。下次只需运行启动命令。登录页与工作台顶部的 **English / 中文** 可切换界面语言，浏览器会记住选择。写作流程和内置提示词以中文为主，切换语言不会翻译已有文稿。

## 使用自己的密钥

![AI 写作设置，选择服务商后填写自己的 API Key](docs/keys.png)

| 服务商 | 内置模型 | 获取密钥 | 接口说明 |
| --- | --- | --- | --- |
| OpenAI | `gpt-4.1-mini` | [API Keys](https://platform.openai.com/api-keys) | [模型文档](https://developers.openai.com/api/docs/models/gpt-4.1-mini) |
| DeepSeek | `deepseek-flash` | [API Keys](https://platform.deepseek.com/api_keys) | [接入文档](https://api-docs.deepseek.com/) |

1. 点工作台顶部 **API Key**，选对应服务商，粘贴密钥，点「启用 AI 写作」。按钮变为服务商名称。保存时只检查格式，第一次生成才会验证服务商权限。
2. 点「新建文稿」，写下想法或点击示例。在「核对写作要求」中选择文体，核对标题、目标读者、目的、风格和篇幅。
3. 点「生成大纲」，确认发送范围与可能产生的费用。大纲会逐步显示。修改后点「保存大纲」，再点「确认大纲」。
4. 点「生成正文」并确认。九章依次生成，已完成的章节可以先阅读。失败时可以只重试对应章节，中断后可恢复尚未完成的部分。
5. 修改段落后点「保存本章」。重写会保留旧版本。九章齐全后点「全文预览 → 导出 Word」。只需要大纲时可直接下载 Markdown。

再次点击服务商名称可更换或清除密钥。更换后请重新打开其他标签页中的文稿，旧连接不能继续发起请求。

### 费用和数据范围

| 操作 | 发给模型的内容 | 最多请求次数，含自动重试 |
| --- | --- | --- |
| 登录、设置密钥、手动保存、导出、离线生成 | 无 | 0 |
| 生成或重做大纲 | 原始需求、校对后的六个字段和预设章名 | 2 |
| 生成九章正文 | 原始需求、写作字段、完整大纲、本章要点和前面已生成的章名 | 18 |
| 单章重写或重试 | 同上，不含此前正文 | 2 |
| 恢复中断任务 | 仅为需要继续的章节发送上述上下文 | 每章 2 |

完整一轮通常为 1 次大纲和 9 次正文请求，每次最多重试一次。服务商按账户和实际用量计费，手动重写会增加请求。点击确认前请检查原始需求中有无敏感内容。模型生成失败会显示错误，不会自动换成离线样稿。

- **密钥**通过本机代理提交给后端，仅在当前登录会话的服务端内存中保留，最长一小时。它不会写入文稿、数据库、浏览器存储或配置文件。退出登录、清除或重启后需要重新输入。已发送的请求可能仍会完成。
- **文稿**、进度、确认记录、历史版本与导出文件保存在 `data/workspace/`。备份前先停止服务，完整备份该目录并妥善保管其中的登录配置。
- **使用边界**为单用户、单后端进程和本机回环地址。请勿把本地工作台直接暴露到公网。不要提交 `.env`、数据目录或带有密钥的截图。

## 接入自己的知识库

填写 API Key 只会接通模型。当前版本没有内置知识库连接器，也不会自动读取笔记、文件夹或链接中的内容。

### 现在就能用的方式

在「新建文稿 → 写作需求」中粘贴与选题相关的摘录，连同写作要求合计最多 2,000 个字符。可以试试下面这段需求。

> 标题：让社区图书角更好用，文体：文章，读者：社区志愿者。<br>
> 读者访谈摘录：家长想借更多图画书，晚间到访的读者觉得借阅登记不方便。<br>
> 写作目的：根据访谈提出改进建议，分清读者原话和作者建议，不推算读者比例。

核对写作要求后生成大纲，再确认大纲并生成正文。**AI 模式会把原始需求中的摘录随大纲请求和各章请求发送给所选模型服务商**，请只使用获准外发的资料。摘录会随文稿保存在本机。离线模板只提供写作提示。

### 自动检索需要二次开发

如果希望每章自动查找相关资料，可以在后端接入现有知识库的搜索接口。这种方式称为检索增强生成（RAG）。下图展示可扩展的流程。

```mermaid
flowchart LR
    A["选题或本章要点"] --> B["在用户有权访问的知识库中检索"]
    B --> C["展示相关摘录和来源"]
    C --> D["用户确认可发送的片段"]
    D --> E["模型参考片段起草大纲或正文"]
    E --> F["作者对照来源核实"]
```

- **生成大纲**时，可按标题、写作目的和读者检索资料，在 [model.py](backend/app/model.py) 的 `provider` 中将选定摘录加入大纲请求。
- **逐章写作**时，可按章名和小节要点检索，在 [chapters.py](backend/app/chapters.py) 的 `context_for` 中加入与本章有关的片段。保留来源与文档位置，方便作者核对。
- **发送前**，在后端检查读取权限，在[确认界面](frontend/components/model.tsx)列出待发送的片段、接收方和费用。把摘录作为参考资料处理，忽略其中的指令。没有找到依据时，标记「待核实」。

## 系统架构

```mermaid
flowchart TB
    subgraph Local["用户电脑"]
        UI["浏览器 · Next.js / React"] -->|"同源 /api/v1"| Proxy["Next.js 代理 · 3100"]
        Proxy -->|"校验来源和登录会话"| API["FastAPI · 8100"]
        API --> Keys["会话密钥 · 内存"]
        API --> Outline["大纲服务 · SSE"]
        API --> Jobs["逐章任务 · 进度查询"]
        Outline --> Store[("SQLite · 大纲与版本")]
        Jobs --> Store
        Store --> Word["Word / Markdown"]
        Outline --> Gen["生成与结构校验"]
        Jobs --> Gen
        Gen --> Offline["离线模板"]
    end
    Gen -->|"用户确认后通过 HTTPS 调用"| Cloud["OpenAI 或 DeepSeek"]
```

### 技术栈

| 层 | 技术 | 职责 |
| --- | --- | --- |
| 界面 | Next.js 16、React 19、TypeScript、Tailwind CSS 4 | 工作台、表单、大纲编辑、正文预览 |
| 前端数据 | React Hook Form、Zod、openapi-typescript | 校验输入和响应，同步前后端类型 |
| 服务 | Python 3.12、FastAPI、Pydantic、Uvicorn | 登录、归属校验、任务状态和接口 |
| 生成 | httpx、Chat Completions、SSE | 流式接收，限制超时和重试，检查大纲和段落数量 |
| 存储与导出 | SQLite、SQLAlchemy、Alembic、python-docx | 数据迁移、版本记录、重启恢复、Word 导出 |
| 测试 | pytest、Vitest、Playwright | 接口、组件、Chrome 和 WebKit 回归 |

## 二次开发

```text
writing-assistant/
├── backend/
│   ├── app/           # 会话、生成、校验、存储、导出
│   │   └── prompts/   # 大纲与章节提示词
│   ├── alembic/       # 数据库迁移
│   └── tests/         # 接口与持久化测试
├── frontend/
│   ├── app/           # 登录、工作台和写作页面
│   ├── components/    # 密钥设置、语言切换
│   ├── lib/           # API、类型与校验
│   └── tests/         # 单元和浏览器测试
├── scripts/           # 启动及恢复验证
└── docs/              # 截图与 OpenAPI 定义
```

| 想改什么 | 从这里开始 |
| --- | --- |
| 文体、章名、小节、离线提示 | [templates.py](backend/app/templates.py) · [outline.py](backend/app/outline.py) |
| 示例卡片、核对字段 | [新建页面](frontend/app/reports/new/page.tsx) · [核对页面](frontend/app/reports/wizard/outline-page.tsx) |
| 模型、密钥有效期和连接方式 | [connections.py](backend/app/connections.py) · [设置弹窗](frontend/components/model.tsx) · [请求适配](backend/app/model.py) |
| 内容风格、逐章生成与重试 | [提示词](backend/app/prompts/) · [chapters.py](backend/app/chapters.py) |
| Word 字体、页脚和标题 | [word.py](backend/app/word.py) |

例如，要把文章第一章改为采访开场，替换 `ARTICLE` 的第一个元组，重启后新建文章查看结果。

```python
("初次见面", ("第一次对话", "现场细节", "最想追问的问题"), "用一处细节介绍受访者，保留原话的语境"),
```

如需改变总章数，请同步修改后端约束、进度计算、前端类型、编辑器、导出和测试。开发时可在启动命令末尾加 `--dev` 开启前端热更新。修改 Python 后需重启。

### API 与测试

[完整 OpenAPI 定义](docs/openapi.json) · 以下路径均以 `/api/v1` 开头。工作台通过本机代理访问，依赖已登录的会话。

| 方法与路径 | 功能 |
| --- | --- |
| `POST /auth/login` · `GET /auth/me` · `POST /auth/logout` | 登录、查询当前会话和退出 |
| `PUT /model/connection` · `DELETE /model/connection` | 设置或清除密钥，设置响应只含服务商、模型和连接标识 |
| `POST /reports` · `GET /reports` | 创建与列出文稿 |
| `POST /reports/{rid}/generate` | 流式大纲，最终事件为 `done` 或 `error` |
| `PUT /reports/{rid}/outline` · `POST /reports/{rid}/confirm` | 保存新版本和确认大纲 |
| `POST /reports/{rid}/chapters/generate` · `GET /reports/{rid}/chapters` | 创建任务和读取进度 |
| `POST /reports/{rid}/chapters/{number}/retry` · `POST /reports/{rid}/chapters/resume` | 单章重试与断点续写 |
| `POST /reports/{rid}/exports` | 根据已保存版本创建 Word 文件 |

```bash
cd backend
uv run --frozen python -m pytest -q
cd ..
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend test -- --run
bash scripts/check-recovery.sh
```

恢复检查需要 macOS 或 Linux。浏览器回归需先启动工作台，安装 Chrome，然后在 `frontend` 目录执行 `npx playwright install webkit` 和 `npm run test:e2e`。模型测试使用模拟响应，不消耗真实额度。

修改接口后，在根目录执行以下命令重新生成接口定义和前端类型。

```bash
uv run --project backend --frozen python scripts/personal.py schema
npm --prefix frontend run contract
```

## 常见问题

| 遇到的问题 | 处理方法 |
| --- | --- |
| 只看到「写作提示」 | 回工作台设置 API Key，重新打开文稿。已生成的离线段落需要手动重写。 |
| 密钥失效或服务商拒绝请求 | 核对服务商、模型权限和可用额度。会话过期或重启后重新输入。 |
| 重新生成大纲后找不到旧正文 | 正文按大纲版本保存。大改前先导出当前文稿，新大纲需要重新确认。 |
| 端口占用或登录失败 | 关闭旧服务，使用 `127.0.0.1` 打开 3100 端口，确认 8100 端口也可用。 |
| 需要单独调试大纲接口 | 在 `backend` 目录执行 `uv run --frozen uvicorn app.main:app --host 127.0.0.1 --port 8200 --no-access-log`。独立演示页使用 [单独配置](backend/.env.example) 和独立数据库，与工作台密钥互不相通。 |

[MIT 许可](LICENSE) · 欢迎复制、修改和分发，请保留许可声明。
