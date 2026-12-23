import type { Page } from "@playwright/test";
import { fictionalReport } from "../manuscript";

// Intercept the whole API prefix: requests that are not part of the scenario fail locally.
export async function arrange(
  page: Page,
  scenario:
    "ready" | "new" | "ai" | "interrupted" | "conflict" | "failure" | "auth" | "disconnected" = "ready",
) {
  const { report, book, versions } = fictionalReport();
  const p = book.progress!;
  const job = book.job!;
  const errors: string[] = [];
  const writes: { path: string; payload: Record<string, unknown> }[] = [];
  const base = "/reports/" + report.id;
  const edited = "这是用户修改后的虚构内容。读者的具体需求仍有待进一步核实，最终结果以访谈记录为准。";
  let authenticated = scenario !== "auth";
  let loginCalls = 0,
    jobReads = 0;
  const start = () => {
    job.state = "running";
    p.job_state = "running";
    jobReads = 0;
  };
  const fail = () => {
    const chapter = book.chapters[3];
    Object.assign(chapter, { state: "failed", error: "TIMEOUT", revision: 0, draft: null });
    p.states[3] = "failed";
    p.completed = 8;
    p.failed = 1;
    p.status = "generating";
    p.job_state = "partial";
    job.state = "partial";
  };
  if (scenario === "new" || scenario === "ai")
    Object.assign(report, {
      version: 0,
      state: "ready",
      tree: null,
      chapter_progress: null,
      position: null,
      confirmed_at: null,
    });
  if (scenario === "interrupted") {
    fail();
    job.state = "interrupted";
    p.job_state = "interrupted";
    book.chapters[3].error = "INTERRUPTED";
  }
  if (scenario === "failure") fail();
  if (scenario === "disconnected") start();
  function complete() {
    if (job.state === "running") {
      job.state = "completed";
      p.job_state = "completed";
      p.completed = 9;
      p.failed = 0;
      p.status = "ready";
      p.states.fill("completed");
      Object.assign(book.chapters[3], {
        state: "completed",
        revision: versions[3][0].revision,
        error: null,
        draft: versions[3][0],
      });
    }
  }
  page.on("pageerror", (err) => errors.push(err.name + ": " + err.message.slice(0, 110)));
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("Failed to load resource"))
      errors.push(msg.text().slice(0, 130));
  });
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api\/v1/, "");
    const method = req.method();
    const send = (json: unknown, status = 200) => route.fulfill({ json, status });
    const failure = (status: number) =>
      send({ error: { code: "EXPECTED", message: "仅用于自动化测试" } }, status);
    if (path === "/auth/me") return send({ authenticated, trial_report_id: null });
    if (path === "/auth/login") {
      loginCalls++;
      if (loginCalls === 1) return failure(401);
      authenticated = true;
      return send({ authenticated });
    }
    if (!authenticated) return failure(401);
    const body = req.postData() ? req.postDataJSON() : {};
    if (
      (body.mode === "real" || body.approve === true) &&
      !(scenario === "ai" && body.connection_id === "test-session" && path.endsWith("/generate"))
    ) {
      errors.push("non-mock request");
      return route.abort();
    }
    if (method !== "GET") writes.push({ path, payload: body });
    if (path === "/auth/logout") {
      authenticated = false;
      return send({ authenticated });
    }
    if (path === "/reports" && method === "GET") return send([report]);
    if (path === "/reports" && method === "POST") {
      report.description = body.description;
      return send(report, 201);
    }
    if (path === "/resume") return send({ position: report.position });
    if (path === base) return send(report);
    if (path === base + "/position") {
      report.position = { ...body, report_id: report.id, updated_at: report.updated_at };
      return send({ position: report.position });
    }
    if (path === base + "/facts") {
      if (body.updated_at !== report.updated_at) return failure(409);
      report.facts = body.facts;
      report.name = body.facts.name;
      report.updated_at = new Date().toISOString();
      return send(report);
    }
    if (path === base + "/generate") {
      if (body.updated_at !== report.updated_at) return failure(409);
      Object.assign(report, {
        tree: fictionalReport().report.tree,
        version: report.version + 1,
        state: "draft",
      });
      const data =
        "event: chunk\ndata: " +
        JSON.stringify({ text: "总论", attempt: 0 }) +
        "\n\nevent: done\ndata: " +
        JSON.stringify(report) +
        "\n\n";
      return route.fulfill({ contentType: "text/event-stream", body: data });
    }
    if (path === base + "/outline") {
      if (!body.replace || body.version !== report.version) return failure(409);
      report.version++;
      report.state = "draft";
      report.tree = { chapters: body.chapters };
      return send(report);
    }
    if (path === base + "/confirm") {
      report.state = "confirmed";
      return send(report);
    }
    if (path === base + "/outline.md")
      return route.fulfill({ contentType: "text/markdown", body: "# 自动化测试" });
    if (path === base + "/chapters/generate") {
      for (const [i, c] of report.tree!.chapters.entries()) {
        Object.assign(book.chapters[i], c);
        versions[i][0].content = c.items.map((heading, j) => ({ ...versions[i][0].content[j % 3], heading }));
      }
      book.version = job.outline_version = report.version;
      report.chapter_progress = p;
      fail();
      return send(job, 202);
    }
    if (path === base + "/chapters") return send(book);
    if (path === base + "/jobs/" + job.id) {
      jobReads++;
      if (scenario === "disconnected" && jobReads === 1) return route.abort();
      complete();
      return send(job);
    }
    if (path === base + "/chapters/resume") {
      start();
      return send(job, 202);
    }
    const match = path.match(/\/chapters\/([1-9])(?:\/(versions|retry|adopt))?$/);
    if (match) {
      const index = Number(match[1]) - 1,
        c = book.chapters[index],
        history = versions[index];
      if (match[2] === "versions") return send(history);
      if (scenario === "conflict" && method === "PUT") {
        c.revision++;
        c.draft = { ...history[0], revision: c.revision, edited: true };
        history.unshift(c.draft);
        return failure(409);
      }
      if (body.version !== book.version || body.revision !== c.revision) return failure(409);
      if (match[2] === "adopt") {
        c.draft!.adopted_at = report.updated_at;
        p.adopted++;
        p.adoption_percent = Number(((p.adopted * 100) / 9).toFixed(2));
        return send(book);
      }
      if (match[2] === "retry") {
        if (c.retries !== body.retries || !!c.draft !== body.replace) return failure(409);
        c.retries++;
        if (c.draft) {
          c.draft = { ...c.draft, revision: ++c.revision, adopted_at: null };
          history.unshift(c.draft);
        }
        start();
        return send(job, 202);
      }
      if (method === "PUT") {
        if (c.draft?.adopted_at) {
          p.adopted--;
          p.adoption_percent = Number(((p.adopted * 100) / 9).toFixed(2));
        }
        c.draft = {
          ...history[0],
          revision: ++c.revision,
          edited: true,
          adopted_at: null,
          content: history[0].content.map((part, j) => ({ ...part, text: body.texts[j] })),
        };
        history.unshift(c.draft);
        return send(book);
      }
    }
    if (path === base + "/exports")
      return send({ ...body, id: "file", report_id: report.id, filename: "测试报告.docx" }, 201);
    if (path === base + "/exports/file/download")
      return route.fulfill({
        contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        body: "mock attachment",
      });
    errors.push("unexpected API " + path);
    return route.abort();
  });
  return { errors, writes, report, book, edited, base };
}

export async function capture(page: Page, label: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: "test-results/" + label + "-" + page.viewportSize()!.width + "px.png",
    fullPage: true,
    animations: "disabled",
  });
}
