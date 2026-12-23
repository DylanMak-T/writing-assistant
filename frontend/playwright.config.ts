import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  use: {
    baseURL: "http://127.0.0.1:3100",
    locale: "zh-CN",
    serviceWorkers: "block",
    actionTimeout: 6500,
  },
  projects: [
    {
      name: "chrome",
      use: {
        browserName: "chromium",
        channel: "chrome",
        launchOptions: { args: ["--disable-background-networking"] },
      },
    },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  workers: 1,
  reporter: "list",
});
