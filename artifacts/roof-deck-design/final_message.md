The deliverable is complete. Final summary:

## Delivered: `output/submission.zip` (4 files at root)

**Design** — two zones, two gages, two attachment patterns, 14 rectangles (all within EOR Rev 2 §10.2 limits), exact cover of the 1,172 deck cells (6 ft grid, openings RO-1/2/3 remove every cell they touch):
- **ZA (field)**: 20 gage, 36/7, BP sidelap ×5/span — G′ 20.4 kip/in, φSn 574.7 plf, uplift 70.4 psf
- **ZB (bands y 0–36 & 132–180 + strips at the MEP/SCR-E drifts and corners)**: 18 gage, 36/9, SCREW-10 ×4/span — G′ 37.8, φSn 1039.5 plf, uplift 119.8 psf (the only gage/pattern meeting the 101.2 psf corner uplift; 16 gage excluded on the 9-week procurement limit)
- Installed cost ≈ **$217,900** at CP-RD-2026 rates including all set-up indirects

**Key results** (independently built FE model per LAT-2026-003: shear panels with deck strips in series, axial bars on every joist/girder line, perimeter edge member, frames as half-stiffness springs at column lines; envelope over 6×6-cell and girder-bay panel models, both torsion signs):
- pg 63 (SNOW-2026-014, RC II, Is applied once), pf 43.66, γ 22.19, hb 1.968; drifts per §5.4 four-direction envelope (MEP-W 104.28 psf, SCR-N-S 89.46, parapet-N 34.01 truncated, RTU-1-E 98.17)
- Lr = 20 psf unreduced on deck (Rev 2 §4.2); W = 26.73 psf incl. 20% snow (pf > 30), Fpx = 195.4 kip
- Max shear 80.2 plf ≪ capacities; deflection 1.29 in ≤ 1.60; chord 36.2 ≤ 38 kip splice; collector 48.8 kip amplified ≤ 58 kip splice; classification **SEMI-RIGID** (computed, ratio ≈ 1.9 < 2.0); spring leak < 0.01%
- Governing scenarios: ZA → S09 (uplift), ZB → S02 (enclosure drift)

**Files**: `deck_design.xlsx` (all 6 sheets, exact headers), `roof_deck_plan.dxf` (14 closed zone polylines, labels inside zones, framing + openings on required layers), `constraint_register.xlsx` (113 rows, all ≤8 numbers, ≤3 clauses, single-document, values verified against cited clauses), `design_basis.md` (document precedence incl. IFC Rev C geometry-of-record and SCR-N relocation, snow/seismic bases, analysis/classification, zoning drivers).

**Decisions recorded**: deflection reported relative to braced-frame support displacements (absolute nodal displacement includes frame translation); drift bands written face-outwards; opening header angles taken as L4x4x3/8 per S-501 for the axial opening-frame model.