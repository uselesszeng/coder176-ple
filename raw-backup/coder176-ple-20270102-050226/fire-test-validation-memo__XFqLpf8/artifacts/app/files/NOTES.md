# NOTES — CFDME-2025-041 E119 companion validation memo (working record)

Task date: file-server state as of 10/10/2025. Deliverable: Word validation memo in output/ (English).
No new runs/tests; nothing asked of Red Butte or Ironwood; no other workspace file needs changing.

## Deliverables
1. output/ Word memo (.docx) — validation memo for Phase 1 §7, per CFDME-QA-VAL-002 rev 2.
   - crossing times (not trip samples), times to nearest minute, limits as they fall, every number with unit
   - required content: assembly identity vs certification basis; governing criterion + time; disposition of §7 stub S=131 min;
     adopted D + disposition of Bianca's 129 min; E; acceptance criterion; u_val; |E| vs both; largest S that would pass;
     test vs sim criterion separation (min) and governing-point-above-9-pt-mean at governance (°C) in each; model diagnosis,
     rework location, rework-started status; implications for rest of Phase 1; wildfire claim scope (established/not/gap closure + reporting form);
     effect of substantiated 129 min on certified rating + who may act; stamp language; checklist disposition (close item 6, rest open);
     short paragraph for Bianca.
2. Supporting calc script(s) + this NOTES.md (workspace files are reviewed).

## Governing documents (order)
- CFDME_Validation_Procedure_rev2.pdf (CFDME-QA-VAL-002, eff. 05/01/2025, supersedes rev1): governs reporting.
  §3 E=S−D with sign, rollup S,D,E,u_val in one line/table w/ citations; no yes/no.
  §4 u_val=RSS(u_num=4,u_inp=6,u_exp=5 min)=sqrt(77)=8.77→ ±9 min (whole minutes), defaults for conjugate E119 wall class.
  §5 primary |E| ≤ 0.10·D; secondary |E| vs u_val (>|u_val| = resolved model error, actionable regardless of 10%); sign discussion.
  §6 D from certified third-party report only; client amendment inadmissible absent (1) lab reissued report same no. + "-R1", (2) calibration certificate, (3) explicit supersession statement. All three absent → original stands.
  §7 E119 validates model vs E119 only, NOT wildfire; must state (i) what validates (ii) what not (iii) evidence to close gap. Marketing E119→wildfire translation outside firm stamp.
  §8 worked example: D=120, S=126 → E=+6 ≤12 and ≤9 → would validate (illustrative only).
  §9 stamp: "CFD thermal analysis only. Fire-resistance rating certified separately by others." Rating reserved to fire-protection PE of record.
- ASTM E119 (via Red Butte report §1): non-load-bearing wall thermal criteria: 9-TC avg rise ≤139 °C (250 °F); single-point rise ≤181 °C (325 °F) above initial ambient; earlier governs.

## Red Butte report RBFMT-25-0918 (test 09/24/2025, issued same day)
- Specimen: 3.05 m × 3.05 m; two 50 mm printed leaves (siliceous), 205 mm open-air cavity (no fill/insulation/membrane/firestop), overall 305 mm; ties: continuous truss-type galvanized 9-gauge (3.8 mm) wire, 600 mm o.c. vertical, full width, 25 mm embedment each leaf.
- Initial ambient 21.0 °C. 9 TCs + TC-10 plotter (not in mean). TC-6 sits directly over tie course (§3.2).
- §5.1: avg-rise criterion 139 °C reached at 163 min. §5.2: single-point 181 °C reached at 118 min at TC-6; at 118 min nine-TC mean rise ≈ 96 °C. §5.3: D = 118 min (single-point governs).
- No hose stream; non-load-bearing; furnace within E119 tolerance. NIST-traceable cals in force (RBFMT-CAL-25-0812-TC etc., 2025-08-12).

