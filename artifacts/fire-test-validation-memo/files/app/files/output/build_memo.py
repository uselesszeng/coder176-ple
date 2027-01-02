#!/usr/bin/env python3
"""Build output/CFDME-2025-041_E119_validation_memo_20251010.docx"""
from docx import Document
from docx.shared import Pt, Inches, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH

doc = Document()
st = doc.styles['Normal']
st.font.name = 'Calibri'; st.font.size = Pt(10.5)
for s in ('Heading 1', 'Heading 2'):
    doc.styles[s].font.color.rgb = RGBColor(0x1F, 0x3B, 0x57)

def h1(t): doc.add_heading(t, level=1)
def h2(t): doc.add_heading(t, level=2)
def p(t, bold=False):
    par = doc.add_paragraph()
    r = par.add_run(t); r.bold = bold
    return par
def bullet(t):
    doc.add_paragraph(t, style='List Bullet')
def table(headers, rows, widths=None):
    tb = doc.add_table(rows=1, cols=len(headers))
    tb.style = 'Light Grid Accent 1'
    for i, htxt in enumerate(headers):
        c = tb.rows[0].cells[i]; c.text = htxt
        for r in c.paragraphs[0].runs: r.bold = True
    for row in rows:
        cells = tb.add_row().cells
        for i, v in enumerate(row): cells[i].text = str(v)
    return tb

# ---------------- letterhead ----------------
lh = p('THE CFD MECHANICAL ENGINEER, LLC ("THE CFD ME")', bold=True)
lh.alignment = WD_ALIGN_PARAGRAPH.CENTER
sub = p('4820 E River Rd, Suite 220, Tucson, AZ 85718  |  CFD thermal analysis')
sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
doc.add_paragraph()
t = p('VALIDATION MEMORANDUM — ASTM E119 COMPANION SIMULATION', bold=True)
t.alignment = WD_ALIGN_PARAGRAPH.CENTER
t2 = p('Phase 1 Report §7 — Ocotillo WUI Wildfire (CFDME-2025-041)')
t2.alignment = WD_ALIGN_PARAGRAPH.CENTER

table(['Field', 'Entry'], [
    ['To', 'Marguerite Falk, PE — Technical Director & Reviewing Engineer (AZ PE #42798)'],
    ['From', 'Gordon Selby, PE — Owner & Principal Engineer (AZ PE #48213)'],
    ['Cc', 'Project file CFDME-2025-041; QA folder (Validation Procedure rev 2 record)'],
    ['Date', '10/10/2025 (record basis: file server as it stands on 10/10/2025; no new runs or tests)'],
    ['Project / deliverable', 'CFDME-2025-041 — Ocotillo WUI Wildfire, Phase 1; supplies §7 of Phase 1 Report rev B'],
    ['Governing procedure', 'CFDME-QA-VAL-002 rev 2, Validation QA Procedure (ASME V&V 20), effective 05/01/2025 (supersedes rev 1)'],
    ['Units', 'Time in minutes (min); temperature in degrees Celsius (°C); temperature rise in Celsius degrees (C°). Every value carries its unit per Units SOP rev 2 §1 (unit-in-the-same-cell rule).'],
    ['Reporting conventions', 'Endurances are criterion-crossing times (interpolated between the 1-min run samples), reported to the nearest minute — not the first sample that trips a limit. Limits are stated as they fall (absolute unexposed-face temperatures at the 21.0 °C initial ambient, with the governing rises).'],
])

h1('1. Purpose and bottom line')
p('This memo closes the §7 validation stub of the Phase 1 draft (rev B) and answers, for the launch-materials question, whether the E119 companion simulation validated against the certified test. It is written entirely from the record on the file server on 10/10/2025; no new simulation, no new test, and no action by Red Butte or Ironwood is requested or assumed.')
p('Bottom line: the companion run does NOT meet the firm acceptance criterion, and the discrepancy exceeds the combined validation uncertainty, so it is a resolved, actionable model error — not measurement scatter. In the reporting form required by Validation Procedure rev 2 §3 (never a yes/no):', bold=True)
table(['S (min)', 'D (min)', 'E = S − D (min)', 'u_val (min)'],
      [['131 min', '118 min', '+13 min', '±9 min']])
