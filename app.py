"""연세 학교생활 앱을 내 PC에서 실행합니다: python app.py  →  http://127.0.0.1:8765"""
import argparse
import os
import runpy
import sys
import webbrowser
from http.server import ThreadingHTTPServer


def run_skill_script():
    """Packaged .exe only: `연세학교생활.exe path/to/script.py args` runs that skill script, so tools work without Python installed."""
    script = sys.argv[1]
    sys.argv = sys.argv[1:]
    sys.path.insert(0, os.path.dirname(script))
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    sys.stdin.reconfigure(encoding="utf-8")
    runpy.run_path(script, run_name="__main__")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--no-open", action="store_true", help="브라우저를 자동으로 열지 않음")
    a = p.parse_args()
    from yl.server import Handler
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)  # 127.0.0.1 only: other devices on the network cannot reach it
    url = f"http://127.0.0.1:{a.port}/"
    print(f"연세 학교생활 앱: {url}  (끄려면 Ctrl+C)")
    if not a.no_open:
        webbrowser.open(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    if getattr(sys, "frozen", False) and len(sys.argv) > 1 and sys.argv[1].endswith(".py"):
        run_skill_script()
    else:
        main()
