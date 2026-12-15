"""Capture real screenshots of the VesselScope web app for README.md."""
from __future__ import annotations

import os
import sys
from pathlib import Path

os.environ.setdefault("NO_PROXY", "127.0.0.1,localhost")
os.environ.setdefault("no_proxy", "127.0.0.1,localhost")

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from playwright.sync_api import sync_playwright
import app as server_app

OUT_DIR = ROOT / "docs" / "screenshots"


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    _, local_url, _ = server_app.app.launch(
        server_name="127.0.0.1",
        server_port=7873,
        prevent_thread_lock=True,
        ssr_mode=False,
        quiet=True,
    )
    url = local_url.rstrip("/")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1.5)
        page = ctx.new_page()
        page.goto(url, wait_until="networkidle")

        # 1. Hero (Light mode)
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT_DIR / "hero-light.png"))

        # 2. Switch to Dark mode and scroll to Section 3 (#vessels)
        page.get_by_role("button", name="Switch to dark mode").click()
        page.locator("#vessels").scroll_into_view_if_needed()
        page.wait_for_timeout(500)
        page.screenshot(path=str(OUT_DIR / "vessels-dark.png"))

        # 3. Switch back to Light mode, scroll to Marking Tool, run .tif sample (Quick mode for fast local capture)
        page.get_by_role("button", name="Switch to light mode").click()
        page.locator("#tool").scroll_into_view_if_needed()
        page.get_by_role("radio", name="Quick").click()
        page.get_by_role("button", name="Cortical vessels (.tif)").click()
        page.locator(".status-strip.status-done").wait_for(state="visible", timeout=60000)
        page.wait_for_timeout(400)
        page.screenshot(path=str(OUT_DIR / "workspace-light.png"))

        browser.close()

    print("Saved screenshots to", OUT_DIR)


if __name__ == "__main__":
    main()
