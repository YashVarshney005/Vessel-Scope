"""Shared pytest fixtures."""
from __future__ import annotations

import os
import sys
from pathlib import Path

os.environ.setdefault("NO_PROXY", "127.0.0.1,localhost")
os.environ.setdefault("no_proxy", "127.0.0.1,localhost")

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import pytest


@pytest.fixture(scope="session")
def live_server_url():
    import app as server_app

    _, local_url, _ = server_app.app.launch(
        server_name="127.0.0.1",
        server_port=7869,
        prevent_thread_lock=True,
        ssr_mode=False,
        quiet=True,
    )
    yield local_url.rstrip("/")
