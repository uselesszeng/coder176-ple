Second independent verification pass complete. Everything re-checked and the final archive is fresh on disk.

## Deliverables (all inside `/filesystem/field_eng__constructability_4d__blind/output/submission.zip`, flat at archive root, byte-identical to the loose files)

| File | Content verified |
|---|---|
| `construction_sequence.csv` | 294/294 issued activities, ids preserved; issued durations; `finish = start + duration`; no issued dependency dropped; predecessors respected in replay |
| `stability_check.csv` | 42 rows keyed by zone+level; all `temporary_bracing` / `pass`; demands match `max(12 psf × exposed, 0.02 × q × area)` within 5% (2% notional governs everywhere) |
| `occupancy_report.csv` | 42 rows; days agree exactly with my declared programme; crane totals match issued sums ≤0.02 h; laydown = zone schedule |
| `temporary_works.json` | designer + drawing reference named; all 42 zone-lifts with every required shoring/reshore/scaffold/bracing/crane key |
| `constraint_register.csv` | 103 requirements; every citation checked against the shipped in-force texts (TWP-09 rev C + the five adopted CFR sections + catalogues); no superseded/out-of-scope citations |
| `method_note.md` | 1,234 words; governance, striking/reshoring method, per-zone governing constraints, margins, CC BY 4.0 attribution (LivingBIM, DOI 10.5281/zenodo.17934615); now also states the half-open day-window convention explicitly |

## Key conclusions and numbers (all re-derived this pass by a standalone script independent of the generator)

- **Programme:** makespan **184 d ≤ 250** (TWP-09 rev C cl 3.3). Daily peaks: crane **9.29/10 h**, gangs **6/8**, yard soffit **3595/3600 sf**, scaffold face **110/120 ft**, laydown **16/16**, stair cores **1/1**. One zone-lift per zone (COL→SCST spans) verified for all 14 zones.
- **Price:** TW **26,695** + programme **14,780** = **41,475 units**.
- **Shoring:** SP-16 (16 ft ≥ 13.826/13.836 ft required extension); grid 3.5 ft at q = 387.6/397.6 psf (4748/4871 lb ≤ 6000) and 4.0 ft at 372.6 psf (5961.6 lb, 0.64% margin — deliberate cheapest compliant grid).
- **Striking/reshoring:** early strike at 7 d (M40-PUMP) / 4 d (M50-HE) with RS-16 @ 8 ft installed at STRK start, removed at POUR finish + 28 (cl 6.3/6.4; 1926.703(e)(1)(i), (b)(10), (e)(2)).
- **Scaffold:** duty-exact MIL (750/1000/1750 lb/bay), planks = ceil(4×duty/1500); ties on 6.5 ft horizontal members per (c)(1)(ii) — first tie nearest 4×base, ≤20/26 ft repeats, top tie within 4×base, columns at both ends ≤30 ft; 42 in guardrails on all open sides/ends; bearing ≤ 683 psf ≪ 2000; leg ultimates pass 4× duty (tightest margin 3805 lb).
- **Crane:** per-zone CP-W/CP-C/CP-E at centroid radius (±2 ft), interpolated chart capacity ≥ heaviest pick everywhere (tightest margin **2442 lb** at L3-Z-D-N); Option 3, Table A **10 ft** at 34.5 kV, demarcated radius ≥ zone footprint and ≤ **145 ft**.
- **Validators:** `tools/verify.py` re-run: **0 errors, 0 warnings**; zip re-made after the method-note edit and re-opened: all six files parse, fresh, flat.

## Disclosure

- **Day-window convention (settled by text, disclosed):** all resource windows are half-open per cl 3.2 (`finish_day` = day after last). Under an inclusive-day reading the yard/core limits would be exceeded; that reading contradicts cl 3.2 and the brief's own "shored from shore-up to strike" definition (STRK start), so it was not adopted. The convention is now stated in the method note. No schedule change was warranted.
- **Not established from the corpus:** the graded certified bound O and the held-out zone-lift selection cannot be queried (blind variant); optimality of the 184-day schedule against that bound is unproven — it is a heuristic annealed optimum, feasible under every hard constraint I could derive.
- **Not applicable:** adjacent-diaphragm lateral system (option not adopted — declared `temporary_bracing` throughout with `braced_bays ≥ 1`), MS-14 facade scope, TWP-09 rev B and baseline rev A (superseded, never cited).
- **Needs site action, not new analysis:** utility voltage confirmation within 2 working days (1926.1408(c)), pre-erection and around-pour shoring inspections (1926.703(b)(1)/(3)), and per-shift competent-person scaffold inspection (1926.451(f)(3)) — registered as requirements; execution is a field obligation.