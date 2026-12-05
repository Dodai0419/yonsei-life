"""Dedicated Chrome/Edge window the student logs into themselves; the app only reads page text from it.

Uses the Chrome DevTools Protocol on 127.0.0.1 with its own profile folder (~/.yonsei-life/browser).
Never reads cookies, passwords or storage; only document text of official Yonsei pages.
"""
import base64
import json
import os
import shutil
import socket
import struct
import subprocess
import urllib.parse
import urllib.request
from pathlib import Path

from . import store

PORT = int(os.environ.get("YL_CDP_PORT", "9333"))
PROFILE = store.HOME / "browser"
PORTAL = "https://portal.yonsei.ac.kr/ui/index.html"
ALLOWED = ("yonsei.ac.kr", "learnus.org")  # only official school hosts are read or opened
MAX_TEXT = 60_000
MAX_HTML = 1_500_000


class BrowserError(Exception):
    pass


def allowed(url):
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    return urllib.parse.urlsplit(url).scheme == "https" and any(host == d or host.endswith("." + d) for d in ALLOWED)


def find_browser():
    names = ["chrome", "google-chrome", "chromium", "msedge", "microsoft-edge"]
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ]
    for c in candidates:
        if Path(c).exists():
            return c
    for n in names:
        if shutil.which(n):
            return shutil.which(n)
    raise BrowserError("Chrome이나 Edge를 찾지 못했습니다. 설치 후 다시 시도하세요.")


def _json(path):
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}{path}", timeout=3) as r:
        return json.loads(r.read())


def status():
    try:
        pages = [p for p in _json("/json") if p.get("type") == "page"]
    except OSError:
        return {"running": False, "pages": []}
    return {"running": True, "pages": [{"id": p["id"], "title": p.get("title", ""), "url": p.get("url", ""), "readable": allowed(p.get("url", ""))} for p in pages]}


