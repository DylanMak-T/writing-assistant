"use client";
import { useModel, consent } from "@/components/model";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, ListChecks, Save, Sparkles } from "lucide-react";
import { api, ApiError, errorText } from "@/lib/api";
import {
  endpoint,
  factsSchema,
  generateOutline,
  getReport,
  reportSchema,
  type DocumentData,
  type Facts,
} from "@/lib/document";
import { Access, failureText, Message, Opening, usePosition, useUnsaved } from "../shared";
import { Frame } from "./frame";
import { OutlineEditor } from "./outline-editor";

export function OutlinePage({ rid, saved }: { rid: string; saved: boolean }) {
  return <Access>{() => <Wizard rid={rid} saved={saved} />}</Access>;
}
function Wizard({ rid, saved }: { rid: string; saved: boolean }) {
  const connection = useModel();
  const [report, setReport] = useState<DocumentData>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(saved ? "草稿已保存，可从工作台继续。" : "");
  const [stream, setStream] = useState<string | null>(null);
  const generating = report?.state === "generating";
  const syncError = usePosition(
    report?.id,
    report?.version,
    report?.tree || generating ? "outline" : "facts",
  );
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      getReport(rid, ctrl.signal)
        .then((data) => {
          if (ctrl.signal.aborted) return;
          setReport(data);
        })
        .catch((err) => {
          if (!ctrl.signal.aborted) setError(errorText(err));
        });
    }, 0);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [rid]);
  useEffect(() => {
    if (!generating) return;
    const ctrl = new AbortController();
    let timer: number;
    async function poll() {
      try {
        const data = await getReport(rid, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setReport(data);
        if (data.state !== "generating") {
          setError(data.state === "failed" ? "上次生成未完成，请核对后重试。" : "");
          return;
        }
      } catch {
        if (ctrl.signal.aborted) return;
        setError("连接中断，正在重新检查大纲进度…");
      }
      timer = window.setTimeout(poll, document.hidden ? 5000 : 1500);
    }
    timer = window.setTimeout(poll, 1200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [generating, rid]);

  if (!report) return <Opening error={error} />;
  async function generate(data: DocumentData, facts: Facts) {
    if (
      !connection &&
      data.mode === "real" &&
      !window.confirm("当前没有配置 API Key，继续将用离线模板生成新版大纲。确认继续？")
    )
      return;
    if (connection && !window.confirm(consent(connection, "outline") + "\n确认生成大纲？")) return;
    setStream("");
    setError("");
    setNotice("");
    try {
      const current = await generateOutline(data, facts, setStream, connection);
      setReport(current);
      setNotice("九章大纲已保存，请核对后确认。");
    } catch (err) {
      setError(failureText(err));
      if (!(err instanceof ApiError && [401, 403, 409, 422].includes(err.status))) {
        try {
          const current = await getReport(rid);
          setReport(current);
          if (current.version > data.version) {
            setNotice("已重新读取保存的大纲。");
            setError("");
          }
        } catch {
          setError("连接中断，请刷新核对已保存的进度，未自动重试。");
        }
      }
    } finally {
      setStream(null);
    }
  }
  if (generating || stream !== null)
    return (
      <Frame stage={3}>
        <h1>正在生成文稿大纲</h1>
        <p>{connection?.model ?? "离线样例"} · 未检索外部资料。离开后可从工作台查看生成结果。</p>
        <Message error={error} />
        <section className="paper" aria-busy="true">
          <h2>大纲预览</h2>
          <div className="stream-copy">{stream || "正在读取生成进度…"}</div>
        </section>
      </Frame>
    );
  const props = {
    report,
    update: setReport,
    generate,
    error: error || syncError,
    notice,
    feedback: (err = "", message = "") => {
      setError(err);
      setNotice(message);
    },
  };
  return report.tree ? (
    <OutlineEditor key={report.version} {...props} />
  ) : (
    <FactsEditor key={report.updated_at} {...props} />
  );
}

export type WizardProps = {
  report: DocumentData;
  update: (data: DocumentData) => void;
  generate: (data: DocumentData, facts: Facts) => Promise<void>;
  error: string;
  notice: string;
  feedback: (error?: string, notice?: string) => void;
};
const fields = {
  name: "标题",
  genre: "文体",
  style: "语言风格",
  length: "目标篇幅",
  audience: "目标读者",
  purpose: "写作目的",
};

function FactsEditor({ report, update, generate, error, notice, feedback }: WizardProps) {
  const {
    register,
    handleSubmit,
    control,
    formState: { isDirty, isSubmitting, errors },
    reset,
  } = useForm<Facts>({ defaultValues: report.facts, resolver: zodResolver(factsSchema) });
  const facts = useWatch({ control });
  useUnsaved(isDirty);
  const save = handleSubmit(async (values) => {
    if (isSubmitting) return;
    feedback();
    try {
      const next = await api(endpoint(report.id) + "/facts", reportSchema, {
        method: "PUT",
        body: { version: 0, updated_at: report.updated_at, facts: values },
      });
      reset(next.facts);
      update(next);
      feedback("", "草稿已保存，可从工作台继续。");
    } catch (err) {
      feedback(failureText(err));
    }
  });
  const submit = handleSubmit(async (values) => {
    if (isSubmitting) return;
    try {
      const data = isDirty
        ? await api(endpoint(report.id) + "/facts", reportSchema, {
            method: "PUT",
            body: { version: 0, updated_at: report.updated_at, facts: values },
          })
        : report;
      reset(data.facts);
      update(data);
      await generate(data, data.facts);
    } catch (err) {
      feedback(failureText(err));
    }
  });
  return (
    <Frame
      stage={2}
      tools={
        <button className="outlineBtn" disabled={isSubmitting} onClick={save} data-testid="save-facts">
          <Save />
          存为草稿
        </button>
      }
    >
      <h1>核对写作要求</h1>
      <p>选择文章或报告模板，再补充写作要求。篇幅仅供写作时参考。</p>
      <Message
        error={error || (report.state === "failed" ? "上次大纲生成未完成，请核对信息后重新生成。" : "")}
        notice={isDirty ? "尚有未保存的修改" : notice}
      />
      <form onSubmit={submit} className="paper">
        <div className="line">
          <h2>写作要求</h2>
          <span className="compact">
            <ListChecks size={16} />
            已填写 {Object.values(facts).filter((v) => v?.trim()).length} / 6 项
          </span>
        </div>
        <fieldset className="field-grid" disabled={isSubmitting}>
          {(Object.keys(fields) as (keyof Facts)[]).map((key) => (
            <label key={key}>
              {fields[key]}
              {key === "genre" ? (
                <select {...register(key)} aria-label={fields[key]} data-testid="fact-genre">
                  <option value="文章">文章</option>
                  <option value="报告">报告</option>
                </select>
              ) : (
                <input
                  {...register(key)}
                  aria-label={fields[key]}
                  data-testid={"fact-" + key}
                  maxLength={100}
                  placeholder="待补充"
                  autoComplete="off"
                />
              )}
              {errors[key] && <small className="invalid">{errors[key]?.message}</small>}
            </label>
          ))}
        </fieldset>
        <details className="original" open>
          <summary className="cursor-pointer font-medium">原始描述</summary>
          <p>{report.description}</p>
        </details>
        <div className="line foot">
          <Link
            href="/"
            className="outlineBtn"
            onNavigate={(event) => {
              if (isDirty && !window.confirm("离开后将丢失本页未保存的修改，确定返回工作台？"))
                event.preventDefault();
            }}
          >
            返回工作台
          </Link>
          <button className="primary" type="submit" disabled={isSubmitting} data-testid="generate-outline">
            <Sparkles />
            生成大纲
            <ArrowRight />
          </button>
        </div>
      </form>
      <p className="wizard-note">只生成九章大纲，确认后可另行生成正文。未检索外部资料。</p>
    </Frame>
  );
}
