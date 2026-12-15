"""Inspect .pth checkpoints and create fp16 .safetensors copies (keeping originals)."""
from pathlib import Path
import time
import torch
from safetensors.torch import save_file, load_file

WEIGHTS_DIR = Path("weights")


def main():
    pth_files = sorted(WEIGHTS_DIR.glob("fold*_best.pth"))
    if not pth_files:
        raise SystemExit("No fold*_best.pth files found in weights/")

    for pth in pth_files:
        t0 = time.perf_counter()
        sd = torch.load(pth, map_location="cpu", weights_only=True)
        t_load = time.perf_counter() - t0
        dtypes = sorted({str(v.dtype) for v in sd.values() if isinstance(v, torch.Tensor)})
        print(f"{pth.name}: {len(sd)} tensors, dtypes={dtypes}, size={pth.stat().st_size / 1e6:.2f} MB, load={t_load:.3f}s")

        st_path = pth.with_suffix(".safetensors")
        out_sd = {}
        for k, v in sd.items():
            if isinstance(v, torch.Tensor) and v.is_floating_point() and v.dtype == torch.float32:
                out_sd[k] = v.half().contiguous()
            else:
                out_sd[k] = v.contiguous()
        save_file(out_sd, str(st_path))

        t1 = time.perf_counter()
        loaded = load_file(str(st_path), device="cpu")
        t_st_load = time.perf_counter() - t1
        st_dtypes = sorted({str(v.dtype) for v in loaded.values()})
        print(f"  -> {st_path.name}: {len(loaded)} tensors, dtypes={st_dtypes}, size={st_path.stat().st_size / 1e6:.2f} MB, load={t_st_load:.3f}s")


if __name__ == "__main__":
    main()
