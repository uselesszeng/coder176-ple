Second verification pass complete. The submission was re-opened, re-validated, and several stale artifacts found and fixed in place.

## Deliverable
**`/filesystem/final_batch4__mechanical_task5_pcw_flush_mop__blind/output/submission.zip`** — 7 flat files, all re-parsed and re-verified:
1. `flush_plan.csv` — 52 rows (8 circuits × 7 stages; HYDRO only on C3/C5/C6/C7)
2. `chemistry_plan.csv` — 36 dosing rows, per-row package rounding, no pooling
3. `acceptance_matrix.csv` — 108 rows covering RINSE / PASSIVATION / DISCHARGE / TURNOVER gates per circuit
4. `schedule.csv` — 64 activities, all predecessor refs now resolve to real activity ids
5. `resources.json` — skid_assignment, water/discharge profiles, power_check, chemical_orders (with lead_days/order_by_day), cost with total_usd
6. `constraint_register.csv` — 104 rows, every document cell cites a current adopted document
7. `MOP.md` — narrative + design basis, 8 `GOVERNING CONSTRAINT` lines, conflicts/defects, HazCom safety section, disclosures

## What this pass fixed
- **Stale MOP narrative** (lane plan, hydraulic notes, §6 note described an old schedule: 238 gpm C8, h1025, day-28/35 fills, only 2 cascades) — rewritten to match the actual schedule.
- **Stale register values**: R104 balance → 619,456 = 534,947 + 84,509 gal; R45 sewer volume → 349,067; R19 → declared 152 gpm; R43 → all five cascades.
- **Superseded-citation risk**: SW-03 rows now name "SW-03 Rev B" in the document cell, with the clause noting Rev A limits kept in force by Rev B cl.3.
- **Dangling predecessors** to split stages expanded to actual sub-activity ids.

## Key conclusions (independently recomputed, `work/verify.py`: ALL CHECKS PASS)
- **Total programme cost $79,718.64** (skids $10,190 — FS-600-A 9 days, FS-1200-A 8 days, FS-600-B never held; crews $22,140 — 15+12 shifts hand-recounted; water $6,185.66; sewer $3,281.24; haul $31,227.74; chemicals $6,694).
- **Water balance**: draw 619,456 gal = effluent 534,947 + standing 84,509. Sewer 349,067 ≤ 500,000 cap (SW-03 Rev B); haul 185,879 (Cu/Zn pickup circuits C4–C8). Every day within allocation + 30,000 trucked (hard 92,000 ceiling); softened SV-2 ≤ 5,225 gal/day.
- **Programme**: hydro h0–8 (< TM-1 144); cleaning done h148.5 (< TM-2 528); holds done h554.8 (< TM-3 1056); turnover h602.2 (< TM-4 1128). Five cascades C1→C3→C2, C5→C4→C7, C8→C6, all donor-first with Vf ≥ receiver Vf.
- **Programs**: polysilicate(-azole) all circuits (nitrite excluded: Cl+SO₄ 860 > 800; molybdate excluded by SW-03 Mo 0.5 mg/L and Al pH ceiling); PS-330 40→80 ppm SiO₂, TTA 10 ppm on copper circuits, RETAIN_AND_TOP_UP (80 ≥ 40).
- **Governing constraints**: C1 daily water allocation (margin 0.0000, exact 0.00002); all others rinse endpoint in conductivity (C2/C3 0.0198; C4/C5/C7 0.0107; C6 0.0289; C8 0.0359) — the tighter permitted form in each case.

## Disclosure
- **Not established by records**: hydrostatic charts TR-0414/0416/0417/0418 missing — C3/C5/C6/C7 treated as unaccepted and retested under this MOP; escalate to CxA to locate originals.
- **Needs new testing**: spent-solution Cu/Zn are vendor "typical" values — batch-sample before every release; SV-2 softener hardness (drawing note, not certificate) — verify daily during fills; turnover bacteria count — lab/dip-slide at turnover; rinse endpoint conductivity confirmed in field (eta is the project model value, not a tracer measurement).
- **Not applicable**: 40 CFR 122 NPDES (POTW discharge per SW-03 Gen. Cond. 2), 22 11 23, VD-08, RFI-009 — out of scope by their own text; recorded in MOP, not the register.
- Reported total ($79,718.64) vs unrounded recompute ($79,718.61) differs by 3¢ of line-item rounding — within tolerance.