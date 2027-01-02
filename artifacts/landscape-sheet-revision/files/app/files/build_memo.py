#!/usr/bin/env python3
"""Builds output/Memo_to_Callaway_L4_Resubmittal_2026-10-31.docx (single memo deliverable)."""
from docx import Document
from docx.shared import Pt, Inches, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH

doc = Document()
for s in doc.sections:
    s.top_margin = Inches(0.8); s.bottom_margin = Inches(0.8)
    s.left_margin = Inches(1.0); s.right_margin = Inches(1.0)

st = doc.styles['Normal']; st.font.name = 'Calibri'; st.font.size = Pt(10.5)
st.paragraph_format.space_after = Pt(6)

def p(text="", bold=False, size=None, align=None, space_after=None):
    par = doc.add_paragraph()
    run = par.add_run(text); run.bold = bold
    if size: run.font.size = Pt(size)
    if align: par.alignment = align
    if space_after is not None: par.paragraph_format.space_after = Pt(space_after)
    return par

def h(text):
    par = doc.add_paragraph()
    run = par.add_run(text); run.bold = True; run.font.size = Pt(11.5)
    par.paragraph_format.space_before = Pt(10); par.paragraph_format.space_after = Pt(4)
    return par

def bullet(text, bold_prefix=None):
    par = doc.add_paragraph(style='List Bullet')
    if bold_prefix:
        r = par.add_run(bold_prefix); r.bold = True
        par.add_run(text)
    else:
        par.add_run(text)
    par.paragraph_format.space_after = Pt(4)
    return par

def num(text, bold_prefix=None):
    par = doc.add_paragraph(style='List Number')
    if bold_prefix:
        r = par.add_run(bold_prefix); r.bold = True
        par.add_run(text)
    else:
        par.add_run(text)
    par.paragraph_format.space_after = Pt(4)
    return par

# ---------------- Letterhead ----------------
p("SUNDIAL ENGINEERING & SURVEY", bold=True, size=16, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=0)
p("4720 South Rainbow Boulevard, Suite 210 · Las Vegas, NV 89103 · (702) 555-0142 · NV Certificate of Authority No. C-3874",
  size=9, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=2)
p("PROJECT MEMORANDUM", bold=True, size=13, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=8)

tbl = doc.add_table(rows=6, cols=2)
tbl.autofit = True
rows = [
    ("DATE:", "October 31, 2026"),
    ("TO:", "Garrett Nokes, Vice President, Land Development — Callaway Land Partners"),
    ("FROM:", "Max Braddock, Project Manager — Sundial Engineering & Survey"),
    ("PROJECT:", "Desert Sage Ranch Phase 3 · Job No. 2201-03 · APN 177-27-201-001 (portion)"),
    ("APPLICATIONS:", "TM-22-500041 · IP-26-100288 (improvement plans) · FM-26-100290 (final map)"),
    ("SUBJECT:", "Comment L-4 street-tree revision — scope against the current landscape sheets and resubmittal "
                "tracker; whether Sundial can commit to the 11/30/2026 resubmittal; and what must happen first"),
]
for i, (k, v) in enumerate(rows):
    c0, c1 = tbl.rows[i].cells
    r0 = c0.paragraphs[0].add_run(k); r0.bold = True
    c1.paragraphs[0].add_run(v)
    c0.width = Inches(1.3); c1.width = Inches(5.2)
p("", space_after=2)

# ---------------- Bottom line ----------------
h("1. Bottom line")
p("We cannot commit to the 11/30/2026 resubmittal on the revision as you have framed it, and the 12/18/2026 "
  "recordation target is not achievable on any path the current record supports. Three findings drive that answer:")
bullet("Comment L-4 is not a clerical redline. It requires 150 additional street trees (208 required against 58 shown), "
       "a re-laid-out streetscape planting plan, a revised plant schedule, and a reissued irrigation demand worksheet — "
       "and it lands on top of a park-turf compliance problem (comments L-2/L-3) that cannot be closed with the counsel "
       "memo you forwarded.", bold_prefix="Scope. ")