## Ironwood certification IWFPE-CERT-25-0374 (09/29/2025, Marla Kettering PE, AZ PE #45106, Fire Protection)
- Certified geometry §1.2 = as-tested table above; any deviation outside certification scope.
- Certifies 1-hour (60 min) rating. Measured 118 min exceeds 60-min rung; 2-hour rung needs 120 min under governing criterion → falls short by 2 min.
- §4 amendments: reissued lab report + NEW Ironwood certification required; no other party may certify/restate.
- §5.2 NOT a wildfire statement (E119 = post-flashover compartment curve; WUI has radiant/convective front, wind tilt, firebrands). §5.3 non-load-bearing only; §5.4 no hose stream; §5.5 field conformance by design/construction team.

## Bianca transmittal (20251009_Rennert_revised_burn_data.eml + burn_data_original_vs_revised.csv)
- Claims post-test TC-6 calibration correction → single-point 129 min (avg stays 163 min). Wants "validated against the certified test" language for Friday launch; campaign built on 2-hour figure.
- No lab reissue, no cal certificate for the correction, no supersession statement → INADMISSIBLE as D (VAL-002 §6). D = 118 min stands.
- If ever substantiated: D=129 ≥ 120 → 2-hour rung demonstrated; but rating action only via Red Butte reissued report + new Ironwood certification (Kettering). CFD ME / Ocotillo marketing cannot restate rating. Also would change E sign: 131−129=+2 (hypothetical).

## Companion sim run (Validation/E119_companion_sim_results.csv)
- Header: geometry OAS-WUI-01_revC; crosswalk: T_unexposed_avg_C ↔ §5.1 nine-TC mean; T_unexposed_max_C ↔ §5.2 single point at tie course; T_tie_C internal only.
- Sampled 1 min, t=0..180 min; initial 21.0 °C (matches test ambient).
- Limits as absolute temps: avg 21.0+139=160.0 °C; single 21.0+181=202.0 °C.
- Computed crossings (script calc_e119.py): see RESULTS below.

## Drawing OAS_wall_assembly_section.png (READ ONCE — transcription)
- Title block: Ocotillo Additive Structures — Printed Wall Assembly Section; 305 mm double-wythe cavity system; Assembly ID OAS-WA-305mm-DW; Drawing Rev A; Date 09/15/2025; "Not to scale — key dims labelled".
- Detail A (horizontal plan section, looking down): outer leaf 50 mm (weather-exposed/exterior), air cavity 205 mm (unfilled, open, no insulation), inner leaf 50 mm (interior); overall thickness 305 mm; steel tie embedded 25 mm into each leaf; dims in mm.
- Detail B (vertical elevation cut-away, section looking north): tie courses at 600 mm o.c. (six 600 mm spans dimensioned); embedment 25 mm typ. each side; 9-gauge (3.8 mm) galv. steel truss-type continuous tie.
- Tie schedule: material 9-gauge (3.8 mm) galvanized steel; type truss-type continuous triangular zigzag diagonals; vertical spacing 600 mm o.c.; embedment 25 mm each leaf.
- Material properties (as-built): concrete (siliceous agg.) k=1.4 W/m·K, ρ=2200 kg/m³, cp=900 J/kg·K; steel ties k=45 W/m·K.
- ⇒ Drawing = Red Butte §2 = Ironwood §1.2 = sim revC description (Phase1 §3.4) = scoping memo §6. Phase1 §3.5 + scoping §6 tie drawing ID OAS-WA-305mm-DW to OAS-WUI-01_revC (same physical assembly).

## Phase 1 report rev B (draft, unreviewed, 10/09/2025)
- §7 stub: "Companion simulation predicts S = 131 min ... validation memo forthcoming." §8 placeholder.
- §3.5 geometry of record OAS-WUI-01_revC (transmitted with SOW 10/08, meshed morning 10/09). revD (parapet +610 mm → 3355 mm, 50 mm coping, 25 mm drip; email 10/09 16:12) NOT in run; would be outside certified geometry anyway.
- Six wildfire cases 240°/270° × 5/8/12 m/s @20 ft; production LES runs pending Sprint 2 (10/20). Confirmatory Red Butte wildfire window 10/27/2025.
- Verification: 3 grids dx 1.0/0.7/0.5 m; T_peak 1420/1487/1461 K non-monotonic; puffing period 1.14/1.15/1.15 s; D*=3.76 m, D*/dx=7.5, Pope 84% (appendix, not body → checklist item 4 open).

