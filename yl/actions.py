"""Real actions on the student's PC, in the window they logged into themselves.

Certificate: the skill's ReportX-compatible local printer (icert_print.py) listens on 127.0.0.1:65432,
the student clicks the official '프린터 출력' once, and the issued document is saved as a PDF.
The app never sees a password and never clicks the issuing button itself.
"""
import datetime
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

from . import browser, tools

ICERT = tools.SKILL / "yonsei-certificate-assistant" / "scripts" / "icert_print.py"
OUT_DIR = Path(os.environ.get("YL_CERT_DIR") or Path.home() / "Documents" / "연세 증명서")
CERT_KO = {"enrollment": "재학증명서", "transcript": "성적증명서", "graduation": "졸업증명서",
           "expected_graduation": "졸업예정증명서", "leave": "휴학증명서", "completion": "수료증명서"}
LINKS = {"certificate": "LK011_A"}  # portal's own JavaScript link classes
URLS = {"shuttle": "https://underwood1.yonsei.ac.kr/com/lgin/SsoCtr/initExtPageWork.do?link=shuttle",
        "space": "https://space.yonsei.ac.kr/"}


class ActionError(Exception):
    pass


_jobs = {}
_lock = threading.Lock()


def _spawn(kind, args):
    """Run icert_print.py in the background and keep its one-line JSON events."""
    with _lock:
        cur = _jobs.get(kind)
        if cur and not cur["done"]:
            return cur
        job = _jobs[kind] = {"events": [], "done": False, "code": None, "started": time.time()}

    def work():
        try:
            p = subprocess.Popen([*tools.PY, str(ICERT), *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                 text=True, encoding="utf-8", errors="replace", env=tools.ENV,
                                 creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            for line in p.stdout:
                try:
                    job["events"].append(json.loads(line))
                except json.JSONDecodeError:
                    job.setdefault("log", []).append(line.rstrip()[-300:])
            job["code"] = p.wait()
        except OSError as e:
            job["events"].append({"ok": False, "state": "spawn_failed", "error": str(e)})
        job["done"] = True

    threading.Thread(target=work, daemon=True).start()
    return job


def job_status(kind):
    job = _jobs.get(kind)
    if not job:
        return {"state": "idle", "done": True}
    last = job["events"][-1] if job["events"] else {}
    return {"state": last.get("state") or ("running" if not job["done"] else "failed"), "ok": last.get("ok"),
            "done": job["done"], "code": job["code"], "last": last, "log": job.get("log", [])[-5:],
            "elapsed": round(time.time() - job["started"], 1)}


def port_owner(port=65432):
    """(pid, exe path) of whatever listens on the ReportX port, Windows only."""
    if sys.platform != "win32":
        return None
    out = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True, errors="replace",
                         creationflags=subprocess.CREATE_NO_WINDOW).stdout
    pid = next((ln.split()[-1] for ln in out.splitlines() if f"127.0.0.1:{port} " in ln and "LISTEN" in ln), None)
    if not pid:
        return None
    path = subprocess.run(["powershell", "-NoProfile", "-Command", f"(Get-Process -Id {int(pid)}).Path"], capture_output=True,
                          text=True, errors="replace", creationflags=subprocess.CREATE_NO_WINDOW).stdout.strip()
    return {"pid": int(pid), "path": path}


def _native(owner):
    return owner and Path(owner["path"]).name.lower() == "reportxsvc.exe"


def cert_prepare():
    """Download/verify the official ReportX assets and start the local printer, while the student logs in."""
    owner = port_owner()
    if _native(owner):  # the school's own ReportX program holds the port; the student decides whether to pause it
        return {"state": "native_reportx_running", "done": True, "native": owner}
    _spawn("cert_prepare", ["start"])
    return job_status("cert_prepare")


_native_path = {}


def native_stop():
    owner = port_owner()
    if not _native(owner):
        return {"stopped": False}
    subprocess.run(["taskkill", "/PID", str(owner["pid"]), "/F"], capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
    _native_path["path"] = owner["path"]
    _jobs.pop("cert_prepare", None)
    return {"stopped": True, "path": owner["path"]}


def native_start():
    path = _native_path.get("path")
    if not path or Path(path).name.lower() != "reportxsvc.exe" or not Path(path).is_file():
        raise ActionError("다시 켤 학교 출력 프로그램 경로를 모릅니다. PC를 다시 시작하면 학교 프로그램이 자동으로 켜집니다.")
    owner = port_owner()
    if owner and not _native(owner):  # our compatible printer still holds the port
        subprocess.run(["taskkill", "/PID", str(owner["pid"]), "/F"], capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
        _jobs.pop("cert_prepare", None)
    subprocess.Popen([path], creationflags=subprocess.DETACHED_PROCESS)
    return {"started": True}


def cert_open():
    if not browser.logged_in():
        raise ActionError("전용 브라우저에서 아직 연세포털 로그인이 안 된 것 같습니다. 그 창에서 로그인한 뒤 다시 누르세요.")
    browser.click_portal_link(LINKS["certificate"])
    return {"opened": True}


def cert_request(form):
    ctype = form.get("certificate_type")
    if ctype not in CERT_KO:
        raise ActionError("증명서 종류를 고르세요.")
    req = {"certificate_type": ctype, "language": "en" if form.get("language") == "en" else "ko", "copies": 1,
           "output": "pdf", "login_state": "connected"}
    if ctype == "transcript":
        req["include_rank"] = bool(form.get("include_rank"))
        req["include_conversion"] = bool(form.get("include_conversion"))
        if req["include_conversion"]:
            req["conversion_scale"] = "4.5"
    return req


def cert_issue(form):
    """Arm the local printer for one job; the student then clicks '프린터 출력' once in the official window."""
    prep = job_status("cert_prepare")
    if prep["state"] != "prewarmed":
        raise ActionError("발급 준비가 아직 끝나지 않았습니다. ‘발급 준비’가 끝난 뒤 누르세요.")
    cur = _jobs.get("cert_issue")
    if cur and not cur["done"]:
        raise ActionError("이미 발급을 기다리는 중입니다. 학교 창에서 ‘프린터 출력’을 누르세요.")
    if not browser.logged_in():
        raise ActionError("전용 브라우저의 로그인이 풀린 것 같습니다. 다시 로그인한 뒤 누르세요.")
    req = cert_request(form)
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    out = OUT_DIR / f"{CERT_KO[req['certificate_type']]}_{'영문' if req['language'] == 'en' else '국문'}_{stamp}.pdf"
    _spawn("cert_issue", ["issue", "--request", json.dumps(req, ensure_ascii=False), "--output", str(out), "--confirm"])
    return job_status("cert_issue")


def open_pdf(path):
    """Open a PDF the app saved, and nothing else."""
    f = Path(path).resolve()
    if f.suffix.lower() != ".pdf" or OUT_DIR.resolve() not in f.parents or not f.is_file():
        raise ActionError("이 앱이 저장한 증명서 PDF만 열 수 있습니다.")
    if sys.platform == "win32":
        os.startfile(f)  # noqa: S606 - local file the app just wrote
    else:
        subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(f)])
    return {"opened": str(f)}


def open_service(name):
    if name in LINKS:
        return cert_open()
    if name not in URLS:
        raise ActionError("모르는 서비스")
    browser.open_browser(URLS[name])
    return {"opened": URLS[name]}
