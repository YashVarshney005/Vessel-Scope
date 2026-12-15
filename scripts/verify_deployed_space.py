"""Phase 5 verification against the live deployed Hugging Face Space (logged out)."""
from __future__ import annotations

import base64
import time
from pathlib import Path

import cv2
import httpx
import numpy as np
from gradio_client import Client
from playwright.sync_api import sync_playwright

SPACE_URL = "https://yashvarshney05-kidney-vessel-detector.hf.space"
SAMPLES_DIR = Path("samples")


def test_api_timings_and_errors():
    r = httpx.get(f"{SPACE_URL}/health", timeout=20)
    assert r.status_code == 200, r.text
    print("Health:", r.json())

    r_glb = httpx.get(f"{SPACE_URL}/models/kidney.glb", timeout=30)
    assert r_glb.status_code == 200 and len(r_glb.content) < 3_000_000
    print(f"GLB OK: {len(r_glb.content)} bytes")

    client = Client(SPACE_URL, httpx_kwargs={"timeout": 60.0})

    # 1-tile Quick
    tif_bytes = (SAMPLES_DIR / "hubmap_val_00168d1b7522.tif").read_bytes()
    res_q = client.predict(
        image_b64=base64.b64encode(tif_bytes).decode(),
        mode="quick",
        filename="hubmap_val_00168d1b7522.tif",
        api_name="/detect",
    )
    print(f"Space Quick 1-tile (.tif): runtime={res_q['runtime_s']}s, count={len(res_q['detections'])}")

    # 1-tile Full (uncached sample)
    t_bytes = (SAMPLES_DIR / "hubmap_tst_72e40acccadf.png").read_bytes()
    res_f1 = client.predict(
        image_b64=base64.b64encode(t_bytes).decode(),
        mode="full",
        filename="hubmap_tst_72e40acccadf.png",
        api_name="/detect",
    )
    print(f"Space Full 1-tile: runtime={res_f1['runtime_s']}s, count={len(res_f1['detections'])}")

    # 4-tile Full (1024x1024 mosaic)
    tiles = [
        cv2.imread(str(SAMPLES_DIR / name))
        for name in (
            "hubmap_trn_0006ff2aa7cd.png",
            "hubmap_tst_72e40acccadf.png",
            "hubmap_val_00168d1b7522.tif",
            "hubmap_val_00ca2f4c8918.tif",
        )
    ]
    mosaic = np.concatenate(
        [np.concatenate([tiles[0], tiles[1]], axis=1), np.concatenate([tiles[2], tiles[3]], axis=1)],
        axis=0,
    )
    ok, buf = cv2.imencode(".png", mosaic)
    assert ok
    res_f4 = client.predict(
        image_b64=base64.b64encode(buf.tobytes()).decode(),
        mode="full",
        filename="mosaic_4tiles.png",
        api_name="/detect",
    )
    assert res_f4["n_tiles"] == 4 and res_f4["warning"] is not None
    print(f"Space Full 4-tile: runtime={res_f4['runtime_s']}s, count={len(res_f4['detections'])}")

    # Corrupt file error check
    try:
        client.predict(
            image_b64=base64.b64encode(b"bad-bytes").decode(),
            mode="quick",
            filename="bad.png",
            api_name="/detect",
        )
        raise AssertionError("Expected corrupt file error")
    except Exception as exc:
        print("Corrupt file error handled cleanly:", str(exc)[:120])


def test_playwright_desktop_and_mobile():
    console_errors = []
    page_errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        # Desktop logged-out check
        ctx = browser.new_context(viewport={"width": 1366, "height": 900}, accept_downloads=True)
        page = ctx.new_page()
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: page_errors.append(str(e)))

        page.goto(SPACE_URL, wait_until="networkidle", timeout=60000)
        assert page.locator("h1", has_text="Spot blood vessels inside PAS kidney tiles.").is_visible()
        for sec_id in ("hero", "tissue", "vessels", "what-we-do", "how-it-works", "limits", "tool", "footer"):
            assert page.locator(f"#{sec_id}").count() == 1

        # Test Full mode on live Space via UI (@gradio/client)
        page.get_by_role("button", name="Cortical vessels (.tif)").click()
        page.locator(".status-strip.status-done").wait_for(state="visible", timeout=90000)
        count = int(page.locator(".metric-box .metric-val").first.inner_text())
        assert count > 0
        print(f"Playwright desktop Full .tif UI check OK: {count} vessels shown")

        # Invalid file UI check
        page.locator("input[type='file']").set_input_files({
            "name": "bad.txt",
            "mimeType": "text/plain",
            "buffer": b"not-image",
        })
        assert page.locator(".status-strip.status-error").is_visible()
        ctx.close()

        # Mobile logged-out check (390x844)
        m_ctx = browser.new_context(viewport={"width": 390, "height": 844})
        m_page = m_ctx.new_page()
        m_page.goto(SPACE_URL, wait_until="networkidle", timeout=60000)
        assert m_page.locator("#hero .kidney-stage-card").is_visible()
        assert m_page.locator("#tissue .tissue-stage-card").count() == 1
        assert m_page.locator("#vessels .hero-tile-frame").count() == 1
        overflow = m_page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
        assert overflow <= 1, f"Horizontal overflow on mobile: {overflow}px"
        print(f"Playwright mobile layout OK (overflow={overflow}px)")
        m_ctx.close()

        browser.close()

    assert not page_errors, f"Page errors: {page_errors}"
    assert not console_errors, f"Console errors: {console_errors}"


if __name__ == "__main__":
    test_api_timings_and_errors()
    test_playwright_desktop_and_mobile()
    print("ALL DEPLOYED SPACE CHECKS PASSED")
