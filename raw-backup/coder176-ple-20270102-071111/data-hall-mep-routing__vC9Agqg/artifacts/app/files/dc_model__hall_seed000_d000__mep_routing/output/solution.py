#!/usr/bin/env python3
"""Coordinated overhead MEP model for Data Hall 1 (dc_model hall_seed000_d000).

Self-contained: ifcopenshell 0.8.4 + numpy only. Deterministic, headless, no network,
no reading of the PNG drawing sheets -- every dimension below is baked in as a literal
transcribed from the seven-sheet set (A-101, A-301, A-601, A-602, M-101, E-101, F-101).

Units: project MILLIMETRE. IFC placement-matrix translations are in METRES (mm/1000).
Coordinate origin: SW corner of the room at finished floor (FF = +/-0). +X east, +Y north, +Z up.

Writes one IFC4 file to sys.argv[1] (default output/model.ifc).
"""
import sys
import os
import math
import uuid
import numpy as np
import ifcopenshell
import ifcopenshell.guid

OUT_PATH = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "model.ifc")

# ----------------------------------------------------------------------------
# Baked design literals (mm) -- transcribed from the drawing set
# ----------------------------------------------------------------------------
ROOM_X = 27000.0
ROOM_Y = 21000.0
SOFFIT = 3600.0            # ceiling slab soffit (A-301)
SLAB_TOP = -900.0          # top of structural slab (A-301 / A-602)
PANEL_THK = 35.0           # access-floor panel (A-301 detail 2)
FF = 0.0
CLEAR_HEIGHT = 2600.0      # ANSI/TIA-942 min clear height (A-602)
DEFLECTOR_CEIL = SOFFIT - 25.4   # 3574.6 sprinkler deflector plane (A-301)
STANDOFF = 460.0           # clear below every deflector (A-602 / F-101)
DEFLECTOR_INAISLE = 1890.0 # in-aisle head (A-301 detail 3)
CAB_H = 2000.0
CAB_DEPTH = 1200.0
C1_W = 600.0
N1_W = 800.0
COL_SIZE = 600.0
CONT_ROOF_UNDERSIDE = 2000.0
CONT_ROOF_THK = 55.5
CONT_ROOF_W = 1400.0
PDU_W = 762.0
PDU_D = 813.0
PDU_H = 1959.0
PDU_WORK = 900.0
PDU_DEDICATED = 1800.0     # dedicated electrical space above PDU (E-101 note 7)
TRAY_W = 683.0
TRAY_H = 127.0
BUS_W = 128.0
BUS_H = 147.0
CHW_OD = 114.3
CHW_INSUL = 25.0
CHW_CLASH_OD = 168.3       # outside dia over insulation (M-101 note 4) -- used for clash
SEP_TRAY_BUS = 300.0       # ANSI/TIA-942 7.3.1 Table 2 (E-101 note 6)

# Row centreline Y (A-101 left chain, cumulative from south)
ROW_Y = {'A': 3000.0, 'B': 6000.0, 'C': 8400.0, 'D': 11400.0, 'E': 13800.0, 'F': 16800.0}
ROW_FRONT = {'A': 'S', 'B': 'N', 'C': 'S', 'D': 'N', 'E': 'S', 'F': 'N'}
# Row bay sequences west->east (A-601). C1=600 cabinet, N1=800 distributor cabinet,
# CU=in-row CRAH bay (600), SP=spare (empty), CA=cross-aisle gap, n-600 = n empty 600 bays.
ROW_BAYS = {
    'A': [('4C1', 2400), ('CU', 600), ('3C1', 1800), ('N1', 800), ('3C1', 1800), ('CU', 600),
          ('CA', 1600), ('6C1', 3600), ('SP', 600), ('CU', 600), ('5C1', 3000)],
    'B': [('4C1', 2400), ('CU', 600), ('5C1', 3000), ('2N1', 1600), ('CU', 600), ('CA', 1400),
          ('7C1', 4200), ('SP', 600), ('CU', 600), ('5C1', 3000)],
    'C': [('3C1', 1800), ('CU', 600), ('6C1', 3600), ('2-600', 1200), ('CU', 600), ('CA', 1800),
          ('N1', 800), ('4C1', 2400), ('CU', 600), ('SP', 600), ('C1', 600), ('2-600', 1200), ('3C1', 1800)],
    'D': [('4C1', 2400), ('CU', 600), ('3C1', 1800), ('2N1', 1600), ('2C1', 1200), ('CU', 600),
          ('CA', 1400), ('7C1', 4200), ('SP', 600), ('CU', 600), ('5C1', 3000)],
    'E': [('4C1', 2400), ('CU', 600), ('5C1', 3000), ('N1', 800), ('C1', 600), ('CU', 600),
          ('CA', 1600), ('6C1', 3600), ('SP', 600), ('CU', 600), ('5C1', 3000)],
    'F': [('4C1', 2400), ('CU', 600), ('5C1', 3000), ('2-600', 1200), ('CU', 600), ('CA', 1800),
          ('2N1', 1600), ('5C1', 3000), ('SP', 600), ('-600', 600), ('CU', 600), ('4C1', 2400)],
}
ROW_START_X = 1800.0
ROW_END_X = {'A': 19200.0, 'B': 19800.0, 'C': 19400.0, 'D': 19800.0, 'E': 19200.0, 'F': 20200.0}
CROSS_AISLE = (10200.0, 11400.0)   # ANSI/BICSI 002 cross aisle (A-101 note 5)

