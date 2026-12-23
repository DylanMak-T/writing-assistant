import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const frontend = "http://127.0.0.1:3100";
const backend = "http://127.0.0.1:8100";
const mockFetch = vi.fn<typeof fetch>();
function req(headers: Record<string, string> = {}, method = "GET", source = frontend) {
  return new NextRequest(source + "/api/v1/reports", {
    method,
    headers: { host: new URL(source).host, ...headers },
    body: method === "POST" ? "{}" : undefined,
  });
}
beforeEach(() => {
  mockFetch.mockReset();
  vi.stubGlobal("fetch", mockFetch);
  vi.stubEnv("FRONTEND_ORIGIN", undefined);
  vi.stubEnv("BACKEND_URL", backend);
  vi.stubEnv("PROXY_SHARED_SECRET", crypto.randomUUID());
});

it.each<Record<string, string>>([
  { host: "untrusted.invalid" },
  { origin: "http://127.0.0.1:3101" },
  { origin: "null" },
  { "sec-fetch-site": "cross-site" },
  { "sec-fetch-site": "same-site" },
])("只转发同源请求 %o", async (headers) => {
  expect((await proxy(req(headers))).status).toBe(403);
  expect(mockFetch).not.toHaveBeenCalled();
});
it("写请求要求明确的 Origin", async () => {
  expect((await proxy(req({}, "POST"))).status).toBe(403);
  expect(mockFetch).not.toHaveBeenCalled();
});
it("目标端口不匹配或运行环境缺少代理凭据时停止转发", async () => {
  vi.stubEnv("BACKEND_URL", "http://127.0.0.1:8101");
  expect((await proxy(req())).status).toBe(503);
  vi.stubEnv("BACKEND_URL", backend);
  vi.stubEnv("PROXY_SHARED_SECRET", undefined);
  expect((await proxy(req())).status).toBe(503);
  expect(mockFetch).not.toHaveBeenCalled();
});
it("隔离地址与常规地址严格配对", async () => {
  const source = "http://127.0.0.1:3101";
  vi.stubEnv("FRONTEND_ORIGIN", source);
  vi.stubEnv("BACKEND_URL", "http://127.0.0.1:8101");
  mockFetch.mockResolvedValueOnce(Response.json([]));
  expect((await proxy(req())).status).toBe(403);
  expect((await proxy(req({}, "GET", source))).status).toBe(200);
  expect(mockFetch.mock.calls[0][0]).toBe("http://127.0.0.1:8101/api/v1/reports");
});
it("按运行配置写入来源头，保留状态、附件头、每条 Cookie 和原始字节", async () => {
  const response = new Response(new Uint8Array([0, 8, 255]), {
    status: 201,
    headers: { "content-disposition": "attachment; filename=report.docx" },
  });
  response.headers.append("set-cookie", "a=; HttpOnly; Max-Age=0");
  response.headers.append("set-cookie", "b=; HttpOnly; Max-Age=0");
  mockFetch.mockResolvedValueOnce(response);
  const result = await proxy(
    req(
      {
        origin: frontend,
        "sec-fetch-site": "same-origin",
        "x-proxy-secret": "discard",
        "x-client-ip": "203.0.113.7",
        "x-forwarded-host": "example.invalid",
        "x-envoy-external-address": "203.0.113.11",
        cookie: "preference=list",
      },
      "POST",
    ),
  );
  const [url, options] = mockFetch.mock.calls[0];
  expect(url).toBe(backend + "/api/v1/reports");
  const forwarded = new Headers(options!.headers);
  expect(forwarded.get("origin")).toBe(backend);
  expect(forwarded.get("cookie")).toBe("preference=list");
  expect(forwarded.get("x-client-ip")).toBe("127.0.0.1");
  expect(forwarded.get("x-proxy-secret") === process.env.PROXY_SHARED_SECRET).toBe(true);
  expect(forwarded.has("x-forwarded-host") || forwarded.has("x-envoy-external-address")).toBe(false);
  expect(result.headers.has("x-proxy-secret")).toBe(false);
  expect(result.status).toBe(201);
  expect(result.headers.getSetCookie()).toHaveLength(2);
  expect(result.headers.get("content-disposition")).toContain("report.docx");
  expect([...new Uint8Array(await result.arrayBuffer())]).toEqual([0, 8, 255]);
});
it("流式事件无需等待完整响应即转发", async () => {
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  mockFetch.mockResolvedValueOnce(
    new Response(stream.readable, { headers: { "content-type": "text/event-stream" } }),
  );
  const result = await proxy(req({ origin: frontend }, "POST"));
  const reader = result.body!.getReader();
  const chunk = "event: chunk\ndata: {}\n\n";
  const sent = writer.write(new TextEncoder().encode(chunk));
  expect(new TextDecoder().decode((await reader.read()).value)).toBe(chunk);
  await sent;
  await writer.close();
});
it("代理失败只返回可公开的错误结构", async () => {
  mockFetch.mockRejectedValueOnce(new Error("internal detail"));
  const result = await proxy(req());
  expect(result.status).toBe(502);
  expect(await result.json()).toMatchObject({ error: { code: "BACKEND_UNAVAILABLE" } });
});
