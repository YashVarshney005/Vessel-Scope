"""End-to-end browser verification of the 3D scroll story and Marking Tool UI via Playwright."""
from __future__ import annotations

import httpx
import pytest


def test_models_asset_served(live_server_url):
    r = httpx.get(f"{live_server_url}/models/kidney.glb", timeout=10)
    assert r.status_code == 200
    assert len(r.content) < 3_000_000


def test_marking_ui_sample_tiff_and_controls(live_server_url):
    sync_api = pytest.importorskip("playwright.sync_api")

    console_errors = []
    page_errors = []
    with sync_api.sync_playwright() as p:
        try:
            browser = p.chromium.launch(headless=True)
        except Exception as exc:
            pytest.skip(f"Playwright Chromium unavailable: {exc}")

        context = browser.new_context(viewport={"width": 1366, "height": 900}, accept_downloads=True)
        page = context.new_page()

        def on_console(msg):
            if msg.type == "error":
                text = msg.text
                loc_url = (msg.location or {}).get("url", "")
                if "fonts.g" in loc_url or (
                    "ERR_NAME_NOT_RESOLVED" in text and "127.0.0.1" not in loc_url
                ):
                    return
                # Negative probe test intentionally hits dead port 7999
                if "ERR_CONNECTION_REFUSED" in text and ":7999/" in loc_url:
                    return
                console_errors.append(f"{text} ({loc_url})")

        page.on("console", on_console)
        page.on("pageerror", lambda e: page_errors.append(str(e)))

        page.goto(live_server_url, wait_until="networkidle")

        # Verify all 8 sections, theme toggle, & top navigation
        assert page.locator("h1", has_text="Spot blood vessels inside PAS kidney tiles.").is_visible()
        assert page.get_by_role("link", name="Mark my image").is_visible()
        assert page.get_by_role("link", name="Skip intro").is_visible()
        assert page.locator("a[href='https://github.com/YashVarshney005/Vessel-Scope']").count() >= 1
        assert "[TODO]" not in page.locator("footer").inner_text()

        # Verify Light / Dark mode toggle
        assert page.evaluate("() => document.documentElement.dataset.theme") == "light"
        page.get_by_role("button", name="Switch to dark mode").click()
        assert page.evaluate("() => document.documentElement.dataset.theme") == "dark"
        page.get_by_role("button", name="Switch to light mode").click()
        assert page.evaluate("() => document.documentElement.dataset.theme") == "light"

        # Verify Offline / Local Device mode switch + unreachable port message + working local endpoint
        page.get_by_role("radio", name="Offline").click()
        page.locator("#local-endpoint-input").fill("http://127.0.0.1:7999")
        page.get_by_role("button", name="Check local server connection").click()
        page.locator(".offline-status.offline-warn").wait_for(state="visible", timeout=10000)

        page.locator("#local-endpoint-input").fill(live_server_url)
        page.get_by_role("button", name="Check local server connection").click()
        page.locator(".offline-status.offline-ok").wait_for(state="visible", timeout=10000)
        assert "models ready" in page.locator(".offline-status.offline-ok").inner_text()
        page.get_by_role("radio", name="Cloud").click()

        # Each story section renders its own visual right in that section
        assert page.locator("#hero .kidney-artwork-img").is_visible()
        assert page.locator("#tissue .tissue-artwork-img").count() == 1
        assert page.locator("#vessels .tile-stage-media img").count() == 1

        for sec_id in ("hero", "tissue", "vessels", "what-we-do", "how-it-works", "limits", "tool", "footer"):
            assert page.locator(f"#{sec_id}").count() == 1, f"Missing section #{sec_id}"

        # Real SVG paths from heroSampleDetections.json present in Section 3
        assert page.locator(".tile-vessel-svg path").count() >= 15

        # Top dropdown menu opens and closes
        page.get_by_role("button", name="Sections").click()
        assert page.get_by_role("menuitem", name="7. Marking tool").is_visible()
        page.get_by_role("menuitem", name="7. Marking tool").click()

        assert page.locator("h2", has_text="Kidney Blood-Vessel Marking").is_visible()
        assert page.locator(".disclaimer-box").is_visible()

        # Switch to Quick mode first so CPU test finishes in ~12s
        page.get_by_role("radio", name="Quick").click()
        page.get_by_role("button", name="Cortical vessels (.tif)").click()

        page.locator(".status-strip.status-done").wait_for(state="visible", timeout=60000)

        shown_text = page.locator(".metric-box .metric-val").first.inner_text()
        assert shown_text.isdigit() and int(shown_text) > 0, f"Unexpected count: {shown_text}"

        rows_before = page.locator(".detections-table tbody tr").count()
        assert rows_before == int(shown_text)

        page.locator(".detections-table tbody tr").first.hover()
        assert "is-highlighted" in (page.locator(".detections-table tbody tr").first.get_attribute("class") or "")

        conf_slider = page.locator(".slider-row", has_text="Min confidence").locator("input[type='range']")
        conf_slider.fill("0.8")
        rows_after = page.locator(".detections-table tbody tr").count()
        assert rows_after <= rows_before

        has_pixels = page.evaluate("""() => {
            const c = document.querySelector('canvas.vessel-canvas');
            if (!c || c.width === 0 || c.height === 0) return false;
            const d = c.getContext('2d').getImageData(Math.floor(c.width/2), Math.floor(c.height/2), 1, 1).data;
            return (d[0] + d[1] + d[2]) > 0;
        }""")
        assert has_pixels

        with page.expect_download() as dl_csv:
            page.get_by_role("button", name="Table CSV").click()
        assert dl_csv.value.suggested_filename.endswith("_vessels.csv")

        with page.expect_download() as dl_png:
            page.get_by_role("button", name="Overlay PNG").click()
        assert dl_png.value.suggested_filename.endswith("_vessels.png")

        # Mobile + reduced-motion fallback still renders static story and working tool
        mobile_ctx = browser.new_context(
            viewport={"width": 390, "height": 844},
            reduced_motion="reduce",
        )
        m_page = mobile_ctx.new_page()
        m_page.goto(live_server_url, wait_until="networkidle")
        assert m_page.locator("#hero .kidney-stage-card").is_visible()
        assert m_page.locator("#tissue .tissue-stage-card").count() == 1
        assert m_page.locator("#vessels .hero-tile-frame").count() == 1
        assert m_page.locator("#tool").is_visible()
        overflow = m_page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
        assert overflow <= 1, f"Mobile horizontal overflow: {overflow}px"
        mobile_ctx.close()

        browser.close()

    assert not page_errors, f"Page errors: {page_errors}"
    assert not console_errors, f"Console errors: {console_errors}"