# Structural columns 600x600, FF to soffit (A-101 grid A/B/C x 1/2)
COLUMNS = [(8400.0, 8400.0), (16800.0, 8400.0), (25200.0, 8400.0),
           (8400.0, 16800.0), (16800.0, 16800.0), (25200.0, 16800.0)]

# Perimeter CRAH 1200x900x2000, face NORTH, tiles B01/P01/AC01/AQ01 (A-601 + A-101 plan; AQ = col 42 = x25200)
PERIM_CRAH = [('CRAH-01', 600.0), ('CRAH-02', 9000.0), ('CRAH-03', 16800.0), ('CRAH-04', 25200.0)]
PERIM_CRAH_W = 1200.0
PERIM_CRAH_D = 900.0

# PDU plan positions (A-101 governs location per A-601 note 1; front flush per A-101 note 8)
# (tag, serves row, centre X, front faces)
PDUS = [('PDU-01', 'A', 21420.0, 'S'), ('PDU-02', 'B', 21990.0, 'N'),
        ('PDU-03', 'C', 21600.0, 'S'), ('PDU-04', 'D', 21990.0, 'N'),
        ('PDU-05', 'E', 21420.0, 'S'), ('PDU-06', 'F', 22410.0, 'N')]

# Containment aisles: (tag, rows, aisle centre Y)
CONTAINMENT = [('CAC-BC', ('B', 'C'), 7200.0), ('CAC-DE', ('D', 'E'), 12600.0)]
CONT_WEST = (1800.0, 10200.0)
CONT_EAST = (11400.0, 19800.0)

# Sprinkler heads (F-101): 63 ceiling on 3000 grid (1500 from wall), 16 in-aisle under roofs
CEIL_HEADS = [(1500.0 + 3000.0 * i, 1500.0 + 3000.0 * j) for j in range(7) for i in range(9)]
INAISLE_HEAD_X = [2300.0, 4775.0, 7245.0, 9710.0, 11915.0, 14380.0, 16850.0, 19325.0]
INAISLE_HEADS = [(x, 7200.0) for x in INAISLE_HEAD_X] + [(x, 12600.0) for x in INAISLE_HEAD_X]

# Service entries at west wall (M-101 / E-101), y ~ 9900
ENTRY = (0.0, 9900.0)

# ----------------------------------------------------------------------------
# Routing design
#   tray   UNDER-FLOOR plenum z -187..-60 (top 25 below panel underside -35, >=20 per
#          A-301 note 3 / ANSI/TIA-942-B 6.6.2; A-602 permits OVERHEAD OR PLENUM).
#          Headers Y 4500/9900/15300, trunk X 20200, entry riser along west wall X0.
#          Enters through the west wall below the floor -- no slab penetration.
#          Z gap to busway >= 2990 mm => 300 mm tray-busway rule satisfied on EVERY
#          pair under any reading (overhead a shared-entry crossing could only reach
#          240.6 mm: 127+147+300=574 > 514.6 band).
#   CHW    z 2750..2918   headers Y 4500/9900/15300   trunk X 10800 (cross aisle)
#                         + perimeter header Y 450 (serves the 4 perimeter CRAHs)
#   busway z 2930..3077   headers Y 5300/10700/16100  trunk X 900 (west service strip)
# Row pairs (A,B),(C,D),(E,F): headers at pair midpoints 4500/9900/15300 (tray, CHW)
# and 5300/10700/16100 (busway) -- every row served at 1500 mm lateral offset.
# CHW entry merges into its CD header (Y9900); busway entry stub east to its trunk.
# ----------------------------------------------------------------------------
TRAY_Z0, TRAY_Z1 = -187.0, -60.0
CHW_ZC = 2834.0
BUS_Z0, BUS_Z1 = 2930.0, 3077.0

