"""
Rueso 3D Home Compound v4.1 — Photo-Accurate Architectural GLB (Blender 4.x, Linear-sRGB Calibrated)
Modeled directly from the owner's 2 real street-level front photos (2026-12-31)
AND aligned to Google Satellite z20 + OSM/Overture road vectors (ถนนหลังสวน & ถนนยะบะ).

Coordinate Convention (with rotateDeg = -30.5 in rueso-3d-models.json):
  - Anchor origin (0,0,0) = (lng=101.516157, lat=6.386208) = (E +4.9m, N +7.5m) from GPS
  - Blender -X = FRONT facing ถนนยะบะ (WSW, where the owner stood for the photos)
  - Blender +X = DEPTH into plot (ENE, parallel to ถนนหลังสวน)
  - Blender +Y = LEFT in front photo (NNW, toward ถนนหลังสวน corner)
  - Blender -Y = RIGHT in front photo (SSE, along ถนนยะบะ toward neighbor)
  - Blender +Z = UP
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector

OUT_DIR = os.environ.get("LAB_OUT_DIR") or os.getcwd()
os.makedirs(OUT_DIR, exist_ok=True)


def srgb(r, g, b):
    """Convert exact sRGB (0..1) to Blender Linear RGB so colors match real photos 1:1."""
    def conv(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (conv(r), conv(g), conv(b))


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    engines = [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 800
    scene.render.film_transparent = False


def make_mat(name, color_srgb, roughness=0.62, metallic=0.0, emission_srgb=None, emission_strength=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        lin = srgb(*color_srgb[:3])
        bsdf.inputs["Base Color"].default_value = (*lin, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission_srgb and "Emission Color" in bsdf.inputs:
            elin = srgb(*emission_srgb[:3])
            bsdf.inputs["Emission Color"].default_value = (*elin, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_box(name, size, loc, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    return obj


def add_cyl(name, r, h, loc, mat, verts=12, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    return obj


def add_prism_gable_wall(name, x_center, thickness, y_center, width_y, z_base, h_peak, mat):
    """Triangular masonry gable wall facing +/-X."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    hx = thickness * 0.5
    hy = width_y * 0.5
    v0 = bm.verts.new((-hx, -hy, 0))
    v1 = bm.verts.new((-hx, hy, 0))
    v2 = bm.verts.new((-hx, 0, h_peak))
    v3 = bm.verts.new((hx, -hy, 0))
    v4 = bm.verts.new((hx, hy, 0))
    v5 = bm.verts.new((hx, 0, h_peak))
    bm.faces.new((v0, v1, v2))
    bm.faces.new((v4, v3, v5))
    bm.faces.new((v0, v3, v4, v1))
    bm.faces.new((v1, v4, v5, v2))
    bm.faces.new((v2, v5, v3, v0))
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (x_center, y_center, z_base)
    obj.data.materials.append(mat)
    return obj


def add_hip_roof(name, x_min, x_max, y_min, y_max, z_base, h_peak, mat, m_trim=None, ridge_ratio=0.45):
    """Solid 4-slope Thai CPAC hip roof with front (-X) tiled slope visible from the street!"""
    cx = 0.5 * (x_min + x_max)
    cy = 0.5 * (y_min + y_max)
    w = x_max - x_min
    d = y_max - y_min
    hw, hd = w * 0.5, d * 0.5

    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    v0 = bm.verts.new((-hw, -hd, 0))
    v1 = bm.verts.new((hw, -hd, 0))
    v2 = bm.verts.new((hw, hd, 0))
    v3 = bm.verts.new((-hw, hd, 0))
    if w >= d:
        rw = max(0.35, hw * ridge_ratio)
        r0 = bm.verts.new((-rw, 0, h_peak))
        r1 = bm.verts.new((rw, 0, h_peak))
        bm.faces.new((v0, v1, r1, r0))
        bm.faces.new((v2, v3, r0, r1))
        bm.faces.new((v1, v2, r1))
        bm.faces.new((v3, v0, r0))
    else:
        rd = max(0.35, hd * ridge_ratio)
        r0 = bm.verts.new((0, -rd, h_peak))
        r1 = bm.verts.new((0, rd, h_peak))
        bm.faces.new((v1, v2, r1, r0))
        bm.faces.new((v3, v0, r0, r1))
        bm.faces.new((v0, v1, r0))
        bm.faces.new((v2, v3, r1))
    bm.faces.new((v3, v2, v1, v0))
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (cx, cy, z_base)
    obj.data.materials.append(mat)

    if m_trim:
        add_box(f"{name}_FasciaF", (0.12, d + 0.08, 0.20), (x_min, cy, z_base + 0.04), m_trim)
        add_box(f"{name}_FasciaB", (0.12, d + 0.08, 0.20), (x_max, cy, z_base + 0.04), m_trim)
        add_box(f"{name}_FasciaR", (w + 0.08, 0.12, 0.20), (cx, y_min, z_base + 0.04), m_trim)
        add_box(f"{name}_FasciaL", (w + 0.08, 0.12, 0.20), (cx, y_max, z_base + 0.04), m_trim)
        if w >= d:
            add_box(f"{name}_Ridge", (max(0.7, w * ridge_ratio) + 0.15, 0.22, 0.16), (cx, cy, z_base + h_peak + 0.04), mat)
        else:
            add_box(f"{name}_Ridge", (0.22, max(0.7, d * ridge_ratio) + 0.15, 0.16), (cx, cy, z_base + h_peak + 0.04), mat)
    return obj


