#!/usr/bin/env python3
"""
CFDME-2025-041 — E119 companion-run validation arithmetic (supporting calculation
for output/CFDME-2025-041_E119_validation_memo_20251010.docx).

Governing procedure: CFDME-QA-VAL-002 rev 2 (ASME V&V 20 form), Sections 3-6.
Sources:
  S : Projects/CFDME-2025-041_Ocotillo_WUI/Validation/E119_companion_sim_results.csv
      (companion run, geometry OAS-WUI-01_revC, 1-min samples, t = 0..180 min)
  D : Red Butte report RBFMT-25-0918 (09/24/2025), Sections 5.1-5.3.
Units: time in minutes (min); temperature in degrees Celsius (deg C);
       temperature rise in Celsius degrees (C deg).
Convention: criteria are RISES above initial ambient (21.0 deg C in both test
and run), evaluated as absolute-temperature limits 21.0 + 139 = 160.0 deg C
(average) and 21.0 + 181 = 202.0 deg C (single point). Crossing times are
linearly interpolated between the bracketing 1-min samples and reported to
the nearest minute (crossing times, not the samples that trip the limits).
"""
import math
import os

CSV = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..",
                   "Projects/CFDME-2025-041_Ocotillo_WUI/Validation/",
                   "E119_companion_sim_results.csv")

rows = []
with open(CSV) as f:
    for line in f:
        if line.startswith('#') or line.startswith('time_min'):
            continue
        rows.append([float(x) for x in line.strip().split(',')])
# columns: time_min, T_exposed_C, T_cavity_C, T_tie_C, T_unexposed_avg_C, T_unexposed_max_C

AMB = rows[0][4]                      # 21.0 deg C, matches RBFMT-25-0918 Sec 3.4
LIM_AVG = AMB + 139.0                 # 160.0 deg C  (E119 average-rise limit)
LIM_MAX = AMB + 181.0                 # 202.0 deg C  (E119 single-point limit)

def crossing(idx, lim):
    """First upward crossing of lim; linear interpolation between samples."""
    for i in range(1, len(rows)):
        if rows[i][idx] >= lim:
            t0, y0 = rows[i-1][0], rows[i-1][idx]
            t1, y1 = rows[i][0], rows[i][idx]
            return t0 + (lim - y0) / (y1 - y0) * (t1 - t0)
    return None

def at(idx, t):
    return next(r[idx] for r in rows if r[0] == t)

t_avg = crossing(4, LIM_AVG)          # 176.10 min
t_max = crossing(5, LIM_MAX)          # 130.9375 min
S = round(t_max)                      # governing (earlier) crossing, nearest min
t_avg_r = round(t_avg)

D = 118                               # min, certified D, RBFMT-25-0918 Sec 5.3
E = S - D                             # min, sign retained (VAL-002 Sec 3)
crit = 0.10 * D                       # min (VAL-002 Sec 5)
u_num, u_inp, u_exp = 4, 6, 5         # min (VAL-002 Sec 4 defaults)
u_val = math.sqrt(u_num**2 + u_inp**2 + u_exp**2)   # 8.775 min -> 9 min

print(f"initial ambient                = {AMB:.1f} deg C")
print(f"average limit (absolute)       = {LIM_AVG:.1f} deg C  (139 C deg rise)")
print(f"single-point limit (absolute)  = {LIM_MAX:.1f} deg C  (181 C deg rise)")
print(f"sim average-rise crossing      = {t_avg:.4f} min -> {t_avg_r} min")
print(f"sim single-point crossing      = {t_max:.4f} min -> {S} min  (GOVERNS)")
print(f"S = {S} min ; D = {D} min ; E = S - D = {E:+d} min")
trip_max = next(r[0] for r in rows if r[5] > LIM_MAX)
trip_avg = next(r[0] for r in rows if r[4] > LIM_AVG)
print(f"first samples ABOVE limits (not reported as crossings): single {trip_max:.0f} min, avg {trip_avg:.0f} min")
print(f"acceptance criterion 0.10*D    = {crit:.1f} min ; |E| <= criterion? {abs(E) <= crit}")
print(f"u_val = sqrt({u_num}^2+{u_inp}^2+{u_exp}^2) = {u_val:.4f} min -> +/-9 min (whole minutes)")
print(f"|E| <= u_val(9 min)?           {abs(E) <= 9}  -> resolved model error")
print(f"largest passing S = D + 0.10*D = {D + crit:.1f} min -> 129 min at whole-minute reporting")

