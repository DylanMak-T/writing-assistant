import { OutlinePage } from "../../wizard/outline-page";
export const metadata = { title: "核对信息与大纲" };
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ rid: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const { rid } = await params;
  return <OutlinePage key={rid} rid={rid} saved={(await searchParams).saved === "1"} />;
}
