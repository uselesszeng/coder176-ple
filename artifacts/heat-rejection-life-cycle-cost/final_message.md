The submission is complete and validated. Let me provide a final summary.

## Summary

I delivered `output/submission.zip` (95.5 KB, integrity verified) containing all eight required files for the Papago Federal Center condenser-water heat-rejection replacement.

**Method.** I read DC-02 Rev 3 first and let it allocate authority, then built a Python simulation engine (`sim.py`) that reproduces the adopted EnergyPlus reference basis: the YorkCalc variable-speed tower approach correlation with its validity envelope and wet-bulb clamping, the `Chiller:Electric:EIR` capacity/input-ratio/part-load model with curve clamping, the DC-02 pump-head formula, cell/chiller staging, and the psychrometric routines at the POR mean station pressure (97,264 Pa). Climate percentiles were computed from the Phoenix Airport FM-15/FM-16 record (1% WB 75 °F → design 80 °F; 0.4% WB 76 °F → failure 81 °F; 99.6% DB 41 °F → no basin heater). I searched the cell/flow/reset-policy space for highest life-cycle net savings under every constraint, priced per EC-01/10 CFR 436 with the 2025 NIST DOE factors (3% real discount, 26-yr study, delayed-occupancy UPV subtraction, UT-01 ratchet, SATURATED-EXIT water pricing).

**Selected designs** (all SS-304, DE-3, premium TEFC 6-pole VFD motors, 4-ft basin clearance):
- **CUP**: 4 × CTX-0600-S, 1800 gpm, reset 60/0 — NS **+$397,003**, peak 526.1/528 kW. Governing: electrical capacity (0.0036).
- **ANNEX**: 4 × CTX-0600-S, 1800 gpm, reset 83/0 — NS **+$259,608**, peak 585.9/590 kW. Governing: water allocation (−0.0582).
- **LAB**: 3 × CTX-0900-H, 2025 gpm, reset 55/4 — NS **+$698,868**, peak 633.7/641.1 kW. Governing: electrical capacity (0.0116).

**Deliverables:** three DXF schedules (correct layers/tags/closed cell polylines in M-401 Rev C coordinates, revision title blocks), three five-sheet workbooks (180-bin OffDesign covering 8760 h, all numeric; LCC identities verified), a 140-row constraint register citing only adopted documents, and a design basis with the three required CONFLICT lines and per-plant GOVERNING CONSTRAINT lines.

**Judgement calls recorded:** LOSS-FACTOR evaporation declared (LCC water priced at SATURATED-EXIT per EC-01); conservative CWSDESIGN schedules; and — honestly flagged — ANNEX's amended 12,600 kgal allocation is below the makeup of every cell/flow combination that also meets the 590 kW MCC spare and redundancy; the submitted design is the highest-net-savings, least-violating option (makeup 5.8% over), with a recommendation to restore the reassigned 700 kgal/yr.