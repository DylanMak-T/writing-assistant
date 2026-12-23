import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "写作工作台 · 写作助手", template: "%s · 写作助手" },
  icons: { icon: "/mark.svg" },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