def add_pitched_gable_roof(name, x_min, x_max, y_center, span_y, z_eave, h_peak, thickness,
                           m_top, m_soffit, m_trim=None, m_outer_trim=None, add_rafters=False, add_ribs=False):
    """Solid pitched gable roof with ridge along X axis (gable faces -X and +X)."""
    cx = 0.5 * (x_min + x_max)
    length_x = x_max - x_min
    half_y = span_y * 0.5
    slope_len = math.hypot(half_y, h_peak)
    slope_ang = math.atan2(h_peak, half_y)

    for side, sgn in [("L", 1.0), ("R", -1.0)]:
        mid_y = y_center + sgn * half_y * 0.5
        mid_z = z_eave + h_peak * 0.5
        rot_x = -sgn * slope_ang
        add_box(f"{name}_Top{side}", (length_x, slope_len + 0.14, thickness),
                (cx, mid_y, mid_z + thickness * 0.35), m_top, rot=(rot_x, 0, 0))
        add_box(f"{name}_Sof{side}", (length_x - 0.04, slope_len, 0.08),
                (cx, mid_y, mid_z - thickness * 0.35), m_soffit, rot=(rot_x, 0, 0))
        if add_ribs:
            n_ribs = max(4, int(length_x / 0.50))
            for ri in range(n_ribs):
                rx = x_min + 0.22 + (length_x - 0.44) * ri / max(1, n_ribs - 1)
                add_box(f"{name}_Rib{side}_{ri}", (0.08, slope_len + 0.08, 0.06),
                        (rx, mid_y, mid_z + thickness * 0.85), m_top, rot=(rot_x, 0, 0))
        if add_rafters:
            n_raf = max(7, int(length_x / 1.05))
            for ri in range(n_raf):
                rx = x_min + 0.30 + (length_x - 0.60) * ri / max(1, n_raf - 1)
                add_box(f"{name}_Raf{side}_{ri}", (0.08, slope_len - 0.10, 0.14),
                        (rx, mid_y, mid_z - thickness * 0.55), m_soffit, rot=(rot_x, 0, 0))
        if m_trim:
            for end_tag, ex in [("F", x_min + 0.05), ("B", x_max - 0.05)]:
                add_box(f"{name}_Barge{side}_{end_tag}", (0.14, slope_len + 0.16, 0.20),
                        (ex, mid_y, mid_z - 0.01), m_trim, rot=(rot_x, 0, 0))
        if m_outer_trim:
            add_box(f"{name}_Cap{side}_F", (0.18, slope_len + 0.22, 0.11),
                    (x_min + 0.03, mid_y, mid_z + 0.12), m_outer_trim, rot=(rot_x, 0, 0))

    add_box(f"{name}_Ridge", (length_x + 0.10, 0.26, 0.18),
            (cx, y_center, z_eave + h_peak + thickness * 0.55), m_outer_trim or m_top)


def add_tall_french_window(prefix, x_wall, y_pos, z_center, w, h, m_frame, m_glass, m_awning):
    """Tall white multi-pane vertical window with dark curved wrought-iron rain awning (Photo 1)."""
    add_box(f"{prefix}_Outer", (0.12, w + 0.18, h + 0.18), (x_wall - 0.03, y_pos, z_center), m_frame)
    add_box(f"{prefix}_Glass", (0.15, w - 0.04, h - 0.04), (x_wall - 0.045, y_pos, z_center), m_glass)
    add_box(f"{prefix}_VMul", (0.17, 0.055, h), (x_wall - 0.055, y_pos, z_center), m_frame)
    for frac in (-0.28, 0.0, 0.28):
        add_box(f"{prefix}_HMul_{frac:.2f}", (0.17, w, 0.042), (x_wall - 0.055, y_pos, z_center + h * frac), m_frame)
    add_box(f"{prefix}_Sill", (0.22, w + 0.26, 0.07), (x_wall - 0.09, y_pos, z_center - h * 0.5 - 0.09), m_frame)
    # Curved dark awning canopy
    z_top = z_center + h * 0.5 + 0.14
    add_box(f"{prefix}_AwnC", (0.54, w * 0.64, 0.05), (x_wall - 0.28, y_pos, z_top + 0.08), m_awning)
    add_box(f"{prefix}_AwnL", (0.54, w * 0.38, 0.05), (x_wall - 0.28, y_pos + w * 0.45, z_top - 0.01),
            m_awning, rot=(math.radians(-26), 0, 0))
    add_box(f"{prefix}_AwnR", (0.54, w * 0.38, 0.05), (x_wall - 0.28, y_pos - w * 0.45, z_top - 0.01),
            m_awning, rot=(math.radians(26), 0, 0))
    for sy in (-w * 0.55, w * 0.55):
        add_box(f"{prefix}_Brk_{sy:.2f}", (0.44, 0.04, 0.20), (x_wall - 0.22, y_pos + sy, z_top - 0.12), m_awning)


def add_fence_pillar(name, x, y, h, m_grey, m_white):
    add_box(f"{name}_Col", (0.26, 0.26, h), (x, y, h * 0.5), m_grey)
    add_box(f"{name}_Cap1", (0.36, 0.36, 0.06), (x, y, h + 0.03), m_white)
    add_box(f"{name}_Cap2", (0.28, 0.28, 0.07), (x, y, h + 0.095), m_white)
    add_box(f"{name}_Cap3", (0.14, 0.14, 0.05), (x, y, h + 0.155), m_white)


