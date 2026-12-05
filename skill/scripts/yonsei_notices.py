#!/usr/bin/env python3
"""Public Yonsei notice runtime shared by search-, list-...-deadlines and watch-yonsei-notices.

Reads the official board RSS (https://www.yonsei.ac.kr/bbs/sc/<board>/rssList.do), stdlib only, no login.
  search     filter notices by keyword and publication date
  deadlines  fetch detail pages and extract dated mentions near deadline words
  watch      compare the current window with a user-chosen state file
Prints one JSON object.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import html
import json
import re
import sys
import urllib.request
from pathlib import Path

BASE = "https://www.yonsei.ac.kr"
SOURCES = {"university": ("58", "연세대 공지사항"), "external": ("59", "외부 공지")}
ROWS = 100
MAX_BYTES = 2_000_000
MAX_TEXT = 40_000
UA = "Mozilla/5.0 (yonsei-student-life notice reader)"
DEADLINE_WORDS = ("마감", "까지", "기한", "기간", "접수", "신청", "제출", "deadline", "due", "until")


def fetch(url: str, timeout: int = 20) -> str:
    if not url.startswith(BASE + "/"):
        raise ValueError(f"not an official board url: {url}")
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(MAX_BYTES).decode("utf-8", "replace")


def clean(text: str) -> str:
    text = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", text)
    text = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>|</tr>", "\n", text)
    text = html.unescape(re.sub(r"<[^>]+>", " ", text)).replace("\xa0", " ")
    return re.sub(r"[ \t]+", " ", re.sub(r"\n\s*\n+", "\n", text)).strip()


def parse_rss(xml: str, source: str) -> list[dict]:
    board, label = SOURCES[source]
    out = []
    for item in re.findall(r"(?s)<item>(.*?)</item>", xml):
        def tag(name):
            m = re.search(rf"(?s)<{name}>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</{name}>", item)
            return m.group(1).strip() if m else ""
        link = tag("link")
        m = re.search(r"/bbs/sc/\d+/(\d+)/artclView\.do", link)
        if not m:
            continue
        title = clean(tag("title"))
        title = title[:-1].rstrip() if title.endswith("}") else title  # the board's RSS appends a stray "}"
        out.append({
            "id": f"{board}:{m.group(1)}",
            "source": source,
            "board": label,
            "title": title,
            "url": f"{BASE}/bbs/sc/{board}/{m.group(1)}/artclView.do",
            "published": tag("pubDate")[:10],
            "published_at": tag("pubDate")[:19],
            "author": clean(tag("author")),
            "summary": clean(tag("description"))[:300],
        })
    return out


def collect(source: str) -> tuple[list[dict], list[dict]]:
    notices, errors = [], []
    for name in (SOURCES if source == "all" else [source]):
        board, _ = SOURCES[name]
        try:
            notices += parse_rss(fetch(f"{BASE}/bbs/sc/{board}/rssList.do?row={ROWS}"), name)
        except Exception as e:  # one board failing should not hide the other
            errors.append({"source": name, "error": str(e)[:200]})
    notices.sort(key=lambda n: n["published_at"], reverse=True)
    return notices, errors


def matches(n: dict, contains: list[str], date_from: str | None, date_to: str | None) -> bool:
    hay = f"{n['title']} {n['summary']} {n['author']}".casefold()
    if any(word.casefold() not in hay for word in contains):
        return False
    if date_from and n["published"] < date_from:
        return False
    if date_to and n["published"] > date_to:
        return False
    return True


def detail_text(url: str) -> str:
    page = fetch(url)
    i = page.find('class="txt"')
    body = page[i:] if i >= 0 else page
    for stop in ('class="view-file"', 'class="artclFile', 'class="pre-next', 'class="btn-area', "이전글"):
        j = body.find(stop)
        if j > 0:
            body = body[:j]
    return clean(body)[:MAX_TEXT]


DATE_RE = re.compile(
    r"(?:(?P<y>20\d{2})\s*(?:년|[./-])\s*)?(?P<m>1[0-2]|0?[1-9])\s*(?:월|[./])\s*(?P<d>3[01]|[12]\d|0?[1-9])(?!\d)\.?\s*일?"
    r"(?:\s*\(\s*[월화수목금토일]\s*\))?"
    r"(?:\s*(?P<ampm>오전|오후)?\s*(?P<h>[01]?\d|2[0-3])\s*(?::\s*(?P<mi>[0-5]\d)|시(?:\s*(?P<mi2>[0-5]?\d)\s*분)?))?"
)
RANGE_SEP = re.compile(r"^\s*[~∼～\-–—]\s*$")


def extract_dates(text: str, published: str, include_all: bool) -> list[dict]:
    pub = dt.date.fromisoformat(published)
    found = []
    for m in DATE_RE.finditer(text):
        try:
            month, day = int(m["m"]), int(m["d"])
            if m["y"]:
                year = int(m["y"])
            else:
                if not (m["h"] or "월" in m.group(0) or "일" in m.group(0) or "(" in m.group(0)):
                    continue  # bare "3.5" is too often a section number or decimal
                year = pub.year + (1 if pub.month == 12 and month == 1 else 0)
            date = dt.date(year, month, day)
        except ValueError:
            continue
        time = None
        if m["h"]:
            hour = int(m["h"]) + (12 if m["ampm"] == "오후" and int(m["h"]) < 12 else 0)
            time = f"{hour:02d}:{int(m['mi'] or m['mi2'] or 0):02d}"
        found.append({"start": m.start(), "end": m.end(), "date": date.isoformat(), "time": time, "text": m.group(0).strip()})
    out = []
    for i, f in enumerate(found):
        before = text[found[i - 1]["end"]:f["start"]] if i else ""
        after = text[f["end"]:found[i + 1]["start"]] if i + 1 < len(found) else ""
        role = "end" if i and RANGE_SEP.match(before) else ("start" if i + 1 < len(found) and RANGE_SEP.match(after) else "single")
        a, b = max(0, f["start"] - 60), min(len(text), f["end"] + 40)
        context = re.sub(r"\s+", " ", text[a:b]).strip()
        is_deadline = role == "end" or any(w in context.casefold() for w in DEADLINE_WORDS)
        if not include_all and not is_deadline:
            continue
        out.append({"date": f["date"], "time": f["time"], "range_role": role, "text": f["text"], "context": context, "deadline_like": is_deadline})
    seen, unique = set(), []
    for x in out:
        key = (x["date"], x["time"], x["range_role"])
        if key not in seen:
            seen.add(key)
            unique.append(x)
    return unique


def cmd_search(a) -> dict:
    notices, errors = collect(a.source)
    hits = [n for n in notices if matches(n, a.contains, a.date_from, a.date_to)][: a.limit]
    return {"schema": "yonsei-notice-search/v1", "source": a.source, "query": {"contains": a.contains, "from": a.date_from, "to": a.date_to},
            "window_count": len(notices), "count": len(hits), "notices": hits, "errors": errors, "partial": bool(errors)}


def cmd_deadlines(a) -> dict:
    notices, errors = collect(a.source)
    hits = [n for n in notices if matches(n, a.contains, a.date_from, a.date_to)][: a.limit]
    as_of = a.as_of or dt.date.today().isoformat()
    results = []
    for n in hits:
        text, status = n["summary"], "rss-only"
        if not a.no_fetch_details:
            try:
                text, status = detail_text(n["url"]), "fetched"
            except Exception as e:
                errors.append({"notice": n["id"], "error": str(e)[:200]})
                status = "failed"
        mentions = extract_dates(f"{n['title']}\n{text}", n["published"], a.include_all_dates)
        mentions = [m for m in mentions if (not a.deadline_from or m["date"] >= a.deadline_from) and (not a.deadline_to or m["date"] <= a.deadline_to)]
        for m in mentions:
            m["status"] = "upcoming" if m["date"] >= as_of else "past"
        results.append({**n, "detail_status": status, "mentions": mentions})
    upcoming = sorted(({"date": m["date"], "time": m["time"], "title": r["title"], "url": r["url"], "context": m["context"]}
                       for r in results for m in r["mentions"] if m["status"] == "upcoming" and m["range_role"] != "start"),
                      key=lambda x: (x["date"], x["time"] or "99"))
    return {"schema": "yonsei-notice-deadlines/v1", "as_of": as_of, "count": len(results), "notices": results, "upcoming": upcoming,
            "errors": errors, "partial": bool(errors), "note": "extracted deadline mentions, not an official calendar"}


def fingerprint(n: dict) -> str:
    return hashlib.sha256(f"{n['title']}|{n['summary']}".encode()).hexdigest()[:16]


def cmd_watch(a) -> dict:
    if not a.state:
        raise SystemExit("--state is required: choose where to keep the baseline")
    path = Path(a.state)
    query = {"source": a.source, "contains": a.contains}
    notices, errors = collect(a.source)
    if errors and not notices:
        return {"schema": "yonsei-notice-watch/v1", "error": "board unavailable", "errors": errors}
    current = {n["id"]: n for n in notices if matches(n, a.contains, None, None)}
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() and not a.reset else None
    if old and old.get("query") != query:
        raise SystemExit("this state file was made for a different query; use another --state or pass --reset")
    result = {"schema": "yonsei-notice-watch/v1", "query": query, "initialized": old is None, "added": [], "updated": [], "missing_from_current_window": [], "errors": errors}
    if old:
        seen = old.get("items", {})
        result["added"] = [n for i, n in current.items() if i not in seen]
        result["updated"] = [n for i, n in current.items() if i in seen and seen[i] != fingerprint(n)]
        oldest = min((n["published"] for n in current.values()), default="")
        result["missing_from_current_window"] = [i for i in seen if i not in current and old.get("published", {}).get(i, "") >= oldest]
    if not a.dry_run:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"query": query, "items": {i: fingerprint(n) for i, n in current.items()},
                                    "published": {i: n["published"] for i, n in current.items()}}, ensure_ascii=False), encoding="utf-8")
    result["current_count"] = len(current)
    return result


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    for name in ("search", "deadlines", "watch"):
        s = sub.add_parser(name, aliases=["changes"] if name == "watch" else [])  # watch_yonsei_notices.py calls it "changes"
        s.add_argument("--source", choices=["all", *SOURCES], default="all")
        s.add_argument("--contains", action="append", default=[])
        s.add_argument("--from", dest="date_from")
        s.add_argument("--to", dest="date_to")
        s.add_argument("--limit", type=int, default=20)
    d = sub.choices["deadlines"]
    d.add_argument("--as-of")
    d.add_argument("--deadline-from")
    d.add_argument("--deadline-to")
    d.add_argument("--include-all-dates", action="store_true")
    d.add_argument("--no-fetch-details", action="store_true")
    w = sub.choices["watch"]
    w.add_argument("--state")
    w.add_argument("--dry-run", action="store_true")
    w.add_argument("--reset", action="store_true")
    a = p.parse_args(argv)
    a.limit = max(1, min(a.limit, ROWS))
    result = {"search": cmd_search, "deadlines": cmd_deadlines, "watch": cmd_watch, "changes": cmd_watch}[a.cmd](a)
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