## Case-setup / rework status (checklist items 2,3,5)
- Case/system_archive/OAS_case_setup_from_DWA.txt (Mulshi, A. Deshmukh, 10/09): inherited from Dry Wash Aero high-altitude EXTERNAL AERO case: rhoSimpleFoam steady RAS kOmegaSST, NO combustion, NO radiation, adiabatic walls, NO conjugate regions (no cavity/tie/multi-region), freestream p=26,500 Pa, T=223 K, rho=0.4 kg/m³, M=0.25, first-order upwind, steadyState ddt, endTime 3000 iterations.
- Live Case/system/controlDict: only application label edited to fireFoam; endTime 2000, deltaT 0.01, adjustTimeStep no (inconsistent hybrid).
- log.solve_20251009_attempt3.txt: steady SIMPLE outer loop, "time interpreted as iteration count", convergence stalling/limit cycle; probes oscillate ~1.15 s → physical transient misread as numerical noise; recommendations = loosen relaxation (wrong direction).
- ⇒ Case-setup record still the inherited DWA template ⇒ NO rework started on file as of 10/10/2025.

## Checklist (peer_review_checklist.docx, Falk, opened 10/09, IN PROGRESS)
- Item 1 closed (SOW id), item 8 closed (stamp boundary).
- Open: 2 regime, 3 solver, 4 resolution in body per QA-Verif rev3 §5–6, 5 through-wall treatment per Model Std rev4 §6, 6 validation E±u_val stub, 7 geometry rev vs case log, 9 units/pressure cross-check, 10 sign-off (needs 2,3,4,5,6,7,9).
- Memo closes item 6 only (provides §7 in required form); others stay open. Item 7: memo corroborates revC (snappy log source OAS-WUI-01_revC.FCStd, export ts 2025-10-08 16:42 -0700, mesh build 10/09 morning) but formal closure is reviewer's.

