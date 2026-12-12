import bpy
import bmesh
import os
import math
from mathutils import Vector

try:
    live_snapshot
except NameError:
    def live_snapshot(label=''):
        pass

try:
    live_progress
except NameError:
    def live_progress(pct, msg=''):
        print(f'LAB_PROGRESS {pct} {msg}', flush=True)

out_file = os.environ.get("BLENDER_OUTPUT_FILE", "teacher_maya_stylized_3d.glb")
preview_file = os.environ.get("BLENDER_PREVIEW_FILE", "teacher_maya_stylized_3d_preview.png")
blend_file = os.environ.get("BLENDER_SAVE_BLEND", "")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
live_progress(4, "เตรียมฉาก Blender v2 สำหรับปั้นครู Maya 3D สไตล์ Pixar")


# ==============================================================================
# COLOR & MATERIAL HELPERS (True sRGB -> Linear conversion for rich Pixar tones!)
# ==============================================================================
def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_lin(hex_str):
    h = hex_str.lstrip('#')
    r, g, b = [int(h[i:i+2], 16) / 255.0 for i in (0, 2, 4)]
    return (srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b))


def set_input(bsdf, names, value):
    for n in names:
        if n in bsdf.inputs:
            bsdf.inputs[n].default_value = value
            return


def make_mat(name, hex_color, roughness=0.45, metallic=0.0, coat=0.0, sss=0.0, emission_hex=None, emission_strength=0.0, use_vcol=False):
    m = bpy.data.materials.new(name=name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    col = hex_to_lin(hex_color)
    if bsdf:
        if use_vcol:
            vc = nt.nodes.new("ShaderNodeVertexColor")
            vc.layer_name = "Col"
            nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
        else:
            bsdf.inputs["Base Color"].default_value = (col[0], col[1], col[2], 1.0)
        set_input(bsdf, ["Roughness"], roughness)
        set_input(bsdf, ["Metallic"], metallic)
        if coat > 0:
            set_input(bsdf, ["Coat Weight", "Clearcoat"], coat)
            set_input(bsdf, ["Coat Roughness", "Clearcoat Roughness"], 0.12)
        if sss > 0:
            set_input(bsdf, ["Subsurface Weight", "Subsurface"], sss)
            set_input(bsdf, ["Subsurface Scale"], 0.008)
        if emission_hex is not None and emission_strength > 0:
            ec = hex_to_lin(emission_hex)
            set_input(bsdf, ["Emission Color", "Emission"], (ec[0], ec[1], ec[2], 1.0))
            set_input(bsdf, ["Emission Strength"], emission_strength)
    return m


# Rich warm Pixar palette sampled directly from maya-coral-cardigan.png!
mat_skin_head     = make_mat("Mat_SkinHead",      "#F0C2A4", roughness=0.42, sss=0.14, use_vcol=True)
mat_skin          = make_mat("Mat_Skin",          "#EBB99A", roughness=0.44, sss=0.12)
mat_lip           = make_mat("Mat_Lips",          "#D66B6B", roughness=0.26, coat=0.30)
mat_mouth_inner   = make_mat("Mat_MouthInner",    "#591B24", roughness=0.75)
mat_tongue        = make_mat("Mat_Tongue",        "#D96B77", roughness=0.42)
mat_teeth         = make_mat("Mat_Teeth",         "#FAF7F2", roughness=0.16, coat=0.40)
mat_sclera        = make_mat("Mat_EyeSclera",     "#F8F9FB", roughness=0.06, coat=0.80)
mat_iris_outer    = make_mat("Mat_EyeIrisOuter",  "#2B170B", roughness=0.08, coat=0.85)
mat_iris_inner    = make_mat("Mat_EyeIrisInner",  "#7A4520", roughness=0.06, coat=0.90)
mat_pupil         = make_mat("Mat_EyePupil",      "#0A0706", roughness=0.03, coat=0.95)
mat_catchlight    = make_mat("Mat_EyeCatchlight", "#FFFFFF", roughness=0.02, emission_hex="#FFFFFF", emission_strength=1.8)
mat_lash          = make_mat("Mat_Eyelash",       "#1E110A", roughness=0.35)
mat_brow          = make_mat("Mat_Eyebrow",       "#462A1B", roughness=0.48)
mat_hair          = make_mat("Mat_Hair",          "#523221", roughness=0.36, coat=0.18)
mat_hair_hi       = make_mat("Mat_HairHighlight", "#6B432C", roughness=0.32, coat=0.24)
mat_cardigan      = make_mat("Mat_Cardigan",      "#E87154", roughness=0.78)
mat_cardigan_trim = make_mat("Mat_CardiganTrim",  "#D66044", roughness=0.80)
mat_button        = make_mat("Mat_Button",        "#C24D35", roughness=0.30, coat=0.28)
mat_inner_shirt   = make_mat("Mat_InnerShirt",    "#F4F4F6", roughness=0.70)
mat_gold          = make_mat("Mat_Gold",          "#F0C24B", roughness=0.20, metallic=0.88)


# ==============================================================================
# HIERARCHY & MESH HELPERS
# ==============================================================================
def make_empty(name, location=(0, 0, 0), parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = 'PLAIN_AXES'
    e.empty_display_size = 0.03
    scene.collection.objects.link(e)
    if parent:
        e.parent = parent
    e.location = location
    return e


def set_smooth(obj):
    if obj.type == 'MESH' and obj.data:
        for p in obj.data.polygons:
            p.use_smooth = True


def assign_mat(obj, mat):
    if len(obj.data.materials) == 0:
        obj.data.materials.append(mat)
    else:
        obj.data.materials[0] = mat


def make_uv_sphere(name, radius=0.1, segs=28, rings=18, mat=None, parent=None, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    if mat:
        assign_mat(obj, mat)
    if parent:
        obj.parent = parent
    obj.location = loc
    obj.rotation_euler = rot
    obj.scale = scale
    set_smooth(obj)
    return obj


def make_ribbon_curve(name, points, radii, mat, parent=None, width_ratio=1.0, thickness_ratio=1.0, res_u=14, tilt_deg=0.0):
    """Create a smooth organic tapered ribbon/tube (silky hair lock or lip) with elliptical profile."""
    # Build custom elliptical bevel profile curve so hair looks like silky Pixar locks, NOT round tubes!
    prof_cu = bpy.data.curves.new(name=name + "_Prof", type='CURVE')
    prof_cu.dimensions = '2D'
    psp = prof_cu.splines.new('POLY')
    n_p = 12
    psp.points.add(n_p - 1)
    for k in range(n_p):
        ang = (2.0 * math.pi * k) / n_p
        px = math.cos(ang) * width_ratio
        py = math.sin(ang) * thickness_ratio
        psp.points[k].co = (px, py, 0.0, 1.0)
    psp.use_cyclic_u = True
    prof_obj = bpy.data.objects.new(name + "_ProfObj", prof_cu)
    scene.collection.objects.link(prof_obj)

    cu = bpy.data.curves.new(name=name + "_Curve", type='CURVE')
    cu.dimensions = '3D'
    cu.resolution_u = res_u
    cu.bevel_mode = 'OBJECT'
    cu.bevel_object = prof_obj
    cu.use_fill_caps = True

    sp = cu.splines.new('NURBS')
    sp.points.add(len(points) - 1)
    for i, (pt, rad) in enumerate(zip(points, radii)):
        sp.points[i].co = (pt[0], pt[1], pt[2], 1.0)
        sp.points[i].radius = rad
        sp.points[i].tilt = math.radians(tilt_deg)
    sp.use_endpoint_u = True
    sp.order_u = min(4, len(points))

    cobj = bpy.data.objects.new(name, cu)
    scene.collection.objects.link(cobj)
    bpy.context.view_layer.update()

    deps = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(cobj.evaluated_get(deps))

    bpy.data.objects.remove(cobj, do_unlink=True)
    bpy.data.curves.remove(cu, do_unlink=True)
    bpy.data.objects.remove(prof_obj, do_unlink=True)
    bpy.data.curves.remove(prof_cu, do_unlink=True)

    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    assign_mat(obj, mat)
    set_smooth(obj)
    if parent:
        obj.parent = parent
    return obj


# ==============================================================================
# ROOT RIG HIERARCHY (Z-up in Blender, facing -Y => facing +Z in Three.js!)
# ==============================================================================
root        = make_empty("TeacherMaya_Root", (0, 0, 0))
torso_pivot = make_empty("Torso_Pivot",      (0, 0, 0.0), root)
neck_pivot  = make_empty("Neck_Pivot",       (0, 0.004, 0.388), torso_pivot)
head_pivot  = make_empty("Head_Pivot",       (0, -0.004, 0.058), neck_pivot)  # world z = 0.446 (natural neck!)


# ==============================================================================
# 1. SCULPTED PIXAR HEAD + VERTEX-PAINTED WARM BLUSH & SHADING
# ==============================================================================
def build_sculpted_head():
    mesh = bpy.data.meshes.new("Head_Mesh")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=56, v_segments=38, radius=0.118)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        # Cute Pixar proportions: softly rounded cheeks, sweet tapered chin
        x *= 0.98
        y *= 0.97
        z *= 1.12

        if z < 0.0:
            t = min(1.0, abs(z) / 0.132)
            jaw_taper = 1.0 - 0.36 * (t ** 1.6)
            x *= jaw_taper
            if y < 0.0:
                # Cute rounded chin
                chin = math.exp(-((x / 0.042) ** 2)) * math.exp(-(((z + 0.114) / 0.030) ** 2))
                y -= 0.009 * chin
                # Soft recess just below lower lip
                sublip = math.exp(-((x / 0.036) ** 2)) * math.exp(-(((z + 0.088) / 0.015) ** 2))
                y += 0.005 * sublip

        if z > 0.035 and y < 0.0:
            ft = min(1.0, (z - 0.035) / 0.085)
            y -= 0.005 * math.sin(ft * math.pi) * math.exp(-((x / 0.088) ** 2))

        if y < -0.035:
            # Gentle eye socket hollows so big glossy eyes sit deeply & naturally
            for side in (-1.0, 1.0):
                dx = (x - side * 0.043) / 0.029
                dz = (z - 0.016) / 0.023
                d2 = dx * dx + dz * dz
                if d2 < 2.2:
                    y += 0.017 * math.exp(-d2 * 1.45)

            # Warm plump Pixar cheeks
            for side in (-1.0, 1.0):
                dx = (x - side * 0.056) / 0.038
                dz = (z + 0.022) / 0.029
                cheek = math.exp(-(dx * dx + dz * dz) * 1.25)
                y -= 0.013 * cheek
                x += side * 0.005 * cheek

            # Subtle gentle brow ridge
            for side in (-1.0, 1.0):
                bx = (x - side * 0.042) / 0.030
                bz = (z - 0.046) / 0.012
                y -= 0.004 * math.exp(-(bx * bx + bz * bz) * 1.5)

            # Soft adorable sculpted Pixar nose (clear bridge + cute rounded tip!)
            nx = x / 0.0145
            nz_b = (z - 0.002) / 0.026
            y -= 0.013 * math.exp(-(nx * nx * 1.3 + nz_b * nz_b * 1.4))

            nx_t = x / 0.0155
            nz_t = (z + 0.017) / 0.014
            tip = math.exp(-(nx_t * nx_t + nz_t * nz_t) * 1.35)
            y -= 0.024 * tip
            z -= 0.002 * tip

            for side in (-1.0, 1.0):
                wx = (x - side * 0.012) / 0.0085
                wz = (z + 0.021) / 0.008
                y -= 0.0085 * math.exp(-(wx * wx + wz * wz) * 1.6)

        v.co = Vector((x, y, z + 0.145))

    bm.to_mesh(mesh)
    bm.free()

    # Bake seamless warm rosy cheek blush, nose tip warmth & soft eye-socket tint into Vertex Colors!
    vcol = mesh.color_attributes.new(name="Col", type='BYTE_COLOR', domain='CORNER')
    base_rgb = hex_to_lin("#F0C2A4")
    blush_rgb = hex_to_lin("#E8867A")
    nose_rgb  = hex_to_lin("#EA9E8A")
    shadow_rgb = hex_to_lin("#D9A184")

    for poly in mesh.polygons:
        for li in poly.loop_indices:
            co = mesh.vertices[mesh.loops[li].vertex_index].co
            r, g, b = base_rgb
            if co.y < -0.04:
                # Rosy cheeks
                bw = 0.0
                for side in (-1.0, 1.0):
                    dx = (co.x - side * 0.056) / 0.032
                    dz = (co.z - 0.120) / 0.022
                    bw = max(bw, math.exp(-(dx * dx + dz * dz) * 1.35) * 0.42)
                r = r * (1 - bw) + blush_rgb[0] * bw
                g = g * (1 - bw) + blush_rgb[1] * bw
                b = b * (1 - bw) + blush_rgb[2] * bw

                # Cute warm nose tip
                ndx = co.x / 0.020
                ndz = (co.z - 0.128) / 0.018
                nw = math.exp(-(ndx * ndx + ndz * ndz) * 1.5) * 0.28
                r = r * (1 - nw) + nose_rgb[0] * nw
                g = g * (1 - nw) + nose_rgb[1] * nw
                b = b * (1 - nw) + nose_rgb[2] * nw

                # Subtle warm eye-lid crease shading
                ew = 0.0
                for side in (-1.0, 1.0):
                    edx = (co.x - side * 0.043) / 0.025
                    edz = (co.z - 0.175) / 0.014
                    ew = max(ew, math.exp(-(edx * edx + edz * edz) * 1.6) * 0.22)
                r = r * (1 - ew) + shadow_rgb[0] * ew
                g = g * (1 - ew) + shadow_rgb[1] * ew
                b = b * (1 - ew) + shadow_rgb[2] * ew

            vcol.data[li].color = (r, g, b, 1.0)

    obj = bpy.data.objects.new("Head_Mesh", mesh)
    scene.collection.objects.link(obj)
    assign_mat(obj, mat_skin_head)
    obj.parent = head_pivot
    set_smooth(obj)

    # Shape Keys on Head_Mesh for lively smiling cheeks & jaw movement
    obj.shape_key_add(name="Basis", from_mix=False)

    sk_smile = obj.shape_key_add(name="smile_cheeks", from_mix=False)
    for i, v in enumerate(obj.data.vertices):
        co = v.co.copy()
        if co.y < -0.03:
            for side in (-1.0, 1.0):
                dx = (co.x - side * 0.056) / 0.036
                dz = (co.z - 0.122) / 0.028
                w = math.exp(-(dx * dx + dz * dz) * 1.3)
                co.z += 0.008 * w
                co.y -= 0.006 * w
                co.x += side * 0.003 * w
        sk_smile.data[i].co = co

    sk_jaw = obj.shape_key_add(name="jaw_open", from_mix=False)
    for i, v in enumerate(obj.data.vertices):
        co = v.co.copy()
        if co.y < -0.01 and co.z < 0.095:
            t = min(1.0, (0.095 - co.z) / 0.075)
            cx = math.exp(-((co.x / 0.068) ** 2))
            co.z -= 0.018 * (t ** 1.15) * cx
            co.y += 0.004 * t * cx
        sk_jaw.data[i].co = co

    return obj


head_mesh = build_sculpted_head()

# Cute Ears + Gold Stud Earrings
for side, sname in [(-1.0, "L"), (1.0, "R")]:
    make_uv_sphere(
        f"Ear_{sname}", radius=0.023, segs=18, rings=12,
        mat=mat_skin, parent=head_pivot,
        loc=(side * 0.109, 0.004, 0.145),
        scale=(0.42, 0.85, 1.25),
        rot=(0, math.radians(side * 10), math.radians(-side * 14))
    )
    make_uv_sphere(
        f"Earring_{sname}", radius=0.0052, segs=12, rings=8,
        mat=mat_gold, parent=head_pivot,
        loc=(side * 0.112, -0.004, 0.120)
    )

live_progress(18, "ปั้นใบหน้า Pixar พร้อมเฉดสีแก้มชมพูและจมูก")
live_snapshot("ใบหน้าและเฉดสีแก้ม")


# ==============================================================================
# 2. WIDE-OPEN SPARKLING PIXAR EYES + EYELIDS + LASHES + BROWS
# ==============================================================================
def build_eye(side, sname):
    ex, ey, ez = side * 0.043, -0.091, 0.160
    eye_pivot = make_empty(f"Eye_{sname}_Pivot", (ex, ey, ez), head_pivot)

    # Big bright Pixar sclera
    make_uv_sphere(f"EyeBall_{sname}", radius=0.0228, segs=28, rings=18, mat=mat_sclera, parent=eye_pivot)

    # Rich dark-chocolate limbal ring
    make_uv_sphere(
        f"EyeIrisOuter_{sname}", radius=0.0148, segs=26, rings=14,
        mat=mat_iris_outer, parent=eye_pivot,
        loc=(0, -0.0180, 0), scale=(1.0, 0.38, 1.0)
    )
    # Warm chestnut-amber iris glow
    make_uv_sphere(
        f"EyeIrisInner_{sname}", radius=0.0124, segs=26, rings=14,
        mat=mat_iris_inner, parent=eye_pivot,
        loc=(0, -0.0193, -0.0008), scale=(1.0, 0.34, 1.0)
    )
    # Crisp deep black pupil
    make_uv_sphere(
        f"EyePupil_{sname}", radius=0.0078, segs=22, rings=12,
        mat=mat_pupil, parent=eye_pivot,
        loc=(0, -0.0209, 0), scale=(1.0, 0.30, 1.0)
    )
    # Iconic Pixar dual catchlights (sparkle!)
    make_uv_sphere(
        f"EyeCatchBig_{sname}", radius=0.0040, segs=12, rings=8,
        mat=mat_catchlight, parent=eye_pivot,
        loc=(-0.0052, -0.0222, 0.0058), scale=(1.0, 0.4, 1.0)
    )
    make_uv_sphere(
        f"EyeCatchSmall_{sname}", radius=0.0019, segs=10, rings=8,
        mat=mat_catchlight, parent=eye_pivot,
        loc=(0.0050, -0.0223, -0.0044), scale=(1.0, 0.4, 1.0)
    )

    # Wide-open cheerful Upper Eyelid (starts HIGH at z=0.0125 so eyes are wide and expressive!)
    lid_up_pivot = make_empty(f"Eyelid_{sname}_Upper", (ex, ey, ez), head_pivot)
    mesh_u = bpy.data.meshes.new(f"LidUpperMesh_{sname}")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=18, radius=0.0252)
    to_del = [v for v in bm.verts if v.co.z < 0.0125 or v.co.y > 0.008]
    bmesh.ops.delete(bm, geom=to_del, context='VERTS')
    bm.to_mesh(mesh_u)
    bm.free()
    lid_u = bpy.data.objects.new(f"LidUpperShell_{sname}", mesh_u)
    scene.collection.objects.link(lid_u)
    assign_mat(lid_u, mat_skin)
    set_smooth(lid_u)
    lid_u.parent = lid_up_pivot

    # Curved dark upper eyelash line hugging the open upper lid cleanly
    lash_pts = [
        (-side * 0.017, -0.0155, 0.0115),
        (-side * 0.007, -0.0218, 0.0155),
        ( side * 0.007, -0.0222, 0.0158),
        ( side * 0.018, -0.0170, 0.0128),
        ( side * 0.025, -0.0112, 0.0160),  # cute playful lash flick!
    ]
    lash_rads = [0.0014, 0.0026, 0.0030, 0.0026, 0.0010]
    make_ribbon_curve(f"Eyelash_{sname}", lash_pts, lash_rads, mat_lash, parent=lid_up_pivot, width_ratio=1.1, thickness_ratio=0.75, res_u=12)

    # Lower Eyelid (subtle, lifts on big warm smile!)
    lid_lo_pivot = make_empty(f"Eyelid_{sname}_Lower", (ex, ey, ez), head_pivot)
    mesh_l = bpy.data.meshes.new(f"LidLowerMesh_{sname}")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=0.0248)
    to_del = [v for v in bm.verts if v.co.z > -0.0135 or v.co.y > 0.006]
    bmesh.ops.delete(bm, geom=to_del, context='VERTS')
    bm.to_mesh(mesh_l)
    bm.free()
    lid_l = bpy.data.objects.new(f"LidLowerShell_{sname}", mesh_l)
    scene.collection.objects.link(lid_l)
    assign_mat(lid_l, mat_skin)
    set_smooth(lid_l)
    lid_l.parent = lid_lo_pivot

    # Friendly arched Eyebrow
    brow_pivot = make_empty(f"Brow_{sname}_Pivot", (ex, -0.105, 0.197), head_pivot)
    brow_pts = [
        (-side * 0.019, -0.002, -0.002),
        (-side * 0.004, -0.005,  0.0055),
        ( side * 0.012, -0.002,  0.0042),
        ( side * 0.023,  0.006, -0.0035),
    ]
    brow_rads = [0.0035, 0.0042, 0.0034, 0.0014]
    make_ribbon_curve(f"BrowMesh_{sname}", brow_pts, brow_rads, mat_brow, parent=brow_pivot, width_ratio=1.0, thickness_ratio=0.65, res_u=12)