bullet("The park-turf change and the streetscape change must be evaluated by Comprehensive Planning under Condition 14 "
       "of the tentative map approval. If Planning finds a significant change to approved plan character, design review "
       "is a public hearing before the Enterprise TAB and the Planning Commission before staff-level action. The 11/18/2026 "
       "TAB application cutoff (10/28/2026) has already passed. TAB agenda time cannot be ruled out by our election.",
       bold_prefix="Process. ")
bullet("The successive final map must be presented by 12/23/2026 under NRS 278.360 (two years after the 12/23/2024 "
       "recording of the Phases 1 & 2 map). A complete 11/30 resubmittal returns second-round comments around 12/28–12/30 "
       "on the County's own stated 20-business-day turnaround — after the presentation deadline. The title officer's "
       "\u201crunway to 03/14/2028\u201d is wrong; no extension exists.", bold_prefix="Clock. ")
p("What we can commit to is set out in Section 8: hold 11/30 as the target for a complete, compliant resubmittal "
  "(the drafting work fits), while you make two decisions in the first week of November and we secure a written "
  "successive-map determination from Comprehensive Planning immediately. Until those close, 11/30 is a working target, "
  "not a commitment, and December recordation should be re-baselined.")

# ---------------- What L-4 is ----------------
h("2. What \u201cL-4\u201d actually is, and what it requires")
p("\u201cL-4\u201d is comment L-4 in Dale Yeoman's first-round letter of 10/09/2026 — not landscape Sheet L-4, which is "
  "the Entry Monument Treatment and is not where the street trees live. The street-tree count is carried on the L-1 "
  "plant schedule, the L-2 streetscape plan and frontage summary, and the 08/15/2026 Turf & Planting Tabulation. "
  "The binding General Comments must be resolved before Public Works can recommend approval; the resubmittal must "
  "include the annotated response matrix, a red-lined set, clean revised sheets, and revised supporting documents.")
p("The standard is Clark County Code Title 30, sec. 30.64.030(k): medium-canopy trees at one per 20 linear feet of "
  "street frontage (the Phase 3 palette is medium canopy class), fractional frontages rounded up per frontage "
  "(Guidance Memorandum CP-PW-GM-2025-04, sec. 2). Applied to the frontage tabulation that both the County and our "
  "sheets use:")

tt = doc.add_table(rows=5, cols=5)
tt.style = 'Table Grid'
hdr = ["Frontage (per L-2 / tabulation)", "Length (lf)", "Required (1/20 lf, round up)", "Shown", "Add"]
data = [
    ["Windmill Ln. frontage, landscape-strip side", "2,560", "128", "34", "+94"],
    ["Interior collector, both sides", "1,180", "59", "16", "+43"],
    ["Rainbow Blvd. entry frontage", "420", "21", "8", "+13"],
    ["TOTAL", "4,160", "208", "58", "+150"],
]
for j, t in enumerate(hdr):
    r = tt.rows[0].cells[j].paragraphs[0].add_run(t); r.bold = True
for i, row in enumerate(data, start=1):
    for j, t in enumerate(row):
        rr = tt.rows[i].cells[j].paragraphs[0].add_run(t)
        if i == 4: rr.bold = True