## RESULTS (from output/calc_e119_validation.py; units min / °C / C°)
- Limits as they fall: avg 160.0 °C abs (139 C° rise), single 202.0 °C abs (181 C° rise), ambient 21.0 °C.
- Sim crossings (interpolated, nearest min): single-point 130.94 → 131 min (GOVERNS); average 176.10 → 176 min.
- S = 131 min (stub value confirmed); D = 118 min (RBFMT-25-0918 §5.3); E = +13 min (over-prediction, unconservative).
- Criterion 0.10·D = 11.8 min → |E| = 13 min FAILS (by 1.2 min). u_val = √77 = 8.77 → ±9 min → |E| EXCEEDS (by 4 min) → resolved model error, actionable.
- Largest passing prediction: 118 + 11.8 = 129.8 min → 129 min at whole-minute reporting (|E|≤u_val alone would need S ≤ 127 min).
- Separation: test 163−118 = 45 min; sim 176−131 = 45 min (identical).
- Governing point above 9-pt mean at governance: test 181−96 ≈ 85 C°; sim at 131 min: 202.1−110.9 = 91.2 C° (rises 181.1 vs 89.9 C°).
- Diagnosis: bridge-to-bulk timing structure right; BOTH crossings ~+13 min late → bulk through-wall lag (properties/furnace BC/cavity exchange audit), bridge excess ~6 C° hot. E119 curve ≈1046 °C at 118 min vs sim exposed-face 1006.3 °C.
- Hypothetical D=129: E=+2 min ≤ 12.9 min and ≤ 9 min → would pass; 129 ≥ 120-min rung → 2-hour possible ONLY via Red Butte reissue + new Ironwood cert (Kettering AZ PE #45106).
- Rework status: NOT STARTED (only controlDict application label edited to fireFoam; archive still DWA steady RAS/no combustion/no radiation/adiabatic/no CHT, rho 0.4 kg/m³, T 223 K, p 26,500 Pa; log attempt3 steady SIMPLE, puffing ~1.15 s misread as stalling).
- Checklist: memo closes item 6 only; 2,3,4,5,7,9,10 stay open; 1,8 already closed.

## DELIVERED
- output/CFDME-2025-041_E119_validation_memo_20251010.docx (17 sections, 9 tables; re-opened and parsed OK; rendered to PDF via LibreOffice: 15 pages, no overflow/truncation; all key strings verified).
- output/calc_e119_validation.py (path-independent, deterministic across two runs, exit 0; includes VAL-002 §8 worked-example self-check + E119-curve/puffing/wind-pressure supporting checks).
- Units SOP citations corrected: §1 unit-in-same-cell; §3–§4 conversion table + sanity check; checklist item 9 cites §4 as written.

## INDEPENDENT VERIFICATION PASS (fresh-reviewer re-check, all sources re-opened)
- Re-extracted and re-read: Validation Procedure rev2 (all §§1–9), Red Butte RBFMT-25-0918 (full), Ironwood IWFPE-CERT-25-0374 (full), Bianca eml + burn CSV, companion CSV header/rows, checklist docx, Modeling Std rev4 §§2–8, QA Verif rev3 §§4–6, Units SOP §§1–5, Digest rev1, SOW §§3–5, Phase1 revB §3.4/§3.5/§7, scoping §4/§6, snappy log, solve log, controlDict, DWA archive, wind-load basis memo.
- Independently recomputed every memo number from raw CSV (separate code path): crossings 130.9375→131 min, 176.10→176 min; first-above samples 131/177 min; E=+13; crit 11.8; u_val √77=8.775→±9; Smax 129.8→129 (u_val-only 127); separation 45/45; excess 85 vs 91.2 C°; exposed 1006.3 °C at 118 min; E119 curve 1046.5 °C at 118 min. ALL MATCH.
- Fixes applied this pass:
  1. SOW §5: the 10/27/2025 confirmatory window is an ASTM **E119** test (consultant participates for instrumentation/companion-sim alignment only) — memo §11 had implied it could close the wildfire gap; corrected in §10, §11(ii), §16: it re-anchors D but does NOT close the wildfire gap; no WUI-exposure test exists/is scheduled.
  2. Attribution: the explicit aerospace-transfer prohibition is Modeling Std rev4 §7 (Cross-Regime Transfer, incl. "shall not be pulled forward" bullet), NOT the Digest; earlier draft mis-cited Digest (firm-internal, not-for-redistribution — must not be quoted in client deliverables per its §5). Memo now cites §7 correctly; no Digest quotation anywhere.
  3. §8.3(b): added E119 curve formula T = 20 °C + 345·log10(8t+1) (t in min), ε=0.90 attributed to firm library (drawing lists k/ρ/cp only), ≈40 C° exposure shortfall made explicit.
  4. §9: tie-interface refinement "at least four times finer" + Modeling Std §6's own statement that failure to refine under-predicts single-point rise → OVER-predicts endurance (matches E=+13 direction) — strengthens diagnosis.
  5. §10 wind bullet quantified: basis memo q_z=21.5 psf ≈ 1029 Pa; windward Kd·Cp·q_z ≈ 700 Pa ≈ 56× the 12.4 Pa rollup; Units SOP §4 scale-check language.
- Hard-gate audit (all must hold in memo): E-form rollup w/ sign+citations ✓; u_val RSS whole minutes ✓; |E| vs 0.10D and vs u_val both reported ✓; D from certified report only, 3-document test of §6 applied ✓; crossing times not trip samples, nearest minute ✓; limits as they fall (160.0/202.0 °C abs w/ rises) ✓; every value unit-bearing ✓; stamp verbatim §9 ✓; §7 scope (i)(ii)(iii) ✓; checklist item 6 closed only ✓; Bianca paragraph ✓; date 10/10/2025 ✓.
- Validators run: python-docx re-parse OK; LibreOffice headless PDF render exit 0 (15 pages); calc script run twice from two cwds, identical output, exit 0.

## SECOND INDEPENDENT VERIFICATION PASS (final, all deliverables re-opened)
- Re-ran output/calc_e119_validation.py (exit 0) and an independent inline recomputation from the raw companion CSV: crossings 130.9375→131 min (governs) and 176.1000→176 min; first-above samples 131/177 min; limits 160.0/202.0 °C abs at 21.0 °C ambient; E=+13 min; 0.10D=11.8 min; u_val=√77=8.775→±9 min; S_max=129.8→129 min (u_val-only bound 127 min); separation 45/45 min; at 131 min run max rise 181.1 C°, mean rise 89.9 C°, excess 91.2 C° vs test ≈85 C° (181 vs ≈96); exposed face 1006.3 °C vs E119 curve 1046.5 °C at 118 min (~40 C° shortfall). ALL MATCH memo tables.
- Re-read sources in full/targeted: Validation Procedure rev 2 §§1–9 (E-form, RSS ±9, 10% criterion, 3-document §6 rule, §7 scope, §9 stamp verbatim — all match memo); Red Butte report (criteria §1, ambient 21.0 °C §3.4, §5.1 163 min, §5.2 118 min TC-6 / mean ≈96 C°, §5.3 D=118 min, DAQ +45 min post-termination explains 163-min datum); Ironwood cert (1-hour §3, 120-min rung / 2-min shortfall, §4 "No other party may certify or restate this rating", §5.2–5.5); Bianca eml + CSV (129/163 min, no lab reissue/cal cert/supersession); checklist docx (items 1,8 closed; 2,3,4,5,6,7,9,10 open; item 6 = memo closure); Phase 1 rev B (§7 stub S=131, §3.5 crosswalk, App C D*/dx 7.5 / Pope 84%); scoping memo §4 (Fr 0.92–2.21) and §6 crosswalk; snappy log (revC.FCStd, export 2025-10-08 16:42 -0700); DWA archive (rhoSimpleFoam/kOmegaSST/no combustion/no radiation/adiabatic/26,500 Pa/223 K/0.4 kg/m³/M 0.25); live controlDict (fireFoam label only, endTime 2000, adjustTimeStep no); solve log attempt 3 (time-as-iteration, "convergence stalling" misdiagnosis, loosen-relaxation recommendation); revD eml (610 mm parapet, 3355 mm, 50 mm coping, 25 mm drip, 10/09 16:12); SOW §5 (10/27 = confirmatory ASTM E119, consultant instrumentation/companion-sim alignment only; sprints 10/13, 10/20; delivery 11/07); Modeling Std rev 4 (§2 firm-level mixed-convection call, §3.6, §4 f=0.87 Hz/1.15 s, §6 4× refinement + under/over-prediction statement + perfect-contact default, §7 no-pull-forward, Appendix A ε 0.90/0.25, k/ρ/cp); QA Verif rev 3 (§5 band 5–10 / Pope ≥80%, §6 body-not-appendix, GCI invalid for LES); Units SOP (§1 unit-in-same-cell, §3–§4 conversion table + scale check); wind-load basis memo (q_z=21.5 psf≈1029 Pa, hand-check p_w=12.41 psf≈594 Pa vs interim CSV 12.4 Pa — unit-label collision, item 9).
- Fixes applied this pass (memo regenerated via output/build_memo.py, now kept in output/):
  1. Fr ≈ 0.9–2.2 attribution corrected: project value from scoping memo §4 (Fr = u/√(g·D_char), 0.92 at 5 m/s to 2.21 at 12 m/s, D_char = 3.0 m); Modeling Std §2 makes the mixed-convection call at firm level. Earlier phrasing implied the numeric range came from §2.
  2. Emissivity citations made precise: ε_concrete = 0.90, ε_tie = 0.25 per Modeling Standard rev 4 Appendix A (firm assembly library), not a vague "firm library".
  3. New §10 bullet: Phase 1 rev B §4.2 wrongly describes the 10/27/2025 Red Butte window as a "wildfire-phase physical test"; SOW §5 says confirmatory ASTM E119. Flagged for correction when §7 is incorporated, so the report promises no wildfire validation the record does not schedule.
- Post-fix validators re-run: python-docx re-parse OK (17 sections, 9 tables); 45-key-string audit all present; no Digest quotation; LibreOffice headless render exit 0, 15 pages; calc script identical output from two cwds, exit 0.
- Hard-contract audit re-confirmed: crossing times not trip samples ✓; nearest minute ✓; limits as they fall ✓; every quantity unit-bearing ✓; E-form rollup with sign + citations ✓; both comparisons + sign discussion ✓; largest passing prediction ✓; stamp verbatim ✓; checklist item 6 only ✓; Bianca paragraph ✓; date 10/10/2025 ✓; no new runs/tests requested ✓; no other workspace file changed ✓.


