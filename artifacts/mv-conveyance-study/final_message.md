The final package is verified and complete. 

## Summary

**Deliverable:** `output/submission.zip` (at `/filesystem/final_batch4__electrical_task12_conveyance_study__blind/output/submission.zip`) containing at zip root:
- **`conveyance_study.xlsx`** — all 11 template sheets with exact headers: Items (7), Segments (30), Structures (27), Pulls (27), Alternatives (34 = every type × every item), Takeoff (1,556 priced lines), LaborRates (9, live loaded-rate formulas), EquipmentRates (10), Markups (9), Register (62 requirements with document/clause/value), Findings (10). Alternatives columns F–U are live formulas (SUMIFS over Takeoff; roll-up referencing Markups cells), recalculable by the reviewer.
- **`conveyance_study_report.md`** — per-item recommendation, design narrative, labor-hours/rates/cost-per-LF tables for every type evaluated, structures, pulling plans, rates tables, findings, disclosures.

**Recommendations (lowest total project cost among permitted types, RFP 1.5):**

| Item | Type | Cable | Route ft | Total project cost | $/LF |
|---|---|---|---|---|---|
| C01 | CEDB | 500 kcmil ×2 | 933 | $366,440 | 392.65 |
| C02 | CEDB | 500 ×2 | 1,155 | $456,350 | 395.16 |
| C03 | CEDB | 350 ×1 | 475 | $135,235 | 284.49 |
| C04 | CEDB | 250 ×1 | 1,321 | $395,902 | 299.62 |
| C05 | RMC | 250 ×2 | 400 | $210,457 | 526.14 |
| C06 | **OH** (1/0 ACSR + 250 risers) | | 1,958 | $185,225 | 94.59 |
| C07 | CEDB | 250 ×1 | 680 | $242,002 | 355.89 |

**Key conclusions:**
- **Short-circuit withstand (IEDS 2.4) governs minimum cable size: 250 kcmil** — 1/0–4/0 fail the 0.5 s backup duty at 14.2–16.5 kA. Ampacity then drives C01/C02 (500×2 at 640/560 A, 100% LF) and C03 (350×1, 410 A ≥ 400).
- UEDB/DBC inadmissible (IEDS 4.2, UFC 3-11.3.1); full-run HDD inadmissible (UFC 3-11.4.1); OH inadmissible in the congested industrial area for all items except C06. C05: EMT prohibited >600 V (UFGS 26 20 00 3.1.6.7); tray blocked by 14–16 in ceiling spaces (<18 in required) and SCIF keep-out.
- Roll-up: JOOH 9.5%, HOOH 4.5%, weighted-guidelines profit 7.9494%, bond 1.2077% effective (Sierra Surety Class B + 3% for 15 months), escalation 1.019388 (UFS T4-2 at 2027-08-18/2026-09-15), contingency 5%, SIOH 5.7%, **no area cost factor** (UFS 3-701-01 4-1.1). WD **CA20260022 Mod 5** effective per 29 CFR 1.6(c)(2)(ii)(A).
- All 27 pulls verified against the approved submittal (SWBP ≤ 600 lb/ft, tension ≤ 0.006 lb/cmil × 2 conductors, jam outside 2.8–3.2, fill ≤ 40%/30%); routes checked against tree TPZs, utility clearances (SUE depths), bus-A/B 20 ft separation, rail JB rule, bore 50 ft limit, manhole paving/FP-1/spacing rules.
- **10 findings** reported, incl. E-001 F1 560 A vs Rev D 640 A; Government template's improper 1.16 ACF; W-12 record 72 in vs SUE 56 in; GEO Table 2 Type B vs boring-log Type C at B-7/B-10; C-101 missing tree T-208; catalogue 1000 vs submittal 600 lb/ft SWBP; J-3 Mod 2 vs Mod 5 electrician rate.

**Disclosure (also in report §6):** groundwater levels are seasonal — verify at excavation; SUE depths between test holes interpolated — pothole W-12/SD-30/T-2 at actual crossings (T-2 envelope height not surveyed; C02 dip assumes ≤18 in); no additional DC-1 borings (RFI-06) — bore profile by drilling sub's PE; ACSR sag-tension/pole loading (Grade B) to be sealed at final design; NFPA 70/IEEE C2/NECA texts not furnished — provided criteria applied; inadmissible alternatives priced for comparison only, not buildable designs.