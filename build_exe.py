"""Windows 실행 파일 만들기:  pip install pyinstaller  →  python build_exe.py  →  dist/YonseiLife.exe

Python 없는 PC에서도 돌도록 스킬 스크립트까지 넣습니다. 스킬 스크립트는 app.py가 직접 실행하므로,
그 스크립트들이 쓰는 표준 라이브러리를 여기서 미리 넣어 둡니다 (PyInstaller는 app.py가 부르는 것만 보기 때문).
"""
import subprocess
import sys

STDLIB = ("__future__ argparse base64 binascii collections concurrent dataclasses datetime decimal errno getpass hashlib html http "
          "importlib ipaddress json math mimetypes platform secrets shutil signal socket socketserver ssl stat struct "
          "tempfile threading traceback typing urllib warnings xml zlib zoneinfo").split()
PACKAGES = ["xml", "http", "urllib", "concurrent", "html", "email", "importlib", "zoneinfo", "json"]
sep = ";" if sys.platform == "win32" else ":"
subprocess.run([
    sys.executable, "-m", "PyInstaller", "--onefile", "--noconfirm", "--clean", "--name", "YonseiLife", "--python-option=X utf8",  # skill scripts expect UTF-8 file reads, like python -X utf8
    *[f"--hidden-import={m}" for m in STDLIB], *[f"--collect-submodules={p}" for p in PACKAGES], "--collect-data=tzdata",
    *[f"--add-data={d}{sep}{d}" for d in ("public", "skill", "samples")], "--exclude-module=anthropic",
    "app.py",
], check=True)
