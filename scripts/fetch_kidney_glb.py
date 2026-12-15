"""Fetch a HuBMAP 3D Reference Object Library kidney GLB and verify license & size."""
from __future__ import annotations

import json
import urllib.request
from pathlib import Path

OUT_DIR = Path("frontend/public/models")
OUT_DIR.mkdir(parents=True, exist_ok=True)


def get_json(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": "vessel-app-setup/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode("utf-8"))


def download(url: str, dest: Path):
    req = urllib.request.Request(url, headers={"User-Agent": "vessel-app-setup/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
    dest.write_bytes(data)
    return len(data)


for repo in [
    "hubmapconsortium/ccf-3d-reference-object-library",
    "hubmapconsortium/ccf-releases",
]:
    try:
        info = get_json(f"https://api.github.com/repos/{repo}")
        branch = info.get("default_branch", "main")
        lic = (info.get("license") or {}).get("spdx_id")
        print(f"Repo {repo} (branch={branch}, license={lic})")
        tree = get_json(f"https://api.github.com/repos/{repo}/git/trees/{branch}?recursive=1")
        glbs = [
            (t["path"], t.get("size", 0))
            for t in tree.get("tree", [])
            if "kidney" in t["path"].lower() and t["path"].lower().endswith(".glb")
        ]
        print("  Kidney GLBs:", glbs[:15])
        if glbs and not (OUT_DIR / "kidney.glb").exists():
            # Prefer a GLB under 3 MB (e.g. VH_F_Kidney_L.glb or VH_M_Kidney_R.glb)
            under_3mb = [g for g in glbs if g[1] < 3_000_000]
            chosen_path, chosen_size = (under_3mb[0] if under_3mb else sorted(glbs, key=lambda x: x[1])[0])
            raw_url = f"https://raw.githubusercontent.com/{repo}/{branch}/{chosen_path}"
            nbytes = download(raw_url, OUT_DIR / "kidney.glb")
            print(f"  Downloaded {chosen_path} -> frontend/public/models/kidney.glb ({nbytes / 1e6:.2f} MB)")
    except Exception as e:
        print(f"Repo {repo} error: {e}")
