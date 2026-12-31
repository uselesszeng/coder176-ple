#!/usr/bin/env python3
"""ple_check.py — container-side deterministic surface checks (single file).

Written into the TASK container by the harness and run there via the relay. It does
ONLY five classes of deterministic, observable checks and prints a JSON report:

  1. deliverable existence   — each declared deliverable is a regular, non-empty file
  2. modified vs baseline    — sha256 differs from a harness-supplied baseline (if given)
  3. parseable               — zip/docx/xlsx/ifc/pdf/csv opens with an in-container lib
  4. named validators        — runs the exact commands the instruction names, reports exit
  5. final message           — non-empty, carries key conclusions (length / has numbers)

WHITELIST / RED LINE (panel consensus, MiniMax E4 evidence): this tool may only do
contract / dimensional-sanity / list-reconciliation checks. It MUST NOT impersonate the
grader and MUST NOT recompute grader-visible engineering quantities (a model-built
clash/coverage checker got 4/4 criteria wrong). It prints raw metadata and observable
surface quantities only — no task conventions, no answers, no engineering re-derivation.
Checks 3 and 4 (the domain-enhancement items) are gated by config.domain_layer (PLE_DOMAIN_LAYER,
default off until Gate C passes).

Stdlib only; check 3 opportunistically uses whatever library is installed in the task
container and reports "skipped" when a library is absent. Never raises on a bad input.
"""
import hashlib
import json
import os
import subprocess
import sys


def _sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _resolve(workdir, p):
    return p if os.path.isabs(p) else os.path.join(workdir, p)


def check_exists(workdir, deliverables):
    out = []
    for p in deliverables:
        ap = _resolve(workdir, p)
        rec = {"path": p, "exists": False, "regular": False, "size": 0}
        try:
            rec["regular"] = os.path.isfile(ap) and not os.path.islink(ap)
            if os.path.exists(ap):
                rec["exists"] = True
                rec["size"] = os.path.getsize(ap)
        except OSError as e:
            rec["error"] = str(e)
        out.append(rec)
    return out


def check_modified(workdir, deliverables, baseline):
    out = []
    for p in deliverables:
        ap = _resolve(workdir, p)
        rec = {"path": p, "baseline_present": p in baseline, "modified": None}
        if p in baseline and os.path.isfile(ap):
            try:
                rec["modified"] = _sha256(ap) != baseline[p]
            except OSError as e:
                rec["error"] = str(e)
        out.append(rec)
    return out


def check_parseable(workdir, deliverables):
    out = []
    for p in deliverables:
        ap = _resolve(workdir, p)
        ext = os.path.splitext(ap)[1].lower()
        rec = {"path": p, "parseable": None, "method": None}
        if not os.path.isfile(ap):
            rec["error"] = "missing"
            out.append(rec)
            continue
        try:
            if ext == ".zip":
                import zipfile
                with zipfile.ZipFile(ap) as z:
                    bad = z.testzip()
                rec["parseable"] = bad is None
                rec["method"] = "zipfile.testzip"
                rec["members"] = len(zipfile.ZipFile(ap).namelist())
            elif ext == ".docx":
                import docx
                d = docx.Document(ap)
                rec["parseable"] = True
                rec["method"] = "python-docx"
                rec["paragraphs"] = len(d.paragraphs)
            elif ext in (".xlsx", ".xlsm"):
                import openpyxl
                wb = openpyxl.load_workbook(ap, data_only=True, read_only=True)
                rec["parseable"] = True
                rec["method"] = "openpyxl"
                rec["sheets"] = wb.sheetnames
                wb.close()
            elif ext == ".ifc":
                import ifcopenshell
                m = ifcopenshell.open(ap)
                rec["parseable"] = True
                rec["method"] = "ifcopenshell"
                rec["schema"] = m.schema
            elif ext == ".pdf":
                try:
                    import pypdf
                    r = pypdf.PdfReader(ap)
                    rec["pages"] = len(r.pages)
                except ImportError:
                    import PyPDF2
                    r = PyPDF2.PdfReader(ap)
                    rec["pages"] = len(r.pages)
                rec["parseable"] = True
                rec["method"] = "pypdf"
            elif ext == ".csv":
                import csv
                with open(ap, newline="", encoding="utf-8", errors="replace") as f:
                    rows = sum(1 for _ in csv.reader(f))
                rec["parseable"] = True
                rec["method"] = "csv"
                rec["rows"] = rows
            else:
                rec["parseable"] = None
                rec["method"] = "unsupported-ext"
        except ImportError:
            rec["parseable"] = None
            rec["method"] = "skipped-lib-unavailable"
        except Exception as e:  # noqa: BLE001 - surface report, never crash
            rec["parseable"] = False
            rec["error"] = str(e)[:300]
        out.append(rec)
    return out


def check_validators(validators):
    out = []
    for v in validators:
        cmd = v.get("command", "")
        timeout = float(v.get("timeout_sec", 300))
        rec = {"name": v.get("name", ""), "command": cmd, "exit_code": None}
        try:
            p = subprocess.run(cmd, shell=True, capture_output=True, text=True,
                               timeout=timeout)
            rec["exit_code"] = p.returncode
            rec["output_tail"] = (p.stdout + p.stderr)[-1500:]
        except subprocess.TimeoutExpired:
            rec["exit_code"] = "timeout"
        except Exception as e:  # noqa: BLE001
            rec["error"] = str(e)[:300]
        out.append(rec)
    return out


def check_final_message(text):
    t = (text or "").strip()
    return {
        "non_empty": bool(t),
        "length": len(t),
        "has_numbers": any(c.isdigit() for c in t),
    }


def main():
    cfg = {}
    if len(sys.argv) > 1:
        try:
            with open(sys.argv[1], encoding="utf-8") as f:
                cfg = json.load(f)
        except (OSError, ValueError):
            cfg = {}
    workdir = cfg.get("workdir", ".")
    deliverables = cfg.get("deliverables", []) or []
    baseline = cfg.get("baseline", {}) or {}
    validators = cfg.get("validators", []) or []
    domain_layer = bool(cfg.get("domain_layer", False))

    exists = check_exists(workdir, deliverables)
    report = {
        "exists": exists,
        "modified": check_modified(workdir, deliverables, baseline),
        "final_message": check_final_message(cfg.get("final_message", "")),
        "domain_layer": domain_layer,
        "missing": [r["path"] for r in exists if not (r["exists"] and r["size"] > 0)],
    }
    if domain_layer:
        report["parseable"] = check_parseable(workdir, deliverables)
        report["validators"] = check_validators(validators)
    else:
        report["parseable"] = "gated-off(PLE_DOMAIN_LAYER)"
        report["validators"] = "gated-off(PLE_DOMAIN_LAYER)"
    report["ok"] = not report["missing"] and report["final_message"]["non_empty"]
    print(json.dumps(report))


if __name__ == "__main__":
    main()
