"""HTTP API + static files. Same handler runs locally (app.py) and on Vercel (api/index.py, public mode).

Public mode: only tools that work on data the visitor types in, plus public notices. Nothing is stored.
Local mode adds: saved datasets, the dedicated browser, AI extraction, LearnUs HTML parsing, notice watch.
"""
import hashlib
import importlib.util
import json
import mimetypes
import os
import traceback
import urllib.parse
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler
from zoneinfo import ZoneInfo

from . import actions, browser, extract, store, tools

PUBLIC = os.environ.get("YL_PUBLIC") == "1" or bool(os.environ.get("VERCEL"))
STATIC = tools.ROOT / "public"
SEOUL = ZoneInfo("Asia/Seoul")
MAX_BODY = 3_000_000
DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

_spec = importlib.util.spec_from_file_location("yonsei_notices", tools.ROOT / "skill" / "scripts" / "yonsei_notices.py")
notices = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(notices)


class ApiError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def now_seoul():
    return datetime.now(SEOUL)


def notice_args(q, **extra):
    import argparse
    contains = [w for w in (q.get("q") or "").split() if w]
    a = argparse.Namespace(source=q.get("source") or "all", contains=contains, date_from=q.get("from") or None, date_to=q.get("to") or None,
                           limit=max(1, min(int(q.get("limit") or 20), notices.ROWS)), as_of=None, deadline_from=None, deadline_to=None,
                           include_all_dates=False, no_fetch_details=False, state=None, dry_run=False, reset=False)
    for k, v in extra.items():
        setattr(a, k, v)
    if a.source not in ("all", *notices.SOURCES):
        raise ApiError("source must be all, university or external")
    return a


_deadline_cache = {}


def upcoming_deadlines(limit=15):
    key = now_seoul().strftime("%Y-%m-%d %H")  # detail pages are fetched at most once an hour
    if key not in _deadline_cache:
        _deadline_cache.clear()
        _deadline_cache[key] = notices.cmd_deadlines(notice_args({"limit": str(limit)}, as_of=now_seoul().date().isoformat()))
    return _deadline_cache[key]


def to_iso(value, now):
    """Any date text the tools hand back -> ISO with +09:00, or None if it is not a date."""
    if not value:
        return None
    text = str(value).strip()
    try:
        d = datetime.fromisoformat(text.replace("Z", "+00:00"))
        return (d if d.tzinfo else d.replace(tzinfo=SEOUL)).isoformat(timespec="seconds")
    except ValueError:
        pass
    m = notices.DATE_RE.search(text)
    if not m:
        return None
    try:
        year = int(m["y"]) if m["y"] else now.year
        hour = int(m["h"] or 23) + (12 if m["ampm"] == "오후" and m["h"] and int(m["h"]) < 12 else 0)
        minute = int(m["mi"] or m["mi2"] or (0 if m["h"] else 59))
        return datetime(year, int(m["m"]), int(m["d"]), hour, minute, tzinfo=SEOUL).isoformat(timespec="seconds")
    except ValueError:
        return None