def open_browser(url=PORTAL):
    if not allowed(url):
        raise BrowserError("학교 공식 주소만 열 수 있습니다.")
    if status()["running"]:
        req = urllib.request.Request(f"http://127.0.0.1:{PORT}/json/new?{urllib.parse.quote(url, safe='')}", method="PUT")
        urllib.request.urlopen(req, timeout=5).read()
        return status()
    PROFILE.mkdir(parents=True, exist_ok=True)
    subprocess.Popen([find_browser(), f"--remote-debugging-port={PORT}", "--remote-debugging-address=127.0.0.1",
                      f"--user-data-dir={PROFILE}", "--no-first-run", "--no-default-browser-check", url],
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return {"running": True, "starting": True, "pages": []}


class _WS:
    """Just enough RFC 6455 for CDP: masked text frames out, unmasked frames in."""

    def __init__(self, url):
        u = urllib.parse.urlsplit(url)
        self.sock = socket.create_connection((u.hostname, u.port), timeout=20)
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall((f"GET {u.path} HTTP/1.1\r\nHost: {u.hostname}:{u.port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                           f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.sock.recv(1024)
            if not chunk:
                raise BrowserError("브라우저 연결이 끊겼습니다.")
            head += chunk
        if b" 101 " not in head.split(b"\r\n")[0]:
            raise BrowserError("브라우저가 연결을 거부했습니다.")
        self.buf = head.split(b"\r\n\r\n", 1)[1]
        self.next_id = 0

    def _read(self, n):
        while len(self.buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise BrowserError("브라우저 연결이 끊겼습니다.")
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def send(self, obj):
        data = json.dumps(obj).encode()
        n = len(data)
        header = bytes([0x81]) + (bytes([0x80 | n]) if n < 126 else bytes([0x80 | 126]) + struct.pack(">H", n) if n < 65536 else bytes([0x80 | 127]) + struct.pack(">Q", n))
        mask = os.urandom(4)
        self.sock.sendall(header + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def recv(self):
        message = b""
        while True:
            b1, b2 = self._read(2)
            n = b2 & 0x7F
            if n == 126:
                n = struct.unpack(">H", self._read(2))[0]
            elif n == 127:
                n = struct.unpack(">Q", self._read(8))[0]
            payload = self._read(n)
            if b1 & 0x0F == 8:
                raise BrowserError("브라우저가 연결을 닫았습니다.")
            if b1 & 0x0F in (0, 1, 2):
                message += payload
                if b1 & 0x80:
                    return json.loads(message)

    def call(self, method, params=None):
        self.next_id += 1
        self.send({"id": self.next_id, "method": method, "params": params or {}})
        while True:
            msg = self.recv()
            if msg.get("id") == self.next_id:
                if "error" in msg:
                    raise BrowserError(msg["error"].get("message", "CDP error"))
                return msg.get("result", {})

    def close(self):
        self.sock.close()


READ_JS = "JSON.stringify({url: location.href, title: document.title, text: document.body ? document.body.innerText : '', html: document.documentElement.outerHTML})"


def capture(page_id=None, navigate=None):
    """Return {url, title, text, html} of an official page in the dedicated window."""
    st = status()
    if not st["running"]:
        raise BrowserError("전용 브라우저가 열려 있지 않습니다. 먼저 '브라우저 열기'를 누르세요.")
    pages = [p for p in _json("/json") if p.get("type") == "page"]
    page = next((p for p in pages if p["id"] == page_id), None) if page_id else next((p for p in pages if allowed(p.get("url", ""))), None)
    if not page:
        raise BrowserError("학교 사이트 탭이 없습니다. 전용 브라우저에서 학교 페이지를 열어 주세요.")
    ws = _WS(page["webSocketDebuggerUrl"])
    try:
        if navigate:
            if not allowed(navigate):
                raise BrowserError("학교 공식 주소만 열 수 있습니다.")
            ws.call("Page.enable")
            ws.call("Page.navigate", {"url": navigate})
            ws.call("Runtime.evaluate", {"expression": "new Promise(r => document.readyState === 'complete' ? r() : addEventListener('load', () => r()))", "awaitPromise": True})
        res = ws.call("Runtime.evaluate", {"expression": READ_JS, "returnByValue": True})
    finally:
        ws.close()
    data = json.loads(res.get("result", {}).get("value") or "{}")
    if not allowed(data.get("url", "")):
        raise BrowserError("이 탭은 학교 사이트가 아니라서 읽지 않았습니다.")
    login_hint = any(w in data.get("text", "")[:3000] for w in ("비밀번호", "Password", "로그인")) and len(data.get("text", "")) < 3000
    return {"url": data["url"], "title": data.get("title", ""), "text": data.get("text", "")[:MAX_TEXT],
            "html": data.get("html", "")[:MAX_HTML], "maybe_login_page": login_hint}


def _pages():
    if not status()["running"]:
        raise BrowserError("전용 브라우저가 열려 있지 않습니다. 먼저 '학교 계정 연결'에서 브라우저를 여세요.")
    return [p for p in _json("/json") if p.get("type") == "page" and allowed(p.get("url", ""))]


def _eval(page, expression):
    ws = _WS(page["webSocketDebuggerUrl"])
    try:
        res = ws.call("Runtime.evaluate", {"expression": expression, "returnByValue": True, "awaitPromise": True})
    finally:
        ws.close()
    return res.get("result", {}).get("value")


def logged_in():
    """True when any official tab shows a logout control (the portal only shows it after login)."""
    for p in _pages():
        try:
            if _eval(p, "/로그아웃|Logout/i.test(document.body ? document.body.innerText : '')"):
                return True
        except (BrowserError, OSError):
            continue
    return False


def click_portal_link(css_class):
    """Click one of the portal's own service links (they are JavaScript links, so opening a URL directly skips the portal's SSO hand-off)."""
    portal = next((p for p in _pages() if p["url"].startswith("https://portal.yonsei.ac.kr/")), None)
    if not portal:
        open_browser(PORTAL)
        raise BrowserError("연세포털 탭을 열었습니다. 그 탭에서 로그인한 뒤 다시 누르세요.")
    ok = _eval(portal, f"(() => {{ const a = document.querySelector('a.{css_class}'); if (!a) return false; a.click(); return true; }})()")
    if not ok:
        raise BrowserError("포털 화면에서 해당 메뉴를 찾지 못했습니다. 포털 첫 화면으로 돌아가 다시 누르세요.")
    return True