# Each route segment: (x0,y0,x1,y1,z0,z1) axis-aligned box; centreline horizontal.
def segs_tray():
    s = []
    # under-floor trunk N-S in east strip (just east of the longest row end 20200)
    s.append((20200.0, 4500.0, 20200.0, 15300.0, TRAY_Z0, TRAY_Z1))
    # under-floor headers E-W
    s.append((0.0, 4500.0, 20200.0, 4500.0, TRAY_Z0, TRAY_Z1))
    s.append((1800.0, 9900.0, 20200.0, 9900.0, TRAY_Z0, TRAY_Z1))
    s.append((1800.0, 15300.0, 20200.0, 15300.0, TRAY_Z0, TRAY_Z1))
    # entry riser along the west wall from the entry (0,9900) south to header AB
    s.append((0.0, 4500.0, 0.0, 9900.0, TRAY_Z0, TRAY_Z1))
    return s

def segs_bus():
    s = []
    s.append((900.0, 5300.0, 900.0, 16100.0, BUS_Z0, BUS_Z1))          # trunk (west strip)
    s.append((900.0, 5300.0, 19800.0, 5300.0, BUS_Z0, BUS_Z1))         # header AB
    s.append((900.0, 10700.0, 19800.0, 10700.0, BUS_Z0, BUS_Z1))       # header CD
    s.append((900.0, 16100.0, 20200.0, 16100.0, BUS_Z0, BUS_Z1))       # header EF
    s.append((0.0, 9900.0, 900.0, 9900.0, BUS_Z0, BUS_Z1))             # entry stub to trunk
    return s

def segs_chw():
    s = []
    r = CHW_CLASH_OD / 2.0
    z0, z1 = CHW_ZC - r, CHW_ZC + r
    s.append((10800.0, 450.0, 10800.0, 15300.0, z0, z1))               # trunk (cross aisle)
    s.append((1800.0, 4500.0, 19800.0, 4500.0, z0, z1))                # header AB
    s.append((0.0, 9900.0, 19800.0, 9900.0, z0, z1))                   # header CD (entry merged)
    s.append((1800.0, 15300.0, 20200.0, 15300.0, z0, z1))              # header EF
    s.append((2600.0, 450.0, 24400.0, 450.0, z0, z1))                  # perimeter header
    return s

# ----------------------------------------------------------------------------
# IFC helpers
# ----------------------------------------------------------------------------
f = ifcopenshell.file(schema="IFC4")

_GUID_NS = uuid.UUID("6ba7b810-9dad-11d1-80b4-00c04fd430c8")
_guid_counter = [0]
def guid():
    # deterministic GUID (uuid5 over a fixed namespace + counter) so repeated runs are identical
    _guid_counter[0] += 1
    return ifcopenshell.guid.compress(uuid.uuid5(_GUID_NS, f"dc_model_hall_seed000_d000_{_guid_counter[0]}").hex)

# Owner history
person = f.create_entity("IfcPerson", Identification="MEP-COORD", FamilyName="Coordinator")
org = f.create_entity("IfcOrganization", Identification="DC", Name="MEP Coordination")
pando = f.create_entity("IfcPersonAndOrganization", ThePerson=person, TheOrganization=org)
app = f.create_entity("IfcApplication", ApplicationDeveloper=org, Version="1.0",
                      ApplicationFullName="dc_model hall_seed000_d000", ApplicationIdentifier="dc_model")
owner = f.create_entity("IfcOwnerHistory", OwningUser=pando, OwningApplication=app,
                        ChangeAction="ADDED", CreationDate=1767225600, LastModifiedDate=1767225600)