def build_today():
    """Merge saved classes, LearnUs deadlines, applications, scholarships and notice deadlines into the skill's briefing."""
    now = now_seoul()
    today = DAYS[now.weekday()]
    items, sources = [], []

    def ds(name):
        d = store.get(name) if not PUBLIC else None
        return (d or {}).get("result") or {}

    for c in ds("list_classes").get("classes", []):
        for m in c.get("meetings", []):
            if m.get("day") == today and m.get("start"):
                items.append({"title": f"{c.get('title')} ({m.get('location') or '장소 미정'})", "category": "수업",
                              "due_at": f"{now.date()}T{m['start']}:00+09:00", "source": "내 수업", "status": "scheduled"})
    if items:
        sources.append("내 수업")
    learnus = ds("learnus_deadlines")
    for d in learnus.get("deadlines", []):
        items.append({"title": d.get("assignment"), "category": "LearnUs", "due_at": d.get("deadline"), "source": "LearnUs", "url": d.get("url")})
    if learnus:
        sources.append("LearnUs")
    for sec in ds("build_application_radar").get("sections", {}).values():
        for a in sec if isinstance(sec, list) else []:
            items.append({"title": a.get("name"), "category": "학사 신청", "due_at": a.get("closes_at"), "source": "학사 신청", "url": a.get("source"),
                          "needs_review": a.get("eligible") in (None, "unknown")})
    for s in ds("rank_scholarships").get("opportunities", []):
        items.append({"title": s.get("name"), "category": "장학", "due_at": s.get("deadline"), "source": "장학", "url": s.get("source")})
    errors = []
    try:
        dl = upcoming_deadlines()
        for u in dl["upcoming"]:
            t = u["time"] or "23:59"
            items.append({"title": u["title"], "category": "공지 마감", "due_at": f"{u['date']}T{t}:00+09:00", "source": "연세대 공지", "url": u["url"], "context": u["context"]})
        sources.append("연세대 공지")
        errors += dl["errors"]
    except Exception as e:
        errors.append({"source": "notices", "error": str(e)[:200]})
    items = [i for i in items if i.get("title")]
    for i in items:
        raw = i.get("due_at")
        i["due_at"] = to_iso(raw, now)
        if raw and not i["due_at"]:
            i["needs_review"] = True  # keep it visible under 확인 필요 instead of crashing the briefing
    briefing = tools.run("build_daily_briefing", {"items": items}, ["--now", now.isoformat(timespec="seconds")])
    urls = {(i["title"], i.get("due_at")): i for i in items}
    for sec in briefing.get("sections", {}).values():
        for b in sec:
            src = urls.get((b["title"], b.get("due_at"))) or {}
            b["url"], b["context"] = src.get("url"), src.get("context")
    shown = {(b["title"], b.get("due_at")) for sec in briefing.get("sections", {}).values() for b in sec}
    later = sorted((i for i in items if i.get("due_at") and (i["title"], i["due_at"]) not in shown and i["due_at"] > now.isoformat()), key=lambda i: i["due_at"])
    return {"now": now.isoformat(timespec="seconds"), "weekday": today, "briefing": briefing, "later": later[:20], "sources": sources, "errors": errors}


