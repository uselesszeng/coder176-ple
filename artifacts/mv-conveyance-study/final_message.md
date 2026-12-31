The deliverable is complete and verified. Final summary:

## Delivered

**`output/submission.zip`** containing:
- **`conveyance_study.xlsx`** — all 11 template sheets with exact template headers: 7 Items, 20 Segments, 24 Structures, 24 Pulls, 34 Alternatives (5 site types × 6 site items + 4 building types for C05), 916 Takeoff lines, 9 LaborRates, 10 EquipmentRates, Markups, 34 Register rows, 8 Findings. Live formulas throughout Alternatives (direct cost → cost/LF via SUMIFS on Takeoff and Markups references), LaborRates loaded rates, Items cost links, and a graduated bond-premium formula whose effective rate is derived from the seven recommended designs.
- **`conveyance_study_report.md`** — per-item recommendation, admissibility with deciding clauses, labor-hour/rate/cost tables for every type, design details (routes, depths, duct arrangements, structures, soils, protective systems, dewatering), pulling plans, rate tables, and the findings table.

## Key results (recommended, total project cost)
| Item | Type | Cable | Cost | $/LF |
|---|---|---|---|---|
| C01 | CEDB | 2×500 kcmil | $341,678 | 350.54 |
| C02 | CEDB | 2×500 | $387,863 | 327.55 |
| C03 | CEDB | 1×350 | $95,043 | 201.18 |
| C04 | CEDB | 1×250 | $297,647 | 214.93 |
| C05 | RMC | 2×250 | $218,756 | 546.89 |
| C06 | OH (1/0 ACSR) + CE risers | 1×250 | $181,049 | 88.21 |
| C07 | CEDB | 1×250 | $193,833 | 285.05 |

## Decisions recorded
- WD CA20260022 Mod 2 (Attachment J-3) rates; Mod 5 timing per 29 CFR 1.6(c)(2)(ii) — rates identical for site classes; electrician discrepancy reported as Finding F04.
- No area cost factor on the bottom-up local estimate (Finding F05); PPI Aug 2026 494.096/482.612; EP Region VII fuel/FOG ratios 1.938 (diesel)/2.056 (gas); profit 7.9493% by weighted guidelines; bond graduated Class B +3% time surcharge; escalation 1.019388 (Table 4-2 day-interpolated 2026-09-15→2027-08-18).
- 8 findings: E-001 F1 pickup 560 vs Rev D 640 A; C-101 W-12 depth 72 vs SUE 56 in; tree radii 0.8 vs 1.0 ft/in; missing tree T-208; WD schedule conflict; template ACF; GEO Table 2 vs logs (B-7/B-10 Type C); catalogue vs approved-submittal SWBP (600 lb/ft used).
- All routes audited programmatically against tree protection zones, no-open-cut pavement, building footprints, SCIF keep-out, utility clearances (SUE depths), manhole spacing/fueling-point/pavement rules, bore-length limits, ampacity (nearest-boring ρ, 25 °C, load factors, corrections), short-circuit withstand, and pulling tension/SWBP/jam/fill limits. Workbook formulas independently re-evaluated and matched to the Python roll-up (max deviation < $0.5, from markup rounding only).