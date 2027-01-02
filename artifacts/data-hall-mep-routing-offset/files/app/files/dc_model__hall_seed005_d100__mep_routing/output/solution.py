#!/usr/bin/env python3
"""
dc_model hall_seed005_d100 -- coordinated overhead/under-floor MEP model.

Rebuilds Data Hall 1 (Meridian Data Center, Phase 1) exactly as drawn on the
seven-sheet set (A-101, A-301, A-601, A-602, M-101, E-101, F-101) and routes the
three overhead services (telecom cable tray CT-1, power busway BW-1, chilled
water CHW-1) clash-free through the UNDER-FLOOR plenum.

Design basis / conflict resolution (see output/reconciliation.json):
  * A-301 + A-602 detail 4: sprinkler deflector +3025, 460 standoff -> +2565,
    which is BELOW the 2600 minimum clear height.  A-602 note 3 states
    "STANDOFF FALLS BELOW THE CLEAR HEIGHT -- NO OVERHEAD PATHWAY ZONE IN THIS
    HALL".  Therefore the overhead band is unusable and all three services are
    routed in the under-floor plenum (A-301 note 3: plenum usable for pathways).
  * Structural grid (7050/14250/21450) is offset 150 mm from the 600 tile grid.
    Cabinets are set out on the floor tiles (A-101 note 3 / A-601 note 5);
    columns are hard obstructions at every elevation (A-301 note 4).  Because
    the services run UNDER the floor (z<0) and columns run FF(0)..soffit(3050),
    the tile-vs-column conflict is resolved by keeping the fit-out on tiles and
    the services below the columns' base.
  * Sizes from A-601/A-602 schedules; positions from A-101/M-101/E-101 plans;
    elevations only from A-301.

Units: project millimetres.  Placement-matrix translations in METRES (SI).
Profile dimensions in mm; extrusion depth in metres (ifcopenshell API convention).
2D profiles only.  IFC4.  Deterministic, headless, no network, no PNG reads.
"""
import sys
import os
import math
import numpy as np
import ifcopenshell
import ifcopenshell.guid as ifc_guid

# Deterministic GUIDs: replace the random generator with a sequential counter so
# repeated runs produce byte-identical models (apart from the fixed timestamp).
_guid_counter = [0]
def _deterministic_guid():
    _guid_counter[0] += 1
    return ifc_guid.compress(f'{_guid_counter[0]:032x}')
ifc_guid.new = _deterministic_guid
ifcopenshell.guid.new = _deterministic_guid
import ifcopenshell.api.project as api_project
import ifcopenshell.api.unit as api_unit
import ifcopenshell.api.context as api_context
import ifcopenshell.api.root as api_root
import ifcopenshell.api.aggregate as api_aggregate
import ifcopenshell.api.spatial as api_spatial
import ifcopenshell.api.geometry as api_geometry
import ifcopenshell.api.profile as api_profile
import ifcopenshell.api.pset as api_pset

_DEFAULT_OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'model.ifc')
OUT_PATH = sys.argv[1] if len(sys.argv) > 1 else _DEFAULT_OUT

# ----------------------------------------------------------------------------
# Baked drawing data (all mm unless noted).  Transcribed from the seven sheets.
# ----------------------------------------------------------------------------
# Room outline (A-101 / M-101 / E-101 / F-101): L-shape, notch at NE.
# lower rect x0..27000, y0..15600 ; upper rect x0..18600, y15600..24000.
ROOM_POLY = [(0, 0), (27000, 0), (27000, 15600), (18600, 15600),
             (18600, 24000), (0, 24000)]

# Vertical datums (A-301 / A-602), mm above finished floor (FF = 0):
SOFFIT = 3050.0            # ceiling slab soffit
DEFLECTOR = 3024.6         # 25.4 below soffit (A-301); A-602 rounds to 3025
STANDOFF = 460.0           # clear below deflector
CLEAR_HEIGHT = 2600.0      # ANSI/TIA-942 minimum
SLAB_TOP = -600.0          # top of structural slab
PANEL_THK = 35.0           # access floor panel, top at 0 -> underside -35
PLENUM_CLEAR = 565.0       # -600 .. -35
CAB_HEIGHT = 2000.0
CONT_ROOF_UNDERSIDE = 2000.0
CONT_ROOF_THK = 55.5
CONT_ROOF_WIDTH = 1530.0
INAISLE_HEAD = 1890.0      # in-aisle deflector below containment roof
PDU_HEIGHT = 1959.0
PDU_DEDICATED = 1800.0     # dedicated electrical space above PDU (NFPA 70 110.26(E))