build_eye(-1.0, "L")
build_eye( 1.0, "R")

live_progress(32, "สร้างดวงตาโตเป็นประกาย ขนตา และคิ้วสไตล์ Pixar")
live_snapshot("ดวงตาสดใส")


# ==============================================================================
# 3. FULL EXPRESSIVE 3D MOUTH, LIPS, TEETH & TONGUE (Cleanly visible on face!)
# ==============================================================================
mouth_pivot = make_empty("Mouth_Pivot", (0, -0.104, 0.088), head_pivot)

# Inner mouth dark backplate + teeth + tongue (recessed cleanly behind lips, revealed when speaking/smiling!)
make_uv_sphere(
    "Mouth_Cavity", radius=0.027, segs=22, rings=14,
    mat=mat_mouth_inner, parent=mouth_pivot,
    loc=(0, 0.006, -0.001), scale=(1.08, 0.28, 0.26)
)
make_uv_sphere(
    "Mouth_TeethUpper", radius=0.023, segs=22, rings=12,
    mat=mat_teeth, parent=mouth_pivot,
    loc=(0, 0.002, 0.0030), scale=(1.04, 0.25, 0.22)
)
make_uv_sphere(
    "Mouth_Tongue", radius=0.017, segs=18, rings=10,
    mat=mat_tongue, parent=mouth_pivot,
    loc=(0, 0.005, -0.0045), scale=(0.96, 0.28, 0.20)
)

