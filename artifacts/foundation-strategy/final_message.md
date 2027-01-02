Second verification pass complete. Both self-built validators pass on the regenerated archive, and two substantive corrections were made and re-verified.

## Deliverable

**`/filesystem/dc_structural__foundation_strategy__blind/output/submission.zip`** (41,843 bytes; exactly 6 regular files at the archive root):

1. **`foundation_geometry.json`** — BIM standard Rev 2 shape verified key-by-key: 6 pads × 6 foundations, 3-in grid throughout, no nulls, zeros in pier fields for spread footings, W1 rows carry `sliding_fs` / `eccentricity_in` / `uplift_fs`, pad-level shared bearing elevation.
2. **`ground_improvement_plan.json`** — ns = 10, pier Ø 30 in, 2 rigs (RIG-1 → CR-P1+CR-P2; RIG-2 → CR-P6), $80,000 mobilisation, 1 modulus test per improved pad; kg = 165/140/155 pci, treatment 22/10/17 ft, pier LF 1,360/1,619/1,459.
3. **`foundation_schedule.xlsx`** — owner template, exact 19-column header, 36 rows, cell-by-cell agreement with the parameter file, stored values (no formulas).
4. **`foundation_feasibility_matrix.md`** — per pad/per foundation: demand, 4-method bearing table, settlement, W1 sliding/eccentricity/uplift, angular distortion for all 5 adjacent bays, governing constraint, and both alternative costs; now includes the full 64-subset campus sensitivity.
5. **`constraint_register.xlsx`** — 90 rows (≤96), owner template columns; clauses re-checked against the sources (UFC Table 2-3 & ¶2-4.7.1/2-4.8.1/2-4.7.7/2-4.5.2; AHJ Amd 3/4; EM 1905 Eq 4-1/4-2/1-6/1-7; EM 2000 Table 2-2; UFGS 2.5.2.2–2.5.2.6; EM 2502 Table 4-1/¶4-11; GEC 13 ¶4.2.1/4.2.3/4.4, Eq 5-11–5-14; KGS §2–5; RFIs 007/009/011/013/015/017/019/021); superseded/cancelled documents cited only as "SET ASIDE" RECORD rows.
6. **`design_basis.md`** — opens with the required fenced ```json block (schema and cross-file cost consistency verified), then the full narrative including conflict resolutions and disclosure.

## Key conclusions and numbers (re-derived from the submitted geometry this pass)

- **Frost:** current 1981–2010 AFI product, station USC00444909 (LINCOLN, VA): 100-yr AFI = **556 °F-days** > 500 → **42 in** frost depth (superseded 1951–1980 value 416 set aside).
- **Programme:** CR-P1/P2/P6 **IMPROVED_SPREAD** at 42 in; CR-P3 SPREAD 42 in; CR-P4 SPREAD 87 in; CR-P5 SPREAD 42 in. **2 rigs, $80,000; campus total $622,095.61** — independent repricing matches to the cent, and the delivered subset is the cheapest of all 64 improve/spread subsets under the ≤2-pads/rig rule.
- **Bearing:** least of Meyerhof/Hansen/Vesic net ultimate ÷ FS (3.5 / 3.0 / 3.5 / 3.0 / 2.5 / 3.5 per Table 2-3 occupancy); reported/recomputed allowable ratio = 1.000 everywhere (within the 0.5–1.06 band); implementation validated against EM 1905 example 4-5b.
- **Settlement:** RFI-019 layered elastic 2:1; max recomputed 0.980 in ≤ 1.0 in; max angular distortion 0.001562 ≤ 1/500, checked under all demand conventions and both integration datums.
- **W1 stability:** min sliding FS 2.43, min uplift FS 3.07 (≥1.5); e = 6.40 in vs B/6 ≥ 15.0 in. **RAP:** min Ra 0.331 ≥ 0.33; max qg 10,891 psf ≤ 18,000; treatment 8–25 ft. Min thickness 18 in ≥ 12; max depth 87 in ≤ 180; all bearing elevations above GW → 0 dewatering days.
- **Corrections made this pass:** (a) design-basis drop-CR-P2 alternative cost was $690,100 — wrong because it kept 2 rigs; corrected to **$650,087** (1 rig serving P1+P6), still ~$28,000 dearer than the delivered programme; full subset sensitivity added to the matrix; (b) R-88 station coordinates corrected to the inventory values (39.0878 N, 77.6928 W).

## Disclosure

- **Not established by the records:** the GEC 13 printed RAP worked example is incomplete (figure pages missing) — no published RAP benchmark could be reproduced; settlement layering was instead validated by convergence (<1% at 0.125-ft layers) and bearing against EM 1905 example 4-5b. EM 1110-1-1904 and DM 7.1 Ch 5 are absent/cancelled — RFI-019 fixes the settlement method.
- **Needs new testing:** as-tested pier moduli are single sacrificial-pier tests; 1 production modulus test per improved pad at 150% of design load is specified for acceptance. Stratigraphic contacts are GDR §4 linear interpolations, not per-footing measurements — materially different contacts found in excavation require re-check of that unit.
- **Not applicable:** deep foundations (RFI-015), Broadview adjacent-parcel data (RFI-013), GEC 6 bridge movement criteria, EM 2104 Table 3-1 hydraulic load factors (memo), presumptive bearing values (AHJ Amd 4 / RFI-009), rock FS (no rock bearing), seismic (no project requirement), time-rate consolidation (covered by GDR secant-modulus derivation per RFI-019). Unit prices are fictional procurement budget prices, optimised as issued.