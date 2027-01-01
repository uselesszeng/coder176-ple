Everything verifies end-to-end. The final deliverable is confirmed on disk. 

## Final summary

**Deliverable:** `/filesystem/final_batch4__structural_task7_roof_deck_design__blind/output/submission.zip` (36.6 KB, zip integrity tested, 4 regular files flat at root):

1. **`deck_design.xlsx`** — sheets `Zones`, `DesignBasis`, `Drifts`, `CalcSummary`, `Diaphragm`, `BOM` with the exact required headers; all cells stored values.
2. **`roof_deck_plan.dxf`** — feet, grid coordinates; 14 closed LWPOLYLINEs on `S-DECK-ZONE` matching the Zones rectangles exactly, zone TEXT labels inside their rectangles on `S-DECK-TEXT`, 269 framing entities on `S-FRAMING`, 3 opening polylines on `S-OPENING`.
3. **`constraint_register.xlsx`** — sheet `Register`, 103 rows (≤150), one governing document and ≤3 clauses and ≤8 numbers per row; no superseded or decoy citations.
4. **`design_basis.md`** — full narrative: document precedence, snow/seismic/wind bases, diaphragm analysis and classification, zoning drivers, BOM/cost, established-vs-open items.

**Verification this pass:** rebuilt the zip from the saved pipeline, then ran a new independent checker (`work/verify_submission.py`) that re-reads the *delivered* files from the zip and re-derives every reported quantity — **ALL CHECKS PASS**, including every hard constraint in all 10 scenarios (S01–S10, all wind torsion cases and both eccentricity senses).

**Key conclusions and numbers**
- **Governing documents:** EOR-DC-RD-01 **Rev 2** (Rev 1 withdrawn), IFC model **Rev C** as geometry of record (mm ÷ 304.8; SCR-N at y 163.67–164.33 ft governs over A-201 Rev B), SNOW-2026-014 pg = 63 psf on RC-II basis with Is = 1.10 applied once, USGS ASCE 7-22 RC-III Site D (SDS 0.44); Hall A Butte 2019 study and the ASCE 7-16 pull are decoy/superseded and were not used.
- **Design basis:** pf = 43.66 psf, γ = 22.19 pcf, Lr = 20 psf unreduced, qh = 29.93 psf, a = 12.8 ft; w = 26.73 psf (18 + 0.2·pf), **Fpx = 195.4 kip** (within 127.0–254.1 kip bounds); wind 118/152 kip; **DIAPHRAGM_CLASS = SEMI-RIGID, computed** (deflection < 2× average frame drift in every sub-case, minimum margin 0.63 in).
- **Drifts (envelope of 4 wind directions):** MEP-PH-1 W 104.28 psf (x 60→41.20), SCR-N S 89.46 psf (y 163.67→147.54), PARAPET N 34.01 psf (y 179.33→167.07), RTU-1 E 98.17 psf (x 36→53.70) — each re-derived by hand-formula to 0.01 psf/ft.
- **Zoning:** 4 zones / 14 rectangles / 2 gages / 2 patterns: ZE 18 g 36/9 SCREW-10×4 (east band + west corners), ZP 22 g 36/9 ×4 (perimeter bands), ZD 18 g 36/7 ×3 (drift fields, opening edges), ZI 22 g 36/7 ×3 (sheltered interior). Boundary minimum 36/7 + 3 sidelaps met everywhere it applies; 16 gage excluded by procurement (14 wk > 9 wk).
- **Governing ratios:** ZD S02 0.91, ZE S08 0.93, ZI S04 0.97, ZP S09 0.93 — all demands ≤ capacities in every cell and scenario (gravity strength/deflection/bearing, shear, uplift).
- **Diaphragm:** max shear 967 plf (S08) < φSn 1039.5; max deflection 1.398 in < 1.60 in; chord 24.2 kip < 38.0 kip splice; collector S10 = 44.6 kip < 58.0 kip splice (77% — the binding stiffness limit); regularising springs carry ≤0.36% < 2% in all 12 sub-cases.
- **BOM / cost:** deck 42,192 sf cell-net (18 g 23,904; 22 g 18,288), 18,136 support fasteners, 7,896 sidelap connectors; **installed cost $214,638** at CP-RD-2026 rates including $19,640 indirects.

**Disclosure**
- **Not established by the records:** field pull-out of the HX-12 fastener in the 0.1875 in joist top chord — catalogue pull-over governs the sheet; pull-out needs the joist supplier's fastener data at submittal (schedule note N3). Erection-stage loading is covered by the 0.75 in bare-deck limit and purpose-made covers per 29 CFR 1926.754(e)(3), not by deck left over openings.
- **Not applicable:** thermal/self-straining effects (AHJ agreement, OBD §9, EOR 1.5); equipment operating weights (carried by reinforced framing, not uniform deck load); ponding (addressed by drainage design per OBD §9); rain-on-snow (pg > 20 psf).
- **Interpretation disclosed in the narrative:** the reported chord force is the largest axial force anywhere on the chord line including the framing sharing it (LAT 8.2); the edge angle alone carries ≤8.1 kip — both readings satisfy the 38.0 kip splice. Diaphragm deflection is measured relative to the line joining the supporting wall lines; absolute displacement (max 2.94 in) is separately below the 5.76 in storey-drift allowance.
- No verifier/oracle was available; all checks are self-built re-analysis per the documented conventions.