"""Bounded, explicit, non-fallback generation for one outline."""
import asyncio
from datetime import datetime
import json
import re
import time

import httpx
from .outline import NUMBERS, PROMPT, offline, parse, safe_summary, titles_for
from .schemas import Problem, Usage


def validate_consent(settings, request):
    if request.mode == "mock":
        return
    if not settings.enabled or settings.chapter_sample:
        raise Problem("MODEL_DISABLED", "真实模型未获配置或批准。可单独选择离线模拟。", 403)
    if not request.approve or request.preview != safe_summary(request.facts):
        raise Problem("CONSENT_REQUIRED", "请核实本次脱敏摘要和调用费用。", 403)


async def rejected(response):
    """Keep only a status and a known category, never the provider's free-form response."""
    status = response.status_code
    if 300 <= status < 400:
        return Problem("MODEL_REDIRECT", "模型服务返回重定向，未转发凭据。")
    if status == 402:
        return Problem("MODEL_BALANCE_402", "请核对平台余额与可用额度。")
    body = bytearray()
    async for chunk in response.aiter_bytes():
        body.extend(chunk[:4096-len(body)])
        if len(body) >= 4096:
            break
    value = body.decode(errors="replace").lower()
    rules = (
        ("MODEL_UNAVAILABLE", ("model_not_found", "no available channel", "model not found",
                                "no available provider", "does not exist", "已下线", "无可用", "没有可用",
                                "模型不存在", "not support this model", "model is not available", "deprecated", "无效的模型", "no endpoint",
                                "no deployment", "invalid model", "unsupported model", "offline", "retired", "unavailable",
                                "model has been", "不支持该模型", "不支持的模型", "下架", "disabled", "not found")),
        ("MODEL_BALANCE", ("insufficient", "quota", "balance", "余额", "额度")),
        ("MODEL_ACCESS", ("permission", "unauthorized", "not allowed", "无权限", "无权")),
        ("MODEL_PARAMETER", ("parameter", "thinking", "max_tokens", "stream_options", "参数")),
    )
    code = next((k for k, terms in rules if any(t in value for t in terms)), "MODEL_REQUEST")
    return Problem(f"{code}_{status}", "模型接口未接受请求，请核对服务状态与模型用量权限。")


def provider(settings, facts, metrics, brief=None):
    titles = "\n".join(f"# 第{n}章 {t}" for n, t in zip(NUMBERS, titles_for(facts)))
    context = safe_summary(facts) if brief is None else json.dumps(
        {"原始需求": brief, "校对后的写作要求": facts.model_dump()}, ensure_ascii=False)
    return stream_chat(settings, PROMPT.format(titles=titles), context, metrics)


async def stream_chat(settings, instruction, context, metrics):
    payload = {
        "model": settings.name, "stream": True, "stream_options": {"include_usage": True},
        "max_tokens": settings.max_tokens, "temperature": settings.temperature,
        "messages": [{"role": "system", "content": instruction}, {"role": "user", "content": context}],
    }
    if settings.base == "https://api.deepseek.com":
        payload["thinking"] = {"type": "disabled"}
    if settings.chapter_sample or settings.json_output:
        payload["response_format"] = {"type":"json_object"}
    finished = False
    async with httpx.AsyncClient(timeout=settings.timeout, trust_env=False, follow_redirects=False) as client:
        async with client.stream("POST", settings.base + "/chat/completions", json=payload,
                                 headers={"Authorization": "Bearer " + settings.key}) as response:
            if response.status_code in (401, 403):
                raise Problem("MODEL_AUTH", "模型访问被拒绝，请在本机核对服务授权。")
            if response.status_code == 429:
                raise Problem("RATE_LIMIT", "模型服务繁忙，请稍后重试。")
            if response.status_code >= 500:
                raise Problem("UPSTREAM", "模型服务暂时不可用。")
            if response.status_code != 200:
                raise await rejected(response)
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                value = line[5:].strip()
                if value == "[DONE]":
                    finished = True
                    break
                try:
                    obj = json.loads(value)
                    if "error" in obj:
                        raise Problem("UPSTREAM", "模型返回错误，未写入不完整结果。")
                    ident = obj.get("id")
                    if (isinstance(ident, str) and re.fullmatch(r"[a-zA-Z0-9_.-]{1,96}", ident)
                            and settings.key not in ident and not ident.startswith(("sk-", "AKID", "AKIA"))):
                        metrics.request_id = ident
                    usage = obj.get("usage") or {}
                    if type(usage.get("prompt_tokens")) is int:
                        metrics.input_tokens = usage["prompt_tokens"]
                    if type(usage.get("completion_tokens")) is int:
                        metrics.output_tokens = usage["completion_tokens"]
                    if not obj.get("choices"):
                        continue
                    choice = obj["choices"][0]
                    if choice.get("finish_reason") not in (None, "stop"):
                        raise Problem("TRUNCATED", "生成未正常结束，请检查模型输出限制。")
                    content = choice.get("delta", {}).get("content")
                    if content is not None and not isinstance(content, str):
                        raise TypeError
                    if content:
                        yield content
                except (ValueError, AttributeError, TypeError, KeyError, IndexError):
                    raise Problem("PROTOCOL", "模型响应格式异常。") from None
    if not finished:
        raise Problem("DISCONNECTED", "模型连接提前结束，原大纲保留。")


