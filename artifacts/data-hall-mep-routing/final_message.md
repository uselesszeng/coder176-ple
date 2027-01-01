All deliverables complete and verified. Final summary:

## Deliverables
- **`output/solution.py`** — self-contained script (ifcopenshell 0.8.4 + numpy only), headless, deterministic (seeded RNG + deterministic GUIDs), no network, no PNG reads. Builds the IFC4 model in **~1.8 s** (≪300 s) and writes to `sys.argv[1]` (default `output/model.ifc`).
- **`output/model.ifc`** — IFC4, 319 solids, millimetre project units, placement translations in metres, 2D profiles, prescribed spatial structure, exact element classes (128 racks = `IfcFurniture`/`USERDEFINED`/`"Rack"`), `Pset_DCM_*` on every element. **`express_rules=True` → 0 errors.**
- **`output/reconciliation.json`** — numeric note log from all seven sheets + routing decisions + disclosures.
- Supporting: `tools/verify.py` (independent gate checker), `tools/pngcrop.py`, `NOTES.md`.

## Key conclusions / numbers (independently re-checked from the IFC geometry)
- **Clash gate: PASS** — 0 hard clashes (>2 mm) across all 319 solids including columns (full height), floor, racks, CRAHs, PDUs, containment, sprinklers. All joints are butt joints.
- **Connectivity: PASS** — busway, tray, CHW each ONE connected network reaching the west-wall entry (0, ~10050).
- **Coverage: PASS** — every row ≥0.98 of its length within 2500 mm across-row of all three services; CHW within 2500 mm of every CRAH (worst 816 mm, perimeter CRAH-04).
- **Code: PASS** — headroom lowest overhead bottom 2765.85 ≥2600; sprinkler standoff highest top 3100 ≤3114.6 (deflector 3574.6 − 460); tray–busway separation 3008 mm on Z (≥300); 0 CHW in PDU 1800 mm dedicated space; no run >1200 wide; containment roofs (1400) carry the 16 in-aisle heads.
- **Tiers:** busway overhead 2953–3100; CHW DN100 (OD 168.3 incl. 25.4 insulation) overhead centreline 2850; **telecom tray under-floor −182..−55** (the 515 mm overhead band cannot fit tray+busway+300 separation, so tray uses the permitted plenum zone, giving 3008 mm separation and zero crossings).
- **Lengths:** busway 69 244 + tray 66 234 + CHW 97 529 = **233 007 mm** total.
- **Counts:** 128 racks, 22 CRAHs, 6 PDUs, 6 columns, 79 sprinklers (63 ceiling + 16 in-aisle), 4 roofs, 8 doors, 47 busway hangers @≤1500 mm.

## Disclosures (not established / needs judgement / not applicable)
- **CHW return:** modelled as one connected DN100 network (supply + perimeter headers). M-101 calls for 2×DN100 supply+return; a physically separate return main is not a distinct solid (it would sit under-floor). The network reaches every CRAH and the entry.
- **Head relocations:** three ceiling heads at column corners are relocated to nearest clear tiles per F-101 note 3; exact relocated coordinates are coordinator-set ((19500,7500)→(19200,7350), (16500,16500)→(15900,15900), (25500,16500)→(26100,15900)) since the sheets give no explicit coords for every relocation.
- **Row C/F cross-aisle breaks** derived as 1800 mm to satisfy A-601 qty/tiles and plan east ends; the schedule set-out governs over the "common east edge" note (A-601 notes 3/6).
- **Optional items:** PDU busway tap-offs and service drops/terminations omitted to minimise length (headers pass within 2500 mm of every row/PDU); hangers modelled. Access-floor pedestals/plenum void and the future-row area are not modelled (A-301 note 6; A-101 keyed note 4).