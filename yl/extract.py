"""Turn copied or captured page text into a tool's input JSON with Claude (optional; local app only).

The JSON schema is inferred from the tool's sample, so the answer always parses and has the right shape.
Credentials: `ant auth login` (or ANTHROPIC_API_KEY). Server-side refusal fallback is on (fallbacks="default").
"""
import json

MODEL = "claude-opus-5-5"
MAX_INPUT = 60_000


class ExtractError(Exception):
    pass


def available():
    try:
        import anthropic  # noqa: F401
    except ImportError:
        return False
    return True


def schema_from(value):
    """Nullable JSON schema shaped like the sample: unknown fields come back null instead of invented."""
    if isinstance(value, dict):
        props = {k: schema_from(v) for k, v in value.items()}
        return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}
    if isinstance(value, list):
        item = value[0] if value else ""
        if all(isinstance(v, dict) for v in value) and value:
            merged = {}
            for v in value:  # union of keys across sample rows
                merged.update({k: x for k, x in v.items() if k not in merged})
            item = merged
        return {"type": ["array", "null"], "items": schema_from(item)}
    t = {bool: "boolean", int: "number", float: "number", str: "string"}.get(type(value), "string")
    return {"type": [t, "null"]}


def strip_nulls(value):
    if isinstance(value, dict):
        return {k: strip_nulls(v) for k, v in value.items() if v is not None}
    if isinstance(value, list):
        return [strip_nulls(v) for v in value if v is not None]
    return value


PROMPT = """You convert a Yonsei University student's own page text into input JSON for the tool "{tool}" ({label}).
Rules:
- Use only facts present in the page text. If a field is not in the text, use null. Never guess grades, dates, or seat counts.
- Keep course codes, titles and Korean wording exactly as written.
- Times are 24-hour "HH:MM"; days are mon..sun; dates are ISO (YYYY-MM-DD, or full ISO with +09:00 when a time is known).
- Today in Seoul is {today}. Use it for "captured_at"/"now" fields and to resolve yearless dates.
- The example below shows the expected shape and field meanings; its values are fictional, do not copy them.

Example input for this tool:
{sample}

Page text (from {source}):
<page>
{text}
</page>"""


def extract(tool, label, sample, text, source, today):
    if not available():
        raise ExtractError("AI 추출을 쓰려면 `pip install anthropic` 후 `ant auth login`(또는 ANTHROPIC_API_KEY 설정)을 하세요.")
    import anthropic

    if not text.strip():
        raise ExtractError("붙여넣은 내용이 없습니다.")
    client = anthropic.Anthropic()
    try:
        resp = client.beta.messages.create(
            model=MODEL,
            max_tokens=16000,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            output_config={"effort": "medium", "format": {"type": "json_schema", "schema": schema_from(sample)}},
            messages=[{"role": "user", "content": PROMPT.format(tool=tool, label=label, today=today, source=source or "붙여넣기",
                                                                 sample=json.dumps(sample, ensure_ascii=False, indent=1),
                                                                 text=text[:MAX_INPUT])}],
        )
    except anthropic.AuthenticationError:
        raise ExtractError("Claude 로그인이 필요합니다: 터미널에서 `ant auth login`(또는 ANTHROPIC_API_KEY 설정).")
    except anthropic.APIError as e:
        raise ExtractError(f"Claude API 오류: {getattr(e, 'message', e)}")
    if resp.stop_reason == "refusal":
        raise ExtractError("Claude가 이 내용의 처리를 거절했습니다. 직접 입력해 주세요.")
    if resp.stop_reason == "max_tokens":
        raise ExtractError("내용이 너무 길어 중간에 끊겼습니다. 필요한 부분만 붙여넣어 주세요.")
    text_out = next((b.text for b in resp.content if b.type == "text"), "")
    return {"data": strip_nulls(json.loads(text_out)), "model": resp.model}
