// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Highlights, Welcome } from "@/app/workbench/highlights";
import { Paper } from "@/app/reports/editor/chapter-parts";
import { fictionalReport } from "./manuscript";
import { samples } from "./samples";

afterEach(cleanup);
it("空工作台只引导新建", () => {
  const create = vi.fn();
  render(<Welcome create={create} />);
  fireEvent.click(screen.getByRole("button", { name: "新建文稿" }));
  expect(create).toHaveBeenCalledOnce();
});
it("优先显示真实阅读位置，为失败章节显示单独待办", () => {
  const reports = samples();
  const featured = reports[0];
  const open = vi.fn(),
    resume = vi.fn();
  render(
    <Highlights
      data={{
        reports,
        featured,
        recent: [featured],
        last: featured.position!,
        title: "主要发现",
        now: Date.now(),
      }}
      open={open}
      resume={resume}
      showPending={vi.fn()}
    />,
  );
  expect(screen.getByText(/第 4 章 主要发现/)).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: /继续编辑/ }));
  expect(resume).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText(/第 4 章生成失败/));
  expect(open).toHaveBeenCalledWith(reports[1]);
});
it("预览逐节显示待核实提示，只有纯文本，不启用编辑", () => {
  const chapter = fictionalReport().book.chapters[3];
  const literal = "<strong>示例文本</strong>";
  chapter.draft!.content[0].text = literal;
  const { container } = render(<Paper chapter={chapter} />);
  expect(screen.getByText(literal)).toBeDefined();
  expect(screen.getByText(/数值或期限缺少输入依据/)).toBeDefined();
  expect(screen.getByText(/未检索外部资料/)).toBeDefined();
  expect(container.querySelector("strong,textarea")).toBeNull();
});
