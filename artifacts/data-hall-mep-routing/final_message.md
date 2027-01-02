All deliverables complete and verified.

## Deliverables

| Path | Contents |
|---|---|
| `output/solution.py` | Self-contained builder (ifcopenshell 0.8.4 + numpy + stdlib only), writes IFC4 to `sys.argv[1]`, default `output/model.ifc`. **10.6 s**, deterministic, no network, no PNG reads — all drawing data baked as literals. |
| `output/model.ifc` | IFC4, 3606 products, MILLIMETRE units. `express_rules=True` validation: **0 messages, 0 errors**. |
| `output/reconciliation.json` | 40 extracted numeric drawing notes + 17-row constraint register + diagnostics + disclosures. |
| `NOTES.md`, `tools/verify_ifc.py` | Design basis and an independent re-check that reads the written IFC (not the script's data). |

## Key conclusions

**Gates — all pass, verified independently from the written IFC:**
- **Clash: 0** overlaps > 2 mm across 3603 solids (columns modelled full height 0–3600; CHW at insulated OD 168.3 / 111.1).
- **Connectivity:** CT-1, BW-1, CHW-1 each **1 connected component** reaching the west-wall entry. Row coverage min **0.939 / 1.000 / 0.920** (all ≥ 0.80). Worst CHW→CRAH plan distance **5.85 mm**; all 22 CRAHs have physical drops.
- **Schema:** racks = `IfcFurniture`/`USERDEFINED`/`"Rack"` (128), 22 CRAHs, 6 columns, 6 PDUs, 8 doors, 4 roof panels, **79 sprinkler heads** (63 ceiling + 16 in-aisle) — all counts match the schedules.

**Code compliance:** min deflector clearance **460.85 mm** (≥460); tray–busway separation **1518.5 mm** (≥300); **0** CHW intrusions into PDU dedicated space; **0** headroom, standoff, or in-aisle obstruction violations.

**Length: 611.6 m total** — CT-1 114.0 m, BW-1 188.1 m, CHW-1 309.5 m.

**Governing design decision:** the busway runs in the **under-floor plenum** (A-602 permits "OVERHEAD OR PLENUM"). With both tray and busway overhead the 515 mm pathway band cannot hold 127 + 147 + 300 mm separation; moving the busway below floor frees the whole 2600–2945 band and yields >1500 mm separation. CHW supply/return run side-by-side in plan at CL 3030 so drops fall straight to unit tops without crossing anything.

**Conflict resolutions recorded:** M-101 note 4 (insulated OD 168.3) governs over A-602's bare DN100 for clashes; A-301's 865 plenum / 20 mm-under-panel rule governs over A-602's 845 label; row D's +600 cross-aisle offset drives the CAC-DE roof/door/head positions.

## Disclosure

- **Not established by the sheets:** column section (600×600 measured from the tile grid, no structural schedule issued); slab/ceiling thickness (200 mm assumed — affects no clearance); pedestal section (40 mm assumed); sprinkler head body size (60×60×50 assumed; deflector elevations *are* dimensioned).
- **Not applicable / excluded by the documents:** the area north of row F reserved for future rows (A-101 keyed note 4 — not in contract, nothing modelled or routed there); no sprinklers below the access floor (F-101 note 7).
- **Modelled as keep-out, not solids:** the 900 mm PDU working space and 914 mm CRAH rear service clearance — respected by placement, drawn dashed on the sheets.
- **Access-floor openings:** 6 panels are omitted as purpose-cut riser penetrations rather than exempting the clash test; the remaining 1569 panels are full solids.
- **Busway supports:** under-floor runs bear continuously on the slab, with one hanger per overhead riser; the drawings do not detail under-floor busway supports, so the 1500 mm rule is met by continuous bearing plus hangers.