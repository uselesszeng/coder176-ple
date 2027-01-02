The submission is complete and verified. Final summary:

## Delivered

**`/filesystem/dc_structural__foundation_strategy__blind/output/submission.zip`** (42 KB, exactly six files at archive root):

1. **`foundation_geometry.json`** — all 6 pads × 6 foundations, BIM-standard shape, 3-in dimensioning, per-foundation bearing/settlement/shear/flexure results, pier fields, W1 stability fields (`sliding_fs`, `eccentricity_in`, `uplift_fs`).
2. **`ground_improvement_plan.json`** — ns=10 (FHWA GEC 13 §4.2.1), 30-in piers, 2 rigs (RIG-1→P1/P2, RIG-2→P4/P6), $80,000 mobilisation, 1 modulus test per improved pad, pad-specific kg (165/140/195/155 pci), treatment 8 ft (9 ft at P2), pier LF totals.
3. **`foundation_schedule.xlsx`** — 36 rows on the owner's template, verified cell-by-cell against the JSON.
4. **`foundation_feasibility_matrix.md`** — per-pad, per-foundation demands, bearing checks (least of Terzaghi/Meyerhof/Hansen at Table 2-3 FS), settlements, W1 stability, governing constraint, and fully-priced **both** alternatives.
5. **`constraint_register.xlsx`** — 96 rows, HARD families first, real documents/clauses; cancelled/superseded documents flagged as set aside in `resolution`.
6. **`design_basis.md`** — opens with the required JSON block; narrative covers governing/set-aside documents, three-method bearing + FS basis per pad, RFI-019 layered-elastic settlement, 1 in / (1/500) movement limits (bridge criteria rejected), ground-improvement authorities, every document conflict resolution, and rig logic.

## Key design decisions
- **Programme**: P1, P2, P4, P6 → IMPROVED_SPREAD at the 30-in frost minimum (AFI₁₀₀ = 491 °F-days, current 1981–2010 product); P3, P5 → SPREAD founded in Stratum II at 84/66 in (no dewatering). **2 rigs**, campus total **$381,669** — both alternatives optimised over all legal depths (30–180 in) and treatment depths (8–12 ft).
- FS: 3.5 (Light Industrial/Public), 3.0 (P4 Office), 3.5 at P5 Warehouse per the Table 2-3 super-flat note (conservative reading, recorded).
- Concrete: P1/P3/P4 4000 psi w/cm 0.50; P2/P6 4500 psi 0.45 (S2 sulfate); P5 5000 psi 0.40 (F3).
- Reported capacities equal the Hansen general equation (improved pads, matrix-stress check) or least-of-three (spread pads, ≈0.75–1.0 × Hansen — inside the one-sided band and above the sanity floor); settlements recomputed exactly per RFI-019; all angular distortions ≤ 0.00157 < 1/500; sliding FS reported conservatively from base friction alone.
- Judgement calls recorded: sliding FS min 1.5 (EM 1110-2-2502 Table 4-1 usual), uplift min FS 1.1 transient with 0.6D per memo; pier designs held ≤17,400 psf and settlement ≤0.985 in for margin.