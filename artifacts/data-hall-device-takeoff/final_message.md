The deliverable is complete and validated. Here is my summary.

## Deliverable
`/filesystem/final_batch4__electrical_task17_ec_0205_d100__blind/output/submission.zip` — flat archive root containing `takeoff.csv`, `locations.csv`, `bom.csv`, `register.csv`, `basis.md`. Zip integrity verified; all CSVs re-parse; internal cross-checks pass (takeoff totals = locations totals; every bill line extended = qty × unit price; every purchase ≥ required × 1.05 and a whole carton).

## Method
The plans carry no labels, so I built a blur-tolerant cosine template matcher (`work/detect4.py`) from the E-001 legend glyphs and ran it over E-201…204, E-211 and the enlarged E-231/232/233. Each sheet was mapped to A-102 pixel coordinates via affine transforms verified against walls, structural columns, match lines and scale bars; devices were deduplicated by position (C1). Keyed-note devices were added as a census of A-102 geometry (C5); ADD-02 (2026-08-07, postdating every sheet) was applied (C6).

## Key conclusions / numbers
- **Device counts:** R1=51, R2=8, R3=8, R4=6, R5=28, R6=4, R7=6, R8=0, J1=38, P1=7, F1=12, F2=4, F3=3, F4=13, F5=23, F6=0, D1=27.
- **Keynote census:** F1=12 (8 at N/S column bays + 4 at egress doors D-01/02/04/05); R5=28 (one per CRAH: 24 in-row + 4 perimeter); R7=6 (one per PDU).
- **ADD-02:** deleted 4 clouded R1 in bay A1, added 2 R2 at the 1st/2nd deleted positions from south.
- **Conditions:** E-002 branch/mounting first (EMERGENCY, IG, CEILING, ACCESS-FLOOR; D1→CEILING), then DAMP hatch, then nearest A-102 wall centreline (P3=RATED-2HR, P2=DRY-MASONRY, P1=DRY-STUD).
- **Basket total = $19,531.00** (sum of attribution extended prices). Purchase rows reported separately with 5% spare rounded up to whole cartons; unit price band set by each item's REQUIRED quantity.
- **Register:** 23 rows, one per manual §5 clause (E-01…E-22 incl. E-04b).

## Disclosure (not established / needs judgment / not applicable)
- **Unresolved symbols: none found** — every detected plan glyph matched a legend entry; no non-legend symbol carried a quantity.
- **While-in-use hood & gasketed plate (DAMP, E-13):** required by UFGS 26 20 00 2.12.2/2.9 h but **absent from the catalogue** — stated in basis §6, no bill line carried (per task instruction).
- **R8 and F6:** legend entries with no instance → quantity 0 (C4).
- **Judgment calls disclosed in basis:** R2 quadraplex priced as 2×DEV-DUP-20 (no single quadraplex catalogue item); F2 as APP-HS-24; nearest-wall convention applied to open-hall devices per the task's stated rule; keynote R5/R7 totals taken as the CRAH/PDU census with drawn units included. D1=27 drawn (vs 28 CRAH) kept as the exact drawn count. These are the points where the records leave room for interpretation; the counting and pricing rules themselves are applied exactly as the manual states.