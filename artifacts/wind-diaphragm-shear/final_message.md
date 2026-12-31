The submission is complete and fully validated. Final summary:

## Delivered

**`output/submission.zip`** (71 KB, integrity verified) containing exactly the five required files:

1. **`lateral_schedule.xlsx`** — all nine worksheets, every row complete:
   - 12 deck zones (4 CDS-B36 types: D20-36/9-4, D20-36/7-4, D22-36/7-4, D22-36/4-2; Z22 G′ ×1.15 for the 4-ft span; Z43 clipped to 1,200 sf by the generator-yard notch)
   - 12 chord/collector lines (PL3x3/8), 78 piers from the as-built IFC (S14 field-cut opening → 1.5-ft leg neglected), 72 ShearWalls rows, 216 quarter-point Diaphragm rows, 144 Chords rows, 24 Drift rows, 3-level Convergence, 7-row Cost summing to **$197,958.15** (< $310k cap)
2. **`diaphragm_plan.dxf`** — TRANSVERSE and LONGITUDINAL plans on the building grid in feet, all 7 required layers, ASD stated on its face, unit shears and wall reactions annotated per scenario
3. **`constraint_register.xlsx`** — 95 rows, every document/clause verified to exist verbatim in the corpus, ≤8 numbers per row, no superseded or Building-A1 citations
4. **`calculations.pdf`** — 11 letter-portrait pages covering wind pressures, parapet lever transfer, reactions, shears, chord forces, shear wall loads, VE-1 verification, convergence and cost
5. **`design_basis.md`** — both required tables (values + governing scenario per line) and 11 documented document conflicts with resolutions

## Key engineering decisions
- **DIAPH-MT engine verified exactly against VE-1** (240/273 elements/nodes, 20.00 kips, 10.00/10.00 reactions, 185.2 plf, 2.57 kips, 0.1669 in) before applying it to A2
- As-built 2026 model governs: 36-ft screen wall on N108–N111 (q_p at 36 ft), S14 field-cut opening; Rev 0 criteria, 2024 schedule, Rev A plan and Hall B study excluded
- Ke = 0.8671 (zg = 3940 ft), Kzt = 1.19, V = 115 mph, q_h = 28.76 psf; all reported quantities ASD (0.6W)
- **Deck assignment optimized for the 9.7 convergence criterion**: the cheapest strength-adequate deck gives 6.8% L2→L3 change (fails); stiffening west/north-east zones brings it to **4.9% ≤ 5%** at least added cost — a deliberate trade of ~$30k cost for hard-family compliance
- T1 tie-down at S09 (stability 0.6D+0.6W), 134 E1 embeds, all B1 base checks pass (max util 0.31), max drift 0.119 in ≤ 0.55 in

All schedules, drawings and PDF numbers were cross-checked programmatically against the analysis results; the last version on disk is the validated one.