p("", space_after=2)
p("The shortfall is real, not a counting artifact: the as-drawn spacing runs roughly 52–75 ft on center "
  "(2,560/34 ≈ 75 ft; 1,180/16 ≈ 74 ft; 420/8 ≈ 52 ft) against the 20-ft standard the sheets themselves cite (L-1 General Note 7). Interior local-street "
  "frontage is excluded from both the County's 4,160 lf and our tabulation (owner-planted at building permit), so "
  "there is no defensible basis to argue the denominator down. Deliverables with the resubmittal, per comment L-4 "
  "and TM Conditions 25 and 28: revised planting plan and plant schedule (comments L-4/L-6), the linear-foot/required/"
  "shown tabulation on the cover or tabulation sheet, and a revised annual irrigation demand worksheet. Two related "
  "items ride along: CP-PW-GM-2025-04 sec. 3 also applies a 30% shade-coverage target at 15-year canopy with a Shade "
  "Coverage Exhibit — no such exhibit is in the current set, and none can be computed until the layout is redrawn — "
  "and trees may not be planted in dedicated utility easements without the utility's written permission (L-1 General "
  "Note 12). The recorded 20-ft dry-utility easement along the north boundary (Book 175, Page 60; title Schedule B "
  "item 4(b)) and the joint-trench corridor will constrain placement; where the standard cannot be met as written, "
  "the only relief is a written Alternative Standards request under sec. 30.64.050, which is discretionary with "
  "Comprehensive Planning. That mechanism is expressly unavailable for the turf restrictions discussed next.")

# ---------------- Irrigation ----------------
h("3. The irrigation number behind the tree count")
p("Using the worksheet's own rates (spray turf 5.5 ft/yr; drip planting 1.0 ft/yr; trees 2,000 gal/tree/yr; "
  "1 ac-ft = 43,560 cf = 325,851 gal):")
bullet("As submitted: 18,400 sf turf = 2.32 ac-ft/yr; 22,200 sf drip = 0.51 ac-ft/yr; 74 trees × 2,000 gal = "
       "148,000 gal/yr = 0.45 ac-ft/yr. Reported total 3.28 ac-ft/yr (the exact sum is 3.287).")
bullet("With 208 street trees (224 total incl. 6 entry + 10 park): 448,000 gal/yr = 1.37 ac-ft/yr for trees; "
       "revised total 4.21 ac-ft/yr — up 0.92 ac-ft/yr (+28%) if the park turf is retained.")
bullet("If the 18,400 sf park turf is converted to drip desert planting instead (see Section 4), that area drops from "
       "2.32 to 0.42 ac-ft/yr and the revised total is about 2.31 ac-ft/yr — below the number now on file. The final "
       "figure depends on your park decision; either way the worksheet and the companion water budget must be "
       "reissued under Bea Cortland's seal (TM Condition 28 requires the update before landscape approval).")
p("Cost rides along too: the 10/10/2026 engineer's estimate ($5,357,000 bond basis) carries 64 24-inch-box trees at "
  "$485 each — consistent with today's 58 street + 6 entry. The revision adds 150 trees ≈ $72,750 plus emitter "
  "assemblies (≥150 × $12.50 = $1,875; allowance pending final takeoff), before any park conversion scope. The "
  "estimate must be revised and resealed before the SIA/bond is posted (TM Condition 8; advisory A-6), so the surety "
  "number you gave the broker will move by roughly $75,000 at minimum.")

# ---------------- Turf ----------------
h("4. The turf issue is not closed — and it is the item that can add process")
p("Adrienne Vogel's 10/20/2026 memo reads the AB 356 carve-out as project-based: because Phase 3 is zoned and mapped "
  "single-family, she concludes no Phase 3 turf is subject to conversion. That reading is contradicted by the "
  "operative compliance document, SNWA Bulletin WRC-2024-07 (Q4 2024, superseding WRC-2022-04), sec. 2: the carve-out "
  "is lot-based — it protects turf only inside the recorded boundary of an individually-owned single-family lot, and "
  "it expressly lists HOA-owned park parcels, streetscape strips and medians as fully subject \u201ceven where they lie "
  "within a subdivision the zoning of which is single-family residential.\u201d Parcel A (the same physical parcel "
  "labeled Common-Area Parcel \u201cD\u201d on the civil sheets) is HOA common area. The 18,400 sf cool-season lawn is "
  "subject to the prohibition and the 12/31/2026 conversion deadline.")