async def mock_stream(facts):
    for line in offline(facts):
        await asyncio.sleep(0.023)
        yield line


async def generate(settings, req, emit, calls, *, brief=None):
    def source(usage):
        if req.mode == "mock":
            return mock_stream(req.facts)
        if brief is None:
            return provider(settings, req.facts, usage)
        return provider(settings, req.facts, usage, brief)
    return await generate_checked(
        settings, req.mode == "real", calls,
        source,
        lambda text: parse(text, titles_for(req.facts)), emit=emit,
    )


async def generate_checked(settings, real, calls, source, decode, *, emit=None):
    """One bounded outbound call per attempt, with a shared validation and usage contract."""
    for attempt in range(1 + (settings.retries if real else 0)):
        usage = Usage(started_at=datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
        start = time.monotonic()
        text = ""
        try:
            if real and settings.active and not settings.active():
                raise Problem("KEY_EXPIRED", "连接已清除或过期，请重新设置 API Key。", 403)
            async with asyncio.timeout(settings.timeout):
                stream = source(usage)
                async for part in stream:
                    if not part:
                        continue
                    if len(text) + len(part) > 20000:
                        raise Problem("TOO_LONG", "模型输出过长，未保存。")
                    if usage.first_ms is None:
                        usage.first_ms = round(1000 * (time.monotonic() - start))
                    text += part
                    if real and settings.key and settings.key in text:
                        raise Problem("PROTOCOL", "服务响应异常。")
                    if emit:
                        emit("chunk", {"text": part, "attempt": attempt})
            try:
                result = decode(text)
            except ValueError:
                if not emit:
                    raise Problem("INVALID_CHAPTER", "正文缺少要点或包含无依据内容。") from None
                raise Problem("INVALID_OUTLINE", "大纲格式或九章顺序有误，未保存此结果。") from None
            usage.outcome = "count_issue" if emit and result.issues() else "valid"
            return result
        except Problem as exc:
            fault = exc
        except (httpx.TimeoutException, TimeoutError):
            fault = Problem("TIMEOUT", "模型调用超时，请稍后重试。")
        except httpx.TransportError:
            fault = Problem("DISCONNECTED", "模型连接异常，请检查网络。")
        except Exception:
            fault = Problem("MODEL_INIT", "模型服务初始化或调用失败，请检查本机配置。")
        finally:
            usage.total_ms = round(1000 * (time.monotonic()-start))
            if real:
                calls.append(usage.model_dump())
        if real:
            calls[-1]["outcome"] = fault.code
        if (not real or attempt >= settings.retries
                or fault.code not in {"INVALID_OUTLINE", "INVALID_CHAPTER", "RATE_LIMIT", "UPSTREAM", "DISCONNECTED", "TIMEOUT"}):
            raise fault
        await asyncio.sleep(0.35)