# Sculpted warm Upper Lip with clear Cupid's bow (sits cleanly proud of the face!)
upper_lip_pts = [
    (-0.032,  0.011,  0.0045),
    (-0.017, -0.001,  0.0052),
    (-0.006, -0.007,  0.0072),
    ( 0.000, -0.007,  0.0052),
    ( 0.006, -0.007,  0.0072),
    ( 0.017, -0.001,  0.0052),
    ( 0.032,  0.011,  0.0045),
]
upper_lip_rads = [0.0022, 0.0052, 0.0064, 0.0056, 0.0064, 0.0052, 0.0022]
lip_upper = make_ribbon_curve("Lip_Upper", upper_lip_pts, upper_lip_rads, mat_lip, parent=mouth_pivot, width_ratio=1.0, thickness_ratio=0.82, res_u=16)

lip_upper.shape_key_add(name="Basis", from_mix=False)
sk_ul_smile = lip_upper.shape_key_add(name="smile", from_mix=False)
for i, v in enumerate(lip_upper.data.vertices):
    co = v.co.copy()
    edge = min(1.0, abs(co.x) / 0.030)
    co.x *= 1.18
    co.z += 0.0095 * (edge ** 1.35) + 0.0018
    co.y += 0.0030 * edge
    sk_ul_smile.data[i].co = co

