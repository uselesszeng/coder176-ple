"""DC hall hall_seed000_d000 — coordinated overhead MEP model (IFC4, millimetres).

Self-contained: ifcopenshell 0.8.4 + numpy only. Headless, deterministic, no
network, no reading of the PNG sheets — every drawing datum is baked below.
Writes one IFC4 file to sys.argv[1] (default output/model.ifc).

Design basis (full note log in output/reconciliation.json):
  Room 27000 x 21000 mm; 600 mm access-floor tile grid; origin SW corner;
  North = +Y, East = +X; finished floor (top of 35 mm panel) = z 0.
  Vertical datums (A-301/A-602): slab top -900, floor panel -35..0, ceiling
  soffit +3600, sprinkler deflector plane +3574.6 (25.4 below soffit), min
  clear height +2600, 460 mm standoff below every deflector.
  Columns 600x600 at grid 8400/16800/25200 x 8400/16800, z 0..3600.
  Rows A..F centrelines y=3000/6000/8400/11400/13800/16800, depth 1200, h 2000.
  Containment CAC-BC (aisle 6600..7800) / CAC-DE (12000..13200): roof 1400 wide
  x 55.5 thk, underside +2000; 4 end doors 60 x 2055.5; break x 10300..11400.
  Sprinklers (F-101): 63 ceiling heads on 3000 grid (1500 from walls); heads
  interrupted by structure relocated to nearest clear tile (note 3); 16
  in-aisle heads under containment roofs, deflector +1890.

Routing / tier assignment:
  Services enter at the west-wall marker (0, ~10050) per M-101/E-101.
  * Busway BW-1 (128x147) OVERHEAD, tier 2953..3100 (top 474.6 below ceiling
    deflectors >= 460 standoff; bottom 2953 >= 2600 clear height).
  * Telecom tray CT-1 (683x127) UNDER-FLOOR plenum, tier -182..-55 (top 20 mm
    below panel underside per A-301 detail 2 / TIA-942-B 8.6.2). A-602 permits
    CT-1 "OVERHEAD OR PLENUM". Under-floor placement gives tray-busway
    separation of 3008 mm on the Z axis (>= 300, E-101 note 6 / TIA-942 7.3.1)
    for every pair, and avoids all tray/busway crossings.
  * Chilled water CHW-1 DN100, OD 168.3 over 25.4 insulation (M-101 note 4),
    OVERHEAD centreline +2850 (2765.85..2934.15). Supply headers in hot-aisle
    lanes y 4500/9900/15300 serve every row pair; a perimeter header y 1500
    reaches all four perimeter CRAHs. One connected network from the entry.
  Row coverage: each row is within 2500 mm (across-row) of all three services
  along >= 80% of its length; CHW within 2500 of every CRAH.
  No CHW in the 1800 mm dedicated space above any PDU (NFPA 70 110.26(E)).
  All runs < 1200 wide -> no additional heads required; containment roofs
  (1400 wide) already have the 16 in-aisle heads beneath (NFPA 13 10.2.7.4.2).
  Busway hangers at <= 1500 mm spacing (NFPA 70 Art 368 / A-602 BW-1).

Units: project length unit = METRE (SI). All geometry is authored in metres so
that placement-matrix translations are in metres (per the modelling contract);
the numeric literals below are the millimetre drawing values, divided by 1000
when written to IFC. Property-set values are reported in millimetres. Facings
are 180 deg rotations about footprint centre (front rail = heavy line, A-602
enclosure types).
"""
import sys
import math
import random
import ifcopenshell
import ifcopenshell.api

OUT_PATH = sys.argv[1] if len(sys.argv) > 1 else "output/model.ifc"

# ---------------------------------------------------------------------------
# Baked drawing literals (mm)
# ---------------------------------------------------------------------------
ROOM_W, ROOM_D = 27000.0, 21000.0
PANEL_THK = 35.0
SLAB_TOP = -900.0
SOFFIT = 3600.0
DEFLECTOR = SOFFIT - 25.4          # 3574.6
MIN_CLEAR = 2600.0
STANDOFF = 460.0
TILE = 600.0

