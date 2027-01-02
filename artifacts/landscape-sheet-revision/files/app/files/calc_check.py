#!/usr/bin/env python3
"""
Desert Sage Ranch Phase 3 — L-4 street-tree revision / resubmittal feasibility calculations.
All quantities computed from the project record; sources cited inline.
Units: lf = linear feet; sf = square feet; cf = cubic feet; ac-ft = acre-feet; gal = US gallons; $ = USD.
"""
import math
from datetime import date, timedelta

SF_PER_ACRE = 43560.0
CF_PER_ACRE_FT = 43560.0
GAL_PER_ACRE_FT = 325851.0

print("=" * 78)
print("1) STREET TREE REQUIREMENT — CC-PW comment L-4; CCC 30.64.030(k) via")
print("   Guidance CP-PW-GM-2025-04 sec.2 (medium canopy 1 tree / 20 lf, round up per frontage)")
# Frontage & shown counts: Turf_Planting_Tabulation 'Frontage & Trees' = L-2 summary
frontages = [("Windmill Ln. frontage (strip side)", 2560, 34),
             ("Interior collector (both sides)",   1180, 16),
             ("Rainbow Blvd. entry frontage",       420,  8)]
tot_lf = tot_req = tot_shown = 0
for name, lf, shown in frontages:
    req = math.ceil(lf / 20.0)
    tot_lf += lf; tot_req += req; tot_shown += shown
    print(f"   {name:40s} {lf:5d} lf -> req {req:3d} trees; shown {shown:2d}; add {req-shown:3d}")
print(f"   TOTAL {tot_lf} lf -> required {tot_req}; shown {tot_shown}; ADDITIONAL {tot_req-tot_shown}")
assert (tot_lf, tot_req, tot_shown) == (4160, 208, 58)
add_trees = tot_req - tot_shown  # 150
total_trees_new = tot_req + 6 + 10  # +6 PIE entry (L-4 sheet) +10 ULP park (L-3)
print(f"   New total Phase 3 trees: {tot_req} street + 6 entry + 10 park = {total_trees_new}")

print("=" * 78)
print("2) IRRIGATION DEMAND — rates per DSR_Irrigation_Demand_Worksheet.xlsx (08/15/2026):")
print("   turf spray 5.5 ft/yr; drip planting 1.0 ft/yr; trees 2,000 gal/tree/yr")
turf_sf, drip_sf = 18400.0, 22200.0
turf_cf = turf_sf * 5.5
drip_cf = drip_sf * 1.0
turf_af, drip_af = turf_cf / CF_PER_ACRE_FT, drip_cf / CF_PER_ACRE_FT
trees_old_gal, trees_new_gal = 74 * 2000, total_trees_new * 2000
trees_old_af, trees_new_af = trees_old_gal / GAL_PER_ACRE_FT, trees_new_gal / GAL_PER_ACRE_FT
total_old = turf_af + drip_af + trees_old_af
total_new = turf_af + drip_af + trees_new_af
print(f"   Turf:  {turf_sf:.0f} sf x 5.5 ft/yr = {turf_cf:,.0f} cf/yr = {turf_af:.4f} ac-ft/yr")
print(f"   Drip:  {drip_sf:.0f} sf x 1.0 ft/yr = {drip_cf:,.0f} cf/yr = {drip_af:.4f} ac-ft/yr")
print(f"   Trees as submitted: 74 x 2,000 = {trees_old_gal:,} gal/yr = {trees_old_af:.4f} ac-ft/yr")
print(f"   Trees revised:     {total_trees_new} x 2,000 = {trees_new_gal:,} gal/yr = {trees_new_af:.4f} ac-ft/yr")
print(f"   TOTAL as submitted: {total_old:.4f} -> reported 3.28 ac-ft/yr (worksheet SUMMARY)")
print(f"   TOTAL revised (turf retained): {total_new:.4f} ac-ft/yr = {round(total_new,2)} ac-ft/yr")
print(f"   Delta: +{total_new-total_old:.4f} ac-ft/yr (+{100*(total_new-total_old)/total_old:.1f}%)")
# Turf-conversion illustration (if 18,400 sf converted to drip desert planting)
turf_as_drip_af = turf_sf * 1.0 / CF_PER_ACRE_FT
total_conv = turf_as_drip_af + drip_af + trees_new_af
print(f"   Illustration if 18,400 sf turf converted to drip @1.0 ft/yr: {turf_as_drip_af:.4f} ac-ft/yr")
print(f"     -> revised total {total_conv:.4f} = {round(total_conv,2)} ac-ft/yr (vs 3.28 submitted)")