sk_ul_round = lip_upper.shape_key_add(name="round", from_mix=False)
for i, v in enumerate(lip_upper.data.vertices):
    co = v.co.copy()
    center = math.exp(-((co.x / 0.018) ** 2))
    co.x *= 0.60
    co.y -= 0.0080 * center
    co.z += 0.0055 * center
    sk_ul_round.data[i].co = co

# Sculpted full Lower Lip
lower_lip_pts = [
    (-0.031,  0.011,  0.0035),
    (-0.017, -0.001, -0.0032),
    ( 0.000, -0.008, -0.0062),
    ( 0.017, -0.001, -0.0032),
    ( 0.031,  0.011,  0.0035),
]
lower_lip_rads = [0.0020, 0.0060, 0.0074, 0.0060, 0.0020]
lip_lower = make_ribbon_curve("Lip_Lower", lower_lip_pts, lower_lip_rads, mat_lip, parent=mouth_pivot, width_ratio=1.0, thickness_ratio=0.86, res_u=16)

lip_lower.shape_key_add(name="Basis", from_mix=False)
sk_ll_open = lip_lower.shape_key_add(name="open", from_mix=False)
for i, v in enumerate(lip_lower.data.vertices):
    co = v.co.copy()
    center = math.exp(-((co.x / 0.026) ** 2))
    co.z -= 0.0215 * center
    co.y += 0.0025 * center
    sk_ll_open.data[i].co = co