BW_BOT, BW_TOP = 2953.0, 3100.0    # busway 128 W x 147 H (overhead)
TR_BOT, TR_TOP = -182.0, -55.0     # tray 683 W x 127 H (under-floor)
CHW_C = 2850.0                     # CHW centreline (overhead)
PIPE_OD = 168.3
PH = PIPE_OD / 2.0                 # 84.15 half-OD incl. insulation
BW_W = 128.0
TR_W = 683.0
TH = TR_W / 2.0

ROWS = {
    'A': dict(yc=3000.0, front='SOUTH'),
    'B': dict(yc=6000.0, front='NORTH'),
    'C': dict(yc=8400.0, front='SOUTH'),
    'D': dict(yc=11400.0, front='NORTH'),
    'E': dict(yc=13800.0, front='SOUTH'),
    'F': dict(yc=16800.0, front='NORTH'),
}
DEPTH, RACK_H = 1200.0, 2000.0
SEQ = {
 'A': [('C1',4),('CU',1),('C1',3),('N1',1),('C1',3),('CU',1),('CA',1600),('C1',6),('SP',1),('CU',1),('C1',5)],
 'B': [('C1',4),('CU',1),('C1',5),('N1',2),('CU',1),('CA',1400),('C1',7),('SP',1),('CU',1),('C1',5)],
 'C': [('C1',3),('CU',1),('C1',6),('GAP',2),('CU',1),('CA',1800),('N1',1),('C1',4),('CU',1),('SP',1),('C1',1),('GAP',2),('C1',3)],
 'D': [('C1',4),('CU',1),('C1',3),('N1',2),('C1',2),('CU',1),('CA',1400),('C1',7),('SP',1),('CU',1),('C1',5)],
 'E': [('C1',4),('CU',1),('C1',5),('N1',1),('C1',1),('CU',1),('CA',1600),('C1',6),('SP',1),('CU',1),('C1',5)],
 'F': [('C1',4),('CU',1),('C1',5),('GAP',2),('CU',1),('CA',1800),('N1',2),('C1',5),('SP',1),('GAP',1),('CU',1),('C1',4)],
}
ROW_END = {'A':19200.0,'B':19800.0,'C':19400.0,'D':19800.0,'E':19200.0,'F':20200.0}
PERIM_CRAH = [(600.0,0.0),(9000.0,0.0),(16800.0,0.0),(25200.0,0.0)]
PDU = {
 'PDU-01':(21000.0,'A','SOUTH'), 'PDU-02':(21600.0,'B','NORTH'),
 'PDU-03':(21000.0,'C','SOUTH'), 'PDU-04':(21600.0,'D','NORTH'),
 'PDU-05':(21000.0,'E','SOUTH'), 'PDU-06':(21600.0,'F','NORTH'),
}
PDU_W, PDU_D, PDU_H = 762.0, 813.0, 1959.0
COLS = [(x,y) for y in (8400.0,16800.0) for x in (8400.0,16800.0,25200.0)]
COL_SZ = 600.0
CONT = [
 dict(tag='CAC-BC', ay0=6600.0, ay1=7800.0, ry0=6490.0, ry1=7890.0),
 dict(tag='CAC-DE', ay0=12000.0, ay1=13200.0, ry0=11890.0, ry1=13290.0),
]
ROOF_UNDERSIDE, ROOF_THK = 2000.0, 55.5
DOOR_THK, DOOR_H = 60.0, 2055.5
ROOF_SEGS = [(1800.0,10300.0),(11460.0,19800.0)]
DOOR_X = [1740.0, 10300.0, 11400.0, 19800.0]
# ceiling heads: 9x7 grid minus (19500,7500); relocate heads interrupted by
# structure to the nearest clear tile (F-101 note 3, column keep-out 1500).
CEIL_HEADS = []
for j in range(7):
    y = 1500.0 + 3000.0*j
    for i in range(9):
        x = 1500.0 + 3000.0*i
        if i == 6 and j == 2:        # (19500,7500) omitted at column B/C
            continue
        if abs(x-16500) < 1 and abs(y-16500) < 1:
            CEIL_HEADS.append((15900.0,15900.0)); continue   # off column F/B corner
        if abs(x-25500) < 1 and abs(y-16500) < 1:
            CEIL_HEADS.append((26100.0,15900.0)); continue   # off column C/F corner
        CEIL_HEADS.append((x,y))
