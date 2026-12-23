import { useModel } from "@/components/model";
import { Check, UserRound } from "lucide-react";
import { Back } from "../shared";
import "./wizard.css";

export function Frame({
  stage,
  tools,
  children,
}: {
  stage: 1 | 2 | 3;
  tools?: React.ReactNode;
  children: React.ReactNode;
}) {
  const connection = useModel();
  return (
    <div className="wizard">
      <header className="report-head">
        <Back />
        <span className="report-title">{stage === 3 ? "文稿大纲" : "新建文稿"}</span>
        <span className="report-chip">{connection?.provider ?? "离线样例"}</span>
        <ol className="steps" aria-label="文稿创建进度">
          {["描述需求", "核对信息", "确认大纲"].map((label, index) => (
            <li
              key={label}
              aria-current={index + 1 === stage ? "step" : undefined}
              data-done={index + 1 < stage}
            >
              <span>{index + 1 < stage ? <Check size={14} /> : index + 1}</span>
              {label}
            </li>
          ))}
        </ol>
        <div className="report-tools">
          {tools}
          <span className="personal" aria-label="本人登录">
            <UserRound size={17} />
          </span>
        </div>
      </header>
      <main className={stage === 1 ? "project-start" : "project-form"}>{children}</main>
    </div>
  );
}