p("Nor does the lawn qualify as functional turf as designed. Playground turf requires a designated play area with "
  "installed slides, swings and climbing structures (WRC-2024-07 sec. 3.1); the July 28 VE decision — confirmed by you "
  "verbally, with no written memo — cut exactly those amenities, and our own tabulation records \u201cdesignated play "
  "area with playground amenities: 0 sf.\u201d Passive lawn fails the athletic-field test (organized athletic use, "
  "≥1,500 contiguous sf, ≥30 ft minimum dimension — sec. 3.2); a waiver cannot be granted on a promise of future "
  "amenities (sec. 4). The Phase 1/2 precedent does not carry over: its 4,200 sf of turf was approved as functional "
  "playground turf inside a bordered play area with installed equipment. The L-1 compliance note asserting a "
  "single-family exemption, and the tabulation's playground callout, are therefore inaccurate as submitted — which is "
  "precisely what comments L-2 and L-3 direct us to fix. The sec. 30.64.030(j) turf-placement restrictions themselves "
  "cannot be waived or varied, and no Alternative Standards route exists around them (CP-PW-GM-2025-04 sec. 4).")
p("Your decision, needed by 11/07/2026 (tracker Outstanding Item 3), is between:")
bullet("Restore the playground amenities in a designated play area and confine turf to that area, sized and "
       "dimensioned on L-3 with the functional-turf tabulation L-2 requires. Amenities must be installed by "
       "12/31/2026 for any existing turf to qualify; for Phase 3 (not yet built) the approved plan must carry a "
       "compliant, functional configuration. Any lawn outside the play area still converts.",
       bold_prefix="Option A — amenity parity (HOA's request). ")
bullet("Convert the 18,400 sf to drip-irrigated desert planting and DG. Illustrative conversion cost at the $2.85/sf "
       "pricing the HOA's manager collected: ≈ $52,440, plus palette and irrigation redesign. Lowest water demand "
       "(≈2.31 ac-ft/yr total) and the cleanest compliance story.", bold_prefix="Option B — convert. ")
bullet("A written special-use application to SNWA (sec. 3.4) is available in theory but is case-by-case, "
       "discretionary, and passive/aesthetic lawn is exactly what secs. 3.2 and 4 say will not be waived. It is not a "
       "schedule we can bank on.", bold_prefix="Option C — not recommended. ")
p("Either way, this is a substantive landscape change, not a clerical one — and the Sagebrook/HOA letter of "
  "10/17/2026 shows the community is already engaged: the Board wants amenity parity, and Phase 1/2 homeowners have "
  "organized to speak at the 11/18/2026 TAB meeting. I recommend a working session with the HOA before the response "
  "is locked (Sagebrook has offered to host within two to three weeks). Responding to comment L-2 by adopting the "
  "counsel exemption position would put a knowingly incorrect compliance statement under our seal; Sundial cannot do "
  "that. I will ask Vogel & Marsh to revisit their memo against WRC-2024-07 sec. 2 (tracker item 4 already requires "
  "counsel coordination on the note wording by 11/13).")

# ---------------- Process gate ----------------
h("5. The design-review gate — why \u201cno TAB time\u201d is not ours to promise")
p("Condition 14 of the TM-22-500041 approval (03/14/2022) subjects \u201cany significant change to approved plans, "
  "including but not limited to landscape and streetscape treatments in common areas\u201d to design review as a public "
  "hearing before the Enterprise TAB and the Planning Commission before staff-level action. Advisory A-3 in Yeoman's "
  "letter repeats the warning, and at the 06/22/2026 pre-application meeting Odette Marchetti specifically flagged "
  "Condition 14 for this landscape resubmittal: the significant-change call is hers, it is fact-specific, and it "
  "requires a red-line comparison against the 2022-approved palette. An increase in street trees from 58 to 208 (+259%) plus a change "
  "to the park's turf/amenity program is, on its face, a candidate for that finding. No determination has been issued "
  "(tracker Outstanding Item 9, decision target 11/10).")