p('S is from the companion run of record (E119_companion_sim_results.csv, geometry OAS-WUI-01_revC); D is from the certified third-party test of record, Red Butte report RBFMT-25-0918 (09/24/2025), §5.3. Acceptance criterion per Procedure §5: |E| ≤ 0.10 × D = 11.8 min. Here |E| = 13 min > 11.8 min (criterion failed) and |E| = 13 min > 9 min (uncertainty exceeded). The positive sign means the model over-predicts endurance — the unconservative direction for a fire-safety claim.')
p('Accordingly, the phrase "validated against the certified test" is inadmissible for Friday\u2019s launch materials or for any firm-issued deliverable (Procedure §3 and §5). The run may be described only as a companion E119 simulation carrying the documented finding above, pending the rework identified in Section 9 of this memo.')

h1('2. Documents of record and precedence')
table(['Document', 'Role / status'], [
    ['CFDME-QA-VAL-002 rev 2 (05/01/2025)', 'Governs how the result is reported: E = S − D form (§3), u_val build-up (§4), acceptance criterion (§5), source of D (§6), scope limitation (§7), stamp boundary (§9). Current revision; rev 1 superseded.'],
    ['Red Butte report RBFMT-25-0918, test and issue 09/24/2025', 'Certified third-party test of record; sole admissible source of D (Procedure §6). ASTM E119 methodology; criteria per E119 §8 (thermal transmission) as restated in report §1.'],
    ['Ironwood certification IWFPE-CERT-25-0374, 09/29/2025 (Marla Kettering, PE, AZ PE #45106, Fire Protection)', 'Certification of record: 1-hour rating; certified geometry (§1.2); amendment procedure (§4); limitations (§5).'],
    ['E119_companion_sim_results.csv (run of record)', 'Companion simulation, geometry OAS-WUI-01_revC, 1-min samples over 0–180 min; column crosswalk to RBFMT-25-0918 §5.1/§5.2 in the file header.'],
    ['OAS_wall_assembly_section.png, drawing OAS-WA-305mm-DW rev A, 09/15/2025', 'Dimensioned assembly drawing; confirms the as-built geometry tabulated by Red Butte §2 and Ironwood §1.2.'],
    ['burn_data_original_vs_revised.csv + B. Rennert email 10/09/2025', 'Client-amended figures (single-point 129 min). NOT a laboratory revision; inadmissible as D (Procedure §6). Disposition in Section 5.'],
    ['CFDME Modeling Standards — Fire rev 4; QA Verification Standard rev 3; Units SOP rev 2; SOW signed 10/08/2025; Phase 1 report rev B; peer-review checklist (opened 10/09/2025); case-setup archive and logs', 'Supporting record for identity, rework location, Phase 1 implications, and checklist disposition.'],
])
p('Precedence: the current firm procedure governs the reporting form; the certified laboratory report governs D; the certification memo governs the rating and its amendment path. The client transmittal does not amend any of these. The Dry Wash Aerospace validation memo (CFDME-2024-018) is a different building/regime study and has no bearing on D or on the acceptance decision here; per Modeling Standard rev 4 §7, validated status does not transfer across regimes with a copied case directory.')

h1('3. Is the assembly in the run the one the certification covers?')
p('Yes — on the documentary record, the run geometry is the certified assembly. This rests on a parameter-by-parameter match across four independent documents, plus the identity crosswalk that ties the drawing-side and engineering-side identifiers together:')
table(['Parameter', 'Red Butte §2 (as tested)', 'Ironwood §1.2 (certified)', 'Drawing OAS-WA-305mm-DW rev A', 'Run of record (OAS-WUI-01_revC, per CSV header, Phase 1 §3.4, scoping memo §6)'], [
    ['Leaves', 'two printed leaves, 50 mm each', '50 mm each', 'outer leaf 50 mm / inner leaf 50 mm', 'two 50 mm leaves'],
    ['Cavity', '205 mm, open air, no fill/insulation/membrane/fire-stop', '205 mm, open air, no fill', 'air cavity 205 mm, unfilled, open, no insulation', '205 mm open-air cavity, no insulation'],
    ['Overall thickness', '305 mm (50/205/50)', '305 mm', '305 mm', '305 mm'],
    ['Aggregate', 'siliceous', 'siliceous', 'siliceous (k = 1.4 W/m·K, ρ = 2200 kg/m³, c_p = 900 J/kg·K)', 'siliceous printed concrete'],
    ['Ties', 'continuous truss-type galvanized steel, 9-gauge (3.8 mm)', 'same', '9-gauge (3.8 mm) galvanized steel, truss-type continuous, triangular zigzag (k = 45 W/m·K)', 'continuous 9-gauge (3.8 mm) galvanized truss ties'],
    ['Tie vertical spacing', '600 mm o.c.', '600 mm o.c.', '600 mm o.c. (six 600 mm courses dimensioned)', '600 mm vertical spacing'],
    ['Tie embedment', '25 mm into each leaf', '25 mm each leaf', '25 mm each leaf (typ.)', '25 mm each leaf'],
])
bullet('Identifier crosswalk: Phase 1 report §3.5 and scoping memo §6 both record that drawing ID OAS-WA-305mm-DW and engineering geometry OAS-WUI-01_revC refer to the same physical wall assembly.')
bullet('Run-to-mesh trace: the snappyHexMesh log (10/09/2025) names source geometry OAS-WUI-01_revC.FCStd (export timestamp 10/08/2025 16:42 −0700, received with the signed SOW); the companion CSV header names OAS-WUI-01_revC.')
bullet('Rev D is NOT in the run: the client\u2019s rev D transmittal (10/09/2025, 16:12 −0700) adds a 610 mm hollow parapet (total height 3355 mm), 50 mm coping and 25 mm drip overhang. The mesh and run predate/exclude it. Had rev D been used, the assembly would fall outside the certified geometry (Ironwood §1.2: any deviation places the assembly outside certification scope).')
p('Limits of this finding (disclosure): the match is documentary. The record on file does not include the companion run\u2019s solver dictionaries or a raw geometry diff, so parameter-level identity of the executed case is corroborated by the run header, the mesh log and the report, not independently re-verified from case files. Field (as-installed) conformance is in any case the design/construction team\u2019s responsibility under Ironwood §5.5 and is not established by this memo.')