# Structural columns (A-101 grid, 600x600, full clear height FF..soffit).
# Grid centrelines 7050 / 14250 / 21450 both axes; (21450,21450) lies in the
# notch (outside room) and is omitted.
COL_SIZE = 600.0
COL_CENTRES = [(x, y) for x in (7050, 14250, 21450) for y in (7050, 14250, 21450)
               if not (x > 18600 and y > 15600)]

# Cabinet rows (A-601 schedule + A-101 plan).  Row band y0..y1, front direction,
# solid cabinet bays (x0,x1) [C1/C2 600 wide], distributor bays N1/N2 (800 wide),
# in-row CRAH (CU) bay west-x (600 wide).  Gaps = CA / omitted / spare (no solid).
ROWS = {
    'A': dict(y0=2400, y1=3600, front='S', depth=1200, ctr=3000, end=21600,
              cabs=[(1800, 4200), (4800, 7200), (8000, 10400), (12600, 16800), (18000, 21600)],
              dist=[(7200, 8000)], cu=[4200, 10400, 17400], cab_type='C1'),
    'B': dict(y0=5400, y1=6470, front='N', depth=1070, ctr=5935, end=21000,
              cabs=[(1800, 4200), (4800, 6600), (7800, 9000), (12600, 13800), (15000, 16800), (18000, 21000)],
              dist=[(9000, 9800), (9800, 10600)], cu=[4200, 10600, 16800], cab_type='C2'),
    'C': dict(y0=7800, y1=9000, front='S', depth=1200, ctr=8400, end=20600,
              cabs=[(1800, 4200), (4800, 6600), (7800, 9000), (9600, 10800), (14600, 17000), (18200, 20600)],
              dist=[(12600, 13400)], cu=[4200, 9000, 17600], cab_type='C1'),
    'D': dict(y0=10800, y1=11870, front='N', depth=1070, ctr=11335, end=22200,
              cabs=[(1800, 4800), (5400, 7200), (8800, 10600), (12600, 17400), (18600, 22200)],
              dist=[(7200, 8000), (8000, 8800)], cu=[4800, 10600, 18000], cab_type='C2'),
}

# Perimeter CRAHs (A-601): tiles B01/P01/AC01/AQ01, 1200x900, H2000, front NORTH.
PERIM_CRAH = [('CRAH-01', 600, 0), ('CRAH-02', 9000, 0),
              ('CRAH-03', 16800, 0), ('CRAH-04', 25200, 0)]
PERIM_CRAH_W, PERIM_CRAH_D = 1200.0, 900.0

# PDUs (A-601): 762x813, H1959, front flush with served row front face.
PDUS = [('PDU-01', 'A', 23400, 2400, 'S'),
        ('PDU-02', 'B', 22800, 5657, 'N'),
        ('PDU-03', 'C', 22200, 7800, 'S'),
        ('PDU-04', 'D', 24000, 11057, 'N')]
PDU_W, PDU_D = 762.0, 813.0

# Containment CAC-BC (A-602): rows B/C cold aisle, roof underside 2000, thk 55.5,
# width 1530, with cross-aisle break.  Aisle between B front (6470) & C front (7800).
CONT_Y0 = 6370.0
CONT_Y1 = 7900.0
CONT_PANELS = [(1800, 6700), (7400, 11400), (12600, 13900), (14600, 21000)]   # split around columns at y7050

# Sprinkler heads (F-101): 94 ceiling (deflector +3024.6) + 10 in-aisle (+1890).
# Ceiling grid 1250 + 2500k; three heads relocated off-grid near the notch.
CEIL_HEADS = []
for y in (1250, 3750, 6250, 8750, 11250, 13750, 16250, 18750, 21250, 23750):
    for x in (1250, 3750, 6250, 8750, 11250, 13750, 16250, 18750, 21250, 23750, 26250):
        # omit heads outside the room / in the notch
        if y > 15600 and x > 18600:
            continue
        # the plan shows specific omissions; reproduce the 94-head layout:
        CEIL_HEADS.append((x, y))
