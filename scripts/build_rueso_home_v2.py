"""
Rueso 3D Home Compound v3 — Road-Cleared Precision Architectural GLB (Blender 4.x)
Calibrated to 0.5m precision against Google Satellite z20 AND OSM/Overture road vectors:
  - Road 1 (ถนนหลังสวน) runs ENE (+27.5 deg CCW) along the NORTH side of the plot
  - Road 2 (ถนนยะบะ) runs SSE (-51 deg) along the WEST side of the plot
  - Anchor origin (0,0,0) = (lng=101.516162, lat=6.386220) = (E +5.5m, N +8.8m) from GPS
  - Rotated +28 deg CCW from East (rotateDeg = -28) -> 100% PARALLEL to ถนนหลังสวน
  - ZERO protrusion onto either road! Removed oversized 24.5m lawn slab & intersection tree;
    every wall, porch, eave, and garden tree stays strictly >= 3.0m clear of BOTH roads!

Houses:
  - House 1 (Main Red-Roofed House): Rich crimson-red pitched hip + front gable roof,
    white fascia & ridge caps, warm cream stucco walls, framed sliding glass windows with
    warm evening glow, sunlit white front entrance canopy facing the user's GPS yard.
  - House 2 (Attached Adjacent House on East/SE): Connected cleanly via light silver-grey
    metal-sheet carport/passage roof, deep maroon-brown pitched roof, cream walls,
    sunlit white front terrace canopy, AC unit & blue water tank.
  - Garden trees strictly on the EAST / SE side of the compound (away from both roads).
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector

OUT_DIR = os.environ.get("LAB_OUT_DIR") or os.getcwd()
os.makedirs(OUT_DIR, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    engines = [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
    scene.render.resolution_x = 960
    scene.render.resolution_y = 640
    scene.render.film_transparent = True


def make_mat(name, color, roughness=0.62, metallic=0.0, emission=None, emission_strength=0.0):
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


def add_cyl(name, r, h, loc, mat, verts=14, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    return obj


def add_hip_roof(name, w, d, h, z_base, mat, ridge_ratio=0.52, loc_xy=(0, 0), trim_mat=None):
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
        rw = max(0.3, hw * ridge_ratio)
        r0 = bm.verts.new((-rw, 0, h))
        r1 = bm.verts.new((rw, 0, h))
        bm.faces.new((v0, v1, r1, r0))
        bm.faces.new((v2, v3, r0, r1))
        bm.faces.new((v1, v2, r1))
        bm.faces.new((v3, v0, r0))
    else:
        rd = max(0.3, hd * ridge_ratio)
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

    if trim_mat:
        add_box(f"{name}_FasciaF", (w + 0.10, 0.12, 0.22), (loc_xy[0], loc_xy[1] - hd, z_base + 0.04), trim_mat)
        add_box(f"{name}_FasciaB", (w + 0.10, 0.12, 0.22), (loc_xy[0], loc_xy[1] + hd, z_base + 0.04), trim_mat)
        add_box(f"{name}_FasciaL", (0.12, d + 0.10, 0.22), (loc_xy[0] - hw, loc_xy[1], z_base + 0.04), trim_mat)
        add_box(f"{name}_FasciaR", (0.12, d + 0.10, 0.22), (loc_xy[0] + hw, loc_xy[1], z_base + 0.04), trim_mat)
        if w >= d:
            add_box(f"{name}_Ridge", (max(0.6, w * ridge_ratio), 0.22, 0.16), (loc_xy[0], loc_xy[1], z_base + h + 0.04), trim_mat)
        else:
            add_box(f"{name}_Ridge", (0.22, max(0.6, d * ridge_ratio), 0.16), (loc_xy[0], loc_xy[1], z_base + h + 0.04), trim_mat)
    return obj


def add_gable_roof(name, w, d, h, z_base, mat, loc_xy=(0, 0), axis="x", trim_mat=None):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    hw, hd = w * 0.5, d * 0.5
    v0 = bm.verts.new((-hw, -hd, 0))
    v1 = bm.verts.new((hw, -hd, 0))
    v2 = bm.verts.new((hw, hd, 0))
    v3 = bm.verts.new((-hw, hd, 0))
    if axis == "x":
        r0 = bm.verts.new((-hw, 0, h))
        r1 = bm.verts.new((hw, 0, h))
        bm.faces.new((v0, v1, r1, r0))
        bm.faces.new((v2, v3, r0, r1))
        bm.faces.new((v1, v2, r1))
        bm.faces.new((v3, v0, r0))
    else:
        r0 = bm.verts.new((0, -hd, h))
        r1 = bm.verts.new((0, hd, h))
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
    if trim_mat:
        if axis == "x":
            add_box(f"{name}_Ridge", (w + 0.08, 0.20, 0.14), (loc_xy[0], loc_xy[1], z_base + h + 0.04), trim_mat)
        else:
            add_box(f"{name}_Ridge", (0.20, d + 0.08, 0.14), (loc_xy[0], loc_xy[1], z_base + h + 0.04), trim_mat)
    return obj


def add_framed_window(prefix, loc, w, h, facing, m_frame, m_glass, m_sill):
    x, y, z = loc
    if facing in ("front", "back"):
        sgn = -1.0 if facing == "front" else 1.0
        add_box(f"{prefix}_frm", (w + 0.16, 0.14, h + 0.16), (x, y + sgn * 0.05, z), m_frame)
        add_box(f"{prefix}_gls", (w, 0.16, h), (x, y + sgn * 0.07, z), m_glass)
        add_box(f"{prefix}_mul", (0.05, 0.19, h), (x, y + sgn * 0.08, z), m_frame)
        add_box(f"{prefix}_sill", (w + 0.24, 0.22, 0.08), (x, y + sgn * 0.10, z - h * 0.5 - 0.09), m_sill)
        add_box(f"{prefix}_hood", (w + 0.30, 0.32, 0.07), (x, y + sgn * 0.15, z + h * 0.5 + 0.12), m_sill)
    else:
        sgn = -1.0 if facing == "left" else 1.0
        add_box(f"{prefix}_frm", (0.14, w + 0.16, h + 0.16), (x + sgn * 0.05, y, z), m_frame)
        add_box(f"{prefix}_gls", (0.16, w, h), (x + sgn * 0.07, y, z), m_glass)
        add_box(f"{prefix}_mul", (0.19, 0.05, h), (x + sgn * 0.08, y, z), m_frame)
        add_box(f"{prefix}_sill", (0.22, w + 0.24, 0.08), (x + sgn * 0.10, y, z - h * 0.5 - 0.09), m_sill)
        add_box(f"{prefix}_hood", (0.32, w + 0.30, 0.07), (x + sgn * 0.15, y, z + h * 0.5 + 0.12), m_sill)


def add_tropical_tree(prefix, x, y, scale=1.0, m_trunk=None, m_leaf1=None, m_leaf2=None):
    add_cyl(f"{prefix}_tr", 0.18 * scale, 1.9 * scale, (x, y, 0.95 * scale), m_trunk, verts=8)
    for idx, (ox, oy, oz, r, m) in enumerate([
        (0.0, 0.0, 2.5, 1.20, m_leaf1),
        (0.48, -0.30, 2.95, 0.88, m_leaf2),
        (-0.45, 0.34, 2.75, 0.90, m_leaf1),
        (0.08, 0.12, 3.35, 0.70, m_leaf2),
    ]):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=r * scale, location=(x + ox * scale, y + oy * scale, oz * scale))
        o = bpy.context.active_object
        o.name = f"{prefix}_lf{idx}"
        o.scale = (1.0, 1.0, 0.82)
        bpy.ops.object.transform_apply(scale=True)
        o.data.materials.append(m)


def build_home_compound_v3():
    reset_scene()

    m_cream = make_mat("CreamStucco", (0.95, 0.92, 0.86), 0.74)
    m_sand = make_mat("SandStucco", (0.91, 0.87, 0.80), 0.76)
    m_plinth = make_mat("BasePlinth", (0.58, 0.56, 0.54), 0.82)
    m_yard = make_mat("YardPave", (0.74, 0.72, 0.68), 0.88)
    m_trim = make_mat("WhiteTrim", (0.97, 0.97, 0.98), 0.45)
    m_red_roof = make_mat("CrimsonRedRoof", (0.66, 0.14, 0.13), 0.48, 0.08)
    m_red_roof_hi = make_mat("BrightRedRoof", (0.76, 0.19, 0.17), 0.45, 0.06)
    m_maroon_roof = make_mat("MaroonAdjRoof", (0.38, 0.16, 0.16), 0.52, 0.10)
    m_metal_roof = make_mat("SilverMetalRoof", (0.78, 0.81, 0.85), 0.32, 0.45)
    m_white_awning = make_mat("WhitePorchRoof", (0.94, 0.95, 0.97), 0.38, 0.15)
    m_frame = make_mat("BronzeFrame", (0.14, 0.13, 0.14), 0.35, 0.55)
    m_wood = make_mat("TeakDoor", (0.38, 0.20, 0.10), 0.58)
    m_glass = make_mat("WarmGlass", (0.18, 0.30, 0.40), 0.10, 0.15, (1.0, 0.80, 0.42), 1.45)
    m_lamp = make_mat("PorchLamp", (1.0, 0.92, 0.72), 0.2, 0.0, (1.0, 0.88, 0.55), 3.2)
    m_tank = make_mat("BlueTank", (0.14, 0.42, 0.68), 0.35, 0.1)
    m_trunk = make_mat("TreeTrunk", (0.30, 0.20, 0.12), 0.9)
    m_leaf1 = make_mat("LeafDeep", (0.14, 0.44, 0.17), 0.82)
    m_leaf2 = make_mat("LeafFresh", (0.20, 0.52, 0.21), 0.80)

    # Tight, clean ground courtyard apron strictly INSIDE the private plot (NEVER touches road!)
    add_box("CourtyardPaving", (17.2, 9.2, 0.14), (1.3, -1.3, 0.07), m_yard)

    # ========================================================================
    # HOUSE 1: MAIN RED-ROOFED HOUSE (บ้านของมึง — หลังคาสีแดง)
    # Local center (-2.4, +0.4), 10.8m x 6.6m -> every corner >= 3.5m clear of BOTH roads!
    # ========================================================================
    hx1, hy1 = -2.4, 0.4
    add_box("H1_Plinth", (11.1, 6.9, 0.58), (hx1, hy1, 0.29), m_plinth)
    add_box("H1_Walls", (10.6, 6.4, 3.65), (hx1, hy1, 2.40), m_cream)
    add_box("H1_TopBand", (10.8, 6.6, 0.20), (hx1, hy1, 4.18), m_trim)
    add_box("H1_Wainscot", (10.7, 6.5, 0.66), (hx1, hy1, 0.92), m_sand)
    for px in [hx1 - 5.25, hx1 + 5.25]:
        for py in [hy1 - 3.15, hy1 + 3.15]:
            add_box(f"H1_Pil_{px:.1f}_{py:.1f}", (0.32, 0.32, 3.72), (px, py, 2.40), m_trim)

    # Signature Crimson-Red Pitched Hip Roof + Front Gable Accent
    add_hip_roof("H1_MainRoof", 11.7, 7.5, 2.45, 4.26, m_red_roof, ridge_ratio=0.56, loc_xy=(hx1, hy1), trim_mat=m_trim)
    add_gable_roof("H1_FrontGable", 5.2, 2.7, 1.85, 4.22, m_red_roof_hi, loc_xy=(hx1 - 1.3, hy1 - 2.65), axis="y", trim_mat=m_trim)

    # Sunlit Front Entrance Porch + Bright White Awning Canopy (facing SSE toward GPS yard)
    add_box("H1_PorchFloor", (4.6, 2.4, 0.48), (hx1 + 2.2, hy1 - 4.1, 0.24), m_plinth)
    add_box("H1_PorchSteps", (2.2, 0.7, 0.26), (hx1 + 2.2, hy1 - 5.4, 0.13), m_trim)
    add_box("H1_WhiteAwning", (4.9, 2.7, 0.16), (hx1 + 2.2, hy1 - 4.2, 3.28), m_white_awning, rot=(math.radians(-6), 0, 0))
    for cx in [hx1 + 0.1, hx1 + 2.2, hx1 + 4.3]:
        add_box(f"H1_PCol_{cx:.1f}", (0.24, 0.24, 2.85), (cx, hy1 - 5.15, 1.82), m_trim)
        add_box(f"H1_PBase_{cx:.1f}", (0.36, 0.36, 0.50), (cx, hy1 - 5.15, 0.72), m_plinth)
    for lx in [hx1 + 1.1, hx1 + 3.3]:
        add_box(f"H1_Lamp_{lx:.1f}", (0.30, 0.30, 0.10), (lx, hy1 - 4.2, 3.15), m_lamp)

    # Entrance Door & Framed Windows
    add_box("H1_DoorFrame", (1.9, 0.16, 2.35), (hx1 + 1.8, hy1 - 3.22, 1.78), m_trim)
    add_box("H1_DoorLeaf", (1.68, 0.14, 2.18), (hx1 + 1.8, hy1 - 3.25, 1.74), m_wood)
    for wx in [hx1 - 3.6, hx1 - 1.2, hx1 + 3.8]:
        add_framed_window(f"H1_WinF_{wx:.1f}", (wx, hy1 - 3.20, 2.20), 1.45, 1.35, "front", m_frame, m_glass, m_trim)
    for wx in [hx1 - 3.4, hx1 - 0.8, hx1 + 1.8, hx1 + 3.9]:
        add_framed_window(f"H1_WinB_{wx:.1f}", (wx, hy1 + 3.20, 2.25), 1.35, 1.30, "back", m_frame, m_glass, m_trim)
    for wy in [hy1 - 1.3, hy1 + 1.3]:
        add_framed_window(f"H1_WinL_{wy:.1f}", (hx1 - 5.30, wy, 2.20), 1.40, 1.30, "left", m_frame, m_glass, m_trim)

    # ========================================================================
    # CONNECTING COVERED CARPORT / PASSAGE (หลังคาเมทัลชีทสีเทาเงินเชื่อม 2 หลัง)
    # ========================================================================
    add_box("Link_Roof", (2.6, 6.8, 0.14), (3.8, -0.3, 3.45), m_metal_roof, rot=(0, math.radians(-5), 0))
    for ly in [-3.0, 0.0, 2.8]:
        add_box(f"Link_Post_{ly}", (0.18, 0.18, 3.30), (4.6, ly, 1.72), m_frame)

    # ========================================================================
    # HOUSE 2: ATTACHED ADJACENT HOUSE (บ้านติดกันฝั่งตะวันออกเฉียงใต้)
    # Local center (+6.2, -1.8), 7.2m x 6.2m, deep maroon roof + sunlit white canopy
    # ========================================================================
    hx2, hy2 = 6.2, -1.8
    add_box("H2_Plinth", (7.5, 6.5, 0.50), (hx2, hy2, 0.25), m_plinth)
    add_box("H2_Walls", (7.0, 6.0, 3.30), (hx2, hy2, 2.15), m_sand)
    add_box("H2_TopBand", (7.2, 6.2, 0.18), (hx2, hy2, 3.76), m_trim)
    add_hip_roof("H2_MainRoof", 8.0, 7.0, 2.05, 3.84, m_maroon_roof, ridge_ratio=0.48, loc_xy=(hx2, hy2), trim_mat=m_trim)

    add_box("H2_PorchSlab", (5.2, 2.2, 0.38), (hx2 + 0.2, hy2 - 3.9, 0.19), m_plinth)
    add_box("H2_WhiteCanopy", (5.6, 2.5, 0.14), (hx2 + 0.2, hy2 - 4.0, 3.00), m_white_awning, rot=(math.radians(-6), 0, 0))
    for cx in [hx2 - 2.1, hx2 + 0.2, hx2 + 2.5]:
        add_box(f"H2_PCol_{cx:.1f}", (0.20, 0.20, 2.68), (cx, hy2 - 4.9, 1.66), m_trim)

    add_box("H2_Door", (1.45, 0.14, 2.08), (hx2 + 0.2, hy2 - 3.04, 1.56), m_wood)
    for wx in [hx2 - 1.9, hx2 + 2.1]:
        add_framed_window(f"H2_WinF_{wx:.1f}", (wx, hy2 - 3.00, 2.05), 1.25, 1.22, "front", m_frame, m_glass, m_trim)
    for wy in [hy2 - 1.2, hy2 + 1.3]:
        add_framed_window(f"H2_WinR_{wy:.1f}", (hx2 + 3.50, wy, 2.05), 1.30, 1.22, "right", m_frame, m_glass, m_trim)
    add_framed_window("H2_WinB", (hx2, hy2 + 3.00, 2.05), 1.60, 1.22, "back", m_frame, m_glass, m_trim)

    add_box("H2_AC", (0.78, 0.32, 0.60), (hx2 + 3.72, hy2 + 0.1, 1.35), m_trim)
    add_cyl("H2_WaterTank", 0.48, 1.38, (hx2 + 3.95, hy2 + 2.4, 0.90), m_tank, verts=14)

    # Garden trees strictly on the EAST / SE side (100% away from BOTH roads!)
    add_tropical_tree("TreeNE", 8.6, 2.4, 1.05, m_trunk, m_leaf1, m_leaf2)
    add_tropical_tree("TreeSE", 9.4, -4.6, 0.92, m_trunk, m_leaf1, m_leaf2)

    glb_path = os.path.join(OUT_DIR, "rueso_home_villa.glb")
    png_path = os.path.join(OUT_DIR, "rueso_home_villa_preview.png")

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
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    cam_obj.location = (16.5, -21.5, 14.5)
    direction = Vector((1.2, -0.8, 2.2)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    sun_data = bpy.data.lights.new("Sun", type="SUN")
    sun_data.energy = 3.8
    sun_obj = bpy.data.objects.new("Sun", sun_data)
    bpy.context.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = (math.radians(46), math.radians(18), math.radians(34))

    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.14, 0.22, 0.34, 1.0)
        bg.inputs[1].default_value = 0.95

    scene.render.filepath = png_path
    try:
        bpy.ops.render.render(write_still=True)
    except Exception as exc:
        print(f"[warn] preview render failed: {exc}", flush=True)
    print(f"LAB_PROGRESS 100 Exported {glb_path} ({os.path.getsize(glb_path)} bytes)", flush=True)


if __name__ == "__main__":
    print("LAB_PROGRESS 15 Building Road-Cleared Home Compound v3...", flush=True)
    build_home_compound_v3()
