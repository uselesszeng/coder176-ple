All verification passes are complete and the final package is on disk. Final summary:

## Deliverable

**`/filesystem/electrical__lv_cable_sizing__blind/output/submission.zip`** (63 KB, 5 regular files at archive root, no folders/symlinks), containing:

1. **`wire_schedule.csv`** — 32 rows (every circuit in the connected load schedule), exact 26-column header. Verified by independent re-derivation from freshly parsed vendor tables: all lengths (plan polyline + E-618 rise + 16 ft allowance), corrected ampacities, R/X, drop_v, vd_pct and cumulative_vd_pct reproduce with zero discrepancies.
2. **`E-621_wire_schedule.dxf`** — title block names PROJECT P-4210 / SHEET E-621; 907 TEXT entities on TITLE/SCHED/NOTES layers; one line per circuit in CSV column order with abbreviation list; circuit designations and sizes match the CSV (checked entity-by-entity).
3. **`calc_book.xlsx`** — exactly `front_sheet` / `duct_assignment` / `cost_ledger` with the required headers, all 17 required parameters plus the rejected native-soil resistivity row (0.95 K·m/W, GEO 2.1) separate from the governing 0.60 (GEO 2.2); 10 duct-assignment rows; ledger with material/labour split and `Total` row; stored values only, no formulas.
4. **`design_basis.md`** — opens with the required ```json block (codes, environment, sources, voltage_drop, cost, duct_assignment, mutual_heating_rise_k) plus full prose and disclosures.
5. **`constraint_register.xlsx`** — 259 rows, one requirement per row, exact clauses; superseded documents cited only as non-governing; NEC cited by name/article (neutral).

## Key conclusions and numbers

- **Codes of record** (G-001, fixed 14 Jul 2025): UFC 1-200-01 (1 Sep 2022 + Change 4, 17 Dec 2024) adopts **IBC 2024**; **NFPA 70 NEC 2023** via UFC 3-501-01 (27 Nov 2024); UFC 3-520-01 (16 Jan 2025); EDS-26 **Rev 4** (Rev 2 superseded). Precedence: most restrictive governs.
- **Environment**: outdoor 42 °C (NOAA max normal 106.8 °F, Jul 11–26, rounded up), roof 46 °C, earth 27.446 °C (366-normal mean + 3 K); ρ_e = 0.60 (thermal backfill governs, native 0.95 rejected), ρ_c = 0.55; S = 1030 W/m², LF = 1.0.
- **Ampacity basis**: calculated under engineering supervision, NFPA 70 Art 310 [310.14(B)]; Cascadia Sec. 4 heat balance + EDS-26 5.3 Neher-McGrath; termination caps per EDS 5.5 (LP-1 60 °C lugs govern F-07).
- **VD**: start T-1 secondary lugs; **no transformer reset**; feeder chains ≤ 2.856% (worst F-07 chain), branch own ≤ 2.959% (F-12), total ≤ **4.999%** (B-17, protected upstream by 3×600 AL on F-05); fire pump 1.409% run / 2.784% locked-rotor (≤5/≤15%).
- **SE-1**: 5×600 kcmil CU, DB-1 D1–D5, sized to the 2000 A bus (not the 1600 A device), 431 A/set termination-limited; F-10 2×500 AL D7–D8; F-05 3×600 AL DB-2 E1–E3; 10 of 12 DB-1 ducts available (D11/D12 reserved); max mutual rise 2.812 K.
- **Standardisation**: exactly five phase families > #1 — **1/0, 3/0, 300, 500, 600 kcmil**; tray N=18 CCC, ΣOD 7.92 in ≤ 16.2 in.
- **Cost**: conductor $76,669.57 + EGC $22,844.64 + terminations $31,211.50 + raceway $48,039.00 − 6% campus break $5,970.85 = **$172,793.86** (material $109,434.82 / labour $63,359.04); 38,340 conductor ft ≥ 38,000 ft break. Independently recomputed from the CSV selections and the project price files — matches ledger, front sheet and design basis. Exhaustive single-move search (including all duct-subset permutations) plus prior exhaustive pair search found no cheaper compliant design.

## Fixes made in this verification pass

- NOAA peak-date citation corrected (Jul 11–15 → Jul 11–26) in front sheet, register and basis.
- Conductor footage split corrected (phases 27,925 ft + EGC 10,415 ft; previously mis-stated 30,555 + 7,785; total 38,340 unchanged).
- Standardisation family list corrected from "3/0, 300, 350, 500, 600" to the actual **1/0, 3/0, 300, 500, 600** everywhere (350 kcmil is only an EGC size).
- Register precision: clause ranges removed (per-circuit ampacity rows now cite exact 5.2/5.3/5.4; EDS 7.1–7.5 split into five rows; 5.3.1 constants split into three rows; #12-min and 20-A-device rules split); added 32 per-circuit EGC rows and 29 per-circuit fill/jam rows.

## Disclosures (also stated in design_basis.md)

- **Not established by the records**: fire-pump locked-rotor power factor — circuit pf 0.87 used; passes with wide margin for any plausible starting pf. EGC upsize reference uses the globally smallest ampacity-admissible cmil (conservative reading of EDS 5.7; yields the largest EGC, cannot under-size). SE-1 VD load uses the 1600 A device reading, expressly permitted by EDS 2.3 and stated on the schedule.
- **Not applicable**: 120 V L-N neutral CCC rule (no such circuits); jam-ratio band (all raceways/ducts carry 4 conductors); termination-reduction splices (every size fits its lugs); spare-capacity clauses are equipment procurement properties (equipment fixed as procured; SE sized to bus rule); fire alarm E-401 is power-limited, out of scope; duct banks/tray existing at $0.
- **Needs no new testing**: all hard constraints verified computationally in every scenario (running loads, fire-pump locked rotor, shared duct-bank and tray thermal environments); no verifier/oracle was available, so checks are self-built re-derivations from the source documents.