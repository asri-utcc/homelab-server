"""
Rueso 3D City — Hero Landmark & 3D Vehicle GLB Generator (Blender 4.x)
Generates 6 clean, real-world-meter-scaled architectural GLB models + preview PNGs
into LAB_OUT_DIR (or current directory):
  1. rueso_home_villa.glb       (บ้านของมึง — Modern Thai 2-story house)
  2. rueso_mosque_jamiyah.glb   (มัสยิดยุมอียะห์ — Southern Thai Grand Mosque)
  3. rueso_railway_station.glb  (สถานีรถไฟรือเสาะ — Classic SRT Station + tracks)
  4. rueso_hospital.glb         (โรงพยาบาลรือเสาะ — 3-story civic hospital + cross)
  5. rueso_fresh_market.glb     (ตลาดสดเทศบาลรือเสาะ — Ventilated Thai market hall)
  6. rueso_3d_car.glb           (รถนำทาง 3D — Sleek SUV facing +Y in Blender / -Z in glTF)
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector, Euler

OUT_DIR = os.environ.get("LAB_OUT_DIR") or os.getcwd()
os.makedirs(OUT_DIR, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [
        i.identifier for i in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items
    ] else "BLENDER_EEVEE"
    scene.render.resolution_x = 640
    scene.render.resolution_y = 480
    scene.render.film_transparent = True


def make_mat(name, color, roughness=0.65, metallic=0.0, emission=None, emission_strength=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color[:3], 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission[:3], 1.0)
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


def add_cyl(name, r, h, loc, mat, verts=16, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    return obj


def add_cone(name, r1, r2, h, loc, mat, verts=16):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=h, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    return obj


def add_dome(name, radius, loc, mat, segs=20, rings=10, height_scale=1.15):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    # Upper hemisphere with slight onion/ogee taper
    rings_verts = []
    for r in range(rings + 1):
        phi = (r / rings) * (math.pi * 0.5)
        z = math.sin(phi) * radius * height_scale
        rad = math.cos(phi) * radius
        if r == rings:
            top_v = bm.verts.new((0, 0, z))
            rings_verts.append([top_v])
        else:
            ring_v = []
            for s in range(segs):
                theta = (s / segs) * math.tau
                ring_v.append(bm.verts.new((math.cos(theta) * rad, math.sin(theta) * rad, z)))
            rings_verts.append(ring_v)
    for r in range(rings):
        cur = rings_verts[r]
        nxt = rings_verts[r + 1]
        if len(nxt) == 1:
            for s in range(segs):
                bm.faces.new((cur[s], cur[(s + 1) % segs], nxt[0]))
        else:
            for s in range(segs):
                bm.faces.new((cur[s], cur[(s + 1) % segs], nxt[(s + 1) % segs], nxt[s]))
    bm.to_mesh(mesh)
    bm.free()
    obj.location = loc
    obj.data.materials.append(mat)
    for p in mesh.polygons:
        p.use_smooth = True
    return obj


def add_hip_roof(name, w, d, h, z_base, mat, ridge_ratio=0.45, loc_xy=(0, 0)):
    """Creates a clean Thai hip roof (หลังคาปั้นหยา) along X (if w >= d) or Y."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    hw, hd = w * 0.5, d * 0.5
    v0 = bm.verts.new((-hw, -hd, 0))
    v1 = bm.verts.new((hw, -hd, 0))
    v2 = bm.verts.new((hw, hd, 0))
    v3 = bm.verts.new((-hw, hd, 0))
    if w >= d:
        rw = max(0.2, hw * ridge_ratio)
        r0 = bm.verts.new((-rw, 0, h))
        r1 = bm.verts.new((rw, 0, h))
        bm.faces.new((v0, v1, r1, r0))
        bm.faces.new((v2, v3, r0, r1))
        bm.faces.new((v1, v2, r1))
        bm.faces.new((v3, v0, r0))
    else:
        rd = max(0.2, hd * ridge_ratio)
        r0 = bm.verts.new((0, -rd, h))
        r1 = bm.verts.new((0, rd, h))
        bm.faces.new((v1, v2, r1, r0))
        bm.faces.new((v3, v0, r0, r1))
        bm.faces.new((v0, v1, r0))
        bm.faces.new((v2, v3, r1))
    bm.faces.new((v3, v2, v1, v0))
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (loc_xy[0], loc_xy[1], z_base)
    obj.data.materials.append(mat)
    return obj