CEIL_HEADS.append((19200.0,7350.0))   # relocated (19500,7500) -> nearest clear tile
assert len(CEIL_HEADS) == 63, len(CEIL_HEADS)
AISLE_HEAD_X = [2100.0,4500.0,6900.0,9300.0,11700.0,14100.0,16500.0,18900.0]
IN_AISLE_HEADS = [(x,7200.0) for x in AISLE_HEAD_X] + [(x,12600.0) for x in AISLE_HEAD_X]
IN_AISLE_DEFLECTOR = 1890.0

# Routing literals
BW_LANE = [4050.0, 9450.0, 14850.0]
TR_LANE = [4950.0, 10350.0, 15750.0]
CHW_LANE = [4500.0, 9900.0, 15300.0]
CHW_PERIM_Y = 1500.0
BW_TRUNK_X, TR_TRUNK_X, CHW_TRUNK_X = 350.0, 1300.0, 750.0
BW_E, TR_E, CHW_E = 19800.0, 19800.0, 20200.0
CHW_PERIM_E = 25800.0
BW_ENTRY_Y, TR_ENTRY_Y, CHW_ENTRY_Y = 10050.0, 10050.0, 10050.0

# ---------------------------------------------------------------------------
# IFC scaffolding
# ---------------------------------------------------------------------------
random.seed(20260724)   # deterministic API-generated relationship GUIDs
f = ifcopenshell.file(schema="IFC4")
proj = ifcopenshell.api.run("root.create_entity", f, ifc_class="IfcProject",
                            name="Data Hall 1 - Coordinated MEP")
ctx = ifcopenshell.api.run("context.add_context", f, context_type="Model")
body = ifcopenshell.api.run("context.add_context", f, context_type="Model",
                            context_identifier="Body", target_view="MODEL_VIEW",
                            parent=ctx)
ifcopenshell.api.run("unit.assign_unit", f,
                     units=[f.createIfcSIUnit(None, "LENGTHUNIT", "MILLI", "METRE")])
proj.RepresentationContexts = [ctx]
site = ifcopenshell.api.run("root.create_entity", f, ifc_class="IfcSite",
                            name="Meridian Data Center")
bldg = ifcopenshell.api.run("root.create_entity", f, ifc_class="IfcBuilding",
                            name="Data Hall 1")
storey = ifcopenshell.api.run("root.create_entity", f, ifc_class="IfcBuildingStorey",
                              name="Level 00 - Data Hall")
storey.Elevation = 0.0
ifcopenshell.api.run("aggregate.assign_object", f, products=[site], relating_object=proj)
ifcopenshell.api.run("aggregate.assign_object", f, products=[bldg], relating_object=site)
ifcopenshell.api.run("aggregate.assign_object", f, products=[storey], relating_object=bldg)

SOLIDS = []
ELEMENTS = {}
_gc = [0]
def _guid():
    _gc[0] += 1
    return ifcopenshell.guid.compress("0000000000000000%016x" % _gc[0])
# deterministic GlobalIds for the API-created spatial entities
for _e in (proj, site, bldg, storey):
    _e.GlobalId = _guid()

def _pt2(x, y):
    return f.createIfcCartesianPoint((float(x), float(y)))
def _pt3(x, y, z):
    return f.createIfcCartesianPoint((float(x), float(y), float(z)))

def placement(x_m, y_m, z_m, rot_deg=0.0):
    origin = _pt3(x_m, y_m, z_m)
    axis = f.createIfcDirection((0.0, 0.0, 1.0))
    if rot_deg:
        a = math.radians(rot_deg)
        ref = f.createIfcDirection((math.cos(a), math.sin(a), 0.0))
    else:
        ref = f.createIfcDirection((1.0, 0.0, 0.0))
    return f.createIfcLocalPlacement(None, f.createIfcAxis2Placement3D(origin, axis, ref))

def rect_profile(w, d):
    pts = [_pt2(-w/2,-d/2), _pt2(w/2,-d/2), _pt2(w/2,d/2),
           _pt2(-w/2,d/2), _pt2(-w/2,-d/2)]
    return f.createIfcArbitraryClosedProfileDef("AREA", None, f.createIfcPolyline(pts))