class Handler(BaseHTTPRequestHandler):
    server_version = "YonseiLife/1.0"

    def log_message(self, fmt, *args):  # keep the console quiet except errors
        pass

    # --- plumbing ---
    def send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_BODY:
            raise ApiError("요청이 너무 큽니다.", 413)
        try:
            return json.loads(self.rfile.read(n) or b"{}")
        except json.JSONDecodeError:
            raise ApiError("JSON 형식이 아닙니다.")

    def local_only(self):
        if PUBLIC:
            raise ApiError("이 기능은 내 PC에서 실행하는 앱에서만 됩니다.", 403)
        # browsers send Origin on cross-site POSTs: refuse other sites driving the local app
        origin = self.headers.get("Origin")
        if origin and urllib.parse.urlsplit(origin).hostname not in ("127.0.0.1", "localhost"):
            raise ApiError("다른 사이트에서 온 요청은 받지 않습니다.", 403)

    def static(self, path):
        rel = urllib.parse.unquote(path).lstrip("/") or "index.html"
        f = (STATIC / rel).resolve()
        if not str(f).startswith(str(STATIC.resolve())) or not f.is_file():
            f = STATIC / "index.html"  # single-page app: unknown paths load the shell
        data = f.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", (mimetypes.guess_type(f.name)[0] or "application/octet-stream") + ("; charset=utf-8" if f.suffix in (".html", ".js", ".css") else ""))
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")

    def do_DELETE(self):
        self.dispatch("DELETE")

    def dispatch(self, method):
        url = urllib.parse.urlsplit(self.path)
        if not url.path.startswith("/api/"):
            if method == "GET":
                return self.static(url.path)
            return self.send_json({"error": "not found"}, 404)
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        if not PUBLIC and host not in ("127.0.0.1", "localhost"):
            return self.send_json({"error": "local app answers only on 127.0.0.1"}, 403)  # blocks DNS-rebinding sites
        q = {k: v[-1] for k, v in urllib.parse.parse_qs(url.query).items()}
        path = "/api/" + q.pop("_p") if PUBLIC and "_p" in q else url.path  # Vercel rewrite hands the original path as ?_p=
        parts = path[5:].strip("/").split("/")
        try:
            handler = getattr(self, f"api_{method.lower()}_{parts[0]}", None)
            if not handler:
                raise ApiError("not found", 404)
            self.send_json(handler(parts[1:], q))
        except ApiError as e:
            self.send_json({"error": str(e)}, e.status)
        except (tools.ToolError, browser.BrowserError, extract.ExtractError, actions.ActionError) as e:
            self.send_json({"error": str(e)}, 422)
        except Exception as e:
            traceback.print_exc()
            self.send_json({"error": f"서버 오류: {e}"}, 500)

    # --- endpoints ---
    def api_get_meta(self, parts, q):
        return {"mode": "public" if PUBLIC else "local", "ai": (not PUBLIC) and extract.available(),
                "now": now_seoul().isoformat(timespec="seconds"), "tools": tools.catalog(public_only=PUBLIC),
                "html_tools": [{"name": k, "label": v[2]} for k, v in tools.HTML_TOOLS.items()] if not PUBLIC else []}

    def api_post_run(self, parts, q):
        if not parts:
            raise ApiError("tool name required")
        name = parts[0]
        if name not in tools.TOOLS:
            raise ApiError(f"모르는 도구: {name}", 404)
        if PUBLIC and not tools.TOOLS[name][4]:
            raise ApiError("이 도구는 로그인 정보가 필요해서 내 PC 앱에서만 됩니다.", 403)
        b = self.body()
        data = b.get("input")
        if not isinstance(data, (dict, list)):
            raise ApiError("input must be a JSON object")
        extra = []
        if name == "prepare_certificate_issue":
            extra = ["--platform", b.get("platform") or "windows"]
        elif name == "build_daily_briefing":
            extra = ["--now", now_seoul().isoformat(timespec="seconds")]
        result = tools.run(name, data, extra)
        if b.get("save") and not PUBLIC:
            self.local_only()
            store.put(name, data, result, b.get("source") or "manual")
        return {"result": result}

    def api_get_data(self, parts, q):
        self.local_only()
        return store.get(parts[0]) if parts else {k: {"saved_at": v["saved_at"], "source": v["source"]} for k, v in store.all_datasets().items()}

    def api_delete_data(self, parts, q):
        self.local_only()
        store.delete(parts[0])
        return {"ok": True}

    def api_get_notices(self, parts, q):
        return notices.cmd_search(notice_args(q))

    def api_get_deadlines(self, parts, q):
        a = notice_args(q, as_of=now_seoul().date().isoformat())
        a.limit = min(a.limit, 15)  # each notice costs one detail-page fetch
        return notices.cmd_deadlines(a)

    def api_post_watch(self, parts, q):
        self.local_only()
        b = self.body()
        a = notice_args({"q": b.get("q", ""), "source": b.get("source", "all")})
        key = hashlib.sha256(json.dumps([a.source, a.contains], ensure_ascii=False).encode()).hexdigest()[:12]
        a.state = str(store.HOME / "watch" / f"{key}.json")
        return notices.cmd_watch(a)

    def api_get_service(self, parts, q):
        if not q.get("q"):
            raise ApiError("q required")
        return tools.find_service(q["q"], q.get("campus") or "sinchon")

    def api_get_today(self, parts, q):
        return build_today()

    def api_post_learnus(self, parts, q):
        self.local_only()
        b = self.body()
        name = b.get("tool")
        html = b.get("html") or ""
        base = b.get("base_url") or "https://ys.learnus.org/"
        if not browser.allowed(base):
            raise ApiError("base_url은 LearnUs 주소여야 합니다.")
        result = tools.run_html(name, html, base)
        store.put(name, {"base_url": base}, result, b.get("source") or "html")
        return {"result": result}

    def api_get_browser(self, parts, q):
        self.local_only()
        return browser.status()

    def api_post_browser(self, parts, q):
        self.local_only()
        b = self.body()
        action = parts[0] if parts else "open"
        if action == "open":
            return browser.open_browser(b.get("url") or browser.PORTAL)
        if action == "capture":
            return browser.capture(b.get("page_id"), b.get("navigate"))
        raise ApiError("unknown browser action", 404)

    def api_post_extract(self, parts, q):
        self.local_only()
        b = self.body()
        name = b.get("tool")
        if name not in tools.TOOLS:
            raise ApiError("모르는 도구")
        return extract.extract(name, tools.TOOLS[name][3], tools.sample(name), b.get("text") or "", b.get("source"), now_seoul().isoformat(timespec="seconds"))

    # --- real actions (PC app only) ---
    def api_get_act(self, parts, q):
        self.local_only()
        if parts and parts[0] == "status" and len(parts) > 1:
            return actions.job_status(parts[1])
        if parts and parts[0] == "login":
            return {"logged_in": browser.status()["running"] and browser.logged_in()}
        raise ApiError("not found", 404)

    def api_post_act(self, parts, q):
        self.local_only()
        b = self.body()
        action = parts[0] if parts else ""
        if action == "cert-prepare":
            return actions.cert_prepare()
        if action == "cert-issue":
            return actions.cert_issue(b)
        if action == "open":
            return actions.open_service(b.get("name"))
        if action == "native-stop":
            return actions.native_stop()
        if action == "native-start":
            return actions.native_start()
        if action == "open-pdf":
            return actions.open_pdf(b.get("path") or "")
        raise ApiError("not found", 404)