p("The calendar consequences, from the Enterprise TAB 2026 calendar: applications must be complete with Comprehensive "
  "Planning 21 days before the meeting; agendas post 10 days before. For 11/18/2026 the application cutoff was "
  "10/28/2026 — three days before this memo. Even a same-day decision cannot make that agenda. The next TAB is "
  "12/16/2026 (application cutoff 11/25/2026; posting 12/06/2026), and a Planning Commission hearing would follow "
  "after that — no PC calendar is in our record. If Condition 14 is triggered, plan approval moves to January 2027 "
  "at the earliest, and with it recordation.")
p("The only way to keep this at staff level is a written determination from Comprehensive Planning that the revision "
  "is not a significant change. We should request it now, with the red-line comparison Bea prepares, rather than "
  "assume the answer. Note also Condition 20: the 2022 approval vests nothing against later-adopted landscape and "
  "water-conservation standards — the current Title 30 and SNWA rules govern this submittal regardless of what the "
  "Phase 1/2 sheets got away with in 2022.")

# ---------------- Clock ----------------
h("6. The map clock and the real schedule")
p("NRS 278.360, as quoted verbatim in the approval letter: the first final map had four years from tentative approval "
  "(satisfied — Phases 1 & 2 recorded 12/23/2024, Book 175 of Plats, Page 60, Instrument 20241223-0004421); each "
  "successive map must be presented within two years after the preceding map is recorded. FM-26-100290 is the "
  "successive map: its presentation deadline is 12/23/2026. Failure to timely present terminates all proceedings "
  "under the tentative map. An extension of up to two years exists only by written application filed after the "
  "period has expired, and is discretionary: Callaway's 10/28/2024 application was declined as premature on "
  "12/30/2024, and no extension is on file. Neil Petrosyan's 10/26 email (\u201ccovered out to 03/14/2028\u201d) adds an "
  "ungranted extension to the wrong clock; Curtis Hallenbeck's informal four-year read is likewise superseded by the "
  "recorded first map. Marchetti has told us the approval letter governs and informal staff communications are not "
  "extensions; she has asked for written confirmation of the first map's recording date and reference before she "
  "issues a formal reply. I will send that confirmation (12/23/2024; Book 175, Page 60; Instr. 20241223-0004421) "
  "this week and request the written successive-map determination — tracker Outstanding Item 1, due 11/06.")
p("Against that deadline, the arithmetic of your ask: a complete resubmittal on Monday 11/30/2026 gets second-round "
  "comments about 20 business days later — on/around 12/28–12/30/2026 allowing for County holidays. That is after "
  "both the 12/18 recordation target and the 12/23 presentation deadline, before any certificate-signature routing "
  "(County Surveyor, Zoning, Water Resources, SNHD), SIA execution and bond posting, all of which precede recordation. "
  "Even a flawless, fully complete 11/30 package does not deliver December recordation. And if Condition 14 design "
  "review is triggered, second-round approval itself slips past 12/23.")
p("The exposure is therefore not the resubmittal date — it is presentation of the map by 12/23/2026. Two mitigations "
  "need to start now: (i) obtain Marchetti's written confirmation of what constitutes timely presentation of "
  "FM-26-100290 and whether the map can be presented and held pending technical approval and signatures — the record "
  "does not establish this, and I will not assume it; and (ii) if timely presentation cannot be assured, Callaway "
  "should be prepared to file a protective written extension application immediately after 12/23/2026 (the statute "
  "permits filing only after expiry; the 2024 attempt failed precisely because it was early). An extension is "
  "discretionary — it is a fallback, not a plan. Meanwhile we will pull the resubmittal earlier than 11/30 wherever "
  "the tracker allows (internal responses-complete target is 11/22) and ask Yeoman about second-round queue "
  "expediting; neither changes the statutory math, but both buy margin.")

