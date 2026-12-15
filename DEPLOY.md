# Deploying VesselScope to Hugging Face Spaces (Free ZeroGPU)

These steps use the official `hf` CLI (`huggingface_hub >= 1.29`) to host the fp16 `.safetensors` weights in a **private** model repo and deploy the app to a **Gradio ZeroGPU** Space.

> **Cost note:** Personal Hugging Face accounts (verified email, >30 days old) can host up to 2 Gradio ZeroGPU Spaces for free. Visitors use the Space for free within daily ZeroGPU quota limits.

## 0. Prerequisites

1. Verify you have a Hugging Face write-scoped token from <https://huggingface.co/settings/tokens> (or fine-grained token with write access to repos/Spaces and read access to the private weights repo).
2. Log in with the `hf` CLI (do **not** commit tokens to git):
   ```powershell
   hf auth login
   hf auth whoami
   ```
   Replace `<HF_USER>` below with your Hugging Face username from `hf auth whoami`.

---

## 1. Create the private model repo & upload `.safetensors` weights

Keep `weights/` out of the Space git repo. Upload only the four fp16 `.safetensors` copies (~92 MB each) to a private model repo:

```powershell
hf repos create <HF_USER>/vessel-weights --type model --private

hf upload <HF_USER>/vessel-weights ./weights . --repo-type model --include "*.safetensors" --commit-message "Upload fp16 safetensors weights"
```

Verify the 4 files are in the private repo:

```powershell
hf repos ls --search vessel-weights
```

---

## 2. Create the Gradio ZeroGPU Space

Create the Space with the **Gradio** SDK and **ZeroGPU** (`zero-a10g`) hardware flavor:

```powershell
hf repos create <HF_USER>/kidney-vessel-detector --type space --sdk gradio --flavor zero-a10g --public
```

*(If your Space already exists, switch its hardware to ZeroGPU with:)*

```powershell
hf spaces settings <HF_USER>/kidney-vessel-detector --hardware zero-a10g
```

---

## 3. Add the Space secret and environment variables

Create a **read-only** Hugging Face token (scoped to `<HF_USER>/vessel-weights`) for the Space secret `HF_TOKEN`, then set `HF_WEIGHTS_REPO` and `GRADIO_SSR_MODE=false`:

```powershell
hf spaces secrets add <HF_USER>/kidney-vessel-detector -s HF_TOKEN=<YOUR_READ_TOKEN>

hf spaces variables add <HF_USER>/kidney-vessel-detector -e HF_WEIGHTS_REPO=<HF_USER>/vessel-weights -e GRADIO_SSR_MODE=false
```

Confirm they are set:

```powershell
hf spaces secrets list <HF_USER>/kidney-vessel-detector
hf spaces variables list <HF_USER>/kidney-vessel-detector
```

---

## 4. Push the app code (without weights or secrets)

Confirm git will not track `weights/`, `*.pth`, `*.safetensors`, tokens, or `node_modules/`:

```powershell
git status
```

Wait for the Space to build after uploading/pushing. You can push via Git or `hf upload`:

### Option A: Push via Git
```powershell
git add .
git commit -m "Deploy VesselScope Gradio Server + ZeroGPU app"
git remote add space https://huggingface.co/spaces/<HF_USER>/kidney-vessel-detector
git push space main
```

### Option B: Upload directly via Python `HfApi` (recommended on Windows PowerShell)
```powershell
$env:HF_HUB_DISABLE_XET="1"
python -c "from huggingface_hub import HfApi; HfApi().upload_folder(repo_id='<HF_USER>/kidney-vessel-detector', repo_type='space', folder_path='.', ignore_patterns=['weights/**', '*.pth', '*.safetensors', 'frontend/node_modules/**', '.git/**', '__pycache__/**', '.pytest_cache/**', '*.log', '*.env*'], commit_message='Deploy VesselScope app')"
```

### Option C: Push to GitHub as well
```powershell
git remote add origin https://github.com/<GITHUB_USER>/<REPO_NAME>.git
git push -u origin main
```
*(Because `.gitignore` ignores `weights/`, `*.pth`, `*.safetensors`, and tokens, pushing `main` to GitHub never uploads checkpoints or secrets.)*

Watch the Space build and startup logs until it is `RUNNING`:

```powershell
hf spaces wait <HF_USER>/kidney-vessel-detector
hf spaces logs <HF_USER>/kidney-vessel-detector
```

---

## 5. Post-deploy verification (logged out & logged in)

1. **Public (logged out):** Open `https://huggingface.co/spaces/<HF_USER>/kidney-vessel-detector` in a private/incognito browser window:
   - Confirm the 3D kidney hero loads (and skips 3D on a phone viewport).
   - Click **Skip intro** or **Mark my image**, select the `.tif` sample tile, and verify `@gradio/client` shows `Waiting for GPU` -> `Detecting` -> `Done` and draws vessel outlines.
   - Verify PNG overlay and CSV downloads work.
2. **Logged in:** Sign in to Hugging Face in the browser, repeat a **Full** detection, and verify your personal ZeroGPU quota applies.
3. **Equivalence check against the deployed Space:**
   ```powershell
   $env:VESSEL_SPACE_URL = "https://<HF_USER>-kidney-vessel-detector.hf.space"
   python -m pytest tests/test_equivalence.py -k test_deployed_space_equivalence -v
   ```
   (Set `$env:HF_TOKEN` too if your Space is private.)
