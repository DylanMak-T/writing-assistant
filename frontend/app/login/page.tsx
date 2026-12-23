"use client";
import { useEnglish } from "@/components/language";
import { LanguageSwitch } from "@/components/language";
import { Brand, OfflineNote } from "@/components/brand";
import { LoginForm } from "./form";

export default function LoginPage() {
  const en = useEnglish();
  return (
    <main className="login-page grid min-h-dvh place-items-center px-5 py-10">
      <section className="login-box">
        <div className="login-sky">
          <Brand />
          <LanguageSwitch />
        </div>
        <div className="px-6 pt-7 pb-8 sm:px-9">
          <h1>{en ? "Sign in to your workspace" : "登录写作工作台"}</h1>
          <p className="mt-2 mb-6 text-sm text-slate-600">
            {en
              ? "Use the local sign-in code from data/workspace/.env. This is separate from your AI provider key."
              : "使用本机 data/workspace/.env 中的 LOGIN_CODE 登录。API Key 在进入工作台后填写。"}
          </p>
          <LoginForm />
          <div className="mt-6 text-center">
            <OfflineNote />
          </div>
        </div>
      </section>
    </main>
  );
}