# Units: millimetre length, square metre area, cubic metre volume, degree plane angle
unit_len = f.create_entity("IfcSIUnit", UnitType="LENGTHUNIT", Name="METRE", Prefix="MILLI")
unit_area = f.create_entity("IfcSIUnit", UnitType="AREAUNIT", Name="SQUARE_METRE")
unit_vol = f.create_entity("IfcSIUnit", UnitType="VOLUMEUNIT", Name="CUBIC_METRE")
unit_ang = f.create_entity("IfcSIUnit", UnitType="PLANEANGLEUNIT", Name="RADIAN")
units = f.create_entity("IfcUnitAssignment", Units=[unit_len, unit_area, unit_vol, unit_ang])

# Geometric representation context (3D model, mm)
ctx = f.create_entity("IfcGeometricRepresentationContext", ContextIdentifier="Model",
                      ContextType="Model", CoordinateSpaceDimension=3, Precision=1e-5,
                      WorldCoordinateSystem=f.create_entity("IfcAxis2Placement3D",
                          Location=f.create_entity("IfcCartesianPoint", Coordinates=(0.0, 0.0, 0.0))),
                      TrueNorth=f.create_entity("IfcDirection", DirectionRatios=(0.0, 1.0)))
subctx = f.create_entity("IfcGeometricRepresentationSubContext", ContextIdentifier="Body",
                         ContextType="Model", ParentContext=ctx, TargetView="MODEL_VIEW")

# Spatial structure
project = f.create_entity("IfcProject", GlobalId=guid(), OwnerHistory=owner,
                          Name="Data Hall 1 MEP Coordination", RepresentationContexts=[ctx], UnitsInContext=units)
site = f.create_entity("IfcSite", GlobalId=guid(), OwnerHistory=owner, Name="Meridian Data Center",
                       CompositionType="ELEMENT")
building = f.create_entity("IfcBuilding", GlobalId=guid(), OwnerHistory=owner, Name="Data Hall 1",
                           CompositionType="ELEMENT")
storey = f.create_entity("IfcBuildingStorey", GlobalId=guid(), OwnerHistory=owner,
                         Name="Data Hall 1 - Floor", Elevation=0.0, CompositionType="ELEMENT")
f.create_entity("IfcRelAggregates", GlobalId=guid(), OwnerHistory=owner,
                RelatingObject=project, RelatedObjects=[site])
f.create_entity("IfcRelAggregates", GlobalId=guid(), OwnerHistory=owner,
                RelatingObject=site, RelatedObjects=[building])
f.create_entity("IfcRelAggregates", GlobalId=guid(), OwnerHistory=owner,
                RelatingObject=building, RelatedObjects=[storey])

contained = []   # elements contained in storey

def placement(x_mm, y_mm, z_mm, rot_deg=0.0, cx_mm=0.0, cy_mm=0.0):
    """Local placement. rot_deg rotates about Z through footprint centre (cx,cy) then translates.
    Translations in METRES."""
    if rot_deg:
        # axis placement with rotation; location is the footprint centre in metres
        axis = f.create_entity("IfcAxis2Placement3D",
            Location=f.create_entity("IfcCartesianPoint",
                Coordinates=(cx_mm / 1000.0, cy_mm / 1000.0, z_mm / 1000.0)),
            Axis=f.create_entity("IfcDirection", DirectionRatios=(0.0, 0.0, 1.0)),
            RefDirection=f.create_entity("IfcDirection",
                DirectionRatios=(math.cos(math.radians(rot_deg)), math.sin(math.radians(rot_deg)), 0.0)))
    else:
        axis = f.create_entity("IfcAxis2Placement3D",
            Location=f.create_entity("IfcCartesianPoint",
                Coordinates=(x_mm / 1000.0, y_mm / 1000.0, z_mm / 1000.0)))
    return f.create_entity("IfcLocalPlacement", PlacementRelTo=None, RelativePlacement=axis)