sk_ll_smile = lip_lower.shape_key_add(name="smile", from_mix=False)
for i, v in enumerate(lip_lower.data.vertices):
    co = v.co.copy()
    edge = min(1.0, abs(co.x) / 0.028)
    center = math.exp(-((co.x / 0.022) ** 2))
    co.x *= 1.18
    co.z += 0.0085 * (edge ** 1.35) - 0.0080 * center
    sk_ll_smile.data[i].co = co

sk_ll_round = lip_lower.shape_key_add(name="round", from_mix=False)
for i, v in enumerate(lip_lower.data.vertices):
    co = v.co.copy()
    center = math.exp(-((co.x / 0.019) ** 2))
    co.x *= 0.58
    co.y -= 0.0075 * center
    co.z -= 0.0145 * center
    sk_ll_round.data[i].co = co

live_progress(46, "สร้างริมฝีปาก รอยยิ้ม ฟัน และ Shape Keys ลิปซิงค์")
live_snapshot("ริมฝีปากและรอยยิ้ม")


# ==============================================================================
# 4. SILKY RIBBON-SCULPTED PIXAR BOB HAIRCUT (Tapered tips, zero sausage tubes!)
# ==============================================================================
hair_group = make_empty("Hair_Group", (0, 0, 0), head_pivot)

# Sculpted smooth hair helmet/bob silhouette enclosing top & back seamlessly
hair_cap_mesh = bpy.data.meshes.new("Hair_Cap")
bm = bmesh.new()
bmesh.ops.create_uvsphere(bm, u_segments=44, v_segments=28, radius=0.130)
for v in bm.verts:
    x, y, z = v.co.x, v.co.y, v.co.z
    x *= 1.03
    y *= 1.05
    z *= 1.14
    # Full soft bob skirt extending down behind cheeks & neck
    if z < -0.02 and y > -0.04:
        t = min(1.0, abs(z + 0.02) / 0.13)
        z -= 0.068 * (t ** 1.15)
        x *= (1.0 + 0.12 * math.sin(t * math.pi * 0.75))
        y += 0.012 * t
    v.co = Vector((x, y + 0.010, z + 0.156))

# Carve clean rounded face window at the front
to_del = [
    v for v in bm.verts
    if v.co.y < -0.028 and v.co.z < 0.242 and (abs(v.co.x) < 0.105 + max(0.0, (0.16 - v.co.z) * 0.12))
]
bmesh.ops.delete(bm, geom=to_del, context='VERTS')
bm.to_mesh(hair_cap_mesh)
bm.free()
hair_cap = bpy.data.objects.new("Hair_Cap", hair_cap_mesh)
scene.collection.objects.link(hair_cap)
assign_mat(hair_cap, mat_hair)
set_smooth(hair_cap)
hair_cap.parent = hair_group

