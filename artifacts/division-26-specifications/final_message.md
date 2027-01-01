All checks pass and the final package is rebuilt and verified. Final summary:

## Deliverable

**`/filesystem/final_batch4__electrical_task8_electrical_specs__blind/output/submission.zip`** (verified: zip integrity OK, flat `specs/` + workbook at root, all files re-parse with python-docx/openpyxl):

- **`specs/` — 6 project sections**, each edited from the furnished UFGS master (39–70% verbatim guide retention, remainder project edits), literal `SECTION nn nn nn` / title / `08/26` date / `PART 1–3` / `1.1 REFERENCES` / typed article and list numbering / `-- End of Section --`, no automatic Word numbering, no unresolved brackets:
  - `26_05_73.docx` POWER SYSTEM STUDIES — construction-phase as-built studies, both sources (UP-4410 Rev 2 + GEN-1), all 11 buses, PE sealed (5 y experience), SKM PowerTools native files
  - `26_20_00.docx` INTERIOR DISTRIBUTION SYSTEM — full feeder schedule, panelboard/transformer/SPD/grounding requirements, cumulative-VD and phase-balance rules
  - `26_24_13.docx` SWITCHBOARDS — MSB 2000 A bus / 1600 A main, 18 kA, ERMS, GFP, Form 9S 0.2-class meter with Modbus TCP only
  - `26_32_15.docx` ENGINE-GENERATOR SET STATIONARY 15-2500 KW, WITH AUXILIARIES — 150 kW/187.5 kVA standby, 96 h UL 142 double-wall sub-base tank, 72 dBA @ 23 ft, Class 96/Type 10/Level 1, G2, 2-step sequence, 4 h @ 100% load-bank test
  - `26_36_23.docx` AUTOMATIC TRANSFER SWITCHES AND BY-PASS/ISOLATION SWITCH — ATS-L 100 A Art 700 w/ BP/IS ≤10 s; ATS-E 260 A Art 702 +30 s; 4-pole open transition w/ in-phase monitor; 18 kA WCR; motor-disconnect/timing-relay implements the step sequence
  - `26_51_00.docx` INTERIOR LIGHTING — 3500 K/CRI 80, 0-10 V stand-alone controls, design-basis photometric schedule governs, no contractor photometric plans, 10 y luminaire warranty
- **`design_basis.xlsx`** — exact required sheets/headers, stored values: Sections 6, Feeders 17, ShortCircuit 11, Photometric 36, StepLoad 2, Register 97, Findings 17 (+ extra Summary, PanelBalance).

## Key verified numbers (all independently re-derived this pass)

- **Feeders**: all 17 routes re-parsed from raw IFC match; every size is the minimum satisfying ampacity ≥ design load, VD ≤ 3%/2% (emergency), fill ≤ 40%. MSB service 5×(4-600+500 EGC) in the six 4 in PVC ducts (0.944%, 33.3% fill, 1 spare duct); LE1 raceway corrected 1¼→1½ in EMT (model defect, F-01). All 8 source-to-panel chains + full 3% branch allowance ≤ 5% (max 4.915%).
- **Short circuit** (SCB-01 method, UP-4410 Rev 2 1000 kVA, motors 4×FLA): MSB 17.692 kA→18; HM1 13.096→14; H1A 15.706→18; H2A 10.787→14; ATS-E 15.769→18; HE1 14.830→18; ATS-L 11.390→14; 208 V panels 2.8–5.8→10 kA. Independent polar-form re-derivation matches to 0.001 kA.
- **Step load**: provably fewest (1 step dips 19.01% > 15%): step 1 = 4 ATS-L loads + CHWP-1/2 + EF-1-4 + RECEPT-HE1, 177.8 kVA, dip 10.217%, recovery 1.417 s; step 2 = AHU-1/2, 189.0 kVA (92 running), dip 10.252%, 1.420 s — the min-max-dip optimum of 49 feasible 2-step partitions; total 144 kVA = 115.2 kW ≤ 150 kW.
- **Photometrics**: all 36 spaces reproduced by a fully independent implementation (<0.02 fc); every quantity minimal (n−1 fails); LPD 0.2605 ≤ 0.285 W/ft² (model 0.294 corrected); zonal flux L1–L5 = 3800/2660/4560/1425/4940 lm.
- **Phase balance**: rebalanced schedules all ≤1.34% imbalance except H2A 7.87% — proven the exhaustive minimum, documented exception (F-13).

## Fixes made during this second pass

1. **Hard gap closed**: the guide's "All Tanks: UL 142 … double wall (110% containment) … 96 hours … leak detection" paragraph had been silently deleted by an over-broad filter (needle `day tank` matched "Epoxy coat day tanks" in the same item), dropping the IES-26 10.2 tank requirement and the UL 142 reference. Restored and verified in the zip.
2. **New finding F-17**: UFGS 26 32 15 duplicates the air-intake filter paragraph inside Fuel Filter; misplaced copy deleted (kept once under AIR INTAKE EQUIPMENT).
3. Sections-sheet basis for 26 51 00 corrected (420 modelled → 380 design luminaires); 26 51 00 now states explicitly that the design-basis Photometric schedule governs revised quantities/layouts (PCB-01 §8).

## Disclosure — what is not established / needs new testing / not applicable

- **HM1 motor FLA 182 A** retained from E-601 Rev C (M-601 tag list differs, no FLA scheduled for normal-only motors) — needs nameplate measurement to close (F-04); ratings unaffected within the ladder.
- **LE1 circuit accounting**: COMM-MNS/ELEV-CTRL not itemized on LE1; egress/exit connected 39,914 VA vs GLC-01 running 9 kVA — bases not reconciled in the record; FDB-01 design loads bound both; needs metered verification (F-10/F-14).
- **NFPA 70 text not furnished** — cited by designation only (permitted by IES-26).
- **10 CFR 434** not applicable (pre-2007 designs only); 10 CFR 433.100(a)(5) → ASHRAE 90.1-2019 registered; VA masters used for reference only, never as project text; superseded OPR Rev A / E-601 Rev B / UP-4410 Rev 1 / SCB-01 Table 2 / model DEMOLISH runs excluded everywhere.
- **H2A 7.87% phase imbalance** cannot meet the 5% limit with the scheduled loads (exhaustively proven); documented exception, not hidden.