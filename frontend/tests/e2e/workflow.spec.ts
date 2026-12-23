import { test, expect } from "@playwright/test";
import { arrange, capture } from "./offline";

test("工作台续写、七章采纳、手改归档与当前版本导出", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { base, errors, edited, writes } = await arrange(page);
  const ui = (name: string) => page.getByTestId(name);
  await page.goto("/");
  await page.locator(".hero button").click();
  await expect(page).toHaveURL(base + "?chapter=4");
  await expect(ui("section-1")).toBeVisible();
  for (let n = 1; n <= 7; n++) {
    await ui("chapter-" + n).click();
    await ui("adopt-chapter").click();
    await expect(ui("adopt-chapter")).toHaveText("已采纳");
  }
  await expect(page.locator(".adoption")).toContainText("7 / 9");
  await ui("chapter-4").click();
  await ui("section-1").fill("不足二十字");
  await expect(ui("save-chapter")).toBeDisabled();
  await ui("section-1").fill(edited);
  await ui("export-word").click();
  await expect(page.getByRole("dialog")).toContainText("未保存");
  await page.getByRole("button", { name: "取消" }).click();
  expect(writes.some((r) => r.path.endsWith("/exports"))).toBe(false);
  await ui("save-chapter").click();
  await expect(page.locator(".adoption")).toContainText("6 / 9");
  await expect(page.locator(".version-list details")).toHaveCount(2);
  await page.locator(".version-list details").nth(1).locator("summary").click();
  await expect(page.locator(".version-list details").nth(1)).not.toContainText(edited);
  await expect(ui("section-1")).toHaveValue(edited);
  await page.reload();
  await expect(ui("section-1")).toHaveValue(edited);
  await ui("preview-report").click();
  await expect(page.locator(".all-pages article")).toHaveCount(9);
  await expect(page.locator("#chapter-4")).toContainText(edited);
  const download = page.waitForEvent("download");
  await ui("export-word").click();
  expect((await download).suggestedFilename()).toBe("测试报告.docx");
  expect(writes.filter((w) => w.path.endsWith("/exports")).map((w) => w.payload)).toEqual([
    { version: 1, revisions: [1, 1, 1, 2, 1, 1, 1, 1, 1], format: "docx" },
  ]);
  expect(writes.filter((w) => w.path.endsWith("/adopt"))).toHaveLength(7);
  expect(errors).toEqual([]);
});

test("第九章重写只能手动确认，普通服务只发送离线模式", async ({ page }) => {
  const { base, writes, errors } = await arrange(page);
  await page.goto(base + "?chapter=9");
  const ui = (name: string) => page.getByTestId(name);
  await ui("rewrite-chapter").click();
  await expect(page.getByRole("dialog")).toContainText("离线样例");
  await page.keyboard.press("Escape");
  expect(writes.filter((w) => w.path.endsWith("/retry"))).toHaveLength(0);
  await ui("rewrite-chapter").click();
  await ui("confirm-rewrite").click();
  await expect(ui("export-word")).toBeEnabled();
  await expect(page.locator(".paper-meta")).toContainText("第 2 版");
  expect(writes.filter((w) => w.path.endsWith("/retry")).map((w) => w.payload)).toEqual([
    { version: 1, revision: 1, retries: 0, replace: true, mode: "mock", approve: false },
  ]);
  expect(errors).toEqual([]);
});

test("移动端第四章中断需显式恢复，返回目录不提交采纳", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { base, writes, errors } = await arrange(page, "interrupted");
  await page.goto(base + "?chapter=4");
  await expect(page.getByTestId("resume-job")).toBeVisible();
  await expect(page.getByTestId("retry-chapter")).toHaveCount(0);
  await expect(page.getByTestId("export-word")).toBeDisabled();
  await page.reload();
  await page.getByTestId("resume-job").click();
  expect(writes.filter((w) => w.path.endsWith("/resume"))).toHaveLength(0);
  await page.getByTestId("confirm-resume").click();
  await expect(page.getByTestId("section-1")).toBeVisible();
  await page.getByRole("button", { name: "查看下一章" }).click();
  await expect(page).toHaveURL(base + "?chapter=5");
  await expect.poll(() => writes.findLast((w) => w.path.endsWith("/position"))?.payload.chapter).toBe(5);
  expect(writes.filter((w) => w.path.endsWith("/adopt"))).toHaveLength(0);
  expect(writes.filter((w) => w.path.endsWith("/resume"))).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("另一个窗口先保存时 409 保留本地输入且不覆盖", async ({ page }) => {
  const { base, edited, writes } = await arrange(page, "conflict");
  await page.goto(base + "?chapter=2");
  await page.getByTestId("section-1").fill(edited);
  await page.getByTestId("save-chapter").click();
  await expect(page.getByRole("alert").filter({ hasText: "本页输入已保留" })).toBeVisible();
  await expect(page.getByTestId("section-1")).toHaveValue(edited);
  await expect(page.getByTestId("save-chapter")).toBeDisabled();
  await expect(page.getByText("服务器已有新版本", { exact: false })).toBeVisible();
  expect(writes.filter((w) => w.path.endsWith("/chapters/2"))).toHaveLength(1);
});

test("断线恢复只查任务，不重发生成请求", async ({ page }) => {
  const { base, writes } = await arrange(page, "disconnected");
  await page.goto(base + "?chapter=4");
  await expect(page.getByRole("alert").filter({ hasText: "断开连接" })).toBeVisible();
  await expect(page.getByTestId("export-word")).toBeEnabled({ timeout: 7000 });
  expect(writes.filter((w) => !w.path.endsWith("/position"))).toHaveLength(0);
});

test("独立登录场景覆盖未登录、输入失效和退出全部会话", async ({ page }) => {
  const { writes } = await arrange(page, "auth");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const field = page.getByLabel("本人登录码");
  await expect(field).toBeEnabled();
  await capture(page, "登录");
  await page.getByRole("button", { name: "进入工作台" }).click();
  await expect(page.getByText("请输入登录码。")).toBeVisible();
  await field.fill(crypto.randomUUID());
  await field.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "无效" })).toBeVisible();
  await expect(field).toHaveValue("");
  await field.fill(crypto.randomUUID());
  await field.press("Enter");
  await page.getByLabel("打开菜单").click();
  await page.getByRole("button", { name: /个人账号/ }).click();
  await page.getByRole("button", { name: "退出全部设备" }).click();
  await expect(field).toBeEnabled();
  expect(writes.find((w) => w.path === "/auth/logout")?.payload).toEqual({ all: true });
});