# Silky flat ribbon locks with TAPERED POINTED TIPS (0.001 at tips!) curving naturally around face & shoulders
# (name, points, radii, mat, width_ratio, thickness_ratio, tilt_deg)
hair_ribbons = [
    # Right sweeping bang from side part (x=-0.032) gracefully framing right cheek
    ("Hair_Bang_R1", [
        (-0.030, -0.055, 0.276),
        ( 0.028, -0.100, 0.258),
        ( 0.092, -0.092, 0.210),
        ( 0.124, -0.056, 0.135),
        ( 0.128, -0.034, 0.045),
        ( 0.108, -0.044, -0.038),
    ], [0.018, 0.032, 0.035, 0.032, 0.024, 0.002], mat_hair_hi, 1.50, 0.54, -18),

    ("Hair_Bang_R2", [
        (-0.005, -0.072, 0.270),
        ( 0.058, -0.104, 0.232),
        ( 0.102, -0.084, 0.165),
        ( 0.116, -0.050, 0.080),
        ( 0.096, -0.052, -0.008),
    ], [0.014, 0.024, 0.025, 0.020, 0.0015], mat_hair, 1.40, 0.50, -22),

    # Left sweeping bang from side part framing left cheek
    ("Hair_Bang_L1", [
        (-0.034, -0.055, 0.276),
        (-0.082, -0.096, 0.238),
        (-0.118, -0.076, 0.170),
        (-0.128, -0.044, 0.090),
        (-0.122, -0.030, 0.010),
        (-0.100, -0.042, -0.040),
    ], [0.018, 0.032, 0.035, 0.032, 0.024, 0.002], mat_hair_hi, 1.50, 0.54, 18),

    ("Hair_Bang_L2", [
        (-0.038, -0.064, 0.275),
        (-0.082, -0.098, 0.224),
        (-0.106, -0.078, 0.152),
        (-0.110, -0.048, 0.068),
        (-0.092, -0.046, -0.012),
    ], [0.012, 0.020, 0.022, 0.018, 0.0015], mat_hair, 1.35, 0.48, 22),

    # Side soft wavy bob curtains resting above shoulders
    ("Hair_Side_R", [
        (0.018, -0.006, 0.292),
        (0.106, -0.022, 0.232),
        (0.140, -0.006, 0.138),
        (0.142,  0.004, 0.048),
        (0.122, -0.014, -0.046),
    ], [0.018, 0.034, 0.038, 0.030, 0.002], mat_hair, 1.45, 0.55, -8),

    ("Hair_Side_L", [
        (-0.024, -0.006, 0.292),
        (-0.106, -0.022, 0.232),
        (-0.140, -0.006, 0.138),
        (-0.142,  0.004, 0.048),
        (-0.122, -0.014, -0.046),
    ], [0.018, 0.034, 0.038, 0.030, 0.002], mat_hair, 1.45, 0.55, 8),

    # Soft wispy back-side waves for rich 3/4 & side-profile silhouette
    ("Hair_Back_R", [
        (0.046, 0.038, 0.284),
        (0.118, 0.046, 0.205),
        (0.134, 0.056, 0.105),
        (0.126, 0.050, 0.015),
        (0.102, 0.028, -0.054),
    ], [0.018, 0.036, 0.038, 0.028, 0.002], mat_hair_hi, 1.45, 0.55, 0),

    ("Hair_Back_L", [
        (-0.046, 0.038, 0.284),
        (-0.118, 0.046, 0.205),
        (-0.134, 0.056, 0.105),
        (-0.126, 0.050, 0.015),
        (-0.102, 0.028, -0.054),
    ], [0.018, 0.036, 0.038, 0.028, 0.002], mat_hair_hi, 1.45, 0.55, 0),

    # Crown volume bridge smoothing the part cleanly
    ("Hair_Crown_Soft", [
        (-0.032, -0.058, 0.280),
        (-0.010, -0.020, 0.296),
        ( 0.018,  0.032, 0.292),
        ( 0.000,  0.095, 0.240),
    ], [0.012, 0.024, 0.028, 0.018], mat_hair, 1.8, 0.45, 0),
]

for hname, pts, rads, hmat, wr, tr, tilt in hair_ribbons:
    make_ribbon_curve(hname, pts, rads, hmat, parent=hair_group, width_ratio=wr, thickness_ratio=tr, res_u=16, tilt_deg=tilt)

live_progress(60, "ปั้นทรงผมบ๊อบสีน้ำตาลเกาลัดปลายเรียวพลิ้ว")
live_snapshot("ทรงผมบ๊อบเรียวสวย")


# ==============================================================================
# 5. SEAMLESS NECK, WHITE TEE & SMOOTH SCULPTED CORAL CARDIGAN
# ==============================================================================
# Seamless tapered neck extending smoothly up inside head base & down inside torso
neck_pts = [(0, 0.005, -0.040), (0, 0.002, 0.022), (0, -0.003, 0.092)]
neck_rads = [0.054, 0.041, 0.045]
make_ribbon_curve("Neck_Mesh", neck_pts, neck_rads, mat_skin, parent=neck_pivot, width_ratio=1.0, thickness_ratio=0.96, res_u=12)

# Sculpted torso (White Crewneck T-Shirt)
def build_smooth_torso():
    mesh = bpy.data.meshes.new("InnerShirt_Mesh")
    bm = bmesh.new()
    profile = [
        (0.00, 0.120, 0.082, 0.078,  0.000),
        (0.07, 0.116, 0.080, 0.076,  0.000),
        (0.14, 0.126, 0.092, 0.082, -0.004),
        (0.22, 0.144, 0.110, 0.088, -0.008),
        (0.30, 0.158, 0.098, 0.086, -0.004),
        (0.355, 0.166, 0.080, 0.078, 0.002),
        (0.392, 0.122, 0.062, 0.062, 0.004),
        (0.415, 0.056, 0.050, 0.050, 0.005),
    ]
    n_seg = 40
    rings = []
    for z, rx, ryf, ryb, yoff in profile:
        ring = []
        for j in range(n_seg):
            ang = (2.0 * math.pi * j) / n_seg
            ca, sa = math.cos(ang), math.sin(ang)
            ry = ryf if sa < 0 else ryb
            ring.append(bm.verts.new((ca * rx, sa * ry + yoff, z)))
        rings.append(ring)
    for r_i in range(len(rings) - 1):
        r0, r1 = rings[r_i], rings[r_i + 1]
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("InnerShirt_Mesh", mesh)
    scene.collection.objects.link(obj)
    assign_mat(obj, mat_inner_shirt)
    obj.parent = torso_pivot
    set_smooth(obj)
    return obj


build_smooth_torso()