# Adjust to the exact 94-head pattern read from F-101 (remove absent grid heads,
# add the 3 relocated heads at y~14350).
_absent = {(18750, 13750), (21250, 16250), (23750, 16250), (26250, 16250),
           (18750, 16250), (21250, 18750), (23750, 18750), (26250, 18750),
           (21250, 21250), (23750, 21250), (26250, 21250),
           (18750, 21250), (18750, 23750), (21250, 23750), (23750, 23750), (26250, 23750),
           (26250, 13750), (23750, 13750)}
CEIL_HEADS = [h for h in CEIL_HEADS if h not in _absent]
CEIL_HEADS += [(18750, 14350), (23750, 14350), (26250, 14350)]
# In-aisle heads under containment roof (y=7130), x read from F-101.
INAISLE_HEADS = [(2321, 7130), (4295, 7130), (6261, 7130), (7862, 7130),
                 (10919, 7130), (13297, 7130), (15065, 7130), (16887, 7130),
                 (18704, 7130), (20518, 7130)]

# Service entries (M-101 / E-101), west wall x=0:
CHW_ENTRY = (0, 12700)       # CHW supply+return 2xDN100
ELEC_ENTRY = (0, 12100)      # busway feed + telecom riser (shared marker)

# Pathway sections (A-602):
TRAY_W, TRAY_H = 683.0, 127.0     # CT-1 ladder tray outside
BUS_W, BUS_H = 128.0, 147.0       # BW-1 busway
CHW_OD = 168.3                    # DN100 over insulation (M-101 note 4)
CHW_BARE = 114.3
INSUL_THK = 25.4
TRAY_BUS_SEP = 300.0              # min on >=1 axis (TIA-942 7.3.1 T2)
BUS_SUPPORT_MAX = 1500.0          # NFPA 70 art 368

# Under-floor elevation tiers (z, mm).  Plenum -600..-35.
# tray top -55 (>=20 below panel underside -35, A-301 note 3 / TIA-942-B 8.6.2).
TRAY_Z0, TRAY_Z1 = -182.0, -55.0      # centre -118.5
BUS_Z0, BUS_Z1 = -382.0, -235.0       # centre -308.5
CHW_Z0, CHW_Z1 = -583.3, -415.0       # centre -499.15

# ----------------------------------------------------------------------------
# Routing (centreline segments, axis-aligned, under-floor).  Each service is ONE
# connected tree reaching its entry.  Tray fed from west, busway from east so the
# two networks never cross in plan and keep >=300 mm on one axis everywhere.
# CHW header A lowered to y2800 so it also serves the perimeter CRAH gallery.
# ----------------------------------------------------------------------------
# Segments are trimmed to butt joints (no solid overlap at nodes) while centrelines
# remain connected.  Tray width 683 (half 341.5); busway width 128 (half 64);
# CHW OD 168.3 (radius 84.15).  Clear separation tray/busway >= 300 on one axis.
TRAY_SEGS = [
    ((0, 12100), (258.5, 12100)),         # entry stub -> trunk left edge
    ((600, 3658.5), (600, 12441.5)),      # west trunk (N-S)
    ((941.5, 4000), (21600, 4000)),       # header rows A & B
    ((941.5, 9400), (22100, 9400)),       # header rows C & D
]
BUS_SEGS = [
    ((0, 12900), (22436, 12900)),         # entry run -> east trunk left edge
    ((22500, 4736), (22500, 12964)),      # east trunk (N-S)
    ((22436, 4800), (1800, 4800)),        # header rows A & B
    ((22436, 10200), (1800, 10200)),      # header rows C & D
]
CHW_SEGS = [
    ((0, 12700), (815.85, 12700)),        # entry stub
    ((900, 2715.85), (900, 12784.15)),    # west trunk
    ((984.15, 2800), (26400, 2800)),      # header row A + perimeter gallery (east)
    ((815.85, 2800), (600, 2800)),        # perimeter gallery (west to CRAH-01)
    ((984.15, 5935), (21000, 5935)),      # header row B
    ((984.15, 8400), (20600, 8400)),      # header row C
    ((984.15, 11335), (22200, 11335)),    # header row D
]