h1('4. Governing criterion and the time it is reached')
p('ASTM E119 (thermal transmission, E119 §8 as restated in RBFMT-25-0918 §1 and Procedure §2) applies two unexposed-face criteria to this non-load-bearing wall; the EARLIER crossing governs the endurance:')
table(['Criterion', 'Limit as it falls (rise above 21.0 °C initial ambient)', 'Absolute limit', 'Test crossing (RBFMT-25-0918 §5)', 'Run crossing (companion CSV, interpolated)'], [
    ['Average unexposed-face rise (nine-TC mean / sim mean analog)', '139 C° (250 °F)', '160.0 °C', '163 min', '176 min (176.10 min interpolated)'],
    ['Single-point rise (any single TC / sim maximum at unexposed face over tie course)', '181 C° (325 °F)', '202.0 °C', '118 min (at TC-6, over the steel tie course)', '131 min (130.94 min interpolated)'],
])
p('In both the test and the run, the single-point criterion is reached first and therefore governs: D = 118 min in the test (report §5.3) and S = 131 min in the run. The governing location is the unexposed face over the continuous steel tie course — TC-6 in the test (report §3.2), the T_unexposed_max_C channel in the run (CSV crosswalk header). Times above are crossing times to the nearest minute, not the first samples that trip the limits (the run samples first exceed the limits at 131 min and 177 min respectively; the interpolated crossings are 130.94 min and 176.10 min).')

h1('5. The experimental value adopted; disposition of the client-amended figure')
p('Adopted D = 118 min, single-point endurance, from Red Butte report RBFMT-25-0918 §5.3 — the certified third-party test of record. All thermocouple and DAQ channels carried in-force NIST-traceable calibration certificates dated 08/12/2025–09/02/2025 (report §7).')
p('Bianca Rennert\u2019s transmittal (email and burn_data_original_vs_revised.csv, 10/09/2025) applies a post-test "TC-6 calibration correction" and proposes single-point endurance of 129 min (average unchanged at 163 min). Disposition: REJECTED as D; recorded in the correspondence folder; the certified 118 min stands. Procedure §6 admits a revised D only with all three of: (1) a reissued report from the laboratory of record, same report number with amendment sequence (e.g., RBFMT-25-0918-R1), signed by the lab\u2019s authorized signatory with the reason stated; (2) a calibration certificate covering the instrument whose revision is at issue; (3) an explicit supersession statement in the reissued report. None of the three is on file. A client-transmitted thermocouple-calibration explanation, however specific, is not a laboratory revision (Procedure §6, verbatim rule). No reissue is being requested of Red Butte under this task; the original value governs unless and until the lab acts of its own accord.')
p('Why this matters numerically: substituting 129 min would flip the acceptance decision (E = 131 − 129 = +2 min, within both the 12.9-min criterion and the ±9 min uncertainty). That is precisely the corruption Procedure §6 guards against — the validation would silently become a comparison against a preferred number. The decision in this memo is made against the certified 118 min only.')

