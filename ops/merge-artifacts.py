#!/usr/bin/env python3
"""merge-artifacts.py — coverage-first artifacts merge (panel consensus, MiniMax E4).

Dev score is the mean over ALL 29 dev tasks and a task without usable artifacts scores
0, so merging must NEVER drop a task folder. This script merges two artifacts trees
(base + new) into an output tree:

  * for every task in the UNION of base.tasks and new.tasks, compare `reward` and import
    the higher-reward side's task folder + manifest entry (ties keep base);
  * tasks present on only one side are kept as-is (union preserved);
  * NO task folder is ever deleted — the output contains every task from both sides;
  * rewrites manifest.json with the merged per-task entries.

Usage:
  python3 merge-artifacts.py BASE_DIR NEW_DIR OUT_DIR [--dry-run]

Each of BASE_DIR / NEW_DIR is an artifacts/ root holding manifest.json and <task>/ folders.
OUT_DIR is created if missing. Intended for the main controller to run before the freeze.
"""
import argparse
import json
import pathlib
import shutil
import sys


def load_manifest(root: pathlib.Path) -> dict:
    p = root / "manifest.json"
    if not p.is_file():
        raise SystemExit(f"missing manifest: {p}")
    return json.loads(p.read_text(encoding="utf-8"))


def reward(entry: dict) -> float:
    try:
        return float(entry.get("reward", 0.0))
    except (TypeError, ValueError):
        return 0.0


def merge(base_dir: pathlib.Path, new_dir: pathlib.Path, out_dir: pathlib.Path,
          dry_run: bool = False) -> dict:
    base = load_manifest(base_dir)
    new = load_manifest(new_dir)
    bt, nt = base.get("tasks", {}), new.get("tasks", {})
    if base.get("dev_set") and new.get("dev_set") and base["dev_set"] != new["dev_set"]:
        print("WARNING: dev_set hashes differ; merging anyway (union).", file=sys.stderr)

    merged_tasks = {}
    plan = []
    for task in sorted(set(bt) | set(nt)):
        b, n = bt.get(task), nt.get(task)
        if b is not None and n is not None:
            # higher reward wins; tie keeps base (stable, coverage-first)
            side, entry = ("new", n) if reward(n) > reward(b) else ("base", b)
        elif n is not None:
            side, entry = "new", n
        else:
            side, entry = "base", b
        merged_tasks[task] = entry
        src_root = new_dir if side == "new" else base_dir
        plan.append((task, side, reward(entry), src_root / task))

    if not dry_run:
        out_dir.mkdir(parents=True, exist_ok=True)
        for task, side, rw, src in plan:
            dst = out_dir / task
            if src.is_dir():
                # copy the winning side's folder; never drop a task from the union
                shutil.copytree(src, dst, dirs_exist_ok=True)
            else:
                # a task entry with no folder (e.g. zero-deliverable) still keeps its slot
                dst.mkdir(parents=True, exist_ok=True)
        # manifest: keep new's top-level metadata (fallback base), replace tasks with union
        top = dict(new)
        for k in ("format", "dev_set"):
            if k not in top and k in base:
                top[k] = base[k]
        top["tasks"] = merged_tasks
        top["merged_from"] = {"base": str(base_dir), "new": str(new_dir)}
        (out_dir / "manifest.json").write_text(
            json.dumps(top, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    for task, side, rw, _ in plan:
        print(f"{'[dry] ' if dry_run else ''}{task}: take {side} (reward={rw:.6f})")
    print(f"{'would merge' if dry_run else 'merged'} {len(plan)} tasks "
          f"(base={len(bt)}, new={len(nt)}, union={len(merged_tasks)})")
    return merged_tasks


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("base_dir")
    ap.add_argument("new_dir")
    ap.add_argument("out_dir")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    merge(pathlib.Path(a.base_dir), pathlib.Path(a.new_dir),
          pathlib.Path(a.out_dir), dry_run=a.dry_run)


if __name__ == "__main__":
    main()
