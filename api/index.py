"""Vercel entry: the same handler in public mode (VERCEL env is set there)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from yl.server import Handler  # noqa: E402


class handler(Handler):  # Vercel looks for a top-level class named `handler`
    pass