def add_wrought_iron_panel(prefix, x, y0, y1, z0, z1, m_iron):
    length = abs(y1 - y0)
    yc = 0.5 * (y0 + y1)
    h = z1 - z0
    zc = 0.5 * (z0 + z1)
    add_box(f"{prefix}_Top", (0.045, length, 0.045), (x, yc, z1 - 0.02), m_iron)
    add_box(f"{prefix}_Sub", (0.035, length, 0.030), (x, yc, z1 - 0.14), m_iron)
    add_box(f"{prefix}_Bot", (0.045, length, 0.045), (x, yc, z0 + 0.03), m_iron)
    n_bars = max(4, int(length / 0.26))
    for i in range(n_bars + 1):
        by = min(y0, y1) + length * i / n_bars
        add_box(f"{prefix}_Bar_{i}", (0.026, 0.026, h), (x, by, zc), m_iron)
        if i < n_bars and i % 2 == 0:
            my = by + (length / n_bars) * 0.5
            add_box(f"{prefix}_ScrA_{i}", (0.022, 0.18, 0.022), (x, my, zc + 0.14),
                    m_iron, rot=(math.radians(42), 0, 0))
            add_box(f"{prefix}_ScrB_{i}", (0.022, 0.18, 0.022), (x, my, zc - 0.14),
                    m_iron, rot=(math.radians(-42), 0, 0))


def add_open_gate_leaf(prefix, x_hinge, y_hinge, leaf_len, z0, z1, inward_angle_deg, m_iron):
    ang = math.radians(inward_angle_deg)
    dx = math.cos(ang) * leaf_len
    dy = math.sin(ang) * leaf_len
    xc = x_hinge + dx * 0.5
    yc = y_hinge + dy * 0.5
    h = z1 - z0
    zc = 0.5 * (z0 + z1)
    rot_z = ang
    add_box(f"{prefix}_Top", (leaf_len, 0.045, 0.05), (xc, yc, z1 - 0.02), m_iron, rot=(0, 0, rot_z))
    add_box(f"{prefix}_Mid", (leaf_len, 0.035, 0.035), (xc, yc, z1 - 0.16), m_iron, rot=(0, 0, rot_z))
    add_box(f"{prefix}_Bot", (leaf_len, 0.045, 0.05), (xc, yc, z0 + 0.03), m_iron, rot=(0, 0, rot_z))
    add_box(f"{prefix}_End0", (0.05, 0.05, h), (x_hinge, y_hinge, zc), m_iron, rot=(0, 0, rot_z))
    add_box(f"{prefix}_End1", (0.05, 0.05, h), (x_hinge + dx, y_hinge + dy, zc), m_iron, rot=(0, 0, rot_z))
    for i in range(1, 7):
        t = i / 7.0
        add_box(f"{prefix}_B{i}", (0.025, 0.025, h), (x_hinge + dx * t, y_hinge + dy * t, zc), m_iron)


def add_parked_black_suv(prefix, cx, cy, z_floor, m_body, m_glass, m_tire, m_tail, m_chrome):
    add_box(f"{prefix}_Body", (4.35, 1.84, 0.78), (cx, cy, z_floor + 0.66), m_body)
    add_box(f"{prefix}_Cabin", (2.55, 1.64, 0.66), (cx - 0.25, cy, z_floor + 1.32), m_body)
    add_box(f"{prefix}_RearGlass", (0.10, 1.46, 0.50), (cx - 1.50, cy, z_floor + 1.30), m_glass)
    add_box(f"{prefix}_SideGlass", (2.20, 1.68, 0.44), (cx - 0.25, cy, z_floor + 1.32), m_glass)
    for sy in (-0.64, 0.64):
        add_box(f"{prefix}_Tail_{sy:.2f}", (0.08, 0.36, 0.14), (cx - 2.17, cy + sy, z_floor + 0.88), m_tail)
    add_box(f"{prefix}_Plate", (0.06, 0.38, 0.14), (cx - 2.18, cy, z_floor + 0.68), m_chrome)
    for wx in (cx - 1.30, cx + 1.32):
        for wy in (cy - 0.86, cy + 0.86):
            add_cyl(f"{prefix}_W_{wx:.1f}_{wy:.1f}", 0.35, 0.24, (wx, wy, z_floor + 0.35),
                    m_tire, verts=12, rot=(math.radians(90), 0, 0))


def add_motorbike_and_kids_bike(prefix, cx, cy, z_floor, m_black, m_pink, m_chrome, m_tail):
    add_box(f"{prefix}_MotoBody", (1.65, 0.46, 0.52), (cx, cy, z_floor + 0.56), m_black)
    add_box(f"{prefix}_MotoFront", (0.34, 0.50, 0.82), (cx + 0.62, cy, z_floor + 0.78), m_black)
    add_box(f"{prefix}_MotoBox", (0.42, 0.44, 0.34), (cx - 0.72, cy, z_floor + 1.06), m_black)
    add_box(f"{prefix}_MotoTail", (0.06, 0.16, 0.08), (cx - 0.84, cy, z_floor + 0.72), m_tail)
    add_box(f"{prefix}_MotoPlate", (0.04, 0.18, 0.12), (cx - 0.85, cy, z_floor + 0.56), m_chrome)
    for wx in (cx - 0.58, cx + 0.60):
        add_cyl(f"{prefix}_MW_{wx:.1f}", 0.25, 0.12, (wx, cy, z_floor + 0.25),
                m_black, verts=10, rot=(math.radians(90), 0, 0))

    bx, by = cx - 0.08, cy - 0.62
    add_box(f"{prefix}_KidFrame", (0.78, 0.08, 0.10), (bx, by, z_floor + 0.42), m_pink, rot=(0, math.radians(-18), 0))
    add_box(f"{prefix}_KidBar", (0.08, 0.42, 0.08), (bx + 0.30, by, z_floor + 0.68), m_pink)
    add_box(f"{prefix}_KidSeat", (0.18, 0.12, 0.06), (bx - 0.16, by, z_floor + 0.56), m_pink)
    for wx in (bx - 0.34, bx + 0.34):
        add_cyl(f"{prefix}_KW_{wx:.1f}", 0.19, 0.06, (wx, by, z_floor + 0.19),
                m_pink, verts=10, rot=(math.radians(90), 0, 0))


