import { z } from "zod";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

const messages: Record<number, string> = {
  401: "登录已失效，请重新登录。",
  403: "请从指定的本机地址打开工作台，并核对访问权限。",
  404: "当前内容不存在或不可访问。",
  409: "数据已变化，请重新读取后核对。",
  422: "请检查输入内容后再试。",
  429: "操作过于频繁，请稍后再试。",
  502: "无法连接本机服务，请稍后重试。",
  503: "本机服务尚未就绪，请稍后重试。",
};

export function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : "暂时无法连接，请检查网络后重试。";
}

export const errorBody = z.object({ error: z.object({ code: z.string() }) });

export function responseError(status: number, json: unknown) {
  const code = errorBody.safeParse(json).data?.error.code;
  const known: Record<string, string> = {
    MODEL_AUTH: "模型服务拒绝了密钥，请检查 API Key、服务商和模型权限。",
    MODEL_BALANCE_402: "模型账户余额不足，请核对额度。",
    KEY_EXPIRED: "密钥已过期或已更换。请回工作台设置 API Key，再重新打开文稿。",
    RATE_LIMIT: "模型请求过于频繁或额度不足，请检查用量。",
    INVALID_OUTLINE: "模型返回的大纲格式不符合要求，请核对后重试。",
    TIMEOUT: "模型响应超时，请检查网络后重试。",
    DISCONNECTED: "模型连接中断，请检查网络。",
    UPSTREAM: "模型服务暂时不可用，请稍后重试。",
    CONSENT_REQUIRED: "请先确认本次请求和费用。",
    EXPORT_NOT_READY: "当前稿件已变化或仍有缺章，请核对最新版本后再导出。",
    EXPORT_UNAVAILABLE: "下载文件已失效，请核对最新版本后重新导出。",
    OUTLINE_REQUIRED: "请先核对并确认最新大纲。",
    INTERRUPTED: "上次生成已中断，请核对已保存内容。",
    CONFIRM_REPLACE: "请先确认新版本的替换范围。",
    SAMPLE_ONLY: "当前文稿不在本次授权范围内。",
  };
  return new ApiError(
    status,
    (code && known[code]) || messages[status] || "服务暂时不可用，请稍后再试。",
    code,
  );
}

export async function api<T>(
  path: string,
  schema: z.ZodType<T>,
  options: {
    method?: "GET" | "POST" | "PUT";
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch("/api/v1" + path, {
    method: options.method || "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: options.body === undefined ? undefined : { "content-type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  });
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw responseError(response.status, json);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new ApiError(0, "服务返回的数据不完整，请重新读取。");
  return parsed.data;
}

export const connectionSchema = z.object({
  provider: z.enum(["OpenAI", "DeepSeek"]),
  model: z.string(),
  id: z.string(),
});
export type Connection = z.infer<typeof connectionSchema>;
export const session = (signal?: AbortSignal) =>
  api(
    "/auth/me",
    z.object({
      authenticated: z.boolean(),
      trial_report_id: z.string().nullish(),
      connection: connectionSchema.nullish(),
    }),
    { signal },
  );

export const login = (code: string) =>
  api("/auth/login", z.object({ authenticated: z.literal(true) }), { method: "POST", body: { code } });

export const logout = (all: boolean) =>
  api("/auth/logout", z.object({ authenticated: z.literal(false) }), { method: "POST", body: { all } });

export function modelRequest(connection: Connection | null) {
  return connection
    ? { mode: "real" as const, approve: true, connection_id: connection.id }
    : { mode: "mock" as const };
}
