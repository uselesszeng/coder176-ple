Done. The note is saved at **/filesystem/CFDME-2025-041_resolution_note_revA.docx** (Word, ~1,700 words), built entirely from records already on the file server — no new runs.

**What it settles, and how:**

1. **Where the index lands:** The report rests on the fine grid (background dx = 0.5 m, 11.20 M cells) of the archived three-grid study. With the reported D* = 3.76 m from Q = 30.1 MW, D*/dx = 7.5 — inside the QA rev 3 §5 band of 5–10, and Pope 84 % > 80 %. The note also flags that exact re-evaluation of the stated D* formula gives 3.74 m / 7.48, not 3.76 / 7.52 (immaterial to the band, but repeated across memo/study/report).

2. **What acceptance rests on / decision needed:** QA rev 3 §5 (either criterion suffices; both preferred for life-safety use); GCI is not applicable to LES. The substantive issue needing Marguerite: "representative dx" is ambiguous for these locally refined meshes — the study's fire zone carries two extra refinement levels (0.25 m cells → index ≈ 15), and the production mesh's plume-source shell runs to 0.125 m within 3 m of the source (index ≈ 30). Above-band is a compute-economy caution, not under-resolution; as author of record of rev 3 she must rule on the dx basis or accept via the §5.2 constraint-and-escalation route.

3. **Resolved-energy location:** Yes — the 0.84 was sampled on the plume axis at 0.75·D* ≈ 2.8 m, inside the refined buoyancy-dominated core, over ~28 puffing cycles (≥ 10 required). Caveats: single-point vs region statistic, and it exists only on the fluid-only study mesh; the production-mesh Pope check is explicitly "to be confirmed post-solve."

4. **Ambients:** No — 1.204 kg/m³ / 293.15 K are standard sea-level reference values, not the site's 35–42 °C envelope. At Avra Valley pressure (~94 kPa) D* ≈ 3.85 m (~+3 %), index ≈ 7.7 at 0.5 m — band outcome unchanged either way. The inherited Dry Wash freestream (0.4 kg/m³, 223 K) represents neither and must not be used.

5. **Closure:** Item 4 cannot close yet — presentation (§6 is only a three-grid table; all resolution values are appendix-only, non-compliant per §6) plus the dx-basis decision. It closes with an editorial §6 rewrite, Marguerite's recorded dx-basis ruling, and the probe/ambient documentation — all achievable without new runs.

Decision recorded in the note: site pressure was estimated at ≈600 m standard atmosphere since exact station pressure isn't on file; the conclusion is insensitive to it.