def box_rep(w_mm, d_mm, h_mm, origin_offset=(0.0, 0.0, 0.0)):
    """Extruded rectangular solid, 2D profile points only. Profile centred at local origin
    unless origin_offset shifts it. Extrusion +Z from z=0."""
    ox, oy, oz = origin_offset
    hw, hd = w_mm / 2.0, d_mm / 2.0
    pts = [(ox - hw, oy - hd), (ox + hw, oy - hd), (ox + hw, oy + hd), (ox - hw, oy + hd)]
    poly = f.create_entity("IfcPolyline", Points=[
        f.create_entity("IfcCartesianPoint", Coordinates=(p[0], p[1])) for p in pts] + [
        f.create_entity("IfcCartesianPoint", Coordinates=(pts[0][0], pts[0][1]))])
    profile = f.create_entity("IfcArbitraryClosedProfileDef", ProfileType="AREA",
                              ProfileName="Rect", OuterCurve=poly)
    solid = f.create_entity("IfcExtrudedAreaSolid", SweptArea=profile,
        Position=f.create_entity("IfcAxis2Placement3D",
            Location=f.create_entity("IfcCartesianPoint", Coordinates=(0.0, 0.0, oz / 1000.0))),
        ExtrudedDirection=f.create_entity("IfcDirection", DirectionRatios=(0.0, 0.0, 1.0)),
        Depth=h_mm)
    shape = f.create_entity("IfcShapeRepresentation", ContextOfItems=subctx,
                            RepresentationIdentifier="Body", RepresentationType="SweptSolid", Items=[solid])
    return f.create_entity("IfcProductDefinitionShape", Representations=[shape])

def add_pset(elem, name, props):
    pset = f.create_entity("IfcPropertySet", GlobalId=guid(), OwnerHistory=owner,
                           Name=name, HasProperties=[
        f.create_entity("IfcPropertySingleValue", Name=k,
                        NominalValue=f.create_entity("IfcLabel", str(v)) if isinstance(v, str)
                        else f.create_entity("IfcReal", float(v)))
        for k, v in props.items()])
    f.create_entity("IfcRelDefinesByProperties", GlobalId=guid(), OwnerHistory=owner,
                    RelatingPropertyDefinition=pset, RelatedObjects=[elem])
    return pset

def make(elem_type, name, obj_type, predefined, w, d, h, x, y, z, rot=0.0, cx=0.0, cy=0.0,
         psets=None, tag=None, profile_offset=(0.0, 0.0, 0.0)):
    rep = box_rep(w, d, h, profile_offset)
    pl = placement(x, y, z, rot, cx, cy)
    kw = dict(GlobalId=guid(), OwnerHistory=owner, Name=name, ObjectType=obj_type,
              ObjectPlacement=pl, Representation=rep, Tag=tag or name, PredefinedType=predefined)
    e = f.create_entity(elem_type, **kw)
    contained.append(e)
    if psets:
        for pn, pv in psets.items():
            add_pset(e, pn, pv)
    return e

# ----------------------------------------------------------------------------
# Background: slabs, access floor, columns, racks, CRAHs, PDUs, containment, sprinklers
# ----------------------------------------------------------------------------
# Structural slab (top at -900)
make("IfcSlab", "Structural Slab", "StructuralSlab", "BASESLAB",
     ROOM_X, ROOM_Y, 300.0, ROOM_X / 2, ROOM_Y / 2, SLAB_TOP - 300.0,
     psets={"Pset_DCM_Slab": {"TopElevation_mm": SLAB_TOP, "Role": "structural"}})
# Access floor panel (top at 0, 35 thk)
make("IfcSlab", "Access Floor", "AccessFloor", "FLOOR",
     ROOM_X, ROOM_Y, PANEL_THK, ROOM_X / 2, ROOM_Y / 2, -PANEL_THK,
     psets={"Pset_DCM_AccessFloor": {"PanelThk_mm": PANEL_THK, "Tile_mm": 600.0,
                                     "PlenumVoid_mm": 865.0, "TopElevation_mm": 0.0}})
# Ceiling slab (soffit 3600)
make("IfcSlab", "Ceiling Slab", "CeilingSlab", "ROOF",
     ROOM_X, ROOM_Y, 300.0, ROOM_X / 2, ROOM_Y / 2, SOFFIT,
     psets={"Pset_DCM_Slab": {"SoffitElevation_mm": SOFFIT, "Role": "ceiling"}})

# Columns
for i, (cx, cy) in enumerate(COLUMNS, 1):
    make("IfcColumn", f"COL-{i:02d}", "Column", "COLUMN",
         COL_SIZE, COL_SIZE, SOFFIT, cx, cy, 0.0,
         psets={"Pset_DCM_Column": {"Size_mm": COL_SIZE, "Height_mm": SOFFIT,
                                    "GridX_mm": cx, "GridY_mm": cy}})

