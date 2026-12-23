import { expect, test, type Page } from "@playwright/test";
import { samples } from "../samples";

async function offline(page: Page, rows = samples()) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text().slice(0, 120));
  });
  await page.route("**/api/v1/**", (route) => {
    const pathname = new URL(route.request().url()).pathname.slice("/api/v1".length);
    if (route.request().method() !== "GET") {
      errors.push("unexpected write");
      return route.abort();
    }
    switch (pathname) {
      case "/auth/me":
        return route.fulfill({ json: { authenticated: true } });
      case "/reports":
        return route.fulfill({ json: rows });
      case "/resume":
        return route.fulfill({ json: { position: rows[0]?.position ?? null } });
      case "/reports/fiction-0":
        return route.fulfill({
          json: {
            id: rows[0].id,
            version: 1,
            tree: {
              chapters: Array.from({ length: 9 }, (_, i) => ({
                title: i === 3 ? "主要发现" : "概述",
              })),
            },
          },
        });
      default:
        errors.push("unexpected route " + pathname);
        return route.abort();
    }
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "写作工作台" })).toBeVisible();
  return errors;
}

test.use({ deviceScaleFactor: 2 });
for (const width of [1440, 1280, 768, 390, 320]) {
  test("虚构样例布局与操作 " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 1000 ? 900 : 844 });
    const errors = await offline(page);
    await expect(page.getByText("第 4 章　主要发现")).toBeVisible();
    await expect(page.locator(".item")).toHaveCount(6);
    await expect(page.locator(".item").nth(1).locator(".segments i").nth(3)).toHaveClass("red");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: "test-results/工作台-" + width + "px.png",
      fullPage: true,
      animations: "disabled",
    });
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("searchbox")).toBeFocused();
    await page.getByRole("button", { name: "待处理", exact: true }).click();
    await expect(page.locator(".item")).toHaveCount(2);
    await page.getByRole("button", { name: "已完成", exact: true }).click();
    await expect(page.locator(".item")).toHaveCount(3);
    await page.getByRole("searchbox").fill("城市散步");
    await expect(page.locator(".item")).toHaveCount(1);
    await expect(page.locator(".lead")).toHaveCount(0);
    await page.getByRole("searchbox").fill("找不到的虚构样例");
    await page.getByText("查看全部文稿").click();
    await page.getByLabel("排序方式").selectOption("name");
    if (width > 720) {
      await page.getByRole("button", { name: "卡片视图" }).click();
      await expect(page.locator(".filecard")).toHaveCount(6);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    if (width <= 1040) await page.getByRole("button", { name: "打开菜单" }).click();
    await page.getByRole("button", { name: /个人账号/ }).click();
    await expect(page.getByRole("button", { name: "退出全部设备" })).toBeVisible();
    await page.keyboard.press("Escape");
    expect(errors).toEqual([]);
  });
}

test("新账号空白引导", async ({ page }) => {
  const errors = await offline(page, []);
  await expect(page.getByRole("heading", { name: "开始写文章或报告" })).toBeVisible();
  await expect(page.locator(".item")).toHaveCount(0);
  await page.locator(".welcome button").click();
  await expect(page.getByTestId("project-description")).toBeVisible();
  await expect(page).toHaveURL(/\/reports\/new$/);
  expect(errors).toEqual([]);
});

test("language switch persists and English layout fits mobile", async ({ page }) => {
  await offline(page);
  await page.getByRole("button", { name: "English" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Workspace" })).toBeVisible();
  for (const width of [1440, 1050, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 840 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByRole("button", { name: "API Key" })).toBeVisible();
  }
  await page.getByRole("button", { name: "中文" }).click();
  await expect(page.getByRole("heading", { name: "写作工作台" })).toBeVisible();
});
