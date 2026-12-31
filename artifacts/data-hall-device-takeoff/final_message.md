The deliverable is complete and written to `/filesystem/final_batch4__electrical_task17_ec_0205_d100__blind/output/submission.zip`.

## Summary

I built a custom OCR + symbol-template-matching pipeline (the drawings are unlabeled matplotlib PNGs) to read the legend, plans, schedules and notes, then assembled the takeoff and priced bill.

**Deliverables in `output/submission.zip`:**
- **takeoff.csv** — 17 type marks. Quantities: R1=39, R2=8, R3=5, R4=6, R5=20, R7=6, J1=34, P1=5, F1=22, F2=4, F3=3, F4=6, F5=29, D1=26; R6/R8/F6=0 (no instance, C4).
- **locations.csv** — 130 rows aggregated by (sheet, type, grid bay, condition); per-(sheet,type) totals reconcile exactly to the takeoff.
- **bom.csv** — 63 attribution rows (per type/condition pair, quantity = device count × assembly multiplicity) + 17 purchase rows `(PURCHASE)/(STOCK)` (required × 1.05 spare, rounded up to whole cartons). Unit prices use the band earned by each item's **required** quantity. **Basket total = $19,290.14.**
- **register.csv** — 32 rows covering all 23 clauses (E-01…E-22 incl. E-04b) with document, clause, value and how satisfied.
- **basis.md** — counting conventions with clauses, source sheets per type, governing issue (ADD-02 2026-08-07 postdates sheet rev 2026-07-27), keyed-note census (F1=18 bays+4 doors, R5=16 CRAH, R7=6 PDU), condition split, per-condition assemblies with permitting clauses, spare/carton method, mounting heights, and basket total.

**Key decisions / assumptions recorded in basis.md:**
- Match-line reference sides excluded (C1); enlarged PDU-gallery and electrical-room devices counted from E-232/E-233 (parents draw those areas empty, C7); E-231 data-hall-bay panels treated as duplicates of parent/E-211 devices (counted once).
- Conditions assigned by the precedence rules (IG/CEILING/ACCESS-FLOOR/EMERGENCY first; D1→CEILING; DAMP hatch; else nearest A-102 wall centreline → DRY-STUD/DRY-MASONRY/RATED-2HR).
- ADD-02 applied as 2 duplex deletions + 2 quadraplex additions in bay A1 (R1−2, R2+2).
- The extra-duty while-in-use hood required for DAMP is **not in the catalogue** — stated in the basis, no line carried (per the brief).

**Caveat:** I could not visually locate the revision-2 cloud referenced by ADD-02, so the exact deleted receptacles are my best geometric interpretation (documented in basis §5); the 2-delete/2-add count change follows the addendum's "first and second deleted receptacles" wording.