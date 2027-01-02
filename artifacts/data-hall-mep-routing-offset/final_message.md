All 94 ceiling heads match the pixel-extracted positions exactly, and the schedule tile addresses (last tiles AJ05/AI10/AH14/AK19, PDU tiles AN05/AM10/AL14/AO19) all reconcile with the accumulated bay widths. Final verification is complete.

## Summary

**Deliverables**
- **`output/solution.py`** — self-contained, deterministic IFC4 builder (ifcopenshell 0.8.4 + numpy only; all drawing data baked as literals; no PNG reads/network at runtime; runs in ~2.3 s, well under 300 s; writes to `sys.argv[1]`, default `output/model.ifc`; deterministic GUIDs, timestamp and element ordering — byte-identical across runs).
- **`output/model.ifc`** — IFC4, millimetre units (placement translations in metres), 2D profiles only, Project→Site→Building→Storey structure; **validated with `express_rules=True`: 0 errors**. 325 products: 94 racks (`IfcFurniture/USERDEFINED/"Rack"`, correct S/N facings rotated 180° about footprint centre), 12 in-row + 4 perimeter CRAHs, 4 PDUs (front-flush with served rows), 8 columns (600×600 at 7050/14250/21450 grid, full 0→3050 height), access floor (35 thk, top ±0) + slab (top −600), containment roof (1530 wide, 55.5 thk, underside 2000, split around columns and at the cross-aisle), **104 sprinkler heads (94 ceiling + 10 in-aisle, pixel-exact positions incl. 3 relocated heads)**, 4 tray + 4 busway + 7 CHW segments, 57 busway hangers (≤1400 mm centres vs 1500 max, NFPA 70 Art. 368), 16 CHW drops; `Pset_DCM_*` on every family plus `Pset_DCM_Diagnostics`.
- **`output/reconciliation.json`** — 35 numeric drawing-note reconciliations with application/resolution.
- **`NOTES.md`** — full transcription, conflict resolutions and final status.

**Key conclusions & numbers**
- **Governing conflict resolved as the drawings direct**: deflector +3024.6 − 460 standoff = +2564.6 < 2600 clear height ⇒ A-602 detail 4: *"NO OVERHEAD PATHWAY ZONE IN THIS HALL"* ⇒ all three services routed in the **under-floor plenum** (A-301 note 3). Tiers: tray z[−182,−55] (top exactly 20 mm below panel underside, TIA-942-B 8.6.2), busway z[−382,−235], CHW z[−583.3,−415] (OD 168.3 over insulation per M-101 note 4; 16.7 mm above slab).
- **Tile-vs-column conflict**: fit-out on 600 tiles per A-101/A-601; columns are hard obstructions 0→3050, so services pass *below* their base — zero interference.
- **Gates (re-measured from the delivered IFC geometry)**: 0 hard clashes (>2 mm) across all 325 solids; each service is ONE connected tree reaching its west-wall entry; row coverage A/B/C/D = **100 %** for all three services (≥80 % required); CHW within 2500 mm of **all 16 CRAHs** including the 4 perimeter units (row-A header lowered to y=2800 doubles as the perimeter gallery).
- **Code**: min tray↔busway clear separation **336 mm ≥ 300** on one axis for every pair (TIA-942 7.3.1 T2; tray west corridor / busway east corridor, no plan crossings); no CHW in the 1800 mm dedicated space above any PDU (NFPA 70 110.26(E)); nothing within 460 mm below any deflector; all runs <1200 wide; containment roof (>1200) has its 10 in-aisle heads beneath (NFPA 13 10.2.7.4.2).
- **Lengths**: tray 51.3 m, busway 71.9 m, CHW 97.4 m — **total 220.6 m**, 100 % under-floor / 0 % overhead / 0 % in the 0–2600 band (reported in `Pset_DCM_Diagnostics` and reconciliation.json).

**Disclosure**
- *Established*: all geometry, gates and code checks above were recomputed from the delivered model, not assumed.
- *Not established by the records*: the reference optimal length L_opt (score denominator) is unknown; the exact CA bay label split (a 400–600 mm blank adjacent to the 1200 clear cross-aisle in rows A/C) is drawn but not dimensioned — modelled as drawn (empty gap), which does not affect coverage or clashes. A-602 detail 4 rounds the deflector to +3025 and shows 425/545 vs A-301's exact 3024.6/460/565; A-301 (the sheet that "carries every vertical dimension") governs.
- *Not applicable*: overhead-tier routing and extra heads under service runs (all runs <1200 mm); the reserved future-cabinet area (A-101 keyed note 4 — explicitly not modelled).
- *No new measurement/testing needed*: every decidable question was resolved from the seven sheets.