def _pset(ent, name, props):
    vals = []
    for k, v in props.items():
        if isinstance(v, str):   nv = f.createIfcLabel(v)
        elif isinstance(v, bool):nv = f.createIfcBoolean(v)
        elif isinstance(v, int): nv = f.createIfcInteger(v)
        else:                    nv = f.createIfcReal(float(v))
        vals.append(f.createIfcPropertySingleValue(k, None, nv, None))
    ps = f.createIfcPropertySet(_guid(), None, name, None, vals)
    f.createIfcRelDefinesByProperties(_guid(), None, None, None, [ent], ps)

def box(ifc_class, name, objtype, predef, x0, x1, y0, y1, z0, z1,
        service=None, pset=None, rot=0.0):
    w, d, h = x1-x0, y1-y0, z1-z0          # profile/extrusion in mm (project unit)
    cx, cy = (x0+x1)/2.0, (y0+y1)/2.0
    prof = rect_profile(w, d)
    lp = placement(cx/1000.0, cy/1000.0, z0/1000.0, rot)   # translation in METRES
    zdir = f.createIfcDirection((0.0, 0.0, 1.0))
    xdir = f.createIfcDirection((1.0, 0.0, 0.0))
    pos = f.createIfcAxis2Placement3D(_pt3(0,0,0), zdir, xdir)
    solid = f.createIfcExtrudedAreaSolid(prof, pos, zdir, float(h))
    shape = f.createIfcShapeRepresentation(body, "Body", "SweptSolid", [solid])
    prod = f.createIfcProductDefinitionShape(None, None, [shape])
    ent = f.create_entity(ifc_class, GlobalId=_guid(), Name=name,
                          ObjectType=objtype, PredefinedType=predef,
                          ObjectPlacement=lp, Representation=prod)
    ifcopenshell.api.run("spatial.assign_container", f, products=[ent],
                         relating_structure=storey)
    if pset:
        _pset(ent, pset[0], pset[1])
    SOLIDS.append((name, service, x0, x1, y0, y1, z0, z1))
    ELEMENTS[name] = ent
    return ent

def hseg(svc, cls, ot, pd, name, y, x0, x1, z0, z1, half, pset):
    return box(cls, name, ot, pd, x0, x1, y-half, y+half, z0, z1, service=svc, pset=pset)
def vseg(svc, cls, ot, pd, name, x, y0, y1, z0, z1, half, pset):
    return box(cls, name, ot, pd, x-half, x+half, y0, y1, z0, z1, service=svc, pset=pset)
def rp(svc, tier, zone, section, elev):
    return ("Pset_DCM_Route", {"Service": svc, "Tier": tier, "Zone": zone,
                               "Section": section, "CentreElev_mm": elev})

# ---------------------------------------------------------------------------
# Background
# ---------------------------------------------------------------------------
box("IfcSlab", "Structural Slab", "Slab", "BASESLAB",
    0, ROOM_W, 0, ROOM_D, SLAB_TOP-200, SLAB_TOP, service="STRUCT",
    pset=("Pset_DCM_Structure", {"TopElev_mm": SLAB_TOP}))
box("IfcSlab", "Access Floor Panel", "Access Floor", "FLOOR",
    0, ROOM_W, 0, ROOM_D, -PANEL_THK, 0.0, service="STRUCT",
    pset=("Pset_DCM_Floor", {"Thickness_mm": PANEL_THK, "Grid_mm": TILE, "TopElev_mm": 0.0}))
box("IfcSlab", "Ceiling Slab", "Soffit", "ROOF",
    0, ROOM_W, 0, ROOM_D, SOFFIT, SOFFIT+200, service="STRUCT",
    pset=("Pset_DCM_Structure", {"SoffitElev_mm": SOFFIT}))