# Smooth OPEN-FRONT Coral Cardigan built as a clean C-wrap surface (ZERO jagged triangle holes!)
def build_smooth_cardigan():
    mesh = bpy.data.meshes.new("Cardigan_Body")
    bm = bmesh.new()
    profile = [
        (0.00,  0.128, 0.090, 0.086,  0.000, 0.046),
        (0.07,  0.124, 0.088, 0.084,  0.000, 0.046),
        (0.14,  0.135, 0.100, 0.090, -0.004, 0.047),
        (0.22,  0.153, 0.118, 0.096, -0.008, 0.049),
        (0.30,  0.168, 0.106, 0.094, -0.004, 0.056),
        (0.355, 0.175, 0.088, 0.086,  0.002, 0.064),
        (0.392, 0.128, 0.068, 0.068,  0.004, 0.062),
        (0.408, 0.074, 0.056, 0.056,  0.005, 0.052),
    ]
    n_arc = 36
    rings = []
    for z, rx, ryf, ryb, yoff, gap_x in profile:
        # Compute start/end angles around front (-Y = -pi/2) leaving exact clean opening of width 2*gap_x!
        half_ang = math.asin(min(0.82, gap_x / rx))
        ang_start = -math.pi * 0.5 + half_ang       # right front placket edge (+X, -Y)
        ang_end   =  math.pi * 1.5 - half_ang       # wraps around +X -> +Y (back) -> -X -> left front placket (-X, -Y)
        ring = []
        for j in range(n_arc + 1):
            t = j / n_arc
            ang = ang_start + (ang_end - ang_start) * t
            ca, sa = math.cos(ang), math.sin(ang)
            ry = ryf if sa < 0 else ryb
            ring.append(bm.verts.new((ca * rx, sa * ry + yoff, z)))
        rings.append(ring)

    for r_i in range(len(rings) - 1):
        r0, r1 = rings[r_i], rings[r_i + 1]
        for j in range(n_arc):
            bm.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))

    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Cardigan_Body", mesh)
    scene.collection.objects.link(obj)
    assign_mat(obj, mat_cardigan)
    obj.parent = torso_pivot

    sol = obj.modifiers.new("Solidify", 'SOLIDIFY')
    sol.thickness = 0.009
    sol.offset = 0.5
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=sol.name)
    set_smooth(obj)
    return obj


build_smooth_cardigan()

# Ribbed white tee crewneck collar
collar_pts = []
for j in range(25):
    ang = (2.0 * math.pi * j) / 24.0
    x = math.cos(ang) * 0.059
    y = math.sin(ang) * 0.053 + 0.002
    z = 0.402 - (0.019 if math.sin(ang) < 0 else 0.0) * abs(math.sin(ang))
    collar_pts.append((x, y, z))
make_ribbon_curve("Tee_Collar", collar_pts, [0.008] * len(collar_pts), mat_inner_shirt, parent=torso_pivot, width_ratio=1.0, thickness_ratio=0.85, res_u=14)

# Ribbed Cardigan front placket trim + collar trim
for side, sname in [(-1.0, "L"), (1.0, "R")]:
    placket_pts = [
        (side * 0.047, -0.090, 0.004),
        (side * 0.047, -0.106, 0.140),
        (side * 0.050, -0.118, 0.225),
        (side * 0.058, -0.102, 0.310),
        (side * 0.064, -0.072, 0.375),
        (side * 0.054, -0.042, 0.406),
    ]
    make_ribbon_curve(f"Cardigan_Placket_{sname}", placket_pts, [0.011, 0.012, 0.012, 0.011, 0.010, 0.009], mat_cardigan_trim, parent=torso_pivot, width_ratio=1.1, thickness_ratio=0.72, res_u=14)

# 4 Signature Coral Cardigan Buttons
button_coords = [
    (0.056, -0.114, 0.278),
    (0.051, -0.126, 0.212),
    (0.049, -0.120, 0.145),
    (0.048, -0.104, 0.078),
]
for idx, (bx, by, bz) in enumerate(button_coords):
    make_uv_sphere(
        f"Cardigan_Button_{idx+1}", radius=0.0088, segs=16, rings=10,
        mat=mat_button, parent=torso_pivot,
        loc=(bx, by, bz), scale=(1.0, 0.36, 1.0), rot=(math.radians(8), 0, math.radians(-14))
    )

live_progress(74, "สร้างลำตัว เสื้อยืด และคาร์ดิแกนคอรัลไร้รอยต่อ")
live_snapshot("เสื้อคลุมคาร์ดิแกน")


# ==============================================================================
# 6. SOFT NATURAL SHOULDERS, ARTICULATED ARMS & PIXAR HANDS
# ==============================================================================
def build_arm(side, sname):
    sh_pivot = make_empty(f"Arm_{sname}_Pivot", (side * 0.152, 0.002, 0.336), torso_pivot)

    # Smooth natural blended shoulder slope (tucked flush into torso!)
    make_uv_sphere(
        f"ShoulderCap_{sname}", radius=0.046, segs=22, rings=14,
        mat=mat_cardigan, parent=sh_pivot,
        loc=(-side * 0.004, 0, -0.008), scale=(0.95, 0.90, 0.96)
    )

    ua_pts = [
        (0.0, 0.0, -0.004),
        (side * 0.022, -0.004, -0.095),
        (side * 0.036, -0.008, -0.195),
    ]
    make_ribbon_curve(f"UpperArm_{sname}", ua_pts, [0.045, 0.040, 0.036], mat_cardigan, parent=sh_pivot, width_ratio=1.0, thickness_ratio=0.95, res_u=12)

    fa_pivot = make_empty(f"Forearm_{sname}_Pivot", (side * 0.036, -0.008, -0.195), sh_pivot)
    fa_pts = [
        (0.0, 0.0, 0.0),
        (side * 0.009, -0.016, -0.088),
        (side * 0.012, -0.030, -0.172),
    ]
    make_ribbon_curve(f"ForearmSleeve_{sname}", fa_pts, [0.036, 0.032, 0.029], mat_cardigan, parent=fa_pivot, width_ratio=1.0, thickness_ratio=0.95, res_u=12)

    make_uv_sphere(
        f"WristCuff_{sname}", radius=0.031, segs=18, rings=10,
        mat=mat_cardigan_trim, parent=fa_pivot,
        loc=(side * 0.012, -0.030, -0.168), scale=(1.0, 1.0, 0.45)
    )

    hand_pivot = make_empty(f"Hand_{sname}_Pivot", (side * 0.012, -0.033, -0.184), fa_pivot)
    make_uv_sphere(
        f"Palm_{sname}", radius=0.029, segs=18, rings=12,
        mat=mat_skin, parent=hand_pivot,
        loc=(0, -0.006, -0.024), scale=(0.94, 0.56, 1.18)
    )
    finger_specs = [
        ("Index",  -0.018, -0.008, -0.056, 0.0070, 0.034),
        ("Middle", -0.006, -0.009, -0.060, 0.0072, 0.038),
        ("Ring",    0.007, -0.008, -0.057, 0.0068, 0.035),
        ("Pinky",   0.018, -0.006, -0.051, 0.0060, 0.028),
    ]
    for fname, fx, fy, fz, frad, flen in finger_specs:
        f_pts = [
            (side * fx, fy, -0.044),
            (side * fx * 1.05, fy - 0.005, fz),
            (side * fx * 1.07, fy - 0.010, fz - flen * 0.45),
        ]
        make_ribbon_curve(f"Finger_{sname}_{fname}", f_pts, [frad, frad * 0.90, frad * 0.65], mat_skin, parent=hand_pivot, res_u=6)

    th_pts = [
        (-side * 0.023, -0.008, -0.024),
        (-side * 0.037, -0.016, -0.036),
        (-side * 0.043, -0.022, -0.048),
    ]
    make_ribbon_curve(f"Thumb_{sname}", th_pts, [0.0085, 0.0075, 0.0058], mat_skin, parent=hand_pivot, res_u=6)