def add_tropical_tree(prefix, x, y, scale, m_trunk, m_leaf1, m_leaf2):
    add_cyl(f"{prefix}_Tr", 0.16 * scale, 2.5 * scale, (x, y, 1.25 * scale), m_trunk, verts=8)
    for idx, (ox, oy, oz, r, m) in enumerate([
        (0.0, 0.0, 3.1, 1.35, m_leaf1),
        (0.55, -0.35, 3.7, 1.05, m_leaf2),
        (-0.50, 0.40, 3.4, 1.00, m_leaf1),
        (0.10, 0.15, 4.2, 0.85, m_leaf2),
    ]):
        bpy.ops.mesh.primitive_ico_sphere_add(
            subdivisions=2, radius=r * scale,
            location=(x + ox * scale, y + oy * scale, oz * scale)
        )
        o = bpy.context.active_object
        o.name = f"{prefix}_Lf{idx}"
        o.scale = (1.1, 1.1, 0.72)
        bpy.ops.object.transform_apply(scale=True)
        o.data.materials.append(m)


def build_home_compound_v4():
    reset_scene()

    # ── True sRGB-Calibrated Colors Sampled Directly from Owner's 2 Real Photos! ──
    m_slate_grey = make_mat("SlateGreyWall", (0.48, 0.51, 0.55), 0.74)       # Ground floor & 1F walls
    m_light_grey = make_mat("LightCoolGrey", (0.76, 0.79, 0.82), 0.70)       # Upper 2F/3F swiftlet stucco
    m_mid_band = make_mat("MidGreyBand", (0.40, 0.43, 0.47), 0.76)           # Prominent dark-grey divider band
    m_dark_porch = make_mat("PorchShadowWall", (0.18, 0.20, 0.23), 0.84)     # Deep shadowed porch interior
    m_white = make_mat("CrispWhiteTrim", (0.96, 0.97, 0.98), 0.46)           # Quoins, window frames, fascia, caps
    m_offwhite_wall = make_mat("FenceBaseCream", (0.83, 0.82, 0.78), 0.82)   # Low concrete fence base
    m_stone_base = make_mat("PorchStoneBase", (0.58, 0.57, 0.54), 0.84)      # Porch pillar stone cladding
    m_concrete = make_mat("DrivewayConcrete", (0.64, 0.61, 0.57), 0.88)      # Driveway / courtyard concrete
    m_pillar_grey = make_mat("FencePillarGrey", (0.50, 0.53, 0.56), 0.76)    # Fence pillars

    m_swift_roof = make_mat("SwiftletDarkRedRoof", (0.38, 0.17, 0.16), 0.52, 0.12)  # 3F dark maroon-red roof
    m_swift_soffit = make_mat("DarkEaveSoffit", (0.19, 0.17, 0.16), 0.78)           # Exposed dark eaves/rafters
    m_cpac_red = make_mat("CrimsonCpacRoof", (0.56, 0.15, 0.16), 0.44, 0.08)        # 1F DEEP crimson-red CPAC roof
    m_cpac_dark = make_mat("CrimsonCpacDark", (0.44, 0.12, 0.13), 0.48, 0.08)       # Tile shadow rib accent
    m_carport_top = make_mat("CarportWhiteRoof", (0.86, 0.88, 0.90), 0.42, 0.12)    # 2-bay carport flat roof

    m_wrought_iron = make_mat("BlackWroughtIron", (0.12, 0.13, 0.14), 0.38, 0.68)   # Fence, gate, awnings
    m_vent_pipe = make_mat("DarkVentPipe", (0.16, 0.17, 0.18), 0.50, 0.15)          # Swiftlet PVC vent pipes
    # Crisp reflective dark teal-green glass so white French mullions POP cleanly (matches Photo 1!)
    m_glass = make_mat("FrenchWindowGlass", (0.14, 0.27, 0.28), 0.07, 0.22, (1.0, 0.85, 0.55), 0.12)
    m_glass_dark = make_mat("CarDarkGlass", (0.07, 0.09, 0.11), 0.06, 0.28)
    m_lamp_glow = make_mat("WarmLantern", (1.0, 0.90, 0.65), 0.20, 0.0, (1.0, 0.86, 0.50), 3.4)

    m_ac_body = make_mat("ACUnitWhite", (0.90, 0.91, 0.92), 0.42)
    m_ac_grille = make_mat("ACGrilleDark", (0.20, 0.22, 0.24), 0.55)
    m_suv_black = make_mat("GlossBlackSUV", (0.07, 0.075, 0.085), 0.16, 0.65)
    m_tire = make_mat("RubberTire", (0.10, 0.10, 0.11), 0.88)
    m_tail_red = make_mat("TailLightRed", (0.85, 0.10, 0.10), 0.15, 0.1, (1.0, 0.14, 0.12), 1.8)
    m_chrome = make_mat("SilverChrome", (0.86, 0.88, 0.90), 0.22, 0.78)
    m_pink = make_mat("KidsBikePink", (0.94, 0.44, 0.62), 0.35, 0.15)

    m_pole_conc = make_mat("UtilityPoleGrey", (0.36, 0.32, 0.28), 0.90)
    m_trunk = make_mat("TreeTrunk", (0.28, 0.20, 0.13), 0.90)
    m_leaf1 = make_mat("LeafDeepGreen", (0.16, 0.38, 0.17), 0.82)
    m_leaf2 = make_mat("LeafBrightGreen", (0.24, 0.48, 0.21), 0.80)

    # ========================================================================
    # 0. CONCRETE COURTYARD / DRIVEWAY & GROUND APRON
    # ========================================================================
    add_box("CourtyardSlab", (12.0, 9.2, 0.12), (-0.5, -4.3, 0.06), m_concrete)
    add_box("LeftWalkApron", (13.3, 6.4, 0.12), (0.15, 3.3, 0.06), m_concrete)

    # ========================================================================
    # 1. LEFT (+Y): TALL 3-STORY GREY & WHITE SWIFTLET + LIVING BUILDING
    #    Footprint: x in [-5.5, +6.8] (12.3m deep), y in [+0.2, +6.4] (6.2m wide)
    # ========================================================================
    sx0, sx1 = -5.5, 6.8
    sy0, sy1 = 0.2, 6.4
    scx, scy = 0.5 * (sx0 + sx1), 0.5 * (sy0 + sy1)
    sdx, sdy = sx1 - sx0, sy1 - sy0

    # Ground Floor (Living Area — Medium Slate Grey, z = 0.12..3.18)
    add_box("Sw_GF_Base", (sdx + 0.14, sdy + 0.14, 0.22), (scx, scy, 0.17), m_mid_band)
    add_box("Sw_GF_Walls", (sdx, sdy, 2.94), (scx, scy, 1.71), m_slate_grey)
    add_box("Sw_GF_Stripe1", (sdx + 0.04, sdy + 0.04, 0.055), (scx, scy, 1.18), m_white)
    add_box("Sw_GF_Stripe2", (sdx + 0.04, sdy + 0.04, 0.055), (scx, scy, 2.74), m_white)
    add_box("Sw_GF_Cornice", (sdx + 0.16, sdy + 0.16, 0.14), (scx, scy, 3.16), m_white)
    add_box("Sw_GF_Band", (sdx + 0.10, sdy + 0.10, 0.22), (scx, scy, 3.34), m_mid_band)

    # Upper 2 Floors (Swiftlet Floors 2 & 3 — Light Cool Grey, z = 3.45..8.45)
    add_box("Sw_F2_Walls", (sdx, sdy, 2.46), (scx, scy, 4.68), m_light_grey)
    add_box("Sw_MidBand", (sdx + 0.08, sdy + 0.08, 0.44), (scx, scy, 6.13), m_mid_band)
    add_box("Sw_MidTrimBot", (sdx + 0.11, sdy + 0.11, 0.055), (scx, scy, 5.89), m_white)
    add_box("Sw_MidTrimTop", (sdx + 0.11, sdy + 0.11, 0.055), (scx, scy, 6.37), m_white)
    add_box("Sw_F3_Walls", (sdx, sdy, 2.08), (scx, scy, 7.42), m_light_grey)

    # Gable Triangles (-X front & +X rear, refined authentic slope height 1.72m)
    add_prism_gable_wall("Sw_GableFront", sx0 + 0.14, 0.28, scy, sdy, 8.46, 1.72, m_light_grey)
    add_prism_gable_wall("Sw_GableRear", sx1 - 0.14, 0.28, scy, sdy, 8.46, 1.72, m_light_grey)
    add_box("Sw_TopLine", (sdx + 0.08, sdy + 0.08, 0.07), (scx, scy, 8.44), m_white)

    # Sleek White Corner Quoins (flat Thai plaster molding relief 0.035m — Photo 1 exact look!)
    for qx_i, qx in enumerate([sx0, sx1]):
        for qy_i, qy in enumerate([sy0, sy1]):
            sx_dir = -1 if qx_i == 0 else 1
            sy_dir = -1 if qy_i == 0 else 1
            for zi, qz in enumerate([0.62, 1.04, 1.52, 1.98, 2.46, 2.90,
                                     3.78, 4.24, 4.70, 5.16, 5.62,
                                     6.66, 7.12, 7.58, 8.04]):
                long_x = (zi % 2 == 0)
                bx_sz = 0.50 if long_x else 0.30
                by_sz = 0.30 if long_x else 0.50
                add_box(f"Sw_Q_{qx_i}_{qy_i}_{zi}", (bx_sz, by_sz, 0.28),
                        (qx + sx_dir * 0.025 - sx_dir * (bx_sz * 0.48),
                         qy + sy_dir * 0.025 - sy_dir * (by_sz * 0.48), qz), m_white)

    # Ground Floor Street-Facing (-X) Details: 2 Tall White French Windows + Curved Awnings + AC
    add_tall_french_window("Sw_Win1", sx0, sy1 - 1.05, 1.62, 0.86, 1.88, m_white, m_glass, m_wrought_iron)
    add_tall_french_window("Sw_Win2", sx0, sy1 - 2.95, 1.62, 0.86, 1.88, m_white, m_glass, m_wrought_iron)
    add_box("Sw_SmallWinF", (0.12, 0.50, 0.48), (sx0 - 0.04, sy0 + 1.98, 2.26), m_white)
    add_box("Sw_SmallWinG", (0.14, 0.36, 0.34), (sx0 - 0.05, sy0 + 1.98, 2.26), m_glass)
    add_box("Sw_AC_Box", (0.36, 0.82, 0.56), (sx0 - 0.22, sy0 + 1.24, 2.22), m_ac_body)
    add_cyl("Sw_AC_Fan", 0.21, 0.05, (sx0 - 0.41, sy0 + 1.38, 2.22),
            m_ac_grille, verts=12, rot=(0, math.radians(90), 0))
    add_box("Sw_AC_Brk1", (0.42, 0.05, 0.06), (sx0 - 0.21, sy0 + 0.94, 1.91), m_wrought_iron)
    add_box("Sw_AC_Brk2", (0.42, 0.05, 0.06), (sx0 - 0.21, sy0 + 1.54, 1.91), m_wrought_iron)

    # Courtyard-Facing (-Y) Side Wall Ground Floor: White 3-Panel Window + Side Door
    add_box("Sw_SideWinF", (1.35, 0.14, 1.40), (sx0 + 1.45, sy0 - 0.04, 1.86), m_white)
    add_box("Sw_SideWinG", (1.18, 0.16, 1.22), (sx0 + 1.45, sy0 - 0.05, 1.86), m_glass)
    for mx in (-0.38, 0.0, 0.38):
        add_box(f"Sw_SideWinM_{mx:.2f}", (0.05, 0.18, 1.22), (sx0 + 1.45 + mx, sy0 - 0.06, 1.86), m_white)
    add_box("Sw_SideDoorF", (1.10, 0.14, 2.15), (sx0 + 3.25, sy0 - 0.04, 1.25), m_white)
    add_box("Sw_SideDoorG", (0.92, 0.16, 1.96), (sx0 + 3.25, sy0 - 0.05, 1.25), m_glass)

    # Swiftlet Ventilation PVC Pipes (2 neat rows on Front -X & Courtyard -Y & +Y walls)
    for row_i, vz in enumerate([5.38, 8.05]):
        for pi in range(6):
            py = sy0 + 0.65 + (sdy - 1.30) * pi / 5.0
            add_cyl(f"Sw_VentF_{row_i}_{pi}", 0.062, 0.16, (sx0 - 0.05, py, vz),
                    m_vent_pipe, verts=8, rot=(0, math.radians(90), 0))
        for pi in range(8):
            px = sx0 + 0.90 + (sdx - 1.80) * pi / 7.0
            add_cyl(f"Sw_VentS_{row_i}_{pi}", 0.058, 0.16, (px, sy0 - 0.05, vz),
                    m_vent_pipe, verts=8, rot=(math.radians(90), 0, 0))
            add_cyl(f"Sw_VentN_{row_i}_{pi}", 0.058, 0.16, (px, sy1 + 0.05, vz),
                    m_vent_pipe, verts=8, rot=(math.radians(90), 0, 0))

    # Signature Large Circular White-Ringed Vent Medallion in Front Gable Triangle!
    add_cyl("Sw_GableCircleOuter", 0.56, 0.12, (sx0 - 0.05, scy, 9.10),
            m_white, verts=22, rot=(0, math.radians(90), 0))
    add_cyl("Sw_GableCircleInner", 0.44, 0.14, (sx0 - 0.06, scy, 9.10),
            m_light_grey, verts=22, rot=(0, math.radians(90), 0))

    # Wide-Overhang Dark Maroon-Brown Corrugated Gable Roof with Exposed Dark Rafters!
    add_pitched_gable_roof(
        "Sw_Roof", sx0 - 0.85, sx1 + 0.65, scy, sdy + 1.65, 8.22, 2.02, 0.14,
        m_swift_roof, m_swift_soffit, m_swift_soffit, m_swift_roof, add_rafters=True, add_ribs=False
    )

    # ========================================================================
    # 2. CENTER: ATTACHED 1-STORY GREY HOUSE WITH DEEP CRIMSON-RED CPAC HIP+GABLE ROOF
    #    Main house body: x in [-0.6, +6.8], y in [-4.4, +0.2]
    #    Front covered porch on left: x in [-2.8, -0.6], y in [-1.75, +0.2]
    # ========================================================================
    hx0, hx1 = -0.6, 6.8
    hy0, hy1 = -4.4, 0.2
    hcx, hcy = 0.5 * (hx0 + hx1), 0.5 * (hy0 + hy1)
    hdx, hdy = hx1 - hx0, hy1 - hy0

    add_box("H1_Plinth", (hdx + 0.12, hdy + 0.12, 0.34), (hcx, hcy, 0.23), m_stone_base)
    add_box("H1_Walls", (hdx, hdy, 3.04), (hcx, hcy, 1.88), m_slate_grey)
    add_box("H1_TopBand", (hdx + 0.14, hdy + 0.14, 0.16), (hcx, hcy, 3.34), m_white)

    # Recessed Shadowed Porch + 2 Chunky Striped Grey Pillars with Stone Cladding Bases
    add_box("H1_PorchFloor", (2.30, 1.98, 0.36), (-1.70, -0.78, 0.24), m_concrete)
    add_box("H1_PorchStep", (0.42, 1.50, 0.18), (-2.96, -0.78, 0.15), m_concrete)
    add_box("H1_PorchBackDark", (0.14, 1.82, 2.74), (-0.64, -0.76, 1.72), m_dark_porch)
    for pi, px in enumerate([-2.64, -1.10]):
        py = -1.58
        add_box(f"H1_PBase_{pi}", (0.44, 0.44, 0.46), (px, py, 0.56), m_stone_base)
        add_box(f"H1_PCol_{pi}", (0.38, 0.38, 2.30), (px, py, 1.94), m_slate_grey)
        for gz in (1.28, 1.88, 2.48):
            add_box(f"H1_PGrv_{pi}_{gz:.2f}", (0.41, 0.41, 0.055), (px, py, gz), m_white)
    add_box("H1_PorchRoof", (2.56, 2.26, 0.22), (-1.72, -0.82, 3.18), m_slate_grey)
    add_box("H1_PorchTrim1", (2.68, 2.38, 0.08), (-1.72, -0.82, 3.07), m_white)
    add_box("H1_PorchTrim2", (2.74, 2.44, 0.09), (-1.72, -0.82, 3.31), m_white)

    # White-Framed 6-Pane Double French Glass Door + Hanging Outdoor Wall Lantern
    dy_door = -2.92
    add_box("H1_DoorOuter", (0.14, 1.72, 2.24), (hx0 - 0.04, dy_door, 1.48), m_white)
    add_box("H1_DoorGlass", (0.16, 1.50, 2.02), (hx0 - 0.05, dy_door, 1.48), m_glass)
    add_box("H1_DoorCtr", (0.18, 0.09, 2.08), (hx0 - 0.06, dy_door, 1.48), m_white)
    for my in (-0.38, 0.38):
        add_box(f"H1_DoorVM_{my:.2f}", (0.18, 0.045, 2.04), (hx0 - 0.06, dy_door + my, 1.48), m_white)
    for mz in (0.96, 1.48, 1.98):
        add_box(f"H1_DoorHM_{mz:.2f}", (0.18, 1.54, 0.045), (hx0 - 0.06, dy_door, mz), m_white)
    add_box("H1_LanternArm", (0.22, 0.06, 0.06), (hx0 - 0.14, dy_door, 2.86), m_wrought_iron)
    add_box("H1_LanternCap", (0.18, 0.18, 0.08), (hx0 - 0.22, dy_door, 2.82), m_wrought_iron)
    add_box("H1_LanternGlow", (0.14, 0.14, 0.18), (hx0 - 0.22, dy_door, 2.70), m_lamp_glow)

    # Signature DEEP CRIMSON-RED CPAC HIP ROOF (sloping cleanly toward the street above the French door!)
    add_hip_roof(
        "H1_MainRedHipRoof", hx0 - 0.72, hx1 + 0.55, hy0 - 0.45, hy1 + 0.25, 3.36, 2.02,
        m_cpac_red, m_trim=m_white, ridge_ratio=0.52
    )

    # Iconic Front-Facing Grey Gable with Double White Stepped Bargeboards & Crimson Cap above Porch!
    fg_y = -1.25
    add_prism_gable_wall("H1_FrontGableWall", -2.42, 0.30, fg_y, 3.20, 3.38, 1.56, m_light_grey)
    # Solid red hip-junction dormer roof projecting from main hip roof to the front gable!
    add_pitched_gable_roof(
        "H1_FrontGableRoof", -2.68, 2.40, fg_y, 3.72, 3.34, 1.76, 0.14,
        m_cpac_red, m_white, m_white, m_cpac_dark, add_rafters=False, add_ribs=True
    )

    # ========================================================================
    # 3. RIGHT (-Y): 2-BAY MODERN FLAT-ROOFED CARPORT + GLOSSY BLACK SUV
    #    Footprint: x in [-1.2, +5.4] (6.6m deep), y in [-9.0, -4.4] (4.6m wide)
    # ========================================================================
    cx0, cx1 = -1.2, 5.4
    cy0, cy1 = -9.0, -4.4
    ccx, ccy = 0.5 * (cx0 + cx1), 0.5 * (cy0 + cy1)
    cdx, cdy = cx1 - cx0, cy1 - cy0

    add_box("Cp_RoofSlab", (cdx, cdy, 0.16), (ccx, ccy, 3.16), m_carport_top)
    add_box("Cp_FasciaF1", (0.18, cdy + 0.16, 0.28), (cx0 - 0.04, ccy, 3.12), m_white)
    add_box("Cp_FasciaF2", (0.24, cdy + 0.24, 0.10), (cx0 - 0.06, ccy, 3.26), m_slate_grey)
    add_box("Cp_FasciaR1", (cdx + 0.16, 0.18, 0.28), (ccx, cy0 - 0.04, 3.12), m_white)
    add_box("Cp_FasciaR2", (cdx + 0.24, 0.24, 0.10), (ccx, cy0 - 0.06, 3.26), m_slate_grey)
    add_box("Cp_FasciaB", (0.16, cdy + 0.16, 0.26), (ccx + cdx * 0.5, ccy, 3.12), m_white)

    for px in (cx0 + 0.14, cx1 - 0.14):
        for py in (cy1 - 0.08, 0.5 * (cy0 + cy1), cy0 + 0.12):
            add_box(f"Cp_Col_{px:.1f}_{py:.1f}", (0.20, 0.20, 2.98), (px, py, 1.59), m_white)
            add_box(f"Cp_ColIn_{px:.1f}_{py:.1f}", (0.14, 0.14, 2.94), (px, py, 1.59), m_slate_grey)

    for si in range(7):
        sx = cx0 + 0.75 + (cdx - 1.30) * si / 6.0
        add_box(f"Cp_SlatR_{si}", (0.10, 0.12, 2.92), (sx, cy0 + 0.14, 1.56), m_white)
    for si in range(5):
        sy = cy0 + 0.45 + 1.80 * si / 4.0
        add_box(f"Cp_SlatB_{si}", (0.12, 0.10, 2.92), (cx1 - 0.16, sy, 1.56), m_white)

    add_parked_black_suv("Car_BlackSUV", 1.85, -5.58, 0.12, m_suv_black, m_glass_dark, m_tire, m_tail_red, m_chrome)
    add_motorbike_and_kids_bike("Yard_Bikes", -2.15, -3.02, 0.12, m_wrought_iron, m_pink, m_chrome, m_tail_red)

    # ========================================================================
    # 4. FRONT (-X) GREY-PILLAR & BLACK WROUGHT-IRON SCROLLWORK FENCE + OPEN GATE
    # ========================================================================
    fx = -6.50
    add_box("Fence_BaseL", (0.20, 6.20, 0.68), (fx, 3.30, 0.34), m_offwhite_wall)
    add_box("Fence_CopeL", (0.26, 6.24, 0.06), (fx, 3.30, 0.70), m_white)
    add_wrought_iron_panel("Fence_IronL1", fx, 6.26, 3.44, 0.72, 1.52, m_wrought_iron)
    add_wrought_iron_panel("Fence_IronL2", fx, 3.16, 0.34, 0.72, 1.52, m_wrought_iron)

    add_box("Fence_BaseR", (0.20, 4.65, 0.68), (fx, -6.575, 0.34), m_offwhite_wall)
    add_box("Fence_CopeR", (0.26, 4.69, 0.06), (fx, -6.575, 0.70), m_white)
    add_wrought_iron_panel("Fence_IronR1", fx, -4.39, -6.52, 0.72, 1.52, m_wrought_iron)
    add_wrought_iron_panel("Fence_IronR2", fx, -6.80, -8.76, 0.72, 1.52, m_wrought_iron)

    for idx, py in enumerate([6.40, 3.30, 0.20, -4.25, -6.66, -8.90]):
        add_fence_pillar(f"Fence_Pillar_{idx}", fx, py, 1.64, m_pillar_grey, m_white)

    add_open_gate_leaf("Gate_Left", fx + 0.12, 0.06, 1.85, 0.14, 1.52, 8.0, m_wrought_iron)
    add_open_gate_leaf("Gate_Right", fx + 0.12, -4.11, 1.95, 0.14, 1.52, -14.0, m_wrought_iron)

    # Concrete Electric Utility Pole at SE Corner of Fence (compact clean streetlamp)
    add_cyl("UtilityPole", 0.12, 8.2, (fx - 0.16, -9.15, 4.1), m_pole_conc, verts=8)
    add_box("PoleCrossarm", (0.12, 1.25, 0.12), (fx - 0.16, -9.15, 7.65), m_wrought_iron)
    add_box("PoleLampArm", (1.15, 0.06, 0.06), (fx - 0.68, -9.15, 6.20), m_wrought_iron, rot=(0, math.radians(-14), 0))
    add_box("PoleLampHead", (0.36, 0.16, 0.08), (fx - 1.24, -9.15, 6.34), m_lamp_glow)

    # Lush Tropical Trees strictly BEHIND the Carport (East/SE rear)
    add_tropical_tree("Tree_Rear1", 7.6, -6.2, 1.35, m_trunk, m_leaf1, m_leaf2)
    add_tropical_tree("Tree_Rear2", 8.8, -2.0, 1.15, m_trunk, m_leaf1, m_leaf2)

    # ========================================================================
    # EXPORT GLB + RENDER STREET-LEVEL & AERIAL PREVIEWS
    # ========================================================================
    glb_path = os.path.join(OUT_DIR, "rueso_home_villa.glb")
    png_front = os.path.join(OUT_DIR, "rueso_home_villa_preview.png")
    png_aerial = os.path.join(OUT_DIR, "rueso_home_villa_aerial.png")

    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_yup=True,
        export_cameras=False,
        export_lights=False,
        export_materials="EXPORT",
    )

    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 26.0
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    sun_data = bpy.data.lights.new("Sun", type="SUN")
    sun_data.energy = 4.0
    sun_obj = bpy.data.objects.new("Sun", sun_data)
    bpy.context.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = (math.radians(42), math.radians(24), math.radians(-55))

    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (*srgb(0.42, 0.64, 0.90), 1.0)
        bg.inputs[1].default_value = 1.05

    # Render 1: Exact Street-Level Front View (matching Photo 1 angle!)
    cam_obj.location = (-19.5, -3.0, 2.8)
    direction = Vector((-2.2, -1.0, 3.8)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = png_front
    try:
        bpy.ops.render.render(write_still=True)
    except Exception as exc:
        print(f"[warn] front preview render failed: {exc}", flush=True)

    # Render 2: Elevated 3/4 Aerial View
    cam_data.lens = 35.0
    cam_obj.location = (-21.0, -16.5, 16.5)
    direction = Vector((0.5, -1.2, 3.2)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = png_aerial
    try:
        bpy.ops.render.render(write_still=True)
    except Exception as exc:
        print(f"[warn] aerial preview render failed: {exc}", flush=True)

    print(f"LAB_PROGRESS 100 Exported {glb_path} ({os.path.getsize(glb_path)} bytes)", flush=True)


if __name__ == "__main__":
    print("LAB_PROGRESS 15 Building Photo-Accurate Rueso Home Compound v4.1...", flush=True)
    build_home_compound_v4()
