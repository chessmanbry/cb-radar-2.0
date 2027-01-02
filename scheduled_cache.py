"""Preserve validated public market reports and ownership history between CI runs."""
import gzip
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent / "data"

def synchronize(pack):
    for cache in ("market-cache", "ownership-cache"):
        public = DATA / "scheduled-history" / cache
        local = DATA / cache
        local.mkdir(parents=True, exist_ok=True)
        public.mkdir(parents=True, exist_ok=True)
        if pack:
            for path in sorted(local.glob("*.json")):
                target = public / (path.name + ".gz")
                content = path.read_bytes()
                if not target.exists() or gzip.decompress(target.read_bytes()) != content:
                    target.write_bytes(gzip.compress(content, mtime=0))
        else:
            for path in sorted(public.glob("*.json.gz")):
                target = local / path.stem
                if not target.exists():
                    target.write_bytes(gzip.decompress(path.read_bytes()))

if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in {"pack", "restore"}:
        raise SystemExit("Usage: scheduled_cache.py pack|restore")
    synchronize(sys.argv[1] == "pack")
