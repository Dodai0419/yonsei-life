"""Student data kept only on this PC: ~/.yonsei-life/data.json (one dataset per tool, plus results)."""
import json
import os
import threading
from datetime import datetime, timezone
from pathlib import Path

HOME = Path(os.environ.get("YL_HOME", Path.home() / ".yonsei-life"))
FILE = HOME / "data.json"
_lock = threading.Lock()


def _load():
    try:
        return json.loads(FILE.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {"datasets": {}}


def get(name):
    return _load()["datasets"].get(name)


def all_datasets():
    return _load()["datasets"]


def put(name, data, result=None, source="manual"):
    with _lock:
        db = _load()
        db["datasets"][name] = {"data": data, "result": result, "source": source,
                                "saved_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        HOME.mkdir(parents=True, exist_ok=True)
        tmp = FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(db, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, FILE)  # atomic: a crash mid-write never leaves half a file


def delete(name):
    with _lock:
        db = _load()
        if db["datasets"].pop(name, None) is not None:
            FILE.write_text(json.dumps(db, ensure_ascii=False, indent=1), encoding="utf-8")
