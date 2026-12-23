import { test, expect, type Page } from "@playwright/test";
import { arrange, capture } from "./offline";

async function checkLayout(page: Page, label: string) {
  await capture(page, label);
  const overflow = await page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        "html,main,.report-head,.editor-bar,.editor-footer,.report-paper,.wizard .paper,.editor-grid,.paper-scroll,.examples,.subheading,.outline-name",
      ),
    ]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.className || el.tagName),
  );
  expect(overflow).toEqual([]);
}

for (const width of [1440, 390, 1280, 768, 320]) {
  test("正式内页 · 独立数据 " + width, async ({ page }) => {
    const { errors, base, writes } = await arrange(page, "new");
    const ui = (name: string) => page.getByTestId(name);
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await page.goto("/reports/new");
    await expect(ui("create-report")).toBeEnabled();
    await checkLayout(page, "新建");
    await page.getByRole("button", { name: /生活随笔/ }).click();
    await ui("create-report").click();
    await expect(ui("fact-name")).toBeVisible();
    await checkLayout(page, "校对");
    await ui("fact-name").fill("都市漫步观察笔记");
    await ui("save-facts").click();
    await expect(page.getByText("草稿已保存，可从工作台继续。")).toBeVisible();
    await page.reload();
    await expect(ui("fact-name")).toHaveValue("都市漫步观察笔记");
    await ui("generate-outline").click();
    await expect(ui("outline-title-1")).toBeVisible();
    await checkLayout(page, "大纲");
    await ui("outline-title-1").fill("修改后的总论");
    await page.getByRole("button", { name: "添加小节" }).first().click();
    await expect(ui("save-outline")).toBeDisabled();
    await page.getByLabel("1.4 小节标题").fill("写作依据");
    await page.getByRole("button", { name: "上移小节 1.4" }).click();
    await expect(page.getByLabel("1.3 小节标题")).toHaveValue("写作依据");
    await ui("save-outline").click();
    await expect(ui("confirm-outline")).toBeEnabled();
    await ui("confirm-outline").click();
    await expect(ui("generate-chapters")).toBeVisible();
    expect(writes.filter((r) => r.path.endsWith("/chapters/generate"))).toHaveLength(0);
    await ui("generate-chapters").click();
    await expect(page.getByText("定位失败章")).toBeVisible();
    await expect(ui("export-word")).toBeDisabled();
    await page.getByText("定位失败章").click();
    await expect(ui("retry-chapter")).toBeVisible();
    await ui("retry-chapter").click();
    await expect(ui("export-word")).toBeEnabled();
    await expect(ui("section-1")).toBeVisible();
    await expect(page.locator(".report-paper .check-warning")).toBeVisible();
    await checkLayout(page, "正文");
    if (width < 1001) {
      await ui("history").click();
      await expect(page.locator("dialog[open] summary")).toBeVisible();
      await page.locator("dialog[open]").getByLabel("关闭版本").click();
      await ui("toc").click();
      await expect(page.locator("dialog[open]").getByTestId("chapter-4")).toBeVisible();
      await page.locator("dialog[open]").getByTestId("chapter-4").click();
    }
    await ui("preview-report").click();
    await expect(page.locator(".all-pages article")).toHaveCount(9);
    await checkLayout(page, "预览");
    expect(writes.filter((r) => r.path.endsWith("/retry")).map((r) => r.path)).toEqual([
      base + "/chapters/4/retry",
    ]);
    expect(writes.some((w) => w.path.endsWith("/adopt"))).toBe(false);
    expect(errors).toEqual([]);
  });
}

test("AI generation needs confirmation and sends only a session reference", async ({ page }) => {
  const { writes } = await arrange(page, "ai");
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        connection: { id: "test-session", provider: "OpenAI", model: "gpt-4.1-mini" },
      },
    }),
  );
  await page.goto("/reports/new");
  const ui = (name: string) => page.getByTestId(name);
  await page.getByRole("button", { name: /生活随笔/ }).click();
  await ui("create-report").click();
  page.once("dialog", async (dlg) => {
    expect(dlg.message()).toContain("OpenAI");
    await dlg.dismiss();
  });
  await ui("generate-outline").click();
  expect(writes.some((w) => w.path.endsWith("/generate"))).toBe(false);
  page.once("dialog", (dlg) => dlg.accept());
  await ui("generate-outline").click();
  await ui("confirm-outline").click();
  page.once("dialog", async (dlg) => {
    expect(dlg.message()).toContain("18");
    await dlg.accept();
  });
  await ui("generate-chapters").click();
  await expect(ui("section-1")).toBeVisible();
  const requests = writes.filter((w) => w.path.endsWith("/generate"));
  expect(requests).toHaveLength(2);
  for (const r of requests) {
    expect(r.payload).toMatchObject({ approve: true, mode: "real", connection_id: "test-session" });
    expect(r.payload).not.toHaveProperty("key");
  }
});
