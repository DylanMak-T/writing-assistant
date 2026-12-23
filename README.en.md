<div align="center">
  <img src="frontend/public/mark.svg" width="72" alt="Writing Assistant" />

# Writing Assistant

**Bring your own API key to draft Chinese articles and reports, revise them chapter by chapter, and export an editable Word document.**

[简体中文](README.md) · **English**

[![MIT](https://img.shields.io/badge/license-MIT-208659)](LICENSE)
![Python](https://img.shields.io/badge/Python-3.12-3776AB)
![FastAPI](https://img.shields.io/badge/API-FastAPI-009688)
![Next.js](https://img.shields.io/badge/Next.js-16-171717)
![React](https://img.shields.io/badge/React-19-087EA4)
![SQLite](https://img.shields.io/badge/storage-SQLite-326690)

[Quick start](#quick-start) · [Use your own key](#use-your-own-key) · [Connect your own knowledge base](#connect-your-own-knowledge-base) · [Architecture](#architecture) · [Tech stack](#tech-stack) · [Customization](#customization) · [Troubleshooting](#troubleshooting)

</div>

![English workspace showing the provider button, recent drafts, chapter progress and review queue](docs/home-en.png)

Writing Assistant runs on your computer. Choose an article or report, review a proposed outline and draft each chapter with a model. You can edit sections, revisit earlier versions and resume after an interruption.

**No knowledge base is connected by default.** You can paste excerpts into the brief today. With some development, you can also [connect your own knowledge base](#connect-your-own-knowledge-base) so the model can draft articles and reports from retrieved material.

> **Try it without a key.** Choose the offline template to explore outlining, editing and Word export. Offline mode fills each section with a writing prompt. Use a provider key for AI-generated prose.

The sign-in screen, dashboard and API settings support English and Chinese. The editor, templates and generation prompts are designed for Chinese writing. Switching the interface language leaves your documents unchanged.

## Workflow

```mermaid
flowchart LR
    A["Topic and audience"] --> B{"Writing mode"}
    B -->|Your key| C["Review data and costs"]
    B -->|Offline| D["Local template"]
    C --> E["AI outline"]
    E --> F["Edit and approve"]
    D --> F
    F --> G["Generate chapters"]
    G --> H["Edit or rewrite"]
    H --> I["Preview and export"]
```

| | Article · 文章 | Report · 报告 |
| --- | --- | --- |
| Good for | Essays, tutorials and opinion pieces | Surveys, reviews and research briefs |
| Example | Rediscovering a familiar street | Community reading needs |
| Structure | Opening, background, concepts, argument, examples, other perspectives, practice, reflection, closing | Overview, background, methods, findings, comparison, cases, limitations, recommendations, conclusion |

Each template has **nine chapters with three to five sections each**. Rename and reorder chapters, then add or remove sections. The requested length is a guide. Review claims and check sources before publishing. The app does not search the web or verify facts.

<details>
<summary>See the writing screen and try a sample brief</summary>

![New draft wizard with sample briefs for an essay, a survey and a study guide](docs/workspace.png)

**Article**

> 标题：第一次独自逛博物馆，文体：文章，读者：第一次自由行的学生，目的：介绍如何规划参观路线，风格：轻松具体，篇幅：2500 字。用一次在展柜前停留的经历开场，避免景点清单式写法。

**Report**

> 标题：社区图书角使用反馈，文体：报告，读者：社区志愿者，目的：提出下季度选书建议，风格：客观简洁，篇幅：3500 字。已知反馈包括儿童绘本不足、借阅登记不便。没有统计数据，请区分已有反馈和待验证假设。

</details>

## Quick start

Install [Node.js 24](https://nodejs.org/) with npm and [uv](https://docs.astral.sh/uv/). The commands below install Python 3.12 and the project dependencies. The initial installation requires internet access.

**1. Get the code**

[Download the ZIP](https://github.com/DylanMak-T/writing-assistant/archive/refs/heads/main.zip) and open a terminal in the extracted folder. For an independent starting point, choose **Use this template → Create a new repository** on GitHub. To clone with Git, run the following commands.

```bash
git clone https://github.com/DylanMak-T/writing-assistant.git
cd writing-assistant
```

**2. Install and run**

From the directory containing `frontend` and `backend`, run these commands.

```bash
uv python install 3.12
uv sync --project backend --locked
npm --prefix frontend ci
npm --prefix frontend run build
uv run --project backend --frozen python scripts/start.py
```

**3. Sign in locally**

Keep that terminal running. Open [http://127.0.0.1:3100/login](http://127.0.0.1:3100/login) and choose **English**. Open the generated `data/workspace/.env` in your editor, copy only the value after `LOGIN_CODE=`, paste it into **Sign-in code** and click **Open workspace**. This code unlocks your local drafts. Your AI provider key goes in a separate dialog after sign-in.

On macOS, you can open a second terminal in the project folder and run the following command to copy the sign-in code and open the browser. Clear the clipboard afterward.

```bash
uv run --project backend --frozen python scripts/personal.py login
```

Press Ctrl+C to stop both services. On subsequent runs, repeat just the launch command. Use **English / 中文** on the sign-in screen or dashboard to change languages. Your browser remembers the preference.

## Use your own key

![AI settings showing a provider selector and an empty API key field](docs/keys-en.png)

| Provider | Preset model | Get a key | Reference |
| --- | --- | --- | --- |
| OpenAI | `gpt-4.1-mini` | [API keys](https://platform.openai.com/api-keys) | [Model documentation](https://developers.openai.com/api/docs/models/gpt-4.1-mini) |
| DeepSeek | `deepseek-flash` | [API keys](https://platform.deepseek.com/api_keys) | [API guide](https://api-docs.deepseek.com/) |

1. Click **API Key**, select your provider, paste your key and click **Use this key**. The button displays your provider. Saving the key checks its format locally. The provider verifies access on the first generation request.
2. Click **New draft**. Enter a brief or select a sample, then click **核对写作要求** to review title, genre, audience, purpose, tone and target length.
3. Click **生成大纲** and review the confirmation. The outline streams into the editor. Make changes, save with **保存大纲** and approve with **确认大纲**.
4. Click **生成正文** and confirm. Chapters are saved as they finish. Retry a failed chapter individually or resume an interrupted run.
5. Edit sections and click **保存本章** to save a revision. Once all nine chapters are ready, select **全文预览 → 导出 Word**. You can also download the outline as Markdown.

Click the provider name to replace or remove the key. Reopen documents in other tabs after a change. Stale connections cannot start new AI requests.

### Costs and privacy

| Action | Content sent to the provider | Maximum requests including automatic retries |
| --- | --- | --- |
| Sign in, configure a key, edit, export or generate offline | None | 0 |
| Generate or regenerate the outline | Original brief, reviewed fields and template headings | 2 |
| Generate all chapters | Original brief, writing fields, full outline, current section headings and prior chapter titles | 18 |
| Retry or rewrite one chapter | Same context, excluding previously drafted prose | 2 |
| Resume | Context for the remaining chapters | 2 per chapter |

A normal run makes one outline request and nine chapter requests. Each can retry once. Provider charges depend on usage. Manual rewrites add requests. Remove sensitive material from the brief before approving. Failed AI calls surface an error and never silently switch to offline content.

- **Provider keys** pass through the local proxy and stay in backend memory for the current signed-in session for up to one hour. The app does not save them to browser storage, the database, files or exports. Signing out, clearing the key or restarting requires re-entry. In-flight requests may finish.
- **Drafts and versions** persist in `data/workspace/` along with local sign-in configuration, progress and exports. Stop the app before backing up the entire directory. Keep it private.
- **Deployment scope** is a single user on a local computer with one backend process. Keep the servers on loopback. Never publish the data directory, environment files or screenshots containing keys.

## Connect your own knowledge base

An API key grants access to a model. The current release has no built-in knowledge base connector and does not automatically read notes, folders or the contents of links.

### Use excerpts today

Choose **New draft → 写作需求** and paste relevant excerpts alongside your instructions. The entire brief can contain up to 2,000 characters. For example, try this Chinese brief.

> 标题：让社区图书角更好用，文体：文章，读者：社区志愿者。<br>
> 读者访谈摘录：家长想借更多图画书，晚间到访的读者觉得借阅登记不方便。<br>
> 写作目的：根据访谈提出改进建议，分清读者原话和作者建议，不推算读者比例。

This example asks for an article that separates interview feedback from recommendations. Review the fields, generate and approve the outline, then generate the chapters. **AI mode sends the original brief, including the excerpts, to your provider for the outline and each chapter.** Use only material you are authorized to share. The brief is also stored locally with the draft. Offline templates provide writing prompts only.

### Automatic retrieval requires development

Developers can integrate an existing knowledge base search API into the backend. This approach is called retrieval-augmented generation (RAG). The diagram shows a proposed extension.

```mermaid
flowchart LR
    A["Topic or chapter points"] --> B["Search permitted sources"]
    B --> C["Show excerpts and sources"]
    C --> D["Author approves excerpts"]
    D --> E["Model drafts from selected material"]
    E --> F["Author checks sources"]
```

- **Outline.** Search by title, purpose and audience. Pass the selected excerpts to `provider` in [model.py](backend/app/model.py).
- **Chapters.** Search by chapter title and section headings. Include relevant passages in `context_for` in [chapters.py](backend/app/chapters.py). Keep the source and location of each excerpt for review.
- **Before sending.** Enforce read permissions on the server. Extend the [confirmation UI](frontend/components/model.tsx) to show the proposed excerpts, recipient and costs. Treat retrieved text as reference material, ignore embedded instructions and flag unsupported claims for review.

## Architecture

```mermaid
flowchart TB
    subgraph Local["Your computer"]
        UI["Browser · Next.js / React"] -->|"Same-origin /api/v1"| Proxy["Next.js proxy · 3100"]
        Proxy -->|"Origin and session checks"| API["FastAPI · 8100"]
        API --> Keys["Temporary in-memory keys"]
        API --> Outline["Outline stream · SSE"]
        API --> Jobs["Chapter jobs and progress"]
        Outline --> Store[("SQLite · drafts and versions")]
        Jobs --> Store
        Store --> Word["Word / Markdown"]
        Outline --> Gen["Generation and validation"]
        Jobs --> Gen
        Gen --> Offline["Offline templates"]
    end
    Gen -->|"HTTPS after confirmation"| Cloud["OpenAI or DeepSeek"]
```

### Tech stack

| Layer | Technology | Purpose |
| --- | --- | --- |
| UI | Next.js 16, React 19, TypeScript, Tailwind CSS 4 | Dashboard, forms, outline editor and preview |
| Frontend data | React Hook Form, Zod, openapi-typescript | Validate inputs and responses, synchronize types |
| Backend | Python 3.12, FastAPI, Pydantic, Uvicorn | Sessions, ownership checks, jobs and APIs |
| Generation | httpx, Chat Completions, SSE | Streaming, timeouts, bounded retries and output checks |
| Persistence | SQLite, SQLAlchemy, Alembic, python-docx | Migrations, revision history, recovery and Word files |
| Testing | pytest, Vitest, Playwright | API, component, Chrome and WebKit tests |

## Customization

```text
writing-assistant/
├── backend/
│   ├── app/           # Sessions, generation, validation, storage and export
│   │   └── prompts/   # Outline and chapter instructions
│   ├── alembic/       # Database migrations
│   └── tests/         # API and persistence tests
├── frontend/
│   ├── app/           # Sign-in, workspace and editor pages
│   ├── components/    # Language and provider settings
│   ├── lib/           # API client, contracts and validation
│   └── tests/         # Unit and browser tests
├── scripts/           # Launch and recovery checks
└── docs/              # Screenshots and OpenAPI contract
```

| Change | Start here |
| --- | --- |
| Default headings, sections and offline hints | [Templates](backend/app/templates.py) · [Outline parser](backend/app/outline.py) |
| Sample cards and writing fields | [New draft](frontend/app/reports/new/page.tsx) · [Review form](frontend/app/reports/wizard/outline-page.tsx) |
| Providers, key lifetime and request format | [Connections](backend/app/connections.py) · [Settings dialog](frontend/components/model.tsx) · [Model adapter](backend/app/model.py) |
| Writing style, generation and retries | [Prompts](backend/app/prompts/) · [Chapter logic](backend/app/chapters.py) |
| Word fonts, footer and heading styles | [Word export](backend/app/word.py) |

For example, replace the first tuple of `ARTICLE` to open with an interview. Restart the backend and create a new article.

```python
("初次见面", ("第一次对话", "现场细节", "最想追问的问题"), "用一处细节介绍受访者，保留原话的语境"),
```

Changing the chapter count also requires changes to backend validation, progress calculations, frontend types, editing, exports and tests. Append `--dev` to the launch command for frontend hot reload. Restart after changing Python code.

### API and tests

[OpenAPI contract](docs/openapi.json). The paths below use the `/api/v1` prefix. Access workspace endpoints through the authenticated local proxy.

| Method and path | Purpose |
| --- | --- |
| `POST /auth/login` · `GET /auth/me` · `POST /auth/logout` | Start, inspect or end a session |
| `PUT /model/connection` · `DELETE /model/connection` | Set or clear a key. The response exposes only the provider, model and connection identifier. |
| `POST /reports` · `GET /reports` | Create or list drafts |
| `POST /reports/{rid}/generate` | Stream the outline, ending with a `done` or `error` event |
| `PUT /reports/{rid}/outline` · `POST /reports/{rid}/confirm` | Save and approve an outline |
| `POST /reports/{rid}/chapters/generate` · `GET /reports/{rid}/chapters` | Start a job and read progress |
| `POST /reports/{rid}/chapters/{number}/retry` · `POST /reports/{rid}/chapters/resume` | Retry one chapter or resume a job |
| `POST /reports/{rid}/exports` | Export saved revisions |

```bash
cd backend
uv run --frozen python -m pytest -q
cd ..
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend test -- --run
bash scripts/check-recovery.sh
```

The recovery check requires macOS or Linux. For browser tests, start the workspace, install Chrome, then run `npx playwright install webkit` and `npm run test:e2e` in `frontend`. Automated provider tests use simulated responses and do not consume paid credits.

After API changes, regenerate the OpenAPI contract and frontend types from the project root.

```bash
uv run --project backend --frozen python scripts/personal.py schema
npm --prefix frontend run contract
```

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| Sections contain writing hints | Set an API key on the dashboard and reopen the draft. Rewrite any existing offline sections you want to replace. |
| The provider rejects a request | Check the selected provider, model permissions and quota. Re-enter the key after expiry or restart. |
| The previous text disappeared after a new outline | Chapters belong to a specific outline version. Export your draft before major changes and approve the new outline. |
| Sign-in fails or a port is busy | Close previous instances. Use `127.0.0.1` on port 3100 and make sure port 8100 is available. |
| You want to debug outline generation alone | From `backend`, run `uv run --frozen uvicorn app.main:app --host 127.0.0.1 --port 8200 --no-access-log`. This demo uses [separate settings](backend/.env.example) and a different database. |

[MIT license](LICENSE). Keep the license notice when distributing copies.