# Racks (C1 + N1) and in-row CRAH (CU bays)
import re
crah_inrow = []   # (tag, cx, cy, row)
for row, bays in ROW_BAYS.items():
    x = ROW_START_X
    n = 0
    cu_idx = 0
    yc = ROW_Y[row]
    front = ROW_FRONT[row]
    # row spans yc-600 .. yc+600 ; front face direction
    rot = 0.0 if front == 'N' else 180.0   # facing rotation about footprint centre
    for name, w in bays:
        m = re.match(r'(\d*)C1$', name)
        if m:
            cnt = int(m.group(1)) if m.group(1) else 1
            for _ in range(cnt):
                n += 1
                cx = x + C1_W / 2
                make("IfcFurniture", f"RACK-{row}{n:02d}", "Rack", "USERDEFINED",
                     C1_W, CAB_DEPTH, CAB_H, cx, yc, 0.0, rot=rot, cx=cx, cy=yc,
                     psets={"Pset_DCM_Rack": {"Row": row, "Type": "C1", "Width_mm": C1_W,
                                              "Depth_mm": CAB_DEPTH, "Height_mm": CAB_H,
                                              "FrontFaces": front, "RU": 42.0, "kW": 8.0}},
                     tag=f"RACK-{row}{n:02d}")
                x += C1_W
        elif name in ('N1', '2N1'):
            cnt = 2 if name == '2N1' else 1
            for _ in range(cnt):
                n += 1
                cx = x + N1_W / 2
                make("IfcFurniture", f"RACK-{row}{n:02d}", "Rack", "USERDEFINED",
                     N1_W, CAB_DEPTH, CAB_H, cx, yc, 0.0, rot=rot, cx=cx, cy=yc,
                     psets={"Pset_DCM_Rack": {"Row": row, "Type": "N1", "Width_mm": N1_W,
                                              "Depth_mm": CAB_DEPTH, "Height_mm": CAB_H,
                                              "FrontFaces": front, "RU": 42.0, "kW": 8.0}},
                     tag=f"RACK-{row}{n:02d}")
                x += N1_W
        elif name == 'CU':
            cu_idx += 1
            cx = x + C1_W / 2
            tag = f"CRAH-{row}{cu_idx:02d}"
            make("IfcUnitaryEquipment", tag, "CRAH", "USERDEFINED",
                 C1_W, CAB_DEPTH, CAB_H, cx, yc, 0.0, rot=rot, cx=cx, cy=yc,
                 psets={"Pset_DCM_CRAH": {"Row": row, "Placement": "in-row", "Width_mm": C1_W,
                                          "Depth_mm": CAB_DEPTH, "Height_mm": CAB_H,
                                          "Capacity_kW": 50.0, "Branch": "DN50", "FrontFaces": front}},
                 tag=tag)
            crah_inrow.append((tag, cx, yc, row))
            x += C1_W
        else:
            x += w   # SP / CA / empty bays: no solid

# Perimeter CRAH (face NORTH)
for tag, x0 in PERIM_CRAH:
    cx = x0 + PERIM_CRAH_W / 2
    cy = PERIM_CRAH_D / 2
    make("IfcUnitaryEquipment", tag, "CRAH", "USERDEFINED",
         PERIM_CRAH_W, PERIM_CRAH_D, CAB_H, cx, cy, 0.0, rot=0.0, cx=cx, cy=cy,
         psets={"Pset_DCM_CRAH": {"Placement": "perimeter", "Width_mm": PERIM_CRAH_W,
                                  "Depth_mm": PERIM_CRAH_D, "Height_mm": CAB_H,
                                  "Capacity_kW": 100.0, "Branch": "DN100", "FrontFaces": "N"}},
         tag=tag)

# PDUs (front flush with row front)
pdu_footprints = []
for tag, row, cx, front in PDUS:
    yfront = ROW_Y[row] - 600.0 if front == 'S' else ROW_Y[row] + 600.0
    if front == 'S':
        y0 = yfront
        cy = y0 + PDU_D / 2
        rot = 180.0
    else:
        y0 = yfront - PDU_D
        cy = y0 + PDU_D / 2
        rot = 0.0
    make("IfcElectricDistributionBoard", tag, "PDU", "USERDEFINED",
         PDU_W, PDU_D, PDU_H, cx, cy, 0.0, rot=rot, cx=cx, cy=cy,
         psets={"Pset_DCM_PDU": {"ServesRow": row, "Width_mm": PDU_W, "Depth_mm": PDU_D,
                                 "Height_mm": PDU_H, "kVA": 225.0, "WorkingSpace_mm": PDU_WORK,
                                 "DedicatedSpace_mm": PDU_DEDICATED, "FrontFaces": front}},
         tag=tag)
    pdu_footprints.append((cx - PDU_W / 2, cx + PDU_W / 2, cy - PDU_D / 2, cy + PDU_D / 2))

