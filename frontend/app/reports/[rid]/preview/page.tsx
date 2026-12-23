import { Reader } from "../../editor/reader";
export const metadata = { title: "全文预览" };
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ rid: string }>;
  searchParams: Promise<{ chapter?: string }>;
}) {
  const { rid } = await params;
  const n = Number((await searchParams).chapter);
  return (
    <Reader key={rid} rid={rid} preview initial={Number.isInteger(n) && n >= 1 && n <= 9 ? n : undefined} />
  );
}
