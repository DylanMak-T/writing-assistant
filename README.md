# 写作助手 · Writing Assistant

一套可自行修改的中文长文与报告写作工作台。选一个主题，核对读者和写作目的，调整大纲，逐章编辑，最后导出可编辑的 Word 文档。

**默认使用本机模板，不需要 API Key。** 「生成正文」会给每个小节填入写作提示，供你改写成正文。工作台不会自动检索资料或调用付费模型。目标篇幅是写作参考，不保证生成字数。

![新建文稿时可填写写作需求，也可以从生活随笔、阅读调查或学习指南开始](docs/workspace.png)

## 下载和运行

想独立开发，点击 GitHub 上的 **Use this template → Create a new repository**。只想先试用，点击 **Code → Download ZIP** 并解压，或用 Git 克隆。

需要 [Node.js 24](https://nodejs.org/)（含 npm）和 [uv](https://docs.astral.sh/uv/)。后端使用 Python 3.12。第一次安装依赖需要网络。

```bash
git clone https://github.com/DylanMak-T/writing-assistant.git
cd writing-assistant
```

如果下载的是 ZIP，直接在解压后的文件夹中打开终端。在能看到 `backend` 和 `frontend` 的目录运行以下命令。

```bash
uv python install 3.12
uv sync --project backend --locked
npm --prefix frontend ci
npm --prefix frontend run build
uv run --project backend --frozen python scripts/start.py
```

1. 保持终端打开，在浏览器进入 [本机工作台](http://127.0.0.1:3100/login)。请使用地址中的 `127.0.0.1`。
2. 用编辑器打开自动创建的 `data/workspace/.env`，只复制 `LOGIN_CODE=` 右边的值，粘贴到「本人登录码」，点击「进入工作台」。macOS 也可以在另一个终端运行 `uv run --project backend --frozen python scripts/personal.py login` 自动复制并打开浏览器。登录后请清空剪贴板。
3. 点击「新建文稿」，选择「生活随笔」或「阅读调查」。在「核对写作要求」页切换文体，再点「生成大纲」。文章从「开篇」开始，报告从「概述」开始。
4. 调整标题和小节，保存并确认大纲，再点「生成正文」。把写作提示改成自己的段落，点击「保存本章」。九章齐全后，可在「全文预览」中点击「导出 Word」。

按 Ctrl+C 停止服务。下次只需运行最后一条启动命令。开发时可加 `--dev` 使用前端热更新，修改 Python 代码后需重启。启动器会检查本机 3100 和 8100 端口。

## 从哪里开始改

| 想改什么 | 入口 |
| --- | --- |
| 文体、章名、小节和写作提示 | [templates.py](backend/app/templates.py) |
| 示例卡片 | [新建文稿页面](frontend/app/reports/new/page.tsx) |
| 识别写作要求、解析大纲 | [outline.py](backend/app/outline.py) |
| 文体下拉框与校对字段 | [核对页面](frontend/app/reports/wizard/outline-page.tsx) |
| 每节的离线文本、逐章任务与重试 | [chapters.py](backend/app/chapters.py) 中的 `simulate` 和 `run_job` |
| Word 的标题、字体、段落和页脚 | [word.py](backend/app/word.py) |
| 模型请求与提示词 | [model.py](backend/app/model.py) 和 [prompts](backend/app/prompts/) |

例如，把文章模板的第一章换成一次人物访谈的开场。打开 `backend/app/templates.py`，替换 `ARTICLE` 的第一行内容，重启后新建一篇文章查看效果。

```python
("初次见面", ("第一次对话", "现场细节", "最想追问的问题"), "用一处细节介绍受访者，保留原话的语境"),
```

两套模板目前都固定九章，初始每章三个小节。大纲编辑器允许每章三至五节。修改总章数还要同步调整后端校验、进度统计、前端编辑器、导出和测试。离线重写会重新套用模板，覆盖前会要求确认，旧版本可查看。

### 可选模型开发

常规工作台通过 `scripts/personal.py` 启动，明确禁用外部模型。单独的 FastAPI 大纲演示页支持兼容 Chat Completions 的流式接口。仅在需要验证接口时，将 `backend/.env.example` 复制为 `backend/.env`，在本地填写模型名称、HTTPS 基础地址、密钥，并显式启用 `MODEL_APPROVED`。基础地址不带结尾斜杠，程序会追加 `/chat/completions`。

```bash
cd backend
uv run --frozen uvicorn app.main:app --host 127.0.0.1 --port 8200 --no-access-log
```

打开 [独立大纲演示页](http://127.0.0.1:8200/)，选择真实模型后先核对摘要和费用再确认。大纲请求使用预设章名、文体和缺失字段名，不发送自由输入的原文。**真实正文生成仍受样例授权限制**。二次开发时若接入正文模型，请先展示可能外发的写作字段和大纲，逐次请求用户确认，并保留超时、有限重试和结构校验。

## 数据与测试

这是单用户本机应用。文稿、登录配置、会话和导出文件保存在 `data/workspace/`。停止服务后备份整个目录，恢复时使用同一份备份。独立大纲页使用单独的 `data/outline.db`。请勿公开数据目录、登录码、密钥或带有真实内容的截图，也不要直接把本机服务暴露到公网。

FastAPI、SQLite、Next.js 和 TypeScript。修改接口后运行 `uv run --project backend --frozen python scripts/personal.py schema` 和 `npm --prefix frontend run contract` 更新 [OpenAPI](docs/openapi.json) 与前端类型。

```bash
cd backend
uv run --frozen python -m pytest -q
cd ..
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend test -- --run
```

在 macOS 或 Linux 上运行 `bash scripts/check-recovery.sh`，可用临时数据库验证进程中断后的恢复。浏览器测试需要启动工作台、安装 Chrome，并在 `frontend` 目录运行 `npx playwright install webkit` 和 `npm run test:e2e`。浏览器测试使用独立的模拟数据。

## 许可

[MIT](LICENSE)。欢迎复制、修改和分发，请保留许可声明。
