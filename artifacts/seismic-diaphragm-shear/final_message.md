The final package is complete and verified. 

## Summary

**Deliverable:** `/filesystem/final_batch4__structural_task6_seismic_diaphragm_shear__blind/output/submission.zip` (5 files, no enclosing folder)

**Design delivered (LRFD, $337,637 installed vs $395,000 cap):**
- **SFRS:** Intermediate precast bearing shear walls (UFC 3-301-01 Table 3-1 row A.6: R=4, Ω₀=2.5→2.0 for collectors per footnote b, Cd=4) — ordinary precast is NP in SDC D; special precast costs +$184k in premiums. Isolated panel piers (JC0) — coupling panels raises tie-down demands and adds connector cost.
- **Seismic basis:** Risk III/Ie=1.25 (911 tenant), Site D (GEO-2026-071), SDS=0.44/SD1=0.24 (ASCE 7-22 Risk III USGS), SDC D, Cs=0.1375, W=2,032 k, V=279.4 k; wall tributary weight with parapet lever action w=100(31)(31/2)/28=1,716 plf per FEMA P-2192 §7.6.1.
- **As-built geometry** reconstructed from RFI-041/erection log/scan (D-3=15.5 ft, south band +1.5 ft, L-2=16 ft @154, EY-1=44 ft); scan registered via the four intensity>240 targets.
- **Analysis:** Full DAP-2 implementation — Stage A reproduces VP-1 exactly (kseg 1,279.4, joints 0.2630/0.2527, M₁ 88.91); Stage B 10-ft Q4 membrane with openings removed, envelope of flexible/rigid/semi-rigid, Ax from rigid model, all 12 cases (base/future/erection, ±ecc, 100/30).
- **Selections:** deck P5 in Z1/Z11, P4/P3/P2 elsewhere (cost-optimised, every zone passes every case incl. erection S12 which governs Z1 at 98%); C1 on all 20 chord/collector/drag lines; BA3 on S/W, BA1 on N/E (ρ=1.3 in-plane); WA2 @10 ft anchorage (ka=2.0, Fp=755 plf, 12.3.3.4 ×1.25); 12-kip braces @20 ft erection. Max final deflection 3.11 in < 4.0 in.

**Files:** `design_record.json` (all template keys, 12 cases), `diaphragm_plan.dxf` (both plans, all 7 required layers, revision block, LRFD statement), `seismic_calculations.xlsx` (6 required sheets), `constraint_register.xlsx` (93 cited requirements with document/clause/value/bound items), `design_basis.md` (9 sections incl. all 10 conflicts resolved and alternatives rejected).

**Judgment calls recorded:** LRFD chosen over ASD (ASD's 0.7E/allowable pairing fails Z1 erection with catalogue hardware; LRFD passes — SDC-02 §9 permits either); WA2 over cheaper WA1 for the code-required continuous-tie path; BA3 on W despite BA2 passing at 99% for erection-tolerance margin.