build_arm(-1.0, "L")
build_arm( 1.0, "R")

# Warm friendly waving pose for the Cycles hero preview! (Blender: -X swings arm forward toward -Y, -Y lifts right arm +X upward!)
bpy.data.objects["Arm_L_Pivot"].rotation_euler     = (math.radians(-6),   math.radians(-6),   math.radians(4))
bpy.data.objects["Forearm_L_Pivot"].rotation_euler = (math.radians(-18),  0,                  math.radians(-6))
bpy.data.objects["Arm_R_Pivot"].rotation_euler     = (math.radians(-28),  math.radians(-58),  math.radians(10))
bpy.data.objects["Forearm_R_Pivot"].rotation_euler = (math.radians(-58),  math.radians(-55),  math.radians(-18))
bpy.data.objects["Hand_R_Pivot"].rotation_euler    = (math.radians(10),   math.radians(8),    math.radians(-10))
bpy.data.objects["Head_Pivot"].rotation_euler      = (math.radians(-3),   math.radians(4),    math.radians(-5))

for obj_name, sk_name, val in [
    ("Head_Mesh", "smile_cheeks", 0.72),
    ("Lip_Upper", "smile", 0.78),
    ("Lip_Lower", "smile", 0.78),
]:
    o = bpy.data.objects.get(obj_name)
    if o and o.data.shape_keys and sk_name in o.data.shape_keys.key_blocks:
        o.data.shape_keys.key_blocks[sk_name].value = val

live_progress(82, "ประกอบแขน-มือและจัดท่าโบกมือทักทาย")
live_snapshot("จัดท่าโบกมือทักทาย")


# ==============================================================================
# 7. BALANCED PIXAR STUDIO LIGHTING & PREVIEW RENDER
# ==============================================================================
if preview_file:
    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = 54
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = (0.14, -1.46, 0.50)
    cam_obj.rotation_euler = (Vector((0.04, 0.0, 0.45)) - cam_obj.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam_obj

    def add_area_light(name, loc, target, energy, size, color_hex):
        ld = bpy.data.lights.new(name=name, type='AREA')
        ld.energy = energy
        ld.size = size
        ld.color = hex_to_lin(color_hex)
        lo = bpy.data.objects.new(name=name, object_data=ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        return lo

    # Properly calibrated photographic lighting (warm golden key + soft cool fill + golden hair rim!)
    add_area_light("KeyLight",  ( 1.05, -1.25, 1.18), (0, 0, 0.54), 34.0, 0.90, "#FFF6EB")
    add_area_light("FillLight", (-1.15, -0.95, 0.68), (0, 0, 0.52), 14.0, 1.20, "#D4E4FF")
    add_area_light("RimLight",  (-0.38,  1.05, 1.15), (0, 0, 0.60), 42.0, 0.80, "#FFE0B8")

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        c = hex_to_lin("#243354")
        bg.inputs[0].default_value = (c[0], c[1], c[2], 1.0)
        bg.inputs[1].default_value = 0.55

    # AgX / Filmic color management for cinematic Pixar contrast
    try:
        scene.view_settings.view_transform = 'AgX'
    except Exception:
        scene.view_settings.view_transform = 'Filmic'
    scene.view_settings.exposure = 0.0

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 1024
    scene.render.filepath = preview_file

    live_progress(88, "กำลังเรนเดอร์ภาพพรีวิว v2 (Cycles + AgX Studio Lighting)")
    live_snapshot("เรนเดอร์พรีวิว v2")
    bpy.ops.render.render(write_still=True)

# Clean up camera/lights & reset pose to neutral rest pose for Three.js GLB!
for o in list(scene.collection.objects):
    if o.type in ('CAMERA', 'LIGHT'):
        bpy.data.objects.remove(o, do_unlink=True)

for obj_name in ["Arm_L_Pivot", "Forearm_L_Pivot", "Arm_R_Pivot", "Forearm_R_Pivot", "Hand_R_Pivot", "Head_Pivot"]:
    o = bpy.data.objects.get(obj_name)
    if o:
        o.rotation_euler = (0, 0, 0)

for obj_name in ["Head_Mesh", "Lip_Upper", "Lip_Lower"]:
    o = bpy.data.objects.get(obj_name)
    if o and o.data.shape_keys:
        for kb in o.data.shape_keys.key_blocks:
            kb.value = 0.0

live_progress(95, "ส่งออกไฟล์โมเดล 3D (.glb) พร้อม Vertex Colors + Shape Keys")
bpy.ops.export_scene.gltf(
    filepath=out_file,
    export_format='GLB',
    export_morph=True,
    export_morph_normal=True,
    export_apply=False,
)

if blend_file:
    try:
        bpy.ops.wm.save_as_mainfile(filepath=blend_file)
    except Exception:
        pass

live_progress(100, "สร้างต้นแบบครู Maya 3D v2 เสร็จสมบูรณ์!")
live_snapshot("เสร็จสมบูรณ์ v2")