# ---------------- What first ----------------
h("7. What has to happen first — decisions and actions")
p("Client decisions (Callaway):", bold=True)
num("Park program decision — Option A (restore amenities, confine and tabulate functional turf) or Option B (convert "
    "18,400 sf). Needed by 11/07/2026; it drives L-2/L-3, the compliance note, the irrigation number, and the "
    "significant-change evaluation. Please also put the July VE decision in writing either way — there is no written "
    "record of it today.", bold_prefix="By 11/06–11/07: ")
num("Authorize the HOA working session (Sagebrook offer) before the response is locked, and authorize counsel to "
    "revisit the exemption memo against WRC-2024-07 sec. 2. We will not submit the exemption position as the L-2 "
    "response.", bold_prefix="By 11/06: ")
num("Confirm the current authorized signatory for the Owner's Certificate and Dedication (M-5, tracker due 11/13), "
    "and acknowledge the revised bond basis (≈$5,357,000 + ≈$75,000, to be resealed).", bold_prefix="By 11/13: ")
p("Sundial / agency actions:", bold=True)
num("Send Marchetti the first-map recording confirmation and request (a) the written successive-map presentation "
    "determination and (b) the Condition 14 significant-change determination on the red-line comparison. Target "
    "11/06; this is the single highest-leverage item on the list.", bold_prefix="Week of 11/02: ")
num("Request CCWRD reissuance of the sewer capacity confirmation — CCWRD-SCC-2025-1187 expired 09/30/2026 and "
    "expired confirmations require re-review before plan approval (comment U-2). The LVVWD will-serve (07/22/2026) "
    "runs to 07/22/2028 and is current. Title report SBT-2026-04188 (effective 07/01/2026) satisfies M-4's six-month "
    "window through 01/01/2027; no update needed for an 11/30 resubmittal, but a date-down will be needed if "
    "recordation slips into 2027.", bold_prefix="Week of 11/02: ")
num("Bea Cortland: revised L-1/L-2 planting layout at 20-ft spacing (208 street trees), plant schedule reconciliation "
    "(L-6), frontage/required/shown tabulation, Shade Coverage Exhibit per CP-PW-GM-2025-04 sec. 3, dimensioned "
    "setbacks (L-5), functional-turf tabulation and revised compliance note (L-2/L-3, wording coordinated with "
    "counsel by 11/13), revised irrigation demand worksheet and water budget, and sealed L-1 through L-4 (L-1). "
    "Sheets to Sundial 11/04 per the 10/30 weekly meeting; where utility easements or sight-distance triangles "
    "(TM Condition 6; CCC 30.52.025) block standard spacing, prepare the sec. 30.64.050 Alternative Standards "
    "request rather than silently under-counting.", bold_prefix="By 11/13 (drafts 11/04): ")
num("Confirm NDEP coverage status for Phase 3 grading in writing (G-8/A-5): the original authorization "
    "NDEP-NVR-2022-1188 covered all 140 acres; the 03/24/2025 NOT terminated only the Phases 1–2 acreage, and the "
    "general permit is administratively continued. On the current record Phase 3 coverage appears to remain under "
    "the original tracking number, but NDEP must confirm it before we cite an NOI number on the new ESC sheet.",
    bold_prefix="By 11/13: ")
num("Close the remaining tracker items on their existing dates: CCFD permanent second-access call with Capt. Roark "
    "(F-1, 11/10), RFCD allocation confirmation (G-3, 11/13), survey base-file rebuild to the recorded map — the "
    "QA/QC log shows easements were carried from the 2022 tentative exhibit, which the recorded map supersedes "
    "(M-2/M-3/U-1/U-5) — and the annotated 30-comment matrix. Internal responses complete 11/22; QC, principal "
    "review and assembly 11/23–11/30.", bold_prefix="By 11/22: ")