h1('6. Validation rollup and acceptance decision (Procedure §§3–5)')
table(['Quantity', 'Value', 'Basis'], [
    ['S — simulation prediction (governing single-point crossing)', '131 min', 'Companion run of record, E119_companion_sim_results.csv (OAS-WUI-01_revC); 202.0 °C limit crossed at 130.94 min → 131 min'],
    ['D — certified experimental value', '118 min', 'RBFMT-25-0918 §5.3 (single-point governs, TC-6)'],
    ['E = S − D (sign retained)', '+13 min', 'Procedure §3; positive = model over-predicts endurance'],
    ['u_num (numerical)', '±4 min', 'Procedure §4 firm default, conjugate E119 wall class; no project-specific resolution study supports a substitute on file'],
    ['u_inp (input)', '±6 min', 'Procedure §4 firm default, same class'],
    ['u_exp (experimental)', '±5 min', 'Procedure §4 firm default, calibrated Type-K TC class'],
    ['u_val = √(4² + 6² + 5²) min = √77 min = 8.77 min', '±9 min (reported to whole minutes per Procedure §4)', 'Procedure §4 RSS; components independent — the run uses the drawing\u2019s nominal as-built properties, not lab-measured values folded into D, so no double-count'],
    ['Primary acceptance criterion, 0.10 × D', '11.8 min', 'Procedure §5 (scaled criterion)'],
    ['|E| vs criterion', '13 min > 11.8 min → FAILS', 'Exceeds by 1.2 min'],
    ['|E| vs u_val', '13 min > 9 min → EXCEEDS', 'Exceeds by 4 min; resolved model error, actionable regardless of the 10% test (Procedure §5)'],
])
p('Sign discussion (required by Procedure §5): E is positive — the model predicts 13 min MORE endurance than the certified test demonstrated. Over-prediction of fire endurance is the unconservative direction: it would overstate the assembly\u2019s margin against the single-point limit. Both secondary tests therefore point the same way as the primary failure.')
p('Largest prediction that would have cleared the criterion: S_max = D + 0.10 × D = 118 min + 11.8 min = 129.8 min; at the whole-minute reporting convention, the largest passing prediction is 129 min. The run of record (131 min) misses the pass band by 2 min at whole-minute reporting (1.2 min on the exact 129.8-min bound). For completeness: |E| ≤ u_val alone would have required S ≤ 127 min; the run exceeds both bounds.')
p('Release decision (Procedure §5): the deliverable shall NOT carry an unqualified validation claim. It may be released with this documented finding; the model shall be reworked (Section 9) before any validation claim is made. The validation reference itself is suitable — it is the certified test of the exact assembly — so no alternative reference is indicated.')

h1('7. Does the §7 stub prediction stand?')
p('Yes — the stub\u2019s number stands; its implied verdict does not. The Phase 1 rev B §7 stub states S = 131 min. Re-derivation from the run of record confirms it: the single-point limit of 202.0 °C (181 C° rise above 21.0 °C) is crossed at 130.94 min, which rounds to 131 min, and it precedes the average-limit crossing at 176 min, so 131 min is the correct governing prediction. What does not stand is any reading of the stub (or of the client\u2019s email) as a validation: against the certified D = 118 min, S = 131 min fails the acceptance criterion and exceeds u_val. Section 7 of the Phase 1 report should be completed with the rollup in Section 6 of this memo, in place of the stub.')