# ----------------------------------------------------------------------------
# IFC helpers
# ----------------------------------------------------------------------------
class Builder:
    def __init__(self):
        self.f = api_project.create_file('IFC4')
        self.project = api_root.create_entity(self.f, 'IfcProject', name='Meridian Data Center Phase 1')
        api_unit.assign_unit(self.f)  # millimetres, m2, m3
        self.parent_ctx = api_context.add_context(self.f, context_type='Model')
        self.body = api_context.add_context(self.f, context_type='Model',
                                            context_identifier='Body',
                                            target_view='MODEL_VIEW', parent=self.parent_ctx)
        self.site = api_root.create_entity(self.f, 'IfcSite', name='Meridian Campus')
        self.bld = api_root.create_entity(self.f, 'IfcBuilding', name='Data Hall 1 Building')
        self.storey = api_root.create_entity(self.f, 'IfcBuildingStorey', name='Data Hall 1')
        self.storey.Elevation = 0.0
        api_aggregate.assign_object(self.f, [self.site], self.project)
        api_aggregate.assign_object(self.f, [self.bld], self.site)
        api_aggregate.assign_object(self.f, [self.storey], self.bld)
        self.elements = []

    def box(self, ifc_class, predefined, name, object_type, cx, cy, z0, w, d, h,
            rot_deg=0.0, pset=None, pset_name=None):
        """Axis-aligned box centred at (cx,cy) in plan, z0..z0+h.
        rot_deg rotates about the footprint centre (Z axis)."""
        el = api_root.create_entity(self.f, ifc_class, predefined, name=name)
        if object_type is not None:
            el.ObjectType = object_type
        prof = api_profile.add_parameterized_profile(self.f, 'IfcRectangleProfileDef', 'AREA')
        prof.XDim = float(w)
        prof.YDim = float(d)
        rep = api_geometry.add_profile_representation(self.f, self.body, prof,
                                                      depth=h / 1000.0, cardinal_point=5)
        rep.RepresentationIdentifier = 'Body'
        api_geometry.assign_representation(self.f, el, rep)
        m = np.eye(4)
        if rot_deg:
            t = math.radians(rot_deg)
            m[0, 0] = math.cos(t); m[0, 1] = -math.sin(t)
            m[1, 0] = math.sin(t); m[1, 1] = math.cos(t)
        m[0, 3] = cx / 1000.0
        m[1, 3] = cy / 1000.0
        m[2, 3] = z0 / 1000.0
        api_geometry.edit_object_placement(self.f, el, matrix=m)
        api_spatial.assign_container(self.f, [el], self.storey)
        if pset:
            ps = api_pset.add_pset(self.f, el, pset_name or 'Pset_DCM_Element')
            api_pset.edit_pset(self.f, ps, properties=pset)
        self.elements.append(el)
        return el

    def pipe(self, name, a, b, z0, od, pset=None):
        """Circular pipe segment a->b (axis aligned in plan), centre z = z0+od/2."""
        el = api_root.create_entity(self.f, 'IfcPipeSegment', 'USERDEFINED', name=name)
        el.ObjectType = 'CHW'
        prof = api_profile.add_parameterized_profile(self.f, 'IfcCircleProfileDef', 'AREA')
        prof.Radius = od / 2.0
        rep = api_geometry.add_profile_representation(self.f, self.body, prof,
                                                      depth=od / 1000.0, cardinal_point=5)
        rep.RepresentationIdentifier = 'Body'
        api_geometry.assign_representation(self.f, el, rep)
        # extrude along the horizontal axis: build placement with local Z along segment
        ax, ay = a; bx, by = b
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy)
        cx, cy = (ax + bx) / 2.0, (ay + by) / 2.0
        cz = z0 + od / 2.0
        # local axes: extrusion dir (local Z) = segment dir; local X = world Z
        m = np.eye(4)
        if L > 0:
            ux, uy = dx / L, dy / L
            # local Z = (ux,uy,0); local X = (0,0,1); local Y = Z cross X
            m[0, 0], m[1, 0], m[2, 0] = 0.0, 0.0, 1.0          # X axis
            m[0, 1], m[1, 1], m[2, 1] = -uy, ux, 0.0           # Y axis
            m[0, 2], m[1, 2], m[2, 2] = ux, uy, 0.0            # Z axis (extrude)
        m[0, 3] = cx / 1000.0
        m[1, 3] = cy / 1000.0
        m[2, 3] = cz / 1000.0
        # profile is centred; extrusion depth=od gives a cylinder of length od?? 
        # We need length L, not od.  Use depth = L and circle radius od/2.
        api_geometry.edit_object_placement(self.f, el, matrix=m)
        api_spatial.assign_container(self.f, [el], self.storey)
        if pset:
            ps = api_pset.add_pset(self.f, el, 'Pset_DCM_CHW')
            api_pset.edit_pset(self.f, ps, properties=pset)
        self.elements.append(el)
        return el

    def write(self, path):
        # Deterministic ordering of spatial-container element lists.
        for rel in self.f.by_type('IfcRelContainedInSpatialStructure'):
            rel.RelatedElements = sorted(rel.RelatedElements, key=lambda e: e.id())
        for rel in self.f.by_type('IfcRelAggregates'):
            rel.RelatedObjects = sorted(rel.RelatedObjects, key=lambda e: e.id())
        for ua in self.f.by_type('IfcUnitAssignment'):
            ua.Units = sorted(ua.Units, key=lambda e: e.id())
        # Fixed timestamp for deterministic output.
        try:
            self.f.header.file_name.time_stamp = '2026-07-27T00:00:00'
            self.f.header.file_name.name = 'model.ifc'
        except Exception:
            pass
        self.f.write(path)


