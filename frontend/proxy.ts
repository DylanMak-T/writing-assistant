import type { NextRequest } from "next/server";

const trusted = new Map([
  ["http://127.0.0.1:3100", "http://127.0.0.1:8100"],
  ["http://127.0.0.1:3101", "http://127.0.0.1:8101"],
]);

function failure(status: number, code: string, message: string) {
  return Response.json(
    { error: { code, message } },
    {
      status,
      headers: { "cache-control": "no-store" },
    },
  );
}

function allowed(request: NextRequest, frontend: URL) {
  const { headers, method } = request;
  const origin = headers.get("origin");
  const site = headers.get("sec-fetch-site");
  const read = method === "GET" || method === "HEAD";
  return (
    headers.get("host") === frontend.host &&
    (origin === frontend.origin || (read && origin === null)) &&
    (site === "same-origin" || site === null || (read && site === "none"))
  );
}

export async function proxy(request: NextRequest) {
  const source = process.env.FRONTEND_ORIGIN ?? "http://127.0.0.1:3100";
  if (!trusted.has(source) || !allowed(request, new URL(source))) {
    return failure(403, "INVALID_SOURCE", "请从本机工作台访问。");
  }
  const backend = process.env.BACKEND_URL?.replace(/\/$/, "");
  const secret = process.env.PROXY_SHARED_SECRET;
  if (!backend || backend !== trusted.get(source) || !secret?.trim()) {
    return failure(503, "SERVICE_UNAVAILABLE", "本机服务尚未就绪，请稍后重试。");
  }
  // This stage has a loopback-only listener. No forwarded client headers are trusted.
  const headers = new Headers({
    origin: backend,
    "sec-fetch-site": "same-origin",
    "x-proxy-secret": secret,
    "x-client-ip": "127.0.0.1",
    "accept-encoding": "identity",
  });
  for (const name of ["cookie", "content-type", "accept"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  try {
    const { pathname, search } = request.nextUrl;
    const response = await fetch(backend + pathname + search, {
      method: request.method,
      headers,
      body: request.body ? await request.arrayBuffer() : undefined,
      cache: "no-store",
      signal: request.signal,
      redirect: "manual",
    });
    const outgoing = new Headers({ "cache-control": "no-store", "x-accel-buffering": "no" });
    for (const name of ["content-type", "content-disposition", "retry-after", "content-security-policy"]) {
      const value = response.headers.get(name);
      if (value) outgoing.set(name, value);
    }
    for (const cookie of response.headers.getSetCookie()) outgoing.append("set-cookie", cookie);
    return new Response(response.body, { status: response.status, headers: outgoing });
  } catch {
    return failure(502, "BACKEND_UNAVAILABLE", "无法连接本机服务，请检查连接后重试。");
  }
}

export const config = { matcher: "/api/v1/:path*" };