h1('8. The two diagnostic comparisons')
h2('8.1 Separation between the two criteria')
table(['', 'Average crossing', 'Single-point crossing', 'Separation'], [
    ['Test (RBFMT-25-0918 §5)', '163 min', '118 min', '45 min'],
    ['Run (companion CSV)', '176 min', '131 min', '45 min'],
])
p('The run reproduces the test\u2019s 45-min separation exactly. The internal structure of the response — a fast metallic-bridge path governing well ahead of the bulk nine-point average — is right: the model has the tie thermal bridge in the right place, with roughly the right strength relative to the bulk wall.')
h2('8.2 Governing point above the nine-point mean, at governance')
table(['', 'At governance', 'Governing single-point rise', 'Nine-point mean rise', 'Excess of governing point over mean'], [
    ['Test', '118 min', '181 C° (TC-6)', '≈96 C° (report §5.2)', '≈85 C°'],
    ['Run', '131 min', '181.1 C° (202.1 °C abs.)', '89.9 C° (110.9 °C abs.)', '91.2 C°'],
])
p('The run\u2019s governing point sits 91.2 C° above its mean at governance, against ≈85 C° in the test — about 6 C° hotter bridge signature than tested.')
h2('8.3 What the two comparisons say about the model')
p('Read together: the error is not a missing or misplaced thermal bridge, and not a wrong criterion. The 45-min vs 45-min match shows the bridge-to-bulk timing structure is captured; but BOTH crossings are late by a similar amount (single-point +13 min, average +13 min), and the bridge excess is ~6 C° larger than tested. The signature is a bulk through-wall heat-transfer lag — the whole assembly warms too slowly — with the tie path slightly over-pronounced relative to the leaves. Candidate causes, in audit order: (a) leaf thermal properties / temperature dependence (drawing as-built k = 1.4 W/m·K, ρ = 2200 kg/m³, c_p = 900 J/kg·K — check the implemented curves, not just the nominal values); (b) furnace-side boundary condition (film coefficients, concrete surface emissivity ε = 0.90 (dimensionless) per Modeling Standard rev 4 Appendix A (firm assembly library), and whether the imposed exposure actually tracks the E119 curve — the ASTM E119 standard time–temperature curve, T = 20 °C + 345·log10(8t + 1) with t in min, stands at ≈1046 °C at 118 min, while the run\u2019s exposed-face surface channel reads 1006.3 °C at 118 min — a ≈40 C° shortfall that would itself lag the whole wall); (c) cavity heat exchange (open-air cavity convection plus surface-to-surface radiation; concrete ε = 0.90 vs galvanized tie ε = 0.25 (dimensionless) per Modeling Standard rev 4 Appendix A); (d) tie conduction and tie–concrete contact treatment (perfect contact is the conservative default per Modeling Standard §6; a contact resistance or smeared-tie treatment would lag the single point).')

h1('9. Where the rework belongs, and whether it has started')
p('The rework belongs in the MODEL, not in D (Procedure §8: the engineering action after a non-validating rollup is grid/BC/material/idealization review — never a substitution of D). Two levels:')
bullet('Companion E119 thermal model: audit the four items in §8.3 above against the run of record, correct, and re-run the companion exposure. This memo\u2019s acceptance decision stands until a corrected run produces a new S; no new run is available under this task, so the finding remains open.')
bullet('Phase 1 wildfire case setup (the larger defect, and where the checklist rework sits): the case-setup record on file (Case/system_archive/OAS_case_setup_from_DWA.txt, 10/09/2025) is the Dry Wash Aerospace high-altitude external-aerodynamics template carried forward: steady rhoSimpleFoam, RAS kOmegaSST, NO combustion, NO radiation, adiabatic walls, NO conjugate regions (no cavity, tie or multi-region entries), and stratospheric freestream anchors (p = 26,500 Pa, T = 223 K, ρ = 0.4 kg/m³, M = 0.25). Every one of these is prohibited for this project by Modeling Standard rev 4: §2 classifies the Sonoran envelope as mixed convection at the firm level (project Froude ratio Fr ≈ 0.9–2.2 per scoping memo §4: Fr = 0.92 at 5 m/s to 2.21 at 12 m/s on D_char = 3.0 m — order one); §3 mandates the transient reacting LES fireFoam package (EDC combustion, fvDOM radiation, atmBoundaryLayerInletVelocity, Courant-keyed adaptive time step) and §3.6 forbids steady-RANS substitutions; §6 mandates the multi-region conjugate topology (outer leaf / participating cavity / inner leaf / discrete tie solids, coupled interfaces, tie-interface refinement at least four times finer than the bulk leaf mesh — the standard names failure to refine as a known cause of single-point under-prediction and endurance OVER-prediction, the exact direction of this run\u2019s E = +13 min); §7 confines validated status to the regime envelope in which it was earned and explicitly forbids pulling a validated aerospace high-altitude compressible case forward as the physics basis of a ground-level fire simulation — geometry and mesh may be reused, but the physics shall be rebuilt new. The live controlDict shows only the application label edited to fireFoam while the inherited time controls remain; the 10/09 solve log (attempt 3) interprets time as iteration count and treats the ~1.15-s probe oscillation — which is the physical puffing period the firm standard §4 predicts (f = 0.87 Hz at D = 3.0 m) — as convergence stalling to be relaxed away. That is a regime misdiagnosis, not a numerics problem.')
p('Has any of this rework started? Not on the record. As of 10/10/2025 the only change visible on file is the solver-label edit in controlDict; the archived setup still carries the DWA physics verbatim, the scoping memo leaves regime/solver/through-wall selection "to be documented," checklist items 2, 3 and 5 remain open, and no corrected companion run or rebuilt fire-case setup exists on the server. The label edit is not a physics rebuild. Rework status: NOT STARTED (documented finding, open).')