# Containment roofs + end doors
for tag, rows, aisle_y in CONTAINMENT:
    ry0 = aisle_y - CONT_ROOF_W / 2
    for seg_x0, seg_x1 in (CONT_WEST, CONT_EAST):
        w = seg_x1 - seg_x0
        cx = (seg_x0 + seg_x1) / 2
        make("IfcCovering", f"{tag}-ROOF-{'W' if seg_x0==CONT_WEST[0] else 'E'}", "ContainmentRoof",
             "USERDEFINED", w, CONT_ROOF_W, CONT_ROOF_THK, cx, aisle_y, CONT_ROOF_UNDERSIDE,
             psets={"Pset_DCM_Containment": {"Aisle": tag, "Width_mm": CONT_ROOF_W,
                                             "Underside_mm": CONT_ROOF_UNDERSIDE,
                                             "Thickness_mm": CONT_ROOF_THK}})
    # end doors: 4 per aisle at the segment ends, set just clear of roof/rack faces.
    # door leaf spans the 1200 clear aisle width, 60 thk, 2055.5 tall.
    door_x = [CONT_WEST[0] - 30.0, CONT_WEST[1] + 30.0, CONT_EAST[0] - 30.0, CONT_EAST[1] + 30.0]
    for k, dx in enumerate(door_x, 1):
        make("IfcDoor", f"{tag}-DOOR-{k}", "ContainmentDoor", "DOOR",
             60.0, 1200.0, CONT_ROOF_UNDERSIDE + CONT_ROOF_THK, dx, aisle_y, 0.0,
             psets={"Pset_DCM_Containment": {"Aisle": tag, "DoorThk_mm": 60.0,
                                             "DoorHeight_mm": 2055.5}},
             tag=f"{tag}-DOOR-{k}")

# Sprinkler heads (ceiling heads falling on a column are relocated to the nearest clear tile, F-101 note 3)
def _relocate(hx, hy):
    for cx, cy in COLUMNS:
        if abs(hx - cx) < (COL_SIZE / 2 + 100) and abs(hy - cy) < (COL_SIZE / 2 + 100):
            # shift west/east to nearest clear 600-tile centre (tile centres at 300+600k)
            for cand in (hx - 600, hx + 600, hx - 1200, hx + 1200):
                if all(abs(cand - cxx) >= (COL_SIZE / 2 + 100) or abs(hy - cyy) >= (COL_SIZE / 2 + 100)
                       for cxx, cyy in COLUMNS):
                    return cand, hy
    return hx, hy

CEIL_HEADS = [_relocate(hx, hy) for hx, hy in CEIL_HEADS]
for i, (hx, hy) in enumerate(CEIL_HEADS, 1):
    make("IfcFireSuppressionTerminal", f"SPK-C-{i:02d}", "SprinklerHead", "SPRINKLER",
         100.0, 100.0, 100.0, hx, hy, DEFLECTOR_CEIL - 100.0,
         psets={"Pset_DCM_Sprinkler": {"Type": "ceiling-pendent", "Deflector_mm": DEFLECTOR_CEIL,
                                       "Standoff_mm": STANDOFF}})
for i, (hx, hy) in enumerate(INAISLE_HEADS, 1):
    make("IfcFireSuppressionTerminal", f"SPK-A-{i:02d}", "SprinklerHead", "SPRINKLER",
         100.0, 100.0, 100.0, hx, hy, DEFLECTOR_INAISLE - 100.0,
         psets={"Pset_DCM_Sprinkler": {"Type": "in-aisle", "Deflector_mm": DEFLECTOR_INAISLE,
                                       "Standoff_mm": STANDOFF}})

# ----------------------------------------------------------------------------
# MEP routes
# ----------------------------------------------------------------------------
def add_route(segs, elem_type, obj_type, predefined, width, height, service, pset_name):
    elems = []
    for i, (x0, y0, x1, y1, z0, z1) in enumerate(segs, 1):
        dx, dy = x1 - x0, y1 - y0
        length = math.hypot(dx, dy)
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        h = z1 - z0
        if abs(dx) >= abs(dy):
            w, d = length, width
            rot = 0.0
        else:
            w, d = width, length
            rot = 0.0
        e = make(elem_type, f"{service}-SEG-{i:02d}", obj_type, predefined,
                 w, d, h, cx, cy, z0,
                 psets={pset_name: {"Service": service, "Length_mm": length,
                                    "Bottom_mm": z0, "Top_mm": z1,
                                    "Zone": "overhead" if z0 >= 0 else "under-floor",
                                    "Width_mm": width, "Height_mm": h}},
                 tag=f"{service}-SEG-{i:02d}")
        elems.append(e)
    return elems