# ---------------- Commitment ----------------
h("8. What I can commit to")
p("Sundial will hold 11/30/2026 as the target for a complete resubmittal package — annotated matrix, red-lined set, "
  "clean sealed sheets, revised irrigation worksheet/water budget, ESC sheet, reissued sewer confirmation, current "
  "title report — provided the park decision lands by 11/07 and Planning's significant-change answer does not force "
  "a design-review application first. The drafting workload fits the tracker; the two client decisions and the "
  "Planning determination are the gating items, not production capacity. What I cannot commit to is December "
  "recordation: on the County's stated review turnaround it is unreachable from an 11/30 resubmittal, and the map "
  "must in any event be presented by 12/23/2026 or the entitlement proceedings terminate. I recommend we re-baseline "
  "recordation to Q1 2027 (later if design review is triggered), protect the 12/23 presentation date in writing with "
  "Comprehensive Planning now, and keep the post-expiry extension application ready as a fallback. Per your 10/22 "
  "note I will call you on your direct line to walk through the two decisions; this memo is the written record of "
  "the schedule position.")

# ---------------- Evidence / disclosure ----------------
h("9. Evidence basis and open items")
p("Established from the record: comment L-4 math and deliverables (CC-PW letter 10/09/2026; L-1/L-2 sheets 08/2026; "
  "Turf & Planting Tabulation 08/15/2026; CP-PW-GM-2025-04); irrigation figures (Irrigation Demand Worksheet and "
  "Water Budget, 08/15/2026 rates; recomputed — see attached calculation record); turf classification "
  "(SNWA WRC-2024-07 secs. 2–4; VE decision in 07/28–07/30/2026 coordination emails; tabulation \u201c0 sf\u201d play-area "
  "entry; Phases 1 & 2 approved landscape 2022); design-review trigger and TAB calendar (TM Conditions 14/20; "
  "pre-app notes 06/22/2026; Enterprise TAB 2026 calendar); map deadline (approval letter 03/14/2022 quoting "
  "NRS 278.360; recorded map filing block 12/23/2024; County extension response 12/30/2024; Marchetti email "
  "10/16/2026); utility letter validity (LVVWD 07/22/2026; CCWRD 09/30/2025); title currency (SBT-2026-04188); "
  "unit costs (CC Uniform Unit Cost Schedule eff. 01/01/2026; estimate 10/10/2026).")
p("Not established / needs new action: (1) whether Planning will find a significant change — only Marchetti can "
  "determine it, in writing; (2) what constitutes timely presentation of the successive map and whether presentation "
  "can precede technical approval — written confirmation requested; (3) NDEP's confirmation of Phase 3 coverage "
  "status and the NOI number to cite; (4) CCWRD reissuance timing; (5) the Planning Commission hearing calendar "
  "(not in the record) if design review is triggered; (6) final tree siting against utility easements and sight "
  "triangles, the 30% shade-coverage computation, and the final irrigation takeoff — all pending the revised layout; "
  "(7) the HOA's amenity decision and any SNWA special-use application outcome. Not applicable: the sec. 30.64.050 "
  "Alternative Standards route cannot modify turf placement (sec. 30.64.030(j)); the 02/17/2022 draft conditions "
  "are superseded (\u201cDRAFT — DO NOT CITE\u201d) and were not relied on; the recorded north-boundary dry-utility "
  "easement needs no vacation for this revision — coordination/planting permission or an Alternative Standards "
  "request suffices, and any actual easement modification would be a separate Amended Final Map process with "
  "grantee joinder (advisory A-1).")

p("", space_after=6)
p("Respectfully submitted,", space_after=18)
p("____________________________________", space_after=0)
p("Max Braddock", bold=True, space_after=0)
p("Project Manager — Sundial Engineering & Survey · (702) 555-0144 · mbraddock@sundialensv.com", size=9, space_after=8)
p("Attachments: Calculation record (calc_check_results.txt) — tree counts, irrigation demand, cost and schedule math. "
  "cc: Project file 2201-03; J. R. Kessler, PE; B. Cortland, PLA; P. Sarwal", size=9)

doc.save("output/Memo_to_Callaway_L4_Resubmittal_2026-10-31.docx")
print("saved docx")