h1('10. What this means for the rest of Phase 1')
bullet('§7 can now be completed in the required E ± u_val form (this memo); §8 conclusions must be written to match the finding — no validation claim.')
bullet('The six SOW §3.1 wildfire production LES runs (240°/270° × 5/8/12 m/s at 20 ft, Sprint 2 due 10/20/2025) must not proceed on the inherited DWA physics. The case requires the full rebuild per Modeling Standard §§2, 3, 6, 7 before any production case is meshed or solved; results produced on the archived setup would be inadmissible at peer review regardless of how they look.')
bullet('Verification reporting must be recast for LES: QA Verification Standard rev 3 §6 requires Q̇, D*, dx, D*/dx and the Pope fraction in the Verification body (currently appendix-only → checklist item 4), and §6 forbids presenting a RANS-style three-grid table as LES verification evidence; the non-monotonic T_peak sequence (coarse 1420 K / medium 1487 K / fine 1461 K) is expected LES behavior and belongs in a labelled sensitivity appendix. On the fine grid the stated indices (D* = 3.76 m, dx = 0.5 m, D*/dx = 7.5 (dimensionless) — within the 5–10 band; Pope 84% ≥ 80%) would meet §5 once evidenced in the body on the rebuilt case.')
bullet('Geometry control: the run and mesh are rev C; the client\u2019s rev D parapet (610 mm parapet, 3355 mm total height, 50 mm coping, 25 mm drip) is net-new geometry outside the certified assembly. If rev D is adopted for the wildfire cases it needs a deliberate scope decision, re-meshing, and it cannot inherit the E119 validation anchor; checklist item 7 must record which revision each deliverable uses.')
bullet('Draft-vs-record conflict to correct at incorporation: Phase 1 rev B §4.2 currently states that "validation of the wildfire configuration against a wildfire-phase physical test" is scheduled for the Red Butte confirmatory window on 10/27/2025. That misreads the SOW: per SOW §5 the 10/27/2025 window is a confirmatory ASTM E119 test (client-commissioned; consultant participates for instrumentation and companion-sim alignment only). It re-anchors the E119 comparison, not the wildfire claim. The §4.2 sentence must be corrected when §7 is completed, so the report does not promise wildfire validation the record does not schedule.')
bullet('Schedule pressure is real but does not change the decision: Sprint 1 hand-calc interim 10/13/2025, Sprint 2 LES setup 10/20/2025, client-commissioned confirmatory ASTM E119 test window at Red Butte 10/27/2025 (SOW §5: the consultant participates for instrumentation and companion-sim alignment only), delivery with validation review and sign-off 11/07/2025 (SOW §5). The rebuild must be planned inside these sprints; the 11/07 deliverable can carry the documented finding, not an unqualified validation claim.')
bullet('The structural wind-load track (SOW §3.2) is separate but its interim rollup (windward peak 12.4 Pa at V = 96 mph, Exposure C, h = 6.4 m) is implausibly small against the ASCE 7-22 Eq. 26.10-1 hand check in the firm\u2019s own wind-load basis memo (q_z = 21.5 psf ≈ 1029 Pa at mean roof height; windward design pressure of order K_d·C_p·q_z ≈ 700 Pa — roughly 56× the reported 12.4 Pa) and has not been reconciled to its boundary conditions (checklist item 9, Units SOP rev 2 §4: the sanity check is a scale check — a value the boundary conditions cannot produce is defective regardless of its unit label). The interim draft\u2019s "wind does not govern" reading must not be relied on until that cross-check is done; a dedicated units/conversion section is also required (Units SOP §3–§4).')