tray_elems = add_route(segs_tray(), "IfcCableCarrierSegment", "CableTray", "CABLETRAYSEGMENT",
                       TRAY_W, TRAY_H, "CT-1", "Pset_DCM_Route")
bus_elems = add_route(segs_bus(), "IfcCableCarrierSegment", "Busway", "USERDEFINED",
                      BUS_W, BUS_H, "BW-1", "Pset_DCM_Route")
chw_elems = add_route(segs_chw(), "IfcPipeSegment", "ChilledWaterPipe", "RIGIDSEGMENT",
                      CHW_CLASH_OD, CHW_CLASH_OD, "CHW-1", "Pset_DCM_Route")

# Service entry terminations: distinct markers at the west-wall entry, FACE-TOUCHING their own
# service solid (zero volume overlap with anything; connected by contact). Diagnostic only.
# CT marker west of the tray riser side face (riser half-width 341.5); BW/CHW markers
# west of the wall plane x=0, face-touching their entry stubs.
make("IfcBuildingElementProxy", "CT-1-ENTRY", "CT-1 Termination", "USERDEFINED",
     120.0, 120.0, TRAY_H, -TRAY_W / 2 - 60.0, 9900.0, TRAY_Z0,
     psets={"Pset_DCM_Termination": {"Service": "CT-1", "Kind": "Entry", "Elevation_mm": TRAY_Z0}})
make("IfcBuildingElementProxy", "BW-1-ENTRY", "BW-1 Termination", "USERDEFINED",
     120.0, 120.0, BUS_H, -60.0, 9900.0, BUS_Z0,
     psets={"Pset_DCM_Termination": {"Service": "BW-1", "Kind": "Entry", "Elevation_mm": BUS_Z0}})
make("IfcBuildingElementProxy", "CHW-1-ENTRY", "CHW-1 Termination", "USERDEFINED",
     120.0, 120.0, 120.0, -60.0, 9900.0, CHW_ZC - 60.0,
     psets={"Pset_DCM_Termination": {"Service": "CHW-1", "Kind": "Entry", "Elevation_mm": CHW_ZC - 60.0}})

# ----------------------------------------------------------------------------
# Supports (diagnostic, optional): busway hangers on header AB only, where the rod
# (z 3077..3600) is above every other service and clear of sprinkler heads/columns.
# Spacing 1500 max per A-602 / E-101 note 4 (NFPA 70 Art 368). ObjectType contains "Hanger".
# ----------------------------------------------------------------------------
def add_busway_supports():
    x0, x1, y = 900.0, 19800.0, 5300.0
    n = 0
    x = x0
    while x <= x1 + 1e-6:
        n += 1
        make("IfcBuildingElementProxy", f"BW-1-SUP-{n:03d}", "Busway Hanger", "USERDEFINED",
             40.0, 40.0, SOFFIT - BUS_Z1, x, y, BUS_Z1,
             psets={"Pset_DCM_Support": {"Service": "BW-1", "Kind": "Hanger",
                                         "Spacing_mm": 1500.0, "MaxSpacing_mm": 1500.0}})
        x += 1500.0
add_busway_supports()

# ----------------------------------------------------------------------------
# Contain all products in the storey
# ----------------------------------------------------------------------------
f.create_entity("IfcRelContainedInSpatialStructure", GlobalId=guid(), OwnerHistory=owner,
                RelatingStructure=storey, RelatedElements=contained)

# ----------------------------------------------------------------------------
# Write
# ----------------------------------------------------------------------------
os.makedirs(os.path.dirname(os.path.abspath(OUT_PATH)), exist_ok=True)
# deterministic file header (no wall-clock timestamp) so repeated runs are byte-identical
f.header.file_name.time_stamp = "2026-07-27T00:00:00"
f.header.file_name.name = "model.ifc"
f.write(OUT_PATH)
print(f"Wrote {OUT_PATH} ({len(contained)} elements)")