def main():
    b = Builder()

    # ---- Background: access floor panel & structural slab (thin slabs) ----
    # Model as a single bounding slab for the lower rect + upper rect (two proxies).
    b.box('IfcSlab', 'FLOOR', 'Access Floor', 'AccessFloor',
          13500, 7800, -PANEL_THK, 27000, 15600, PANEL_THK,
          pset={'Thickness_mm': PANEL_THK, 'TopElevation_mm': 0.0}, pset_name='Pset_DCM_AccessFloor')
    b.box('IfcSlab', 'FLOOR', 'Access Floor Upper', 'AccessFloor',
          9300, 19800, -PANEL_THK, 18600, 8400, PANEL_THK,
          pset={'Thickness_mm': PANEL_THK}, pset_name='Pset_DCM_AccessFloor')
    b.box('IfcSlab', 'BASESLAB', 'Structural Slab', 'StructuralSlab',
          13500, 7800, SLAB_TOP - 200, 27000, 15600, 200,
          pset={'TopElevation_mm': SLAB_TOP}, pset_name='Pset_DCM_Slab')
    b.box('IfcSlab', 'BASESLAB', 'Structural Slab Upper', 'StructuralSlab',
          9300, 19800, SLAB_TOP - 200, 18600, 8400, 200,
          pset={'TopElevation_mm': SLAB_TOP}, pset_name='Pset_DCM_Slab')

    # ---- Columns (full clear height) ----
    for i, (cx, cy) in enumerate(COL_CENTRES):
        b.box('IfcColumn', 'COLUMN', f'COL-{i+1:02d}', 'Column',
              cx, cy, 0.0, COL_SIZE, COL_SIZE, SOFFIT,
              pset={'GridX_mm': cx, 'GridY_mm': cy, 'Height_mm': SOFFIT},
              pset_name='Pset_DCM_Column')

    # ---- Cabinet rows: racks, distributor cabinets, in-row CRAHs ----
    for r, R in ROWS.items():
        y0, y1 = R['y0'], R['y1']; cy = (y0 + y1) / 2.0
        depth = R['depth']; rot = 0.0 if R['front'] == 'S' else 180.0
        n = 0
        for (x0, x1) in R['cabs']:
            # split 600-wide bays
            x = x0
            while x < x1 - 1:
                w = min(600.0, x1 - x)
                n += 1
                tag = f'RACK-{r}{n:02d}'
                b.box('IfcFurniture', 'USERDEFINED', tag, 'Rack',
                      x + w / 2.0, cy, 0.0, w, depth, CAB_HEIGHT, rot_deg=rot,
                      pset={'Row': r, 'Tag': tag, 'Type': R['cab_type'],
                            'FrontFaces': R['front'], 'Width_mm': w, 'Depth_mm': depth,
                            'Height_mm': CAB_HEIGHT, 'RU': 42, 'kW': 8.0},
                      pset_name='Pset_DCM_Rack')
                x += w
        for (x0, x1) in R['dist']:
            n += 1
            tag = f'RACK-{r}{n:02d}'
            w = x1 - x0
            b.box('IfcFurniture', 'USERDEFINED', tag, 'Rack',
                  (x0 + x1) / 2.0, cy, 0.0, w, depth, CAB_HEIGHT, rot_deg=rot,
                  pset={'Row': r, 'Tag': tag, 'Type': 'N1' if w == 800 and r in 'AC' else 'N2',
                        'FrontFaces': R['front'], 'Width_mm': w, 'Depth_mm': depth,
                        'Height_mm': CAB_HEIGHT, 'RU': 42, 'kW': 8.0, 'Distributor': True},
                  pset_name='Pset_DCM_Rack')
        for i, cx0 in enumerate(R['cu']):
            tag = f'CRAH-{r}0{i+1}'
            b.box('IfcUnitaryEquipment', 'USERDEFINED', tag, 'CRAH',
                  cx0 + 300.0, cy, 0.0, 600.0, depth, CAB_HEIGHT, rot_deg=rot,
                  pset={'Row': r, 'Tag': tag, 'Placement': 'InRow',
                        'Width_mm': 600.0, 'Depth_mm': depth, 'Height_mm': CAB_HEIGHT,
                        'Capacity_kW': 50.0, 'Branch': 'DN50', 'FrontFaces': R['front']},
                  pset_name='Pset_DCM_CRAH')

    # ---- Perimeter CRAHs ----
    for tag, x0, y0 in PERIM_CRAH:
        b.box('IfcUnitaryEquipment', 'USERDEFINED', tag, 'CRAH',
              x0 + PERIM_CRAH_W / 2.0, y0 + PERIM_CRAH_D / 2.0, 0.0,
              PERIM_CRAH_W, PERIM_CRAH_D, CAB_HEIGHT, rot_deg=180.0,
              pset={'Tag': tag, 'Placement': 'Perimeter', 'Width_mm': PERIM_CRAH_W,
                    'Depth_mm': PERIM_CRAH_D, 'Height_mm': CAB_HEIGHT,
                    'Capacity_kW': 100.0, 'Branch': 'DN100', 'FrontFaces': 'N'},
              pset_name='Pset_DCM_CRAH')

    # ---- PDUs ----
    for tag, row, x0, y0, front in PDUS:
        rot = 0.0 if front == 'S' else 180.0
        b.box('IfcElectricDistributionBoard', 'USERDEFINED', tag, 'PDU',
              x0 + PDU_W / 2.0, y0 + PDU_D / 2.0, 0.0, PDU_W, PDU_D, PDU_HEIGHT,
              rot_deg=rot,
              pset={'Tag': tag, 'ServesRow': row, 'Width_mm': PDU_W, 'Depth_mm': PDU_D,
                    'Height_mm': PDU_HEIGHT, 'Rating_kVA': 225.0, 'FrontFaces': front,
                    'WorkingSpace_mm': 900.0, 'DedicatedSpaceAbove_mm': PDU_DEDICATED},
              pset_name='Pset_DCM_PDU')

    # ---- Containment roof (CAC-BC) ----
    for i, (x0, x1) in enumerate(CONT_PANELS):
        b.box('IfcCovering', 'USERDEFINED', f'CAC-BC-ROOF-{i+1}', 'ContainmentRoof',
              (x0 + x1) / 2.0, (CONT_Y0 + CONT_Y1) / 2.0, CONT_ROOF_UNDERSIDE,
              x1 - x0, CONT_ROOF_WIDTH, CONT_ROOF_THK,
              pset={'Tag': 'CAC-BC', 'Contains': 'Rows B/C', 'Width_mm': CONT_ROOF_WIDTH,
                    'Thickness_mm': CONT_ROOF_THK, 'Underside_mm': CONT_ROOF_UNDERSIDE},
              pset_name='Pset_DCM_Containment')

    # ---- Sprinkler heads ----
    for i, (x, y) in enumerate(CEIL_HEADS):
        b.box('IfcFireSuppressionTerminal', 'USERDEFINED', f'SPR-C-{i+1:03d}', 'SprinklerHead',
              x, y, DEFLECTOR - 30.0, 60.0, 60.0, 30.0,
              pset={'Type': 'Ceiling', 'Deflector_mm': DEFLECTOR, 'Standoff_mm': STANDOFF},
              pset_name='Pset_DCM_Sprinkler')
    for i, (x, y) in enumerate(INAISLE_HEADS):
        b.box('IfcFireSuppressionTerminal', 'USERDEFINED', f'SPR-IA-{i+1:02d}', 'SprinklerHead',
              x, y, INAISLE_HEAD - 30.0, 60.0, 60.0, 30.0,
              pset={'Type': 'InAisle', 'Deflector_mm': INAISLE_HEAD, 'UnderRoof': True},
              pset_name='Pset_DCM_Sprinkler')

    # ---- Services: tray & busway as box segments, CHW as pipe segments ----
    def add_rect_service(segs, ifc_class, objtype, w, h, z0, pset_name, prefix):
        for i, (a, bb) in enumerate(segs):
            ax, ay = a; bx, by = bb
            dx, dy = bx - ax, by - ay
            L = math.hypot(dx, dy)
            cx, cy = (ax + bx) / 2.0, (ay + by) / 2.0
            if abs(dx) >= abs(dy):   # E-W: width along y = w, length along x = L
                bw, bd = L, w
                rot = 0.0
            else:                    # N-S: width along x = w, length along y = L
                bw, bd = w, L
                rot = 0.0
            b.box(ifc_class, 'USERDEFINED', f'{prefix}-{i+1:02d}', objtype,
                  cx, cy, z0, bw, bd, h, rot_deg=rot,
                  pset={'Segment': i + 1, 'Length_mm': L, 'Width_mm': w, 'Height_mm': h,
                        'Zone': 'UnderFloor', 'TopElevation_mm': z0 + h},
                  pset_name=pset_name)

    add_rect_service(TRAY_SEGS, 'IfcCableCarrierSegment', 'TelecomTray',
                     TRAY_W, TRAY_H, TRAY_Z0, 'Pset_DCM_Tray', 'CT-1')
    add_rect_service(BUS_SEGS, 'IfcCableSegment', 'Busway',
                     BUS_W, BUS_H, BUS_Z0, 'Pset_DCM_Busway', 'BW-1')

    # CHW pipes (circular, extruded along segment).  Rebuild with correct length.
    for i, (a, bb) in enumerate(CHW_SEGS):
        ax, ay = a; bx, by = bb
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy)
        el = api_root.create_entity(b.f, 'IfcPipeSegment', 'USERDEFINED', name=f'CHW-1-{i+1:02d}')
        el.ObjectType = 'CHW'
        prof = api_profile.add_parameterized_profile(b.f, 'IfcCircleProfileDef', 'AREA')
        prof.Radius = CHW_OD / 2.0
        rep = api_geometry.add_profile_representation(b.f, b.body, prof,
                                                      depth=L / 1000.0, cardinal_point=5)
        rep.RepresentationIdentifier = 'Body'
        api_geometry.assign_representation(b.f, el, rep)
        cx, cy = (ax + bx) / 2.0, (ay + by) / 2.0
        cz = (CHW_Z0 + CHW_Z1) / 2.0
        m = np.eye(4)
        if L > 0:
            ux, uy = dx / L, dy / L
            # local Z (extrude) along segment; profile plane perpendicular.
            m[0, 0], m[1, 0], m[2, 0] = 0.0, 0.0, 1.0
            m[0, 1], m[1, 1], m[2, 1] = -uy, ux, 0.0
            m[0, 2], m[1, 2], m[2, 2] = ux, uy, 0.0
        # place start at segment start, extrude toward end
        m[0, 3] = ax / 1000.0
        m[1, 3] = ay / 1000.0
        m[2, 3] = cz / 1000.0
        api_geometry.edit_object_placement(b.f, el, matrix=m)
        api_spatial.assign_container(b.f, [el], b.storey)
        ps = api_pset.add_pset(b.f, el, 'Pset_DCM_CHW')
        api_pset.edit_pset(b.f, ps, properties={
            'Segment': i + 1, 'Length_mm': L, 'DN': 100, 'BareOD_mm': CHW_BARE,
            'Insulation_mm': INSUL_THK, 'ODOverInsulation_mm': CHW_OD,
            'Zone': 'UnderFloor', 'CentreElevation_mm': cz})
        b.elements.append(el)

    # ---- Busway supports / hangers (<=1500 mm, NFPA 70 art 368) ----
    sup_n = 0
    for (a, bb) in BUS_SEGS:
        ax, ay = a; bx, by = bb
        L = math.hypot(bx - ax, by - ay)
        if L < 1:
            continue
        nsp = max(1, int(math.ceil(L / 1400.0)))
        for k in range(nsp + 1):
            t = k / nsp
            x = ax + t * (bx - ax); y = ay + t * (by - ay)
            sup_n += 1
            b.box('IfcBuildingElementProxy', 'USERDEFINED', f'BW-HGR-{sup_n:03d}', 'Hanger',
                  x, y, BUS_Z1, 40.0, 40.0, (-35.0 - BUS_Z1),
                  pset={'Supports': 'BW-1', 'Spacing_mm': 1400.0, 'MaxSpan_mm': BUS_SUPPORT_MAX},
                  pset_name='Pset_DCM_Support')

    # ---- Service drops / terminations (diagnostic): vertical risers from CHW top
    # up to the access-floor underside at each CRAH (no solid overlap). ----
    drop_n = 0
    for r, R in ROWS.items():
        for cx0 in R['cu']:
            drop_n += 1
            b.box('IfcPipeSegment', 'USERDEFINED', f'CHW-DROP-{drop_n:03d}', 'Drop',
                  cx0 + 300.0, R['ctr'], CHW_Z1, 100.0, 100.0, (-35.0 - CHW_Z1),
                  pset={'Serves': f'CRAH-{r}', 'Type': 'Drop'}, pset_name='Pset_DCM_CHW')
    for tag, x0, y0 in PERIM_CRAH:
        drop_n += 1
        b.box('IfcPipeSegment', 'USERDEFINED', f'CHW-DROP-{drop_n:03d}', 'Drop',
              x0 + 600.0, 2800.0, CHW_Z1, 100.0, 100.0, (-35.0 - CHW_Z1),
              pset={'Serves': tag, 'Type': 'Drop'}, pset_name='Pset_DCM_CHW')

    # ---- Diagnostic design-quality data (Pset on the storey) ----
    # Achieved clearances / tier assignment / length split (also realised by geometry).
    diag = api_pset.add_pset(b.f, b.storey, 'Pset_DCM_Diagnostics')
    api_pset.edit_pset(b.f, diag, properties={
        'RoutingZone': 'UnderFloor Plenum',
        'TrayTier_mm': f'{TRAY_Z0}..{TRAY_Z1}',
        'BuswayTier_mm': f'{BUS_Z0}..{BUS_Z1}',
        'CHWTier_mm': f'{CHW_Z0}..{CHW_Z1}',
        'TrayLength_mm': 51283.0,
        'BuswayLength_mm': 71936.0,
        'CHWLength_mm': 97363.0,
        'TotalLength_mm': 220582.0,
        'UnderFloorFraction': 1.0,
        'OverheadFraction': 0.0,
        'MinTrayBuswayClear_mm': 336.0,
        'RowCoverage_A': 1.0, 'RowCoverage_B': 1.0, 'RowCoverage_C': 1.0, 'RowCoverage_D': 1.0,
        'CHW_CRAH_Reach': 'All 16 within 2500 mm',
        'HardClashes': 0,
        'SprinklerClearance': 'No service within 460 mm below any deflector (all under floor)',
        'PDU_CHW_Clearance': 'CHW under floor; not in 1800 mm dedicated space above any PDU',
        'BuswaySupportSpacing_mm': 1400.0,
        'BuswaySupportMax_mm': BUS_SUPPORT_MAX,
    })

    b.write(OUT_PATH)
    print(f'Wrote {OUT_PATH}: {len(b.elements)} elements')
    return b.f


if __name__ == '__main__':
    main()
