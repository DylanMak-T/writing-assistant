import { Brand, OfflineNote } from "@/components/brand";
import { LoginForm } from "./form";

export const metadata = { title: "本人登录" };
export default function LoginPage() {
  return (
    <main className="login-page grid min-h-dvh place-items-center px-5 py-10">
      <section className="login-box">
        <div className="login-sky">
          <Brand />
        </div>
        <div className="px-6 pt-7 pb-8 sm:px-9">
          <h1>登录写作工作台</h1>
          <p className="mt-2 mb-6 text-sm text-slate-600">输入本机领取的专属登录码，继续编写文稿。</p>
          <LoginForm />
          <div className="mt-6 text-center">
            <OfflineNote />
          </div>
        </div>
      </section>
    </main>
  );
}