def add_gable_roof(name, w, d, h, z_base, mat, loc_xy=(0, 0)):
    """Creates a pitched gable roof along X axis."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    hw, hd = w * 0.5, d * 0.5
    v0 = bm.verts.new((-hw, -hd, 0))
    v1 = bm.verts.new((hw, -hd, 0))
    v2 = bm.verts.new((hw, hd, 0))
    v3 = bm.verts.new((-hw, hd, 0))
    r0 = bm.verts.new((-hw, 0, h))
    r1 = bm.verts.new((hw, 0, h))
    bm.faces.new((v0, v1, r1, r0))
    bm.faces.new((v2, v3, r0, r1))
    bm.faces.new((v1, v2, r1))
    bm.faces.new((v3, v0, r0))
    bm.faces.new((v3, v2, v1, v0))
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (loc_xy[0], loc_xy[1], z_base)
    obj.data.materials.append(mat)
    return obj


def add_tree(prefix, x, y, scale=1.0, trunk_mat=None, leaf_mat=None):
    add_cyl(f"{prefix}_trunk", 0.22 * scale, 1.8 * scale, (x, y, 0.9 * scale), trunk_mat, verts=8)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.25 * scale, location=(x, y, 2.5 * scale))
    c1 = bpy.context.active_object
    c1.name = f"{prefix}_crown1"
    c1.scale = (1.0, 1.0, 0.85)
    bpy.ops.object.transform_apply(scale=True)
    c1.data.materials.append(leaf_mat)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.9 * scale, location=(x + 0.45 * scale, y - 0.3 * scale, 3.1 * scale))
    c2 = bpy.context.active_object
    c2.name = f"{prefix}_crown2"
    c2.data.materials.append(leaf_mat)


def export_and_preview(stem, cam_dist=28.0, cam_z=16.0, target_z=4.0):
    glb_path = os.path.join(OUT_DIR, f"{stem}.glb")
    png_path = os.path.join(OUT_DIR, f"{stem}_preview.png")

    # Export GLB (only mesh objects, no camera/lights)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_yup=True,
        export_cameras=False,
        export_lights=False,
        export_materials="EXPORT",
    )

    # Render fast preview
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    cam_obj.location = (cam_dist * 0.78, -cam_dist * 0.78, cam_z)
    direction = Vector((0, 0, target_z)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    sun_data = bpy.data.lights.new("Sun", type="SUN")
    sun_data.energy = 3.5
    sun_obj = bpy.data.objects.new("Sun", sun_data)
    bpy.context.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = (math.radians(48), math.radians(15), math.radians(32))

    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.14, 0.22, 0.34, 1.0)
        bg.inputs[1].default_value = 0.85

    scene.render.filepath = png_path
    try:
        bpy.ops.render.render(write_still=True)
    except Exception as exc:
        print(f"[warn] preview render failed for {stem}: {exc}", flush=True)
    print(f"Exported {glb_path} ({os.path.getsize(glb_path)} bytes)", flush=True)


# ── 1. HOME VILLA (บ้านของมึง — Modern Thai 2-Story House) ──────────────────
def build_home_villa():
    reset_scene()
    m_cream = make_mat("WallCream", (0.94, 0.90, 0.82), 0.75)
    m_accent = make_mat("WallStone", (0.58, 0.56, 0.54), 0.8)
    m_roof = make_mat("RoofTerracotta", (0.68, 0.24, 0.14), 0.55)
    m_trim = make_mat("TrimWhite", (0.97, 0.97, 0.97), 0.5)
    m_dark = make_mat("SteelDark", (0.14, 0.16, 0.20), 0.35, 0.65)
    m_glass = make_mat("GlassWarm", (0.22, 0.34, 0.44), 0.12, 0.15, (1.0, 0.78, 0.38), 1.35)
    m_lawn = make_mat("LawnBase", (0.22, 0.44, 0.20), 0.9)
    m_plinth = make_mat("Plinth", (0.72, 0.70, 0.66), 0.85)
    m_trunk = make_mat("Trunk", (0.32, 0.20, 0.12), 0.9)
    m_leaf = make_mat("Leaf", (0.16, 0.46, 0.18), 0.8)

    # Yard base & plinth
    add_box("Yard", (13.5, 11.5, 0.2), (0, 0, 0.1), m_lawn)
    add_box("Plinth", (10.6, 8.6, 0.45), (-0.4, 0.3, 0.32), m_plinth)
    # Main 2-story volume
    add_box("Floor1", (9.8, 7.8, 3.1), (-0.4, 0.3, 2.05), m_cream)
    add_box("Floor2", (8.8, 7.2, 2.9), (-0.6, 0.5, 5.05), m_cream)
    add_box("AccentCol", (2.4, 7.4, 6.0), (2.4, 0.45, 3.55), m_accent)
    # Balcony & railing
    add_box("BalconySlab", (5.2, 2.0, 0.24), (-1.8, -3.5, 3.55), m_trim)
    add_box("BalconyRail", (5.1, 0.1, 0.95), (-1.8, -4.42, 4.15), m_dark)
    add_box("BalconySideL", (0.1, 1.9, 0.95), (-4.3, -3.5, 4.15), m_dark)
    add_box("BalconySideR", (0.1, 1.9, 0.95), (0.7, -3.5, 4.15), m_dark)
    # Carport canopy on right side
    add_box("CarportRoof", (4.0, 5.6, 0.22), (4.6, -0.8, 3.25), m_dark)
    for cx, cy in [(6.3, -3.3), (6.3, 1.7)]:
        add_box(f"CarCol_{cx}_{cy}", (0.3, 0.3, 3.1), (cx, cy, 1.65), m_trim)
    # Windows (front & sides)
    for wx in [-3.4, -1.6, 0.2]:
        add_box(f"WinF1_{wx}", (1.35, 0.14, 1.85), (wx, -3.62, 1.95), m_glass)
        add_box(f"WinF2_{wx}", (1.35, 0.14, 1.75), (wx, -3.12, 4.95), m_glass)
    for wy in [-1.5, 1.5]:
        add_box(f"WinL1_{wy}", (0.14, 1.6, 1.5), (-5.32, wy, 2.1), m_glass)
        add_box(f"WinL2_{wy}", (0.14, 1.6, 1.5), (-5.02, wy, 5.0), m_glass)
    # Overhang fascia & terracotta hip roof
    add_box("Eaves", (10.6, 8.8, 0.24), (-0.6, 0.5, 6.55), m_trim)
    add_hip_roof("MainRoof", 10.9, 9.1, 2.45, 6.65, m_roof, ridge_ratio=0.45, loc_xy=(-0.6, 0.5))
    # Lower porch roof
    add_hip_roof("PorchRoof", 5.8, 2.6, 0.85, 3.65, m_roof, ridge_ratio=0.5, loc_xy=(-1.8, -3.8))
    # Entrance steps & warm porch pillar
    add_box("Steps", (2.6, 1.1, 0.32), (-1.8, -4.2, 0.26), m_plinth)
    # Trees & low fence
    add_tree("TreeL", -5.6, -4.2, 0.95, m_trunk, m_leaf)
    add_tree("TreeR", 5.6, 4.2, 1.1, m_trunk, m_leaf)
    add_box("FenceL", (5.5, 0.18, 1.1), (-3.8, -5.5, 0.65), m_trim)
    add_box("FenceR", (2.2, 0.18, 1.1), (5.5, -5.5, 0.65), m_trim)
    export_and_preview("rueso_home_villa", cam_dist=20, cam_z=12, target_z=3.5)


# ── 2. JAMIYAH MOSQUE (มัสยิดยุมอียะห์ รือเสาะ) ────────────────────────────
def build_mosque_jamiyah():
    reset_scene()
    m_white = make_mat("MosqueWhite", (0.95, 0.94, 0.90), 0.65)
    m_green = make_mat("MosqueEmerald", (0.06, 0.48, 0.32), 0.38, 0.25)
    m_gold = make_mat("MosqueGold", (0.92, 0.72, 0.22), 0.22, 0.85, (0.9, 0.68, 0.18), 0.25)
    m_glass = make_mat("MosqueGlass", (0.12, 0.30, 0.28), 0.15, 0.1, (1.0, 0.84, 0.42), 1.4)
    m_plinth = make_mat("MarbleBase", (0.82, 0.82, 0.80), 0.5)

    # Grand marble base & steps
    add_box("BasePlinth", (24.0, 15.0, 0.9), (0, 0, 0.45), m_plinth)
    add_box("Steps", (8.0, 1.8, 0.5), (0, -8.1, 0.25), m_plinth)
    # Main prayer hall
    add_box("PrayerHall", (21.6, 12.8, 6.2), (0, 0, 4.0), m_white)
    # Emerald parapet cornice band
    add_box("Cornice", (22.3, 13.5, 0.75), (0, 0, 7.25), m_green)
    add_box("GoldTrim", (22.5, 13.7, 0.22), (0, 0, 7.72), m_gold)
    # Arched glowing windows along front, back, sides
    for wx in [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5]:
        add_box(f"WinF_{wx}", (1.5, 0.22, 3.2), (wx, -6.45, 3.8), m_glass)
        add_box(f"WinB_{wx}", (1.5, 0.22, 3.2), (wx, 6.45, 3.8), m_glass)
    for wy in [-3.5, 0.0, 3.5]:
        add_box(f"WinL_{wy}", (0.22, 1.6, 3.2), (-10.85, wy, 3.8), m_glass)
        add_box(f"WinR_{wy}", (0.22, 1.6, 3.2), (10.85, wy, 3.8), m_glass)
    # Front portico porch
    add_box("PorticoRoof", (8.6, 3.2, 0.55), (0, -7.8, 6.4), m_green)
    for px in [-3.8, -1.4, 1.4, 3.8]:
        add_cyl(f"PortCol_{px}", 0.26, 5.5, (px, -9.0, 3.65), m_white, verts=12)
    # Central octagonal drum + Main Emerald Dome + Gold Finial
    add_cyl("MainDrum", 4.8, 1.8, (0, 0, 8.5), m_white, verts=12)
    add_cyl("DrumBand", 4.95, 0.35, (0, 0, 9.35), m_gold, verts=12)
    add_dome("MainDome", 4.65, (0, 0, 9.45), m_green, segs=24, rings=12, height_scale=1.18)
    add_cyl("MainSpire", 0.14, 2.2, (0, 0, 15.8), m_gold, verts=10)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.42, location=(0, 0, 15.6))
    bpy.context.active_object.data.materials.append(m_gold)
    # 4 Corner mini domes
    for dx in [-7.6, 7.6]:
        for dy in [-3.8, 3.8]:
            add_cyl(f"SubDrum_{dx}_{dy}", 1.55, 0.7, (dx, dy, 7.95), m_white, verts=10)
            add_dome(f"SubDome_{dx}_{dy}", 1.5, (dx, dy, 8.25), m_gold, segs=16, rings=8, height_scale=1.1)
    # Twin tall Minarets at front corners
    for mx in [-10.4, 10.4]:
        add_cyl(f"MinBase_{mx}", 1.35, 11.5, (mx, -6.2, 6.2), m_white, verts=8)
        add_cyl(f"MinBalc1_{mx}", 1.75, 0.55, (mx, -6.2, 11.8), m_green, verts=8)
        add_cyl(f"MinTop_{mx}", 0.95, 3.4, (mx, -6.2, 13.7), m_white, verts=8)
        add_cone(f"MinCap_{mx}", 1.15, 0.08, 3.0, (mx, -6.2, 16.9), m_green, verts=10)
        add_cyl(f"MinSpire_{mx}", 0.08, 1.4, (mx, -6.2, 18.8), m_gold, verts=8)
    export_and_preview("rueso_mosque_jamiyah", cam_dist=34, cam_z=20, target_z=7.0)


# ── 3. RUESO RAILWAY STATION (สถานีรถไฟรือเสาะ) ────────────────────────────
def build_railway_station():
    reset_scene()
    m_mustard = make_mat("SRTMustard", (0.92, 0.80, 0.48), 0.72)
    m_teak = make_mat("SRTTeak", (0.36, 0.20, 0.12), 0.78)
    m_roof = make_mat("SRTRoofRed", (0.62, 0.16, 0.12), 0.55)
    m_plat = make_mat("PlatformConcrete", (0.64, 0.64, 0.62), 0.85)
    m_sign_bg = make_mat("SignRed", (0.76, 0.10, 0.10), 0.4, 0.1, (0.76, 0.12, 0.10), 0.35)
    m_sign_txt = make_mat("SignWhite", (0.98, 0.98, 0.98), 0.3, 0.0, (1.0, 1.0, 1.0), 0.6)
    m_steel = make_mat("RailSteel", (0.32, 0.35, 0.40), 0.35, 0.85)
    m_glass = make_mat("StationGlass", (0.20, 0.30, 0.36), 0.15, 0.1, (1.0, 0.82, 0.45), 1.3)

    # Long platform
    add_box("Platform", (40.0, 9.5, 0.85), (0, 0, 0.42), m_plat)
    # Main station building
    add_box("MainLower", (24.0, 6.2, 2.4), (0, -1.2, 2.05), m_mustard)
    add_box("MainUpper", (24.0, 6.2, 2.2), (0, -1.2, 4.35), m_teak)
    # Tiered Thai railway roof
    add_hip_roof("RoofMain", 26.8, 8.6, 2.6, 5.45, m_roof, ridge_ratio=0.68, loc_xy=(0, -1.2))
    add_hip_roof("RoofTop", 15.0, 4.4, 1.15, 7.6, m_roof, ridge_ratio=0.72, loc_xy=(0, -1.2))
    # Platform canopy along tracks
    add_box("Canopy", (36.0, 4.0, 0.24), (0, 2.8, 4.5), m_roof)
    for cx in range(-16, 17, 4):
        add_box(f"CanCol_{cx}", (0.24, 0.24, 3.65), (cx, 4.3, 2.65), m_teak)
    # Windows & ticket arches
    for wx in [-9.0, -5.5, -2.0, 2.0, 5.5, 9.0]:
        add_box(f"WinTrack_{wx}", (2.1, 0.18, 2.1), (wx, 1.95, 2.6), m_glass)
        add_box(f"WinTown_{wx}", (2.1, 0.18, 2.1), (wx, -4.35, 2.6), m_glass)
    # Iconic SRT signboard (Red bar with white lettering stripe)
    add_box("SignBoard", (8.4, 0.26, 1.15), (0, 4.75, 5.0), m_sign_bg)
    add_box("SignStripe", (7.6, 0.30, 0.42), (0, 4.75, 5.0), m_sign_txt)
    # Parallel steel railway tracks + sleepers
    for ry in [5.5, 6.9]:
        add_box(f"Rail_{ry}", (44.0, 0.14, 0.18), (0, ry, 0.18), m_steel)
    for sx in range(-20, 21, 2):
        add_box(f"Sleeper_{sx}", (0.32, 2.2, 0.12), (sx, 6.2, 0.06), m_teak)
    export_and_preview("rueso_railway_station", cam_dist=42, cam_z=18, target_z=3.5)


# ── 4. RUESO HOSPITAL (โรงพยาบาลรือเสาะ) ───────────────────────────────────
def build_hospital():
    reset_scene()
    m_white = make_mat("HospWhite", (0.96, 0.97, 0.98), 0.55)
    m_teal = make_mat("HospTeal", (0.06, 0.54, 0.58), 0.45)
    m_roof = make_mat("HospRoof", (0.18, 0.30, 0.46), 0.52)
    m_red = make_mat("MedCrossRed", (0.90, 0.12, 0.16), 0.3, 0.0, (0.95, 0.14, 0.18), 0.95)
    m_glass = make_mat("HospGlass", (0.28, 0.54, 0.68), 0.1, 0.15, (0.75, 0.94, 1.0), 1.0)
    m_base = make_mat("HospBase", (0.74, 0.76, 0.78), 0.8)

    add_box("Plinth", (32.0, 15.5, 0.5), (0, 0, 0.25), m_base)
    # 3-story main wing
    add_box("MainWing", (30.0, 13.0, 10.2), (0, 0, 5.6), m_white)
    # Horizontal teal floor bands
    for fz in [3.8, 7.1, 10.4]:
        add_box(f"Band_{fz}", (30.4, 13.4, 0.42), (0, 0, fz), m_teal)
    # Window strips per floor
    for fz in [2.2, 5.4, 8.7]:
        for wx in [-11.5, -6.5, -1.5, 3.5, 8.5, 12.0]:
            add_box(f"WinF_{fz}_{wx}", (3.2, 0.18, 1.65), (wx, -6.55, fz), m_glass)
            add_box(f"WinB_{fz}_{wx}", (3.2, 0.18, 1.65), (wx, 6.55, fz), m_glass)
    # Ambulance / ER Canopy
    add_box("ERCanopy", (10.5, 4.5, 0.45), (0, -8.5, 4.0), m_teal)
    for px in [-4.5, 4.5]:
        add_box(f"ERCol_{px}", (0.45, 0.45, 3.7), (px, -10.3, 2.0), m_white)
    # Pitched civic roof + central pediment with Red Cross
    add_hip_roof("MainRoof", 31.6, 14.6, 3.0, 10.7, m_roof, ridge_ratio=0.65)
    add_box("Pediment", (6.8, 1.6, 3.2), (0, -6.3, 11.4), m_white)
    # Glowing 3D Red Medical Cross
    add_box("CrossV", (0.75, 0.25, 2.2), (0, -7.22, 11.5), m_red)
    add_box("CrossH", (2.2, 0.25, 0.75), (0, -7.22, 11.5), m_red)
    export_and_preview("rueso_hospital", cam_dist=40, cam_z=20, target_z=6.0)


# ── 5. RUESO FRESH MARKET (ตลาดสดเทศบาลรือเสาะ) ────────────────────────────
def build_fresh_market():
    reset_scene()
    m_floor = make_mat("MktFloor", (0.66, 0.65, 0.62), 0.85)
    m_col = make_mat("MktCol", (0.90, 0.88, 0.82), 0.75)
    m_roof = make_mat("MktRoofBlue", (0.14, 0.44, 0.62), 0.48, 0.2)
    m_glow = make_mat("MktWarmGlow", (0.98, 0.84, 0.50), 0.4, 0.0, (1.0, 0.76, 0.34), 1.1)
    awnings = [
        make_mat("AwnOrange", (0.92, 0.42, 0.14), 0.65),
        make_mat("AwnTeal", (0.10, 0.64, 0.58), 0.65),
        make_mat("AwnRed", (0.82, 0.18, 0.20), 0.65),
        make_mat("AwnGold", (0.92, 0.72, 0.14), 0.65),
    ]

    add_box("Floor", (34.0, 22.0, 0.4), (0, 0, 0.2), m_floor)
    # Perimeter columns
    for cx in range(-15, 16, 5):
        for cy in [-9.8, 9.8]:
            add_box(f"Col_{cx}_{cy}", (0.42, 0.42, 4.8), (cx, cy, 2.6), m_col)
    # Warm bustling market core stalls
    add_box("CoreStalls", (28.0, 15.0, 2.2), (0, 0, 1.5), m_glow)
    # Colorful perimeter stall awnings
    for idx, ax in enumerate(range(-13, 14, 4)):
        mat = awnings[idx % len(awnings)]
        add_box(f"AwnF_{ax}", (3.6, 2.4, 0.18), (ax, -10.8, 3.0), mat, rot=(math.radians(18), 0, 0))
        add_box(f"AwnB_{ax}", (3.6, 2.4, 0.18), (ax, 10.8, 3.0), mat, rot=(math.radians(-18), 0, 0))
    # Double-tiered ventilated market gable roof
    add_gable_roof("LowerRoof", 35.0, 21.6, 3.2, 4.8, m_roof)
    add_gable_roof("ClerestoryRoof", 33.0, 8.8, 1.9, 7.2, m_roof)
    export_and_preview("rueso_fresh_market", cam_dist=42, cam_z=20, target_z=4.5)


# ── 6. 3D NAVIGATION CAR (รถนำทาง 3D — Facing +Y in Blender) ───────────────
def build_3d_car():
    reset_scene()
    m_body = make_mat("CarPearl", (0.94, 0.96, 0.99), 0.18, 0.45)
    m_accent = make_mat("CarCyan", (0.0, 0.84, 0.72), 0.25, 0.35, (0.0, 0.84, 0.72), 0.65)
    m_glass = make_mat("CarGlass", (0.06, 0.10, 0.16), 0.08, 0.2)
    m_tire = make_mat("CarTire", (0.08, 0.08, 0.10), 0.85)
    m_rim = make_mat("CarRim", (0.78, 0.82, 0.86), 0.2, 0.9)
    m_head = make_mat("Headlight", (0.92, 0.98, 1.0), 0.1, 0.0, (0.85, 0.96, 1.0), 3.0)
    m_tail = make_mat("Taillight", (0.96, 0.10, 0.14), 0.1, 0.0, (1.0, 0.10, 0.14), 2.8)

    # Lower chassis & sculpted SUV body (+Y is forward!)
    add_box("Chassis", (1.92, 4.45, 0.62), (0, 0, 0.58), m_body)
    add_box("Hood", (1.84, 1.35, 0.22), (0, 1.48, 0.95), m_body, rot=(math.radians(6), 0, 0))
    add_box("Cabin", (1.68, 2.25, 0.68), (0, -0.22, 1.20), m_glass)
    add_box("RoofCap", (1.58, 1.85, 0.12), (0, -0.28, 1.56), m_body)
    # Cyan tech trim stripe along sides
    add_box("TrimL", (0.06, 3.8, 0.10), (-0.97, 0, 0.42), m_accent)
    add_box("TrimR", (0.06, 3.8, 0.10), (0.97, 0, 0.42), m_accent)
    # Wheels (4)
    for wx in [-0.92, 0.92]:
        for wy in [1.35, -1.35]:
            add_cyl(f"Tire_{wx}_{wy}", 0.36, 0.26, (wx, wy, 0.36), m_tire, verts=16, rot=(0, math.radians(90), 0))
            add_cyl(f"Rim_{wx}_{wy}", 0.22, 0.28, (wx, wy, 0.36), m_rim, verts=12, rot=(0, math.radians(90), 0))
    # Headlights (+Y front) & Taillight bar (-Y rear)
    add_box("HeadL", (0.42, 0.10, 0.16), (-0.64, 2.22, 0.72), m_head)
    add_box("HeadR", (0.42, 0.10, 0.16), (0.64, 2.22, 0.72), m_head)
    add_box("TailBar", (1.72, 0.08, 0.14), (0, -2.23, 0.78), m_tail)
    export_and_preview("rueso_3d_car", cam_dist=7.5, cam_z=3.6, target_z=0.7)


def main():
    print("LAB_PROGRESS 10 Building Home Villa...", flush=True)
    build_home_villa()
    print("LAB_PROGRESS 28 Building Jamiyah Mosque...", flush=True)
    build_mosque_jamiyah()
    print("LAB_PROGRESS 46 Building Rueso Railway Station...", flush=True)
    build_railway_station()
    print("LAB_PROGRESS 64 Building Rueso Hospital...", flush=True)
    build_hospital()
    print("LAB_PROGRESS 80 Building Rueso Fresh Market...", flush=True)
    build_fresh_market()
    print("LAB_PROGRESS 92 Building 3D Navigation Car...", flush=True)
    build_3d_car()
    print("LAB_PROGRESS 100 All 6 Rueso 3D models complete!", flush=True)


if __name__ == "__main__":
    main()