print("=" * 78)
print("3) COST / BOND IMPACTS — CC Uniform Unit Cost Schedule eff. 01/01/2026")
u_tree24, u_tree36, u_emit = 485.0, 1150.0, 12.5
est_24box, est_36box = 64, 10   # Engineers_Estimate items 7.09 / 7.10 (10/10/2026)
print(f"   7.09 24-in box trees: estimate {est_24box} EA vs sheets 58 street + 6 entry = 64 (consistent as submitted)")
need_24box = tot_req + 6
print(f"   Revised 24-in box count: {tot_req} street + 6 entry = {need_24box}; increase {need_24box-est_24box} EA")
d_trees = (need_24box - est_24box) * u_tree24
print(f"   Tree line increase: {need_24box-est_24box} EA x ${u_tree24:.2f} = ${d_trees:,.2f}")
d_emit_min = add_trees * u_emit
print(f"   7.42 emitter assemblies, min {add_trees} EA x ${u_emit:.2f} = ${d_emit_min:,.2f} (allowance pending final takeoff, L-1 Detail 4)")
print(f"   Order-of-magnitude estimate increase (trees + min emitters): ${d_trees + d_emit_min:,.2f}")
print(f"   Bond basis today $5,357,000 (Estimate 10/10/2026, Kessler PE #14203); revise & reseal before SIA/bond (TM Cond. 8, A-6)")
conv_cost = turf_sf * 2.85
print(f"   Turf conversion illustration: 18,400 sf x $2.85/sf (Sagebrook HOA letter 10/17/2026 contractor pricing) = ${conv_cost:,.0f}")

print("=" * 78)
print("4) STATUTORY CLOCK — NRS 278.360 as quoted in TM-22-500041 approval 03/14/2022")
tm_appr = date(2022, 3, 14)
first_map_rec = date(2024, 12, 23)   # Ph1&2 map, Book 175 Pg 60, Instr 20241223-0004421
first_deadline = date(tm_appr.year + 4, tm_appr.month, tm_appr.day)
succ_deadline = date(first_map_rec.year + 2, first_map_rec.month, first_map_rec.day)
print(f"   TM approval {tm_appr}; first-map 4-yr period to {first_deadline} — satisfied by recording {first_map_rec}")
print(f"   Successive map (FM-26-100290) must be PRESENTED within 2 yr of {first_map_rec} -> {succ_deadline}")
print(f"   (12/23/2026 is a Wednesday.) Extension: written application AFTER expiry only, <=2 yr, discretionary;")
print(f"   10/28/2024 application declined jurisdictionally 12/30/2024 — NO extension exists.")
print(f"   Petrosyan 10/26/2026 'runway to 03/14/2028' = 4+2 yr from approval: wrong clock, no granted extension.")

print("=" * 78)
print("5) SCHEDULE MATH")
def add_business_days(d, n, holidays):
    while n > 0:
        d += timedelta(days=1)
        if d.weekday() < 5 and d not in holidays:
            n -= 1
    return d
hol = {date(2026,11,26), date(2026,11,27), date(2026,12,24), date(2026,12,25), date(2027,1,1)}
r = date(2026, 11, 30)
end = add_business_days(r, 20, hol)
print(f"   Resubmittal {r} (Mon). CC-PW: 2nd-round review ~20 business days after COMPLETE resubmittal.")
print(f"   20 business days (excl. Thanksgiving 11/26-27, Christmas 12/24-25) -> {end} ({end.strftime('%A')})")
end_nohol = add_business_days(r, 20, set())
print(f"   Even counting holidays as business days -> {end_nohol}; both AFTER 12/18/2026 target recordation.")
print(f"   Presentation deadline {succ_deadline} falls only {(succ_deadline-r).days} calendar days after 11/30 resubmittal.")
tab_app_1118 = date(2026,10,28); tab_post_1118 = date(2026,11,8)
tab_app_1216 = date(2026,11,25); tab_post_1216 = date(2026,12,6)
print(f"   Enterprise TAB 11/18/2026: application cutoff {tab_app_1118} (21 days prior) — PASSED as of 10/31/2026; posting {tab_post_1118}.")
print(f"   Next TAB 12/16/2026: application cutoff {tab_app_1216}; posting {tab_post_1216}. PC hearing AFTER TAB; no PC calendar in record.")
print(f"   Title report SBT-2026-04188 effective 07/01/2026; M-4 six-month currency window ends 01/01/2027; current at 11/30 resubmittal.")
print(f"   CCWRD sewer capacity CCWRD-SCC-2025-1187 expired 09/30/2026 (1-yr term) — ALREADY LAPSED at 10/31/2026; re-review + reissuance needed.")
print(f"   LVVWD will-serve LVVWD-WS-2026-3341 valid to 07/22/2028 or recordation, whichever first — current.")

print("=" * 78)
print("6) RESUBMITTAL BUDGET CHECK (tracker Tab 3)")
b = {"B-02":58400,"B-03":18700,"B-04":14300,"B-05":6500,"B-06":4200,"B-07":650,"B-08":12000,"B-09":2200}
sub = sum(b.values()); cont = round(0.10*sub)
print(f"   Subtotal B-02..B-09 = ${sub:,}; contingency 10% = ${cont:,}; total = ${sub+cont:,}")
print("   (Landscape line B-04 $14,300 predates the +150-tree redesign, turf decision, shade exhibit; contingency may absorb, flag.)")