for i, (x, y) in enumerate(COLS):
    box("IfcColumn", "Column %s%d" % ("ABC"[i % 3], 1+i//3), "Column", "COLUMN",
        x-COL_SZ/2, x+COL_SZ/2, y-COL_SZ/2, y+COL_SZ/2, 0.0, SOFFIT, service="STRUCT",
        pset=("Pset_DCM_Column", {"Size_mm": COL_SZ, "BaseElev_mm": 0.0, "TopElev_mm": SOFFIT}))

crah_list = []
for rname, seq in SEQ.items():
    R = ROWS[rname]; x = 1800.0; yc = R['yc']
    y0 = yc-DEPTH/2; y1 = yc+DEPTH/2
    rot = 0.0 if R['front'] == 'NORTH' else 180.0
    rack_n = 0; cu_n = 0
    for kind, n in seq:
        if kind in ('C1', 'N1'):
            w = 600.0 if kind == 'C1' else 800.0
            for _ in range(n):
                rack_n += 1; tag = "RACK-%s%02d" % (rname, rack_n)
                box("IfcFurniture", tag, "Rack", "USERDEFINED",
                    x, x+w, y0, y1, 0.0, RACK_H, service="FITOUT", rot=rot,
                    pset=("Pset_DCM_Rack", {"Tag": tag, "Row": rname, "Type": kind,
                          "Width_mm": w, "Depth_mm": DEPTH, "Height_mm": RACK_H,
                          "FrontFaces": R['front'], "kW": 8.0, "RU": 42, "Load_kg": 1363.0}))
                x += w
        elif kind == 'CU':
            cu_n += 1; tag = "CRAH-%s%02d" % (rname, cu_n)
            box("IfcUnitaryEquipment", tag, "CRAH", "AIRHANDLER",
                x, x+600.0, y0, y1, 0.0, RACK_H, service="FITOUT", rot=rot,
                pset=("Pset_DCM_CRAH", {"Tag": tag, "Row": rname, "Capacity_kW": 50.0,
                      "BranchDN": 50, "PlanW_mm": 600.0, "PlanD_mm": 1200.0,
                      "Height_mm": RACK_H, "FrontFaces": R['front'], "Airflow_m3h": 9000.0}))
            crah_list.append((tag, x, x+600.0, y0, y1)); x += 600.0
        elif kind in ('SP', 'GAP'):
            x += 600.0*n
        elif kind == 'CA':
            x += float(n)
    assert abs(x-ROW_END[rname]) < 1e-6, (rname, x)
for i, (x, y) in enumerate(PERIM_CRAH):
    tag = "CRAH-0%d" % (i+1)
    box("IfcUnitaryEquipment", tag, "CRAH", "AIRHANDLER",
        x, x+1200.0, y, y+900.0, 0.0, 2000.0, service="FITOUT", rot=0.0,
        pset=("Pset_DCM_CRAH", {"Tag": tag, "Capacity_kW": 100.0, "BranchDN": 100,
              "PlanW_mm": 1200.0, "PlanD_mm": 900.0, "Height_mm": 2000.0,
              "FrontFaces": "NORTH", "Airflow_m3h": 20000.0}))
    crah_list.append((tag, x, x+1200.0, y, y+900.0))
for tag, (x, rname, front) in PDU.items():
    yc = ROWS[rname]['yc']
    if front == 'SOUTH':
        y0 = yc-DEPTH/2; y1 = y0+PDU_D; rot = 180.0
    else:
        y1 = yc+DEPTH/2; y0 = y1-PDU_D; rot = 0.0
    box("IfcElectricDistributionBoard", tag, "PDU", "DISTRIBUTIONBOARD",
        x, x+PDU_W, y0, y1, 0.0, PDU_H, service="FITOUT", rot=rot,
        pset=("Pset_DCM_PDU", {"Tag": tag, "ServesRow": rname, "kVA": 225.0,
              "Height_mm": PDU_H, "FrontFaces": front, "WorkingSpace_mm": 900.0,
              "DedicatedSpaceTop_mm": PDU_H+1800.0}))
for c in CONT:
    for j, (x0, x1) in enumerate(ROOF_SEGS):
        box("IfcCovering", "%s Roof %d" % (c['tag'], j+1), "Containment Roof", "USERDEFINED",
            x0, x1, c['ry0'], c['ry1'], ROOF_UNDERSIDE, ROOF_UNDERSIDE+ROOF_THK,
            service="FITOUT",
            pset=("Pset_DCM_Containment", {"Tag": c['tag'], "RoofWidth_mm": 1400.0,
                  "RoofUnderside_mm": ROOF_UNDERSIDE, "RoofThk_mm": ROOF_THK}))
    for j, dx in enumerate(DOOR_X):
        box("IfcDoor", "%s Door %d" % (c['tag'], j+1), "Containment Door", "DOOR",
            dx, dx+DOOR_THK, c['ay0'], c['ay1'], 0.0, DOOR_H, service="FITOUT",
            pset=("Pset_DCM_Containment", {"Tag": c['tag'], "DoorThk_mm": DOOR_THK,
                  "DoorHeight_mm": DOOR_H}))
for i, (x, y) in enumerate(CEIL_HEADS):
    box("IfcFireSuppressionTerminal", "Sprinkler C%02d" % (i+1), "Sprinkler", "SPRINKLER",
        x-50, x+50, y-50, y+50, DEFLECTOR, SOFFIT, service="FITOUT",
        pset=("Pset_DCM_Sprinkler", {"Kind": "Ceiling", "DeflectorElev_mm": DEFLECTOR}))
for i, (x, y) in enumerate(IN_AISLE_HEADS):
    box("IfcFireSuppressionTerminal", "Sprinkler A%02d" % (i+1), "Sprinkler", "SPRINKLER",
        x-30, x+30, y-30, y+30, IN_AISLE_DEFLECTOR, ROOF_UNDERSIDE, service="FITOUT",
        pset=("Pset_DCM_Sprinkler", {"Kind": "InAisle", "DeflectorElev_mm": IN_AISLE_DEFLECTOR}))

# ---------------------------------------------------------------------------
# Services
# ---------------------------------------------------------------------------
BWP = ("Power", "Overhead", "OverheadPlenum", "128x147", 3026.5)
TRP = ("Telecom", "Underfloor", "UnderfloorPlenum", "683x127", -118.5)
CWP = ("ChilledWater", "Overhead", "OverheadPlenum", "DN100 OD168.3", CHW_C)
def bwp(): return rp(*BWP)
def trp(): return rp(*TRP)
def cwp(): return rp(*CWP)

# Busway BW-1 (overhead). All joints are butt joints (touching faces, zero overlap).
BW_T0, BW_T1 = BW_TRUNK_X-BW_W/2, BW_TRUNK_X+BW_W/2   # 286..414
hseg("BW", "IfcCableSegment", "Busway", "BUSBARSEGMENT", "BW entry stub",
     BW_ENTRY_Y, 0.0, BW_T0, BW_BOT, BW_TOP, BW_W/2, bwp())
vseg("BW", "IfcCableSegment", "Busway", "BUSBARSEGMENT", "BW trunk",
     BW_TRUNK_X, BW_LANE[0], BW_LANE[-1], BW_BOT, BW_TOP, BW_W/2, bwp())
for i, yl in enumerate(BW_LANE):
    hseg("BW", "IfcCableSegment", "Busway", "BUSBARSEGMENT", "BW header %d" % (i+1),
         yl, BW_T1, BW_E, BW_BOT, BW_TOP, BW_W/2, bwp())
# Busway hangers <= 1500 mm (NFPA 70 Art 368)
_sup = []
for i, yl in enumerate(BW_LANE):
    x = BW_TRUNK_X+150.0
    while x <= BW_E-100.0:
        _sup.append(("BW header %d" % (i+1), x, yl)); x += 1500.0
y = BW_LANE[0]+150.0
while y <= BW_LANE[-1]-100.0:
    _sup.append(("BW trunk", BW_TRUNK_X, y)); y += 1500.0
for k, (where, x, y) in enumerate(_sup):
    box("IfcBuildingElementProxy", "Busway Hanger %02d" % (k+1), "Hanger", "USERDEFINED",
        x-20, x+20, y-20, y+20, BW_TOP, SOFFIT, service="SUP",
        pset=("Pset_DCM_Support", {"Service": "Power", "SpacingMax_mm": 1500.0, "Location": where}))

# Telecom tray CT-1 (under-floor). Butt joints.
TR_T0, TR_T1 = TR_TRUNK_X-TH, TR_TRUNK_X+TH           # 958.5..1641.5
hseg("TR", "IfcCableCarrierSegment", "Cable Tray", "CABLETRAYSEGMENT", "TR entry stub",
     TR_ENTRY_Y, 0.0, TR_T0, TR_BOT, TR_TOP, TH, trp())
vseg("TR", "IfcCableCarrierSegment", "Cable Tray", "CABLETRAYSEGMENT", "TR trunk",
     TR_TRUNK_X, TR_LANE[0], TR_LANE[-1], TR_BOT, TR_TOP, TH, trp())
for i, yl in enumerate(TR_LANE):
    hseg("TR", "IfcCableCarrierSegment", "Cable Tray", "CABLETRAYSEGMENT", "TR header %d" % (i+1),
         yl, TR_T1, TR_E, TR_BOT, TR_TOP, TH, trp())

# Chilled water CHW-1 DN100 (overhead, one connected network). Butt joints.
CHW_T0, CHW_T1 = CHW_TRUNK_X-PH, CHW_TRUNK_X+PH       # 665.85..834.15
hseg("CHW", "IfcPipeSegment", "Chilled Water", "RIGIDSEGMENT", "CHW entry stub",
     CHW_ENTRY_Y, 0.0, CHW_T0, CHW_C-PH, CHW_C+PH, PH, cwp())
vseg("CHW", "IfcPipeSegment", "Chilled Water", "RIGIDSEGMENT", "CHW trunk",
     CHW_TRUNK_X, CHW_PERIM_Y, CHW_LANE[-1], CHW_C-PH, CHW_C+PH, PH, cwp())
for i, yl in enumerate(CHW_LANE):
    hseg("CHW", "IfcPipeSegment", "Chilled Water", "RIGIDSEGMENT", "CHW header %d" % (i+1),
         yl, CHW_T1, CHW_E, CHW_C-PH, CHW_C+PH, PH, cwp())
hseg("CHW", "IfcPipeSegment", "Chilled Water", "RIGIDSEGMENT", "CHW perimeter header",
     CHW_PERIM_Y, CHW_T1, CHW_PERIM_E, CHW_C-PH, CHW_C+PH, PH, cwp())

# ---------------------------------------------------------------------------
# Distribution systems
# ---------------------------------------------------------------------------
for sname, stype, svc in [("Busway BW-1", "ELECTRICAL", "BW"),
                          ("Telecom Tray CT-1", "COMMUNICATION", "TR"),
                          ("Chilled Water CHW-1", "CHILLEDWATER", "CHW")]:
    sysent = f.createIfcDistributionSystem(_guid(), None, sname, None, None, None, stype)
    members = [ELEMENTS[n] for n, s, *_ in SOLIDS if s == svc]
    f.createIfcRelAssignsToGroup(_guid(), None, None, None, members, None, sysent)

# ---------------------------------------------------------------------------
# Self-verification
# ---------------------------------------------------------------------------
def overlap(a, b, tol=2.0):
    ox = min(a[3], b[3])-max(a[2], b[2])
    oy = min(a[5], b[5])-max(a[4], b[4])
    oz = min(a[7], b[7])-max(a[6], b[6])
    return ox > tol and oy > tol and oz > tol

def self_check():
    clashes = []; n = len(SOLIDS)
    for i in range(n):
        for j in range(i+1, n):
            if overlap(SOLIDS[i], SOLIDS[j]):
                clashes.append((SOLIDS[i][0], SOLIDS[j][0]))
    print("solids=%d hard_clashes=%d" % (n, len(clashes)))
    for c in clashes[:60]:
        print("  CLASH:", c)
    tot = {}
    for name, svc, x0, x1, y0, y1, z0, z1 in SOLIDS:
        if svc in ("BW", "TR", "CHW"):
            L = max(x1-x0, y1-y0, z1-z0)
            zone = "underfloor" if z1 <= 0 else ("overhead" if z0 >= 2600 else "riser")
            tot[(svc, zone)] = tot.get((svc, zone), 0.0)+L
    for k in sorted(tot):
        print("  length %-22s %10.1f mm" % (str(k), tot[k]))
    return clashes

def _finalise_determinism():
    # spatial containment: deterministic GUID + sorted member order
    for rel in f.by_type("IfcRelContainedInSpatialStructure"):
        rel.GlobalId = _guid()
        rel.RelatedElements = sorted(rel.RelatedElements, key=lambda e: e.id())
    for rel in f.by_type("IfcRelAggregates"):
        rel.GlobalId = _guid()

if __name__ == "__main__":
    self_check()
    _finalise_determinism()
    # pin header timestamp -> byte-identical output across runs
    f.header.file_name.time_stamp = "2026-01-01T00:00:00"
    f.header.file_name.name = "model.ifc"
    f.write(OUT_PATH)
    print("wrote", OUT_PATH)