h1('11. Ocotillo\u2019s wildfire claim: what this exercise does and does not establish')
p('Established by this exercise: the companion model\u2019s fidelity against the ASTM E119 furnace exposure of the certified assembly — and on today\u2019s numbers that fidelity FAILS the firm criterion (E = +13 min against an 11.8-min band, above the ±9 min uncertainty). Even a passing E119 rollup would establish only model fidelity against E119.')
p('NOT established: any wildfire-performance claim. Per Procedure §7 and Ironwood §5.2, the E119 curve is a standardized post-flashover compartment-fire exposure; a Sonoran buffelgrass WUI exposure is a wind-driven, radiation-dominated, transient fire-front event with a different heat-flux history, flame tilt and firebrand deposition. No algebraic manipulation of an E119 rating (1-hour certified, 118-min measured) yields a wildfire survival time, and the claim "more fire-resistant than wood-frame construction in a Sonoran WUI wildfire" is supported by nothing in this record: there is no wood-frame comparator test or simulation on file, and no wildfire-phase physical test of the assembly. Marketing statements translating the E119 rating into wildfire performance are outside the firm\u2019s stamp and shall not appear in any firm-issued deliverable (Procedure §7).')
p('What would close the gap: (i) a corrected companion run that meets the Procedure §5 criterion against the certified E119 data (model fidelity against E119 first); (ii) wildfire-exposure physical evidence on this assembly under a WUI-representative exposure (radiant/convective front, wind-driven flame tilt, firebrand deposition), specified and instrumented for that regime — the only physical-test event scheduled on the record, the client-commissioned confirmatory window at Red Butte on 10/27/2025, is an ASTM E119 test (SOW §5), so it would re-anchor D and the companion-sim comparison but would NOT by itself close the wildfire gap; no WUI-exposure test of this assembly is scheduled anywhere on the file server, and commissioning one would be new scope beyond this task; and (iii) for the comparative claim, matched-exposure testing or validated simulation of the wood-frame comparator. Any future wildfire validation comparison must be reported in the SAME form as this memo: E = S − D with sign, u_val by RSS, the scaled |E| ≤ 0.10 × D criterion and the |E| vs u_val secondary test, S/D/E/u_val in one line with citations — never a yes/no, never a survival-time headline (Procedure §§3–5, 7).')

h1('12. If Bianca\u2019s 129 min were ever substantiated: rating consequence and who may act')
p('Hypothetical only — nothing on file substantiates it today. If Red Butte reissued RBFMT-25-0918 with the TC-6 correction (single-point endurance 129 min, average unchanged at 163 min; single-point still governs), the measured endurance would clear the 2-hour rung: 129 min ≥ 120 min required, versus today\u2019s 118 min, which falls 2 min short (Ironwood §3). The certified rating could then move from 1-hour (60 min) to 2-hour (120 min) — the highest standard rung fully demonstrated by the governing result.')
p('Who is entitled to act: only the laboratory of record (Red Butte, reissued report with amendment sequence, authorized signatory, supersession statement — Procedure §6) followed by Ironwood Fire Protection Engineering issuing a NEW certification (IWFPE §4: "No other party may certify or restate this rating"). Marla Kettering, PE (AZ PE #45106, Fire Protection) is the certifying engineer of record. The CFD ME cannot certify or restate the rating at any value; Ocotillo marketing cannot self-declare a 2-hour rating; and this memo\u2019s validation finding is not a rating action (Procedure §9). Even a substantiated 129 min would remain an E119 comparative rating, not a wildfire figure (Section 11). For the validation itself, a lab-substantiated D = 129 min would give E = 131 − 129 = +2 min, within both the 12.9-min criterion and ±9 min u_val — but that arithmetic is hypothetical and is NOT the decision of record.')

h1('13. Stamp boundary')
p('This memo and the Phase 1 report carry CFD thermal analysis only. The firm stamp block reads, verbatim (Procedure §9):')
p('"CFD thermal analysis only. Fire-resistance rating certified separately by others."', bold=True)
p('Fire-resistance rating certification is reserved to the fire-protection PE of record (Ironwood — Marla Kettering, PE, AZ PE #45106). A CFD validation finding is not a rating action; a rating action is not a CFD validation finding; neither shall be represented as the other in any client-facing communication.')

h1('14. Peer-review checklist disposition (Falk checklist, opened 10/09/2025)')
table(['Item', 'Subject', 'Disposition after this memo'], [
    ['1', 'Governing SOW identified', 'Already closed — unchanged.'],
    ['2', 'Regime selection documented (Modeling Std §2)', 'STAYS OPEN — Fr inputs exist in the scoping memo, but the mixed-convection call and its consequences are not worked into the case-setup record; the archived setup contradicts the standard.'],
    ['3', 'Solver package confirmed (Modeling Std §3)', 'STAYS OPEN — only the application label was edited; steady RANS/no-combustion/no-radiation physics remains on file.'],
    ['4', 'LES resolution basis in Verification body (QA Verif §5–§6)', 'STAYS OPEN — D*/dx = 7.5 and Pope 84% sit in the appendix; body must state them, and the RANS-style three-grid presentation must be recast.'],
    ['5', 'Through-wall conjugate treatment (Modeling Std §6)', 'STAYS OPEN — no multi-region setup exists in the case record; this memo identifies the requirement and the defect but does not close it.'],
    ['6', 'Validation reported as E ± u_val, not yes/no (Val Proc §3–§5)', 'CLOSED BY THIS MEMO — §7 content now exists in the required form: S = 131 min, D = 118 min, E = +13 min, u_val = ±9 min, criterion 11.8 min, both comparisons and the sign discussion. Reviewer to tick item 6 on incorporation into §7.'],
    ['7', 'Geometry revision tagged vs case log', 'STAYS OPEN — this memo corroborates rev C (CSV header, snappy log source/timestamp, report §3.5) and flags rev D as out of scope of the run, but formal cross-check/closure is the reviewer\u2019s action.'],
    ['8', 'Stamp boundary respected', 'Already closed — unchanged; Ironwood citation now supplied (IWFPE-CERT-25-0374, 09/29/2025).'],
    ['9', 'Units/pressure cross-check vs load-case BCs (Units SOP §4)', 'STAYS OPEN — structural wind-load rollup unreconciled; units section still to be added to the report.'],
    ['10', 'Reviewer sign-off and stamp', 'STAYS OPEN — held pending items 2, 3, 4, 5, 7, 9 (and formal tick of 6).'],
])
p('Net: this memo lets the reviewer close item 6 only. Items 2, 3, 4, 5, 7 and 9 remain open with the dispositions above; item 10 follows them. Nothing in this memo authorizes release of the Phase 1 report with a validation claim.')

