"""Integration tests for the gradio.Server endpoints in app.py."""
from __future__ import annotations

import base64
from pathlib import Path

import httpx
import pytest
from gradio_client import Client

SAMPLES_DIR = Path(__file__).resolve().parent.parent / "samples"


def test_health_and_root(live_server_url):
    r_health = httpx.get(f"{live_server_url}/health", timeout=10)
    assert r_health.status_code == 200
    data = r_health.json()
    assert data["status"] == "ok"
    assert data["models_loaded"] == ["fold0", "fold1", "fold10", "fold11"]
    assert data["quick_fold"] == "fold11"

    r_root = httpx.get(f"{live_server_url}/", timeout=10)
    assert r_root.status_code == 200
    assert "VesselScope" in r_root.text

    # Verify cross-origin + Private Network Access headers for Offline/Local mode from HF Space
    r_opt = httpx.options(
        f"{live_server_url}/health",
        headers={
            "Origin": "https://yashvarshney05-kidney-vessel-detector.hf.space",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Private-Network": "true",
        },
        timeout=10,
    )
    assert r_opt.status_code == 200
    assert (
        r_opt.headers.get("access-control-allow-origin")
        == "https://yashvarshney05-kidney-vessel-detector.hf.space"
    )
    assert r_opt.headers.get("access-control-allow-private-network") == "true"


def test_detect_api_quick_tiff_and_errors(live_server_url):
    client = Client(live_server_url)
    tif_path = SAMPLES_DIR / "hubmap_val_00168d1b7522.tif"
    b64 = base64.b64encode(tif_path.read_bytes()).decode("ascii")

    res = client.predict(
        image_b64=b64,
        mode="quick",
        filename=tif_path.name,
        api_name="/detect",
    )
    assert res["width"] == 512 and res["height"] == 512
    assert res["mode"] == "quick"
    assert res["n_tiles"] == 1
    assert res["preview_png"].startswith("data:image/png;base64,")
    assert len(res["detections"]) > 0

    res_cached = client.predict(
        image_b64=b64,
        mode="quick",
        filename=tif_path.name,
        api_name="/detect",
    )
    assert res_cached["cached"] is True

    with pytest.raises(Exception):
        client.predict(
            image_b64=base64.b64encode(b"not-an-image").decode("ascii"),
            mode="quick",
            filename="corrupt.png",
            api_name="/detect",
        )
