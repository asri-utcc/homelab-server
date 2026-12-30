"""
Rueso 3D Home Compound v2 — High-Detail Architectural GLB (Blender 4.x)
Matches real 2026 Google Satellite z20 imagery at user's live GPS (6.38614, 101.5161127):
  - House 1 (Main Red-Roofed House): Rich crimson-red pitched Thai hip/gable roof,
    white overhanging fascia & ridge caps, warm cream stucco walls, recessed sliding
    glass windows with warm interior night glow, front entrance porch with bright
    white awning facing the GPS yard/lane, concrete steps & columns.
  - House 2 (Attached Adjacent House on East/SE): Directly connected via covered
    light-grey/silver carport/veranda roof, deep maroon-brown pitched roof, matching
    cream walls, sunlit white front terrace canopy, windows, water tank & AC units.
  - Landscaping: Courtyard paving, low compound perimeter trim, lush tropical trees.

Coordinate system:
  - Origin (0,0,0) = anchor between House 1 and House 2 (lng=101.516136, lat=6.386220)
  - +X axis runs ENE along the roof ridge (rotated +33 deg CCW from East -> rotateDeg = -33)
  - +Y axis runs NNW toward the northern road; -Y axis faces SSE toward the user's GPS yard
  - +Z axis is Up (meters). Exported with export_yup=True for Three.js / MapLibre GL.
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
    """Pitched Thai hip roof with crisp overhanging fascia trim and ridge cap."""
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
        # Crisp white fascia board around roof eave perimeter
        add_box(f"{name}_FasciaF", (w + 0.12, 0.14, 0.24), (loc_xy[0], loc_xy[1] - hd, z_base + 0.04), trim_mat)
        add_box(f"{name}_FasciaB", (w + 0.12, 0.14, 0.24), (loc_xy[0], loc_xy[1] + hd, z_base + 0.04), trim_mat)
        add_box(f"{name}_FasciaL", (0.14, d + 0.12, 0.24), (loc_xy[0] - hw, loc_xy[1], z_base + 0.04), trim_mat)
        add_box(f"{name}_FasciaR", (0.14, d + 0.12, 0.24), (loc_xy[0] + hw, loc_xy[1], z_base + 0.04), trim_mat)
        # Ridge cap tile bar
        if w >= d:
            add_box(f"{name}_Ridge", (max(0.6, w * ridge_ratio), 0.24, 0.18), (loc_xy[0], loc_xy[1], z_base + h + 0.05), trim_mat)
        else:
            add_box(f"{name}_Ridge", (0.24, max(0.6, d * ridge_ratio), 0.18), (loc_xy[0], loc_xy[1], z_base + h + 0.05), trim_mat)
    return obj


def add_gable_roof(name, w, d, h, z_base, mat, loc_xy=(0, 0), axis="x", trim_mat=None):
    """Pitched gable roof along X or Y axis with optional gable fascia trim."""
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
            add_box(f"{name}_Ridge", (w + 0.1, 0.22, 0.16), (loc_xy[0], loc_xy[1], z_base + h + 0.04), trim_mat)
        else:
            add_box(f"{name}_Ridge", (0.22, d + 0.1, 0.16), (loc_xy[0], loc_xy[1], z_base + h + 0.04), trim_mat)
    return obj


def add_framed_window(prefix, loc, w, h, facing, m_frame, m_glass, m_sill):
    """Adds a recessed architectural window with dark bronze frame, glass glow, hood & sill."""
    x, y, z = loc
    if facing in ("front", "back"):
        sgn = -1.0 if facing == "front" else 1.0
        add_box(f"{prefix}_frm", (w + 0.18, 0.16, h + 0.18), (x, y + sgn * 0.06, z), m_frame)
        add_box(f"{prefix}_gls", (w, 0.18, h), (x, y + sgn * 0.08, z), m_glass)
        # Center mullion bar
        add_box(f"{prefix}_mul", (0.06, 0.21, h), (x, y + sgn * 0.09, z), m_frame)
        # White sill & rain drip hood
        add_box(f"{prefix}_sill", (w + 0.28, 0.26, 0.09), (x, y + sgn * 0.12, z - h * 0.5 - 0.10), m_sill)
        add_box(f"{prefix}_hood", (w + 0.34, 0.38, 0.08), (x, y + sgn * 0.18, z + h * 0.5 + 0.14), m_sill)
    else:
        sgn = -1.0 if facing == "left" else 1.0
        add_box(f"{prefix}_frm", (0.16, w + 0.18, h + 0.18), (x + sgn * 0.06, y, z), m_frame)
        add_box(f"{prefix}_gls", (0.18, w, h), (x + sgn * 0.08, y, z), m_glass)
        add_box(f"{prefix}_mul", (0.21, 0.06, h), (x + sgn * 0.09, y, z), m_frame)
        add_box(f"{prefix}_sill", (0.26, w + 0.28, 0.09), (x + sgn * 0.12, y, z - h * 0.5 - 0.10), m_sill)
        add_box(f"{prefix}_hood", (0.38, w + 0.34, 0.08), (x + sgn * 0.18, y, z + h * 0.5 + 0.14), m_sill)


def add_tropical_tree(prefix, x, y, scale=1.0, m_trunk=None, m_leaf1=None, m_leaf2=None):
    add_cyl(f"{prefix}_tr", 0.20 * scale, 2.0 * scale, (x, y, 1.0 * scale), m_trunk, verts=8)
    for idx, (ox, oy, oz, r, m) in enumerate([
        (0.0, 0.0, 2.7, 1.35, m_leaf1),
        (0.55, -0.35, 3.2, 0.98, m_leaf2),
        (-0.50, 0.40, 2.9, 1.02, m_leaf1),
        (0.10, 0.15, 3.65, 0.78, m_leaf2),
    ]):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=r * scale, location=(x + ox * scale, y + oy * scale, oz * scale))
        o = bpy.context.active_object
        o.name = f"{prefix}_lf{idx}"
        o.scale = (1.0, 1.0, 0.82)
        bpy.ops.object.transform_apply(scale=True)
        o.data.materials.append(m)


def build_home_compound_v2():
    reset_scene()

    # Materials calibrated for authentic Southern Thai sunlight + glowing evening cockpit
    m_cream = make_mat("CreamStucco", (0.95, 0.92, 0.86), 0.74)
    m_sand = make_mat("SandStucco", (0.91, 0.87, 0.80), 0.76)
    m_plinth = make_mat("BasePlinth", (0.58, 0.56, 0.54), 0.82)
    m_yard = make_mat("YardPave", (0.72, 0.70, 0.65), 0.88)
    m_grass = make_mat("YardGrass", (0.20, 0.44, 0.19), 0.90)
    m_trim = make_mat("WhiteTrim", (0.97, 0.97, 0.98), 0.45)
    m_red_roof = make_mat("CrimsonRedRoof", (0.64, 0.14, 0.13), 0.48, 0.08)
    m_red_roof_hi = make_mat("BrightRedRoof", (0.74, 0.19, 0.17), 0.45, 0.06)
    m_maroon_roof = make_mat("MaroonAdjRoof", (0.36, 0.15, 0.15), 0.52, 0.10)
    m_metal_roof = make_mat("SilverMetalRoof", (0.78, 0.81, 0.85), 0.32, 0.45)
    m_white_awning = make_mat("WhitePorchRoof", (0.93, 0.94, 0.96), 0.38, 0.15)
    m_frame = make_mat("BronzeFrame", (0.14, 0.13, 0.14), 0.35, 0.55)
    m_wood = make_mat("TeakDoor", (0.38, 0.20, 0.10), 0.58)
    m_glass = make_mat("WarmGlass", (0.18, 0.30, 0.40), 0.10, 0.15, (1.0, 0.80, 0.42), 1.45)
    m_lamp = make_mat("PorchLamp", (1.0, 0.92, 0.72), 0.2, 0.0, (1.0, 0.88, 0.55), 3.2)
    m_tank = make_mat("BlueTank", (0.14, 0.42, 0.68), 0.35, 0.1)
    m_trunk = make_mat("TreeTrunk", (0.30, 0.20, 0.12), 0.9)
    m_leaf1 = make_mat("LeafDeep", (0.14, 0.44, 0.17), 0.82)
    m_leaf2 = make_mat("LeafFresh", (0.20, 0.52, 0.21), 0.80)

    # ── Ground Courtyard Slab (anchors both houses cleanly to terrain) ──────
    add_box("CompoundLawn", (24.5, 14.5, 0.16), (0.2, -0.4, 0.08), m_grass)
    add_box("CourtyardPaving", (22.0, 12.2, 0.22), (0.4, -0.9, 0.14), m_yard)

    # ========================================================================
    # HOUSE 1: MAIN RED-ROOFED HOUSE (บ้านของมึง — หลังคาสีแดง)
    # Centered at local (-3.8, +1.2), 14.2m wide x 8.8m deep (matches satellite!)
    # ========================================================================
    hx1, hy1 = -3.8, 1.2
    # Foundation plinth + concrete skirt
    add_box("H1_Plinth", (14.4, 9.0, 0.65), (hx1, hy1, 0.32), m_plinth)
    # Main body (elevated Thai residential proportions ~3.9m wall height)
    add_box("H1_Walls", (13.8, 8.4, 3.85), (hx1, hy1, 2.55), m_cream)
    # Subtle horizontal architectural molding band & corner pilasters
    add_box("H1_TopBand", (14.0, 8.6, 0.22), (hx1, hy1, 4.40), m_trim)
    add_box("H1_Wainscot", (13.92, 8.52, 0.72), (hx1, hy1, 1.00), m_sand)
    for px in [hx1 - 6.85, hx1 + 6.85]:
        for py in [hy1 - 4.15, hy1 + 4.15]:
            add_box(f"H1_Pil_{px:.1f}_{py:.1f}", (0.36, 0.36, 3.95), (px, py, 2.55), m_trim)

    # Signature Crimson-Red Pitched Hip Roof (main volume)
    add_hip_roof("H1_MainRoof", 15.4, 10.0, 2.85, 4.50, m_red_roof, ridge_ratio=0.58, loc_xy=(hx1, hy1), trim_mat=m_trim)
    # Front Projecting Gable Accent Roof (brighter red slope visible on satellite!)
    add_gable_roof("H1_FrontGable", 6.8, 3.4, 2.15, 4.45, m_red_roof_hi, loc_xy=(hx1 - 1.6, hy1 - 3.6), axis="y", trim_mat=m_trim)

    # Sunlit Front Entrance Porch + Bright White Awning Canopy (matches white roof patch on satellite!)
    add_box("H1_PorchFloor", (5.4, 3.2, 0.55), (hx1 + 3.2, hy1 - 5.4, 0.30), m_plinth)
    add_box("H1_PorchSteps", (2.6, 0.9, 0.30), (hx1 + 3.2, hy1 - 7.1, 0.16), m_trim)
    add_box("H1_WhiteAwning", (5.8, 3.5, 0.18), (hx1 + 3.2, hy1 - 5.5, 3.45), m_white_awning, rot=(math.radians(-6), 0, 0))
    for cx in [hx1 + 0.7, hx1 + 3.2, hx1 + 5.7]:
        add_box(f"H1_PCol_{cx:.1f}", (0.28, 0.28, 3.0), (cx, hy1 - 6.85, 1.95), m_trim)
        add_box(f"H1_PBase_{cx:.1f}", (0.42, 0.42, 0.55), (cx, hy1 - 6.85, 0.78), m_plinth)
    # Warm porch ceiling lantern lights
    for lx in [hx1 + 1.8, hx1 + 4.6]:
        add_box(f"H1_Lamp_{lx:.1f}", (0.35, 0.35, 0.12), (lx, hy1 - 5.5, 3.30), m_lamp)

    # Main Double Teak Entrance Door & Front Windows
    add_box("H1_DoorFrame", (2.1, 0.18, 2.45), (hx1 + 2.6, hy1 - 4.22, 1.90), m_trim)
    add_box("H1_DoorLeaf", (1.85, 0.16, 2.28), (hx1 + 2.6, hy1 - 4.26, 1.85), m_wood)
    for wx in [hx1 - 4.8, hx1 - 2.0, hx1 + 0.2, hx1 + 5.2]:
        add_framed_window(f"H1_WinF_{wx:.1f}", (wx, hy1 - 4.20, 2.35), 1.65, 1.45, "front", m_frame, m_glass, m_trim)
    # Rear (road-facing north) windows
    for wx in [hx1 - 4.5, hx1 - 1.5, hx1 + 1.5, hx1 + 4.5]:
        add_framed_window(f"H1_WinB_{wx:.1f}", (wx, hy1 + 4.20, 2.40), 1.55, 1.40, "back", m_frame, m_glass, m_trim)
    # West side windows
    for wy in [hy1 - 1.8, hy1 + 1.8]:
        add_framed_window(f"H1_WinL_{wy:.1f}", (hx1 - 6.90, wy, 2.35), 1.6, 1.40, "left", m_frame, m_glass, m_trim)

    # ========================================================================
    # CONNECTING COVERED CARPORT / PASSAGE (หลังคาเมทัลชีทสีเทาเงินเชื่อม 2 หลัง!)
    # Matches the light-grey roof strip directly between House 1 and House 2
    # ========================================================================
    add_box("Link_Roof", (4.0, 9.6, 0.16), (4.6, 0.9, 3.65), m_metal_roof, rot=(0, math.radians(-5), 0))
    for ly in [-3.4, 0.6, 4.8]:
        add_box(f"Link_Post_{ly}", (0.22, 0.22, 3.45), (5.8, ly, 1.85), m_frame)

    # ========================================================================
    # HOUSE 2: ATTACHED ADJACENT HOUSE (บ้านอีกหลังที่ติดกันด้านตะวันออกเฉียงใต้)
    # Centered at local (+6.6, -2.0), 8.6m x 7.8m with deep maroon-brown roof
    # + sunlit white terrace roof facing SE!
    # ========================================================================
    hx2, hy2 = 6.6, -2.0
    add_box("H2_Plinth", (8.8, 8.0, 0.55), (hx2, hy2, 0.28), m_plinth)
    add_box("H2_Walls", (8.2, 7.4, 3.45), (hx2, hy2, 2.25), m_sand)
    add_box("H2_TopBand", (8.4, 7.6, 0.20), (hx2, hy2, 3.92), m_trim)
    # Deep Maroon-Brown Pitched Roof (matches satellite dark maroon/brown roof!)
    add_hip_roof("H2_MainRoof", 9.6, 8.8, 2.35, 4.02, m_maroon_roof, ridge_ratio=0.48, loc_xy=(hx2, hy2), trim_mat=m_trim)
    # Bright White Front Terrace / Porch Canopy (matches sunlit white roof patch on SE!)
    add_box("H2_PorchSlab", (6.2, 2.8, 0.42), (hx2 + 0.3, hy2 - 4.7, 0.22), m_plinth)
    add_box("H2_WhiteCanopy", (6.8, 3.1, 0.16), (hx2 + 0.3, hy2 - 4.8, 3.15), m_white_awning, rot=(math.radians(-6), 0, 0))
    for cx in [hx2 - 2.6, hx2 + 0.3, hx2 + 3.2]:
        add_box(f"H2_PCol_{cx:.1f}", (0.24, 0.24, 2.8), (cx, hy2 - 6.0, 1.75), m_trim)
    # Door & Windows on House 2
    add_box("H2_Door", (1.6, 0.16, 2.15), (hx2 + 0.3, hy2 - 3.74, 1.65), m_wood)
    for wx in [hx2 - 2.3, hx2 + 2.5]:
        add_framed_window(f"H2_WinF_{wx:.1f}", (wx, hy2 - 3.70, 2.15), 1.40, 1.30, "front", m_frame, m_glass, m_trim)
    for wy in [hy2 - 1.5, hy2 + 1.6]:
        add_framed_window(f"H2_WinR_{wy:.1f}", (hx2 + 4.10, wy, 2.15), 1.45, 1.30, "right", m_frame, m_glass, m_trim)
    add_framed_window("H2_WinB", (hx2, hy2 + 3.70, 2.15), 1.80, 1.30, "back", m_frame, m_glass, m_trim)

    # Realistic Thai home details: AC outdoor unit + blue water tank behind House 2
    add_box("H2_AC", (0.85, 0.35, 0.65), (hx2 + 4.35, hy2 + 0.1, 1.4), m_trim)
    add_cyl("H2_WaterTank", 0.52, 1.45, (hx2 + 4.6, hy2 + 3.1, 0.95), m_tank, verts=14)

    # Lush tropical garden trees matching satellite tree canopy around the compound!
    add_tropical_tree("TreeNE", 8.8, 4.4, 1.25, m_trunk, m_leaf1, m_leaf2)
    add_tropical_tree("TreeNW", -10.8, 5.2, 1.15, m_trunk, m_leaf1, m_leaf2)
    add_tropical_tree("TreeSE", 10.6, -5.8, 0.95, m_trunk, m_leaf1, m_leaf2)

    # Export GLB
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

    # Render clean isometric architectural preview
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    cam_obj.location = (18.0, -24.0, 16.5)
    direction = Vector((0.5, -0.5, 2.5)) - cam_obj.location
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
    print("LAB_PROGRESS 15 Building Home Compound v2 (Red Roof + Attached House)...", flush=True)
    build_home_compound_v2()