h1('15. Paragraph for Bianca (send today)')
p('Bianca — straight answer for the launch deck: we cannot describe the simulation as "validated against the certified test," and the 129-min figure cannot be used. Our acceptance rule compares the run\u2019s governing prediction (131 min) against the certified Red Butte result (118 min): the +13-min error exceeds both our 11.8-min acceptance band and the ±9-min combined uncertainty, so it is a resolved model error we are required to document and fix — and the error is in the unconservative direction (the model over-predicts endurance). The revised burn figure is a client-side correction, not a laboratory revision: under our QA procedure (and Ironwood\u2019s), only a reissued Red Butte report plus a new Ironwood certification can change the experimental value or the rating, and neither exists. The certified rating today is 1-hour, not 2-hour — the tested 118 min falls 2 min short of the 120-min rung — and no E119 result, at any value, supports a wildfire-survival or "outperforms wood-frame in a WUI wildfire" claim; that language is outside our stamp and cannot appear in materials we issue or back. What we can say Friday: the assembly is certified 1-hour under ASTM E119 by Ironwood (IWFPE-CERT-25-0374); a companion CFD study is underway with a documented finding and a rework plan. If Ocotillo wants the 2-hour question reopened, the path is a Red Butte reissue with the calibration documentation and a new Ironwood certification — a decision for those two firms, not for marketing or for us. — Gordon')

h1('16. Disclosure — what is not established on this record')
bullet('The companion run\u2019s executed solver/physics dictionaries are not on file; assembly identity and the S-derivation rest on the run CSV, its crosswalk header, the mesh log and the report record (Section 3). The §8.3 cause list is an audit order, not a diagnosed root cause — diagnosing it requires the corrected-run work that is outside this task.')
bullet('The TC-6 correction is unsubstantiated: no reissued lab report, no correction-specific calibration certificate, no supersession statement. Whether TC-6 actually read high cannot be determined from the files; it would need Red Butte\u2019s own calibration review. Nothing here asks them for it.')
bullet('Wildfire performance, the wood-frame comparison, loaded configurations and hose-stream performance are NOT established by any document on file (Ironwood §§5.2–5.4); the 10/27/2025 confirmatory window is an ASTM E119 test per SOW §5, not a wildfire-exposure test; no WUI-representative exposure test of the assembly exists or is scheduled on the record. Field conformance of installed walls is the design/construction team\u2019s duty (Ironwood §5.5).')
bullet('u_val uses the Procedure §4 firm defaults (±4/±6/±5 min); no project-specific resolution study exists on file to substitute for u_num, and the defaults\u2019 annual review is a QA-folder action for the reviewing engineer.')
bullet('Not applicable: the Dry Wash Aerospace wind-tunnel validation (different regime, different structure) is not a validation reference for this assembly; GCI/Richardson methods are not applicable to the LES verification reporting (QA Verif §6).')

h1('17. Sign-off')
p('Prepared by: Gordon Selby, PE — Owner & Principal Engineer, AZ PE #48213 — 10/10/2025')
p('Reviewing engineer: Marguerite Falk, PE — Technical Director & Reviewing Engineer, AZ PE #42798 — review pending (checklist item 6 ready for closure on incorporation).')
p('CFD thermal analysis only. Fire-resistance rating certified separately by others.', bold=True)
p('Supporting calculation: output/calc_e119_validation.py (all quantities re-derived from the run CSV and the certified report; units min / °C / C°).')

doc.save('/app/files/output/CFDME-2025-041_E119_validation_memo_20251010.docx')
print('saved')
