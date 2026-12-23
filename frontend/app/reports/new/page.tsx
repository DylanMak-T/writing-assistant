"use client";
import { useModel } from "@/components/model";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChartColumn,
  Pencil,
  Save,
  ShieldCheck,
  NotebookPen,
} from "lucide-react";
import { api, ApiError, errorText } from "@/lib/api";
import { reportSchema } from "@/lib/document";
import { Access, Message, useUnsaved } from "../shared";
import { Frame } from "../wizard/frame";

const examples = [
  {
    name: "生活随笔",
    icon: BookOpen,
    intro: "从一次城市散步出发，写一篇关于观察日常生活的文章。",
    text: "标题：重新认识熟悉的街道，文体：文章，读者：城市漫步爱好者，目的：分享观察街道细节的方法，风格：轻松细腻，篇幅：2500 字。",
  },
  {
    name: "阅读调查",
    icon: ChartColumn,
    intro: "整理读者反馈，分析社区图书馆的阅读需求。",
    text: "标题：社区阅读需求调查，文体：报告，读者：图书馆志愿者，目的：分析阅读需求并改进选书方式，风格：简明客观，篇幅：4000 字。",
  },
  {
    name: "学习指南",
    icon: NotebookPen,
    intro: "给刚开始自学的人写一篇实用的笔记整理指南。",
    text: "标题：从摘抄到自己的笔记，文体：文章，读者：自学者，目的：介绍笔记整理和回顾的方法，风格：亲切易懂，篇幅：3000 字。",
  },
];

export default function Page() {
  return <Access>{() => <ProjectStart />}</Access>;
}

function ProjectStart() {
  const connection = useModel();
  const router = useRouter();
  const [description, change] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  useUnsaved(Boolean(description));
  const n = Array.from(description).length;
  async function create(saveOnly: boolean) {
    if (busy || uncertain) return;
    if (!description.trim() || n > 2000) {
      setError("请填写 1–2000 字的写作需求。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await api("/reports", reportSchema, {
        method: "POST",
        body: { description: description.trim() },
      });
      change("");
      router.replace("/reports/" + r.id + "/outline" + (saveOnly ? "?saved=1" : ""));
    } catch (err) {
      if (!(err instanceof ApiError) || err.status === 0 || err.status >= 500) {
        setUncertain(true);
        setError("无法确认创建结果。请先在工作台核对是否已有草稿，避免重复创建。");
      } else setError(errorText(err));
      setBusy(false);
    }
  }
  return (
    <Frame
      stage={1}
      tools={
        <button className="outlineBtn" disabled={busy || uncertain} onClick={() => create(true)}>
          <Save />
          存为草稿
        </button>
      }
    >
      <div className="new-intro">
        <h1>你想写什么？</h1>
        <p>写下标题和文体，或选择下方示例。下一步可以补充读者、目的和风格。</p>
      </div>
      <section className="paper project-input">
        <div className="line">
          <label htmlFor="description">
            <Pencil size={17} />
            写作需求
          </label>
          <span className={n > 2000 ? "invalid" : ""}>{n} / 2000</span>
        </div>
        <textarea
          data-testid="project-description"
          value={description}
          onChange={(e) => {
            change(e.target.value);
            setError("");
          }}
          disabled={busy || uncertain}
          id="description"
          placeholder={
            "例如，标题：如何整理读书笔记，文体：文章，读者：自学者。\n目的：分享阅读心得，风格：轻松，篇幅：2500 字。"
          }
        />
        <Message error={error} />
        {uncertain && (
          <div className="my-3 flex gap-4">
            <a target="_blank" rel="noopener" href="/">
              查看工作台
            </a>
            <button
              className="outlineBtn"
              onClick={() => {
                setUncertain(false);
                setError("");
              }}
            >
              已核对，没有创建
            </button>
          </div>
        )}
        <div className="line foot">
          <small>本机保存 · 未检索外部资料</small>
          <button
            className="primary"
            data-testid="create-report"
            disabled={busy || uncertain}
            onClick={() => create(false)}
          >
            {busy ? "正在保存…" : "核对写作要求"}
            <ArrowRight />
          </button>
        </div>
      </section>
      <div className="example-title">
        <h2>从示例开始</h2>
        <small>点击填入，可以继续修改</small>
      </div>
      <div className="examples">
        {examples.map(({ name, intro, text, icon: Icon }) => (
          <button
            disabled={busy || uncertain}
            key={name}
            onClick={() => {
              if (
                description.trim() &&
                description !== text &&
                !window.confirm("使用示例替换当前未保存的描述？")
              )
                return;
              change(text);
              setError("");
              document.getElementById("description")?.focus();
            }}
          >
            <span className="example-icon">
              <Icon />
            </span>
            <strong>{name}</strong>
            <ArrowUpRight />
            <span className="example-copy">{intro}</span>
          </button>
        ))}
      </div>
      <p className="wizard-note">
        <ShieldCheck size={16} />
        {connection
          ? connection.model + " · 生成前将确认内容和费用"
          : "离线模板生成写作提示。可在工作台点击 API Key 启用 AI 写作。"}
      </p>
    </Frame>
  );
}
