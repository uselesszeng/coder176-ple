The second independent verification pass is complete. Everything re-checked green; no changes to the submission were needed.

## Deliverable

**`/filesystem/dc_structural__eor_revision__blind/output/submission.zip`** (31 KB, exactly 7 flat files, all re-opened and parsed):
1. `disposition_register.csv` — 34 comments (16 BP-2, 18 BP-3): 24 incorporated, 2 documented non-concurrences, 8 void; schema headers exact; per-comment transitive sweeps re-verified against the callout graph freshly extracted from the PDFs.
2. `sheet_index.csv` — both packages regenerated in CAD Standard R6.2 Table 2-3 / 2.4.4.2 order, with ADD/REPLACE/UNCHANGED actions and revision states.
3. `revision_log.csv` — MARK 3, SEP 2026, correct row positions (row 9 on the six full-block sheets); BP-3 rows explicitly state "NO REVISION ENTRY" (pre-advertisement reissue).
4. `issue_plan.csv` — BP-2: 3 bundles (GI+C+E 35.2 MB / S 38.3 / M 46.0), files `74213Amend0003dwg 1of3.pdf`…; BP-3: 2 bundles (GI+S+M+E+T 47.4 MB / A 43.8), `74213dwg 1of2.pdf`… — naming confirmed against Figure 12-5 ("####### type xofx.pdf") and 12-3.5.6. Bundle minimality re-proved from discipline-group weights (all pairwise unions exceed the 50 MB cap).
5. `continuation_sheet.md` — Amendment 0003 per FC 1-300-09N 18-5/18-5.1 and Figure 18-1, including the DOCUMENT 00 01 15 LIST OF DRAWINGS tables; BP-3 gets the required short no-amendment statement (CO memo paragraph 2).
6. `constraint_register.xlsx` — 106 rows, template columns exact, current documents only; every cited clause re-verified to exist in its source (FC 2-5, 7-4, 12-3.3.4, 12-3.5.x, 12-4.1, 18-x; Graphics 7.1–7.3, 4.2.4.x; CAD 2.4.4.x, Tables 2-3/2-4, Appendix A; ER 415-1-11 6.e(2)/6.e(4)/6.g under paragraph 6; ER 1165-2-217 5.8.x/5.9.1.2; ER 1110-1-8159 5.b; rate schedule; CO memo).
7. `design_basis.md` — one fenced JSON block + the three judged narratives, each backed by quotable clause evidence.

## Key conclusions and numbers
- **BP-2 = AMENDMENT 0003** (advertised 2026-07-06; only lawful course), overflow **Option 2 set-wide** ($1,760 on S-502 and M-501 only, vs $3,120 for Option 1); 16 sheets, 3 bundles, 14 days, finish 2026-09-13 vs bid opening 2026-09-28 → **D = 0**; total **$57,927.15** (markup 166.429 in² → $4,327.15 included).
- **BP-3 = PRE_ADVERTISEMENT_REISSUE** (advertisement 2026-11-09 per the later CO memo, controlling over the 2026-10-12 export); **30-calendar-day** backcheck-start window per ER 415-1-11 6.g binds (the ~15 days of 6.e(4) is an effort allowance, not the scheduling window); 17 sheets, 2 bundles, 12 days, finish 2026-09-11 → **D = 0**; total **$48,858.27**. The amendment alternative costs $5,640 more.
- Non-concurrences only where marginal incorporation cost exceeds $2,400: EOR-2-011 ($2,476.80) and EOR-3-030 ($7,324.64 incl. forced third bundle); all other preferences incorporated.
- **8 void markups** with grounds: off-roster authors (2-017, 3-022), no timestamp (2-019, 3-020), superseded prints (2-021, 3-012), closed-elevated 60% never reopened (2-033, 3-036).
- **Layer conflict resolved**: G-ANNO-REVC (clouds) / G-ANNO-REVS (indicators+text) via FC 12-3.3.4 precedence + CAD R6.2 Appendix A; FC 12-3.6.1 Z-layers are record-drawing-scoped.
- **Title-block defects on re-issued sheets**: BP-2 S-301 CHK=DRW, E-501 MECHANICAL seal; BP-3 A-501 CHK=DES, M-101 ELECTRICAL seal (off-issue defects C-102/T-101 noted separately).
- Validators re-run this pass: `work/verify/final_check.py` **ALL GREEN** (schemas, ledger recomputation within tolerance, sweeps, caps, licensing — zero 16-word verbatim runs across all seven files; register clause presence).

## Disclosure (what is not established / needs action / not applicable)
- Design parameters cited by reviewers (seismic embedment, fire-water separation, etc.) live in the Design Analysis/installation criteria not shipped in this corpus; corrections direct the team to those documents — values not independently re-derived.
- The two undated annotations cannot be authenticated from the record; if timestamps within the review window are later produced, the comments must be reopened via DrChecks (ER 1110-1-8159 5.b). The off-roster authors' intent is not established; referred to the review manager.
- NAVFAC numbers for the four added sheets follow the established 74213 series; formal assignment by the Design Manager (FC 7-4) remains a transmittal action.
- BP-3's amendment course, modifications (post-award), record-package deliverables, the GSA standard, the cancelled UFC, CAD R6.0, the FY23 record prints and the fire-protection log are not applicable/rejected, with reasons recorded in the design basis.