# Diagnostic comparisons (memo Sec 8)
sep_test = 163 - 118                  # min, RBFMT-25-0918 Sec 5.1/5.2
sep_sim = t_avg_r - S                 # min
exc_test = 181 - 96                   # C deg, RBFMT-25-0918 Sec 5.2 (mean rise ~96 at 118 min)
exc_sim = at(5, S) - at(4, S)         # C deg, at sim governance t = 131 min
print(f"criterion separation: test {sep_test} min ; sim {sep_sim} min")
print(f"sim at governance t={S} min: max {at(5,S):.1f} deg C (rise {at(5,S)-AMB:.1f} C deg), "
      f"mean {at(4,S):.1f} deg C (rise {at(4,S)-AMB:.1f} C deg), excess {exc_sim:.1f} C deg")
print(f"test at governance t=118 min: single rise 181 C deg, mean rise ~96 C deg, excess ~{exc_test} C deg")

# Hypothetical, NOT adopted: client-amended D = 129 min (inadmissible per VAL-002 Sec 6)
print(f"hypothetical D=129 min: E = {S-129:+d} min ; criterion {0.10*129:.1f} min ; "
      f"|E|<=9 min? {abs(S-129) <= 9} ; 129 min >= 120-min rung (2-hour) -> rating action "
      f"only via Red Butte reissue + new Ironwood certification")

# --- Self-check against the Procedure Sec 8 published worked example ---
# Published: D=120 min, S=126 min -> E=+6 min; criterion 12 min; u_val +/-9 min; would validate.
Dx, Sx = 120, 126
Ex = Sx - Dx
assert Ex == 6 and abs(Ex) <= 0.10*Dx and abs(Ex) <= round(u_val)
print(f"worked-example self-check (VAL-002 Sec 8): E = {Ex:+d} min <= {0.10*Dx:.0f} min "
      f"and <= {round(u_val)} min -> would validate (matches published example)")

# --- Supporting checks cited in the memo ---
# E119 standard curve at 118 min (T = 20 deg C + 345*log10(8t+1), t in min):
T119 = 20 + 345*math.log10(8*118 + 1)
print(f"E119 curve at 118 min          = {T119:.1f} deg C (~1046); run exposed face "
      f"{at(1,118):.1f} deg C -> shortfall {T119-at(1,118):.1f} C deg (~40)")
# Puffing frequency, Modeling Std rev 4 Sec 4 (f = 1.5*D^-0.5 Hz, D in m):
f_p = 1.5*3.0**-0.5
print(f"puffing f (D=3.0 m)            = {f_p:.2f} Hz -> period {1/f_p:.2f} s (~1.15 s)")
# Wind-load sanity check, ASCE 7-22 Eq. 26.10-1 (SI), Kz=0.91, Kzt=Ke=1.0, V=96 mph:
V_si = 96*0.44704                     # m/s
q_z = 0.613*0.91*1.0*1.0*V_si**2      # Pa
p_ww = 0.85*0.8*q_z                   # Pa, Kd=0.85, Cp=0.8 (SOW Sec 3.2)
print(f"ASCE 7-22 q_z at h=6.4 m       = {q_z:.0f} Pa (basis memo: 21.5 psf ~ 1029 Pa); "
      f"windward Kd*Cp*q_z ~ {p_ww:.0f} Pa vs interim rollup 12.4 Pa (factor {p_ww/12.4:.0f})")
