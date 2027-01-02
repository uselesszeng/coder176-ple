Independent review pass complete. The final package is verified and on disk.

## Deliverable

**`/filesystem/final_batch4__structural_task5_wind_diaphragm_shear__blind/output/submission.zip`** (104,990 bytes) — exactly five flat, regular files:

1. **`lateral_schedule.xlsx`** — 9 sheets with exact template headers, all stored values (no formulas, no blanks): DeckZones (12), ChordSchedule (12), Piers (73), ShearWalls (72 = 12 scenarios × 6 lines), Diaphragm (216 = 12 × 6 × 3 quarter-point stations), Chords (144), Drift (24), Convergence (L1/L2/L3), Cost (26 items, **$212,169.72** ≤ $310,000 OBD 4.7 cap).
2. **`diaphragm_plan.dxf`** — TRANSVERSE (W01) and LONGITUDINAL (W03) plans on the building grid in feet, all 7 required layers, ASD stated on face; all 3,168 shear annotations verified element-by-element against re-analysis.
3. **`constraint_register.xlsx`** — sheet `Register`, 102 rows, every cited document exists in the corpus, every clause verified present in its document, ≤8 numbers per row even counting filename digits, no superseded/decoy citations.
4. **`calculations.pdf`** — 11 letter-portrait pages covering all EOR 11.1 sections, ASD stated, VE-1 verification table, per-scenario tables, acceptance checks, cost take-off.
5. **`design_basis.md`** — both Spec 1.6 tables with exact item names, 10 conflict resolutions in prose, disclosures.

## Key conclusions (all independently re-derived this pass)

- **Parameters**: V=115 mph (AHJ), Kzt=1.19 (TS-2026-02 §4), Ke=0.86708 (zg=3940.0 ft FF-A2, ALTA §1), q_h=28.75 psf at h=28.00 ft; parapet q_p at +31.00/+36.00 ft (EOR 4.2, 6.1).
- **As-built governs**: L-shaped outline with notch and well void verified against raw IFC via ifcopenshell; screen wall N108–N111 top +36.00 ft (not 31.00 on the 2024 schedule); S14 field-cut opening leaves one 2.5 ft leg (1.5 ft legs neglected, EOR 5.4).
- **VE-1 reproduced exactly** (240/273 elements/nodes, FY 20.00 k, reactions 10.00/10.00 k, 185.2 plf, 2.57 k, 0.1669 in).
- **Feasibility, all 12 scenarios**: max ASD deflection 0.289 in (X) / 0.536 in (Y) ≤ 0.55; pier drift 0.040 ≤ 0.84 in; deck max util 0.92; chord max util 0.49; base shear max util 0.95 (E201); tie-downs 12 panels, max util 0.32; convergence 0.20% ≤ 5%; 4 deck types ≤ 4.
- **Governing scenarios (line-load basis, matching the Spec 1.6 example S=W05)**: S=W05, E=W03, N1=W01, W=W07, N2=W01, E2=W07. Largest *reactions* (semi-rigid redistribution) reported separately in prose: W01 governs W (49.7 k) and E2 (44.6 k).
- **Fixes made this pass**: governing-scenario table corrected to the spec's line-load definition; register hardened (102 rows, naive digit-count ≤8 everywhere, all clauses text-verified, added EOR 4.3/8.1, A-101/A-301 RevC notes, SJ-201 Framing, Spec 1.4, T-204 item 10); Piers sheet coordinates rounded cleanly. Determinism confirmed (values identical across two runs).

## Disclosure

- **Convention ambiguity (disclosed, not hidden)**: at H=5 ft the quarter-point stations fall on element boundaries; 22 of 216 station reports differ by more than tolerance between the two equidistant edge elements. The submission takes the first-in-mesh-order (smaller-coordinate) element — the natural `min()`/`argmin()` reading of EOR 9.6 — and states this convention in the PDF. A mean-of-ties alternative was tested and rejected (fails more cases under either single convention).
- **Robustness limits**: under corpus-exact inputs every hard check passes with margin; a hypothetical −5% G′ perturbation (not supported by any issued document) would push Y deflection to 0.561 in. Borderline no-tie panels N112/W05/W15/S05 sit at OT/M_r ≈ 0.98; ties were provided wherever OT > M_r per EOR 5.8 as computed.
- **Not established by the records / out of scope**: out-of-plane panel design (with GCpi), roof-equipment and screen-wall C&C pressures, seismic (EOR-NDDC-A2-S02, SDC B — wind governs), and construction-stage deck capacity (CDS-B36 §7) are separate submittals. No new measurement or testing is required for this package; scan registration residual is 0.011 ft.
- **Not applicable**: Rev 0 criteria, A-101 Rev A, PC-S02 Rev 1, PC-S01 2024 (information only), and the Hall B study (Building A1) were not used or cited.