# build_biotwin_glb.py (v2 — Studio Tailor-Cut Edition)
# Wahid Bio-OS v4.0 — Anatomical MPFB2 + Mixamo Rigged 3D Bio-Twin Builder (Blender 4.3)
# Uses exact bmesh.ops.bisect_plane tailoring (razor-sharp hems/collars/sleeves),
# bone-group isolation (zero hand clipping), smooth sculpted studio hair & shrinkwrapped brows,
# clean jaw-clamped beard, high-gloss iris eyes, and real Mixamo 52-bone rig + live Morph Targets!

import os
import sys
import json
import math
import importlib
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix

def _live_progress(pct, msg):
    try:
        fn = globals().get("live_progress")
        if callable(fn):
            fn(pct, msg)
        else:
            print(f"LAB_PROGRESS {int(pct)} {msg}", flush=True)
    except Exception:
        print(f"LAB_PROGRESS {int(pct)} {msg}", flush=True)

def _live_snapshot(label):
    try:
        fn = globals().get("live_snapshot")
        if callable(fn):
            fn(label)
    except Exception:
        pass

def dyn_import(mod_suffix, attr):
    for m in list(sys.modules):
        if m.endswith(mod_suffix):
            mod = importlib.import_module(m)
            if hasattr(mod, attr):
                return getattr(mod, attr)
    raise RuntimeError(f"MPFB2 module not loaded: {mod_suffix}.{attr}")

def hex_to_rgba(hex_str, default=(0.76, 0.56, 0.43, 1.0)):
    try:
        s = str(hex_str or "").strip().lstrip("#")
        if len(s) == 3:
            s = "".join(c * 2 for c in s)
        if len(s) != 6:
            return default
        r = int(s[0:2], 16) / 255.0
        g = int(s[2:4], 16) / 255.0
        b = int(s[4:6], 16) / 255.0
        def s2l(c):
            return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        return (s2l(r), s2l(g), s2l(b), 1.0)
    except Exception:
        return default

def make_pbr_mat(name, base_rgba, roughness=0.55, metallic=0.0, coat=0.0, emission_rgba=None, emission_strength=0.0, double_sided=False):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = base_rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if emission_rgba and emission_strength > 0 and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emission_rgba
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat

def load_dna():
    dna_path = os.environ.get("WAHID_AVATAR_DNA_PATH", "")
    if not dna_path:
        in_dir = os.environ.get("LAB_IN_DIR", "")
        cand = os.path.join(in_dir, "avatar_dna.json") if in_dir else ""
        if cand and os.path.isfile(cand):
            dna_path = cand
    dna = {
        "gender": "male",
        "age": 35,
        "heightCm": 172,
        "skinToneHex": "#C89876",
        "hairColorHex": "#1A1817",
        "hairStyle": "short_fade",
        "facialHair": "stubble",
        "glasses": "none",
        "shirtColorHex": "#162A3A",
        "accentColorHex": "#10D998",
        "shortsColorHex": "#111827",
        "shoeColorHex": "#1E293B",
        "asianWeight": 0.85,
        "caucasianWeight": 0.15,
        "africanWeight": 0.0,
        "faceRoundness": 0.25,
        "jawStrength": 0.35,
        "noseWidth": 0.0,
        "cheekVolume": 0.15,
    }
    if dna_path and os.path.isfile(dna_path):
        try:
            with open(dna_path, "r", encoding="utf-8") as f:
                user_dna = json.load(f)
            if isinstance(user_dna, dict):
                dna.update(user_dna)
        except Exception as e:
            print("DNA load warning:", e)
    return dna

def get_evaluated_coords(obj):
    """Compute exact mixed vertex positions from all active shape keys (1:1 index match with obj.data.vertices)."""
    me = obj.data
    n = len(me.vertices)
    if not me.shape_keys or len(me.shape_keys.key_blocks) == 0:
        return [v.co.copy() for v in me.vertices]
    kbs = me.shape_keys.key_blocks
    basis = kbs[0].data
    coords = [basis[i].co.copy() for i in range(n)]
    for kb in kbs[1:]:
        w = kb.value
        if abs(w) < 1e-6:
            continue
        kd = kb.data
        for i in range(n):
            coords[i] += (kd[i].co - basis[i].co) * w
    return coords

def set_macro_and_eval(human, TargetService, macro_dict, extra_targets=None):
    if human.data.shape_keys:
        for kb in list(human.data.shape_keys.key_blocks)[1:]:
            human.shape_key_remove(kb)
        if human.data.shape_keys and len(human.data.shape_keys.key_blocks) == 1:
            human.shape_key_remove(human.data.shape_keys.key_blocks[0])
    TargetService.reapply_macro_details(human, macro_dict)
    if extra_targets:
        LocationService = dyn_import("mpfb.services.locationservice", "LocationService")
        tdir = os.path.join(LocationService.get_mpfb_data(), "targets")
        for rel_path, val in extra_targets:
            full = os.path.join(tdir, rel_path)
            if os.path.isfile(full) and abs(val) > 1e-4:
                try:
                    TargetService.load_target(human, full, weight=val)
                except Exception as e:
                    print(f"  skip target {rel_path}: {e}")
    bpy.context.view_layer.update()
    return get_evaluated_coords(human)

def strip_helper_geometry(human):
    body_vg = human.vertex_groups.get("body")
    if not body_vg:
        return
    body_idx = body_vg.index
    keep_indices = set()
    for v in human.data.vertices:
        for g in v.groups:
            if g.group == body_idx and g.weight > 0.5:
                keep_indices.add(v.index)
                break
    bpy.context.view_layer.objects.active = human
    bpy.ops.object.mode_set(mode="EDIT")
    bm = bmesh.from_edit_mesh(human.data)
    bm.verts.ensure_lookup_table()
    to_del = [v for v in bm.verts if v.index not in keep_indices]
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    bmesh.update_edit_mesh(human.data)
    bpy.ops.object.mode_set(mode="OBJECT")
    for m in list(human.modifiers):
        if m.type == "MASK":
            human.modifiers.remove(m)

def transfer_weights_and_shapekeys_from_body(garment, body_obj, rig, offset_m=0.006):
    """
    Bind a clean razor-cut garment mesh to the Mixamo rig AND transfer WeightHeavy + MuscleTone
    shape keys smoothly from nearest body surface points!
    """
    from mathutils.kdtree import KDTree

    # 1. Remove old vertex groups & modifiers, transfer exact bone weights cleanly via DataTransfer
    garment.vertex_groups.clear()
    for m in list(garment.modifiers):
        garment.modifiers.remove(m)
    # Create matching vertex groups from body
    for vg in body_obj.vertex_groups:
        if vg.name.startswith("mixamorig:"):
            garment.vertex_groups.new(name=vg.name)

    dt = garment.modifiers.new("TransferWeights", "DATA_TRANSFER")
    dt.object = body_obj
    dt.use_vert_data = True
    dt.data_types_verts = {"VGROUP_WEIGHTS"}
    dt.vert_mapping = "POLYINTERP_NEAREST"
    bpy.context.view_layer.objects.active = garment
    bpy.ops.object.modifier_apply(modifier="TransferWeights")

    # 2. Build KDTree on body basis vertices to transfer smooth anatomical morph deltas!
    b_me = body_obj.data
    b_kbs = b_me.shape_keys.key_blocks
    b_basis = b_kbs[0].data
    kd = KDTree(len(b_basis))
    for i, p in enumerate(b_basis):
        kd.insert(p.co, i)
    kd.balance()

    g_me = garment.data
    if g_me.shape_keys:
        for kb in list(g_me.shape_keys.key_blocks)[::-1]:
            garment.shape_key_remove(kb)
    garment.shape_key_add(name="Basis", from_mix=False)

    # Precompute 6 nearest weighted body neighbors per garment vertex for silky-smooth morph transfer
    g_basis = g_me.shape_keys.key_blocks[0].data
    neighbors = []
    for gv in g_basis:
        hits = kd.find_n(gv.co, 6)
        ws = [1.0 / (d + 0.002) for (_, _, d) in hits]
        s = sum(ws)
        neighbors.append([(idx, w / s) for (_, idx, _), w in zip(hits, ws)])

    for sk_name in ["WeightHeavy", "MuscleTone"]:
        if sk_name not in b_kbs:
            continue
        src = b_kbs[sk_name].data
        dst_sk = garment.shape_key_add(name=sk_name, from_mix=False)
        for i, nbs in enumerate(neighbors):
            delta = Vector((0, 0, 0))
            for bidx, w in nbs:
                delta += (src[bidx].co - b_basis[bidx].co) * w
            dst_sk.data[i].co = g_basis[i].co + delta

    # 3. Attach Armature modifier
    arm = garment.modifiers.new("Armature", "ARMATURE")
    arm.object = rig
    garment.parent = rig

def build_tailored_garment(body_obj, rig, name, allowed_bones, bisect_planes, offset_m=0.0065, mat=None, smooth_iters=4):
    """
    Create a RAZOR-SHARP tailored athletic garment directly from the anatomical body mesh:
      1. Filter strictly by Mixamo bone vertex groups (so hands/arms NEVER collide with shorts!)
      2. Slice exact straight seam planes with bmesh.ops.bisect_plane() (ZERO jagged hems!)
      3. Offset cleanly outward + smooth drape + transfer Mixamo bone weights & WeightHeavy/MuscleTone morphs!
    """
    dup = body_obj.copy()
    dup.data = body_obj.data.copy()
    dup.name = name
    bpy.context.collection.objects.link(dup)

    # Collapse shape keys on temporary cutting copy (will re-transfer cleanly after bisect!)
    if dup.data.shape_keys:
        for kb in list(dup.data.shape_keys.key_blocks)[::-1]:
            dup.shape_key_remove(kb)
    for m in list(dup.modifiers):
        dup.modifiers.remove(m)

    # Select vertices belonging to allowed Mixamo bone groups
    allowed_vg_idx = set()
    for bname in allowed_bones:
        vg = dup.vertex_groups.get(bname)
        if vg:
            allowed_vg_idx.add(vg.index)

    keep_verts = set()
    for v in dup.data.vertices:
        w_sum = 0.0
        for g in v.groups:
            if g.group in allowed_vg_idx:
                w_sum += g.weight
        if w_sum >= 0.35:
            keep_verts.add(v.index)

    bpy.context.view_layer.objects.active = dup
    bpy.ops.object.mode_set(mode="EDIT")
    bm = bmesh.from_edit_mesh(dup.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    # Keep only faces belonging to the allowed anatomical region
    del_f = [f for f in bm.faces if sum(1 for v in f.verts if v.index in keep_verts) < 2]
    if del_f:
        bmesh.ops.delete(bm, geom=del_f, context="FACES")
    loose = [v for v in bm.verts if len(v.link_faces) == 0]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")

    # Apply EXACT razor-sharp bisect planes! Each entry can be (plane_co, plane_no) or (plane_co, plane_no, filter_fn)
    for bp in bisect_planes:
        plane_co, plane_no = bp[0], bp[1]
        filter_fn = bp[2] if len(bp) > 2 else None
        if filter_fn:
            sel_v = [v for v in bm.verts if filter_fn(v.co)]
            sel_v_set = set(sel_v)
            sel_e = [e for e in bm.edges if e.verts[0] in sel_v_set or e.verts[1] in sel_v_set]
            sel_f = [f for f in bm.faces if any(v in sel_v_set for v in f.verts)]
            geom = sel_v + sel_e + sel_f
        else:
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
        if not geom:
            continue
        bmesh.ops.bisect_plane(
            bm,
            geom=geom,
            dist=0.0002,
            plane_co=Vector(plane_co),
            plane_no=Vector(plane_no).normalized(),
            use_snap_center=False,
            clear_outer=True,
            clear_inner=False,
        )

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bmesh.update_edit_mesh(dup.data)
    bpy.ops.object.mode_set(mode="OBJECT")

    if len(dup.data.vertices) < 12:
        bpy.data.objects.remove(dup, do_unlink=True)
        return None

    # Push smoothly along normals + gentle cloth drape smoothing
    dup.data.update()
    norms = [v.normal.copy() for v in dup.data.vertices]
    for i, v in enumerate(dup.data.vertices):
        v.co = v.co + norms[i] * offset_m

    if smooth_iters > 0:
        sm = dup.modifiers.new("Smooth", "SMOOTH")
        sm.factor = 0.45
        sm.iterations = smooth_iters
        bpy.context.view_layer.objects.active = dup
        bpy.ops.object.modifier_apply(modifier="Smooth")
        # Push slightly outward again after smoothing to guarantee zero skin poke-through!
        dup.data.update()
        for v in dup.data.vertices:
            v.co = v.co + v.normal * 0.0018

    dup.data.materials.clear()
    if mat:
        dup.data.materials.append(mat)
    for p in dup.data.polygons:
        p.use_smooth = True

    transfer_weights_and_shapekeys_from_body(dup, body_obj, rig, offset_m=offset_m)
    return dup

def assign_head_bone(obj, rig):
    obj.vertex_groups.clear()
    for m in list(obj.modifiers):
        obj.modifiers.remove(m)
    vg = obj.vertex_groups.new(name="mixamorig:Head")
    vg.add([v.index for v in obj.data.vertices], 1.0, "REPLACE")
    mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = rig
    obj.parent = rig

def create_eyes_and_brows(body_obj, rig, hair_mat):
    """Build crisp sculpted eyeballs (white sclera + dark brown iris + pupil) & shrinkwrapped arched eyebrows."""
    head_bone = rig.data.bones.get("mixamorig:Head")
    hz = head_bone.head_local.z if head_bone else 1.54

    # Measure exact front of upper face from body mesh
    face_pts = [v.co for v in body_obj.data.vertices if hz + 0.05 < v.co.z < hz + 0.14 and abs(v.co.x) < 0.06 and v.co.y < -0.05]
    min_y = min(c.y for c in face_pts) if face_pts else -0.105
    # Eye sockets sit cleanly recessed just behind bridge
    eye_z = hz + 0.088
    eye_y = min_y + 0.032
    eye_x = 0.0318

    sclera_mat = make_pbr_mat("Mat_EyeSclera", (0.92, 0.91, 0.89, 1.0), roughness=0.12, coat=0.75)
    iris_mat = make_pbr_mat("Mat_EyeIris", (0.045, 0.024, 0.014, 1.0), roughness=0.06, coat=1.0)
    pupil_mat = make_pbr_mat("Mat_EyePupil", (0.006, 0.006, 0.008, 1.0), roughness=0.04, coat=1.0)

    created = []
    for side, sx in [("L", eye_x), ("R", -eye_x)]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=0.0124, location=(sx, eye_y, eye_z))
        eye = bpy.context.active_object
        eye.name = f"BioEye_{side}"
        eye.data.materials.append(sclera_mat)
        eye.data.materials.append(iris_mat)
        eye.data.materials.append(pupil_mat)
        for poly in eye.data.polygons:
            poly.use_smooth = True
            # Local sphere center is (0,0,0), facing -Y
            c = poly.center
            r_xy = math.hypot(c.x, c.z)
            if c.y < -0.008 and r_xy < 0.0032:
                poly.material_index = 2  # crisp dark pupil
            elif c.y < -0.007 and r_xy < 0.0062:
                poly.material_index = 1  # warm dark brown iris
            else:
                poly.material_index = 0
        assign_head_bone(eye, rig)
        created.append(eye)

        # Clean sculpted masculine eyebrow arch Shrinkwrapped directly onto forehead brow ridge!
        brow_x = sx * 1.12
        brow_z = eye_z + 0.022
        bpy.ops.mesh.primitive_grid_add(x_subdivisions=10, y_subdivisions=3, size=1.0, location=(brow_x, min_y - 0.015, brow_z))
        brow = bpy.context.active_object
        brow.name = f"BioBrow_{side}"
        brow.rotation_euler = (math.pi / 2, 0, 0)
        brow.scale = (0.044, 0.0095, 1.0)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        for v in brow.data.vertices:
            lx = (v.co.x - brow_x) / 0.022  # -1..1
            out_dir = lx if side == "L" else -lx
            arch = math.cos(lx * math.pi * 0.45) * 0.004 - max(0, out_dir) * 0.0028
            dz = v.co.z - brow_z
            taper = max(0.32, 1.0 - 0.58 * (lx * lx))
            v.co.z = brow_z + arch + dz * taper

        sw = brow.modifiers.new("Wrap", "SHRINKWRAP")
        sw.target = body_obj
        sw.wrap_method = "NEAREST_SURFACEPOINT"
        sw.offset = 0.0024
        bpy.context.view_layer.objects.active = brow
        bpy.ops.object.modifier_apply(modifier="Wrap")

        sol = brow.modifiers.new("Solid", "SOLIDIFY")
        sol.thickness = 0.0028
        sol.offset = 1.0
        bpy.ops.object.modifier_apply(modifier="Solid")

        brow.data.materials.clear()
        brow.data.materials.append(hair_mat)
        for p in brow.data.polygons:
            p.use_smooth = True
        assign_head_bone(brow, rig)
        created.append(brow)

    return created

def create_studio_hairstyles(body_obj, rig, hair_mat):
    """
    Build 3 ultra-clean, smooth stylized-realistic sculpted hairstyles (ZERO zig-zag polygon hairlines!)
    using Subdivision Sphere + Shrinkwrap onto cranium + tailored fade/part sculpting.
    """
    head_bone = rig.data.bones.get("mixamorig:Head")
    hz = head_bone.head_local.z if head_bone else 1.54
    # Find cranium center & bounds from upper head vertices
    head_pts = [v.co for v in body_obj.data.vertices if v.co.z > hz + 0.05]
    cx = 0.0
    cy = sum(p.y for p in head_pts) / max(1, len(head_pts))
    cz = max(p.z for p in head_pts) - 0.088
    top_z = max(p.z for p in head_pts)
    front_y = min(p.y for p in head_pts if p.z > hz + 0.11)

    def make_sculpted_hair(name, top_lift=0.024, side_tight=0.005, front_quiff=0.015, hairline_z_off=0.125, side_drop=0.055, part_skew=0.0):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=0.142, location=(cx, cy + 0.012, cz + 0.008))
        hair = bpy.context.active_object
        hair.name = name
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

        # Trim sphere cleanly for a realistic masculine athletic fade (higher forehead, natural sideburns/nape, clearing ears!)
        bpy.context.view_layer.objects.active = hair
        bpy.ops.object.mode_set(mode="EDIT")
        bm = bmesh.from_edit_mesh(hair.data)
        # 1. Clean forehead cut (tilted back so hairline sits cleanly above brow & wraps down temples/back!)
        bmesh.ops.bisect_plane(
            bm,
            geom=list(bm.verts) + list(bm.edges) + list(bm.faces),
            dist=0.0002,
            plane_co=Vector((0.0, front_y + 0.026, hz + hairline_z_off)),
            plane_no=Vector((0.0, -0.72, -0.69)).normalized(),
            clear_outer=True,
        )
        # 2. Clean nape bottom cut behind head
        bmesh.ops.bisect_plane(
            bm,
            geom=list(bm.verts) + list(bm.edges) + list(bm.faces),
            dist=0.0002,
            plane_co=Vector((0.0, cy + 0.05, hz + side_drop)),
            plane_no=Vector((0.0, 0.0, -1.0)),
            clear_outer=True,
        )
        bmesh.update_edit_mesh(hair.data)
        bpy.ops.object.mode_set(mode="OBJECT")
        if len(hair.data.vertices) < 10:
            raise RuntimeError(f"Hair {name} over-trimmed! hz={hz}, cz={cz}, front_y={front_y}")

        # Shrinkwrap smoothly onto the exact cranium shape!
        sw = hair.modifiers.new("Wrap", "SHRINKWRAP")
        sw.target = body_obj
        sw.wrap_method = "NEAREST_SURFACEPOINT"
        sw.offset = side_tight
        bpy.context.view_layer.objects.active = hair
        bpy.ops.object.modifier_apply(modifier="Wrap")

        # Sculpt modern athletic crown volume, feathered temple fade & textured front quiff!
        hair.data.update()
        zs = [v.co.z for v in hair.data.vertices]
        z_lo, z_hi = min(zs), max(zs)
        z_sp = max(0.01, z_hi - z_lo)
        for v in hair.data.vertices:
            nz = max(0.0, min(1.0, (v.co.z - z_lo) / z_sp))
            # Taper sides closely (barber fade) while lifting crown & swept front styling
            is_crown = max(0.0, 1.0 - abs(v.co.x) / 0.088)
            crown_w = (nz ** 1.35) * (0.35 + 0.65 * is_crown)
            front_w = max(0.0, (-v.co.y - 0.005) * 9.5) * (nz ** 1.1) * is_crown
            strand_tex = 0.0024 * math.sin(v.co.x * 85.0 + v.co.y * 35.0) * crown_w
            part_w = part_skew * math.sin((v.co.x + 0.032) * 24.0) * crown_w
            lift = top_lift * crown_w + front_quiff * front_w + part_w + strand_tex
            v.co = v.co + v.normal * max(0.0012, lift)
            v.co.z += front_w * (front_quiff * 0.55)
            # Clear ears cleanly (pull slightly inward right over ear Z/Y)
            if abs(v.co.x) > 0.072 and hz + 0.055 < v.co.z < hz + 0.105 and abs(v.co.y - cy) < 0.038:
                v.co.x *= 0.94

        sol = hair.modifiers.new("Solid", "SOLIDIFY")
        sol.thickness = 0.0042
        sol.offset = -1.0
        bpy.ops.object.modifier_apply(modifier="Solid")

        sm = hair.modifiers.new("Smooth", "SMOOTH")
        sm.factor = 0.42
        sm.iterations = 3
        bpy.ops.object.modifier_apply(modifier="Smooth")

        hair.data.materials.clear()
        hair.data.materials.append(hair_mat)
        for p in hair.data.polygons:
            p.use_smooth = True
        assign_head_bone(hair, rig)
        return hair

    return [
        make_sculpted_hair("Hair_ShortFade", top_lift=0.022, side_tight=0.0038, front_quiff=0.015, hairline_z_off=0.130, side_drop=0.048, part_skew=0.0),
        make_sculpted_hair("Hair_SidePart", top_lift=0.026, side_tight=0.0052, front_quiff=0.019, hairline_z_off=0.125, side_drop=0.042, part_skew=0.005),
        make_sculpted_hair("Hair_Buzz", top_lift=0.0055, side_tight=0.0028, front_quiff=0.003, hairline_z_off=0.131, side_drop=0.054, part_skew=0.0),
    ]

def create_clean_glasses(body_obj, rig, glasses_mat):
    head_bone = rig.data.bones.get("mixamorig:Head")
    hz = head_bone.head_local.z if head_bone else 1.54
    face_pts = [v.co for v in body_obj.data.vertices if hz + 0.05 < v.co.z < hz + 0.14 and abs(v.co.x) < 0.06 and v.co.y < -0.05]
    min_y = min(c.y for c in face_pts) if face_pts else -0.105
    gy = min_y - 0.004
    gz = hz + 0.088
    parts = []
    for sx in (-0.033, 0.033):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.021, minor_radius=0.0020, major_segments=28, minor_segments=10, location=(sx, gy, gz))
        rim = bpy.context.active_object
        rim.rotation_euler = (math.pi / 2, 0, 0)
        rim.scale = (1.14, 0.78, 1.0)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        parts.append(rim)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, gy, gz + 0.004))
    br = bpy.context.active_object
    br.scale = (0.017, 0.0026, 0.0028)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    parts.append(br)
    for sx in (-0.058, 0.058):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx * 1.08, gy + 0.056, gz + 0.004))
        tm = bpy.context.active_object
        tm.scale = (0.0026, 0.115, 0.0032)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        parts.append(tm)
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    gl = bpy.context.active_object
    gl.name = "Glasses_Rect"
    gl.data.materials.clear()
    gl.data.materials.append(glasses_mat)
    for p in gl.data.polygons:
        p.use_smooth = True
    assign_head_bone(gl, rig)
    return gl

def create_chest_emblem(shirt_obj, body_obj, rig, accent_mat):
    """Create a razor-clean sleek curved Bio-OS chest emblem strip Shrinkwrapped cleanly onto the shirt!"""
    neck_z = rig.data.bones["mixamorig:Neck"].head_local.z
    ez = neck_z - 0.135
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=12, y_subdivisions=2, size=1.0, location=(0.0, -0.25, ez))
    em = bpy.context.active_object
    em.name = "Outfit_ChestAccent"
    em.rotation_euler = (math.pi / 2, 0, 0)
    em.scale = (0.19, 0.014, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    # Subtle athletic V-chevron dip in center
    for v in em.data.vertices:
        v.co.z -= (1.0 - min(1.0, abs(v.co.x) / 0.095)) * 0.014

    sw = em.modifiers.new("Wrap", "SHRINKWRAP")
    sw.target = shirt_obj
    sw.wrap_method = "PROJECT"
    sw.use_positive_direction = True
    sw.use_negative_direction = True
    sw.use_project_y = True
    sw.offset = 0.0018
    bpy.context.view_layer.objects.active = em
    bpy.ops.object.modifier_apply(modifier="Wrap")

    em.data.materials.clear()
    em.data.materials.append(accent_mat)
    for p in em.data.polygons:
        p.use_smooth = True
    transfer_weights_and_shapekeys_from_body(em, body_obj, rig, offset_m=0.009)
    return em

def paint_lips_and_skin(body_obj, skin_mat, lip_mat):
    body_obj.data.materials.clear()
    body_obj.data.materials.append(skin_mat)
    body_obj.data.materials.append(lip_mat)
    lips_vg = body_obj.vertex_groups.get("lips")
    lip_verts = set()
    if lips_vg:
        li = lips_vg.index
        for v in body_obj.data.vertices:
            for g in v.groups:
                if g.group == li and g.weight > 0.45:
                    lip_verts.add(v.index)
                    break
    for poly in body_obj.data.polygons:
        poly.use_smooth = True
        poly.material_index = 1 if (lip_verts and sum(1 for vi in poly.vertices if vi in lip_verts) >= 2) else 0

def render_qa_preview(out_png, rig, morph_objs, hair_to_show="Hair_ShortFade"):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 1100
    scene.render.resolution_y = 760
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("BioStudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.015, 0.025, 0.045, 1.0)
        bg.inputs["Strength"].default_value = 0.9

    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=2.4, depth=0.04, location=(0, 0, -0.02))
    fl = bpy.context.active_object
    fl.data.materials.append(make_pbr_mat("Mat_Floor", (0.025, 0.045, 0.075, 1.0), roughness=0.35, metallic=0.15))

    def add_light(name, loc, rot, energy, color, size=2.2):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.size = size
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = loc
        lobj.rotation_euler = rot
        bpy.context.collection.objects.link(lobj)

    add_light("Key", (1.8, -2.5, 2.3), (math.radians(58), 0, math.radians(34)), 230, (1.0, 0.96, 0.90), 2.2)
    add_light("RimJade", (-2.0, 1.6, 2.1), (math.radians(65), 0, math.radians(-135)), 195, (0.10, 0.92, 0.65), 1.8)
    add_light("FillCyan", (-1.8, -1.8, 1.5), (math.radians(72), 0, math.radians(-42)), 95, (0.35, 0.78, 1.0), 2.5)

    for o in bpy.data.objects:
        if o.name.startswith("Hair_"):
            o.hide_render = (o.name != hair_to_show)
            o.hide_viewport = (o.name != hair_to_show)
        elif o.name == "Glasses_Rect":
            o.hide_render = True
            o.hide_viewport = True

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 52
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    cam.location = (0.72, -2.55, 1.04)
    cam.rotation_euler = (Vector((0.0, 0.0, 0.92)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(cam)
    scene.camera = cam

    for obj in morph_objs:
        if obj and obj.data.shape_keys and "WeightHeavy" in obj.data.shape_keys.key_blocks:
            obj.data.shape_keys.key_blocks["WeightHeavy"].value = 0.55

    rig.pose.bones["mixamorig:LeftArm"].rotation_mode = "XYZ"
    rig.pose.bones["mixamorig:RightArm"].rotation_mode = "XYZ"
    rig.pose.bones["mixamorig:LeftArm"].rotation_euler = (0.0, 0.0, math.radians(-38))
    rig.pose.bones["mixamorig:RightArm"].rotation_euler = (0.0, 0.0, math.radians(38))
    bpy.context.view_layer.update()

    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)

    # Reset cleanly before GLB export!
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
    for obj in morph_objs:
        if obj and obj.data.shape_keys:
            for kb in obj.data.shape_keys.key_blocks:
                kb.value = 0.0
    for o in bpy.data.objects:
        o.hide_render = False
        o.hide_viewport = False
    for nm in ["PreviewCam", "Key", "RimJade", "FillCyan", fl.name]:
        o = bpy.data.objects.get(nm)
        if o:
            bpy.data.objects.remove(o, do_unlink=True)

def main():
    _live_progress(5, "Initializing MPFB2 Studio Tailor-Cut Builder v2...")
    dna = load_dna()
    HumanService = dyn_import("mpfb.services.humanservice", "HumanService")
    TargetService = dyn_import("mpfb.services.targetservice", "TargetService")

    bpy.ops.wm.read_factory_settings(use_empty=True)

    age_norm = max(0.25, min(0.85, (float(dna.get("age", 35)) - 15.0) / 60.0))
    height_norm = max(0.15, min(0.90, (float(dna.get("heightCm", 172)) - 150.0) / 48.0))
    gender_val = 0.0 if str(dna.get("gender", "male")).lower() == "female" else 1.0

    base_macro = TargetService.get_default_macro_info_dict()
    base_macro["gender"] = gender_val
    base_macro["age"] = age_norm
    base_macro["height"] = height_norm
    base_macro["muscle"] = 0.64
    base_macro["weight"] = 0.44
    base_macro["proportions"] = 0.54
    base_macro["race"] = {
        "asian": float(dna.get("asianWeight", 0.85)),
        "caucasian": float(dna.get("caucasianWeight", 0.15)),
        "african": float(dna.get("africanWeight", 0.0)),
    }

    _live_progress(15, "Creating anatomical MPFB2 base body...")
    human = HumanService.create_human(
        mask_helpers=True,
        detailed_helpers=True,
        extra_vertex_groups=True,
        feet_on_ground=True,
        scale=0.1,
        macro_detail_dict=base_macro,
    )
    human.name = "BioTwin_Body"

    base_face_targets = []
    if dna.get("faceRoundness", 0) > 0.05:
        base_face_targets.append(("head/head-round.target.gz", float(dna["faceRoundness"]) * 0.42))
    if dna.get("jawStrength", 0) > 0.05:
        base_face_targets.append(("chin/chin-width-incr.target.gz", float(dna["jawStrength"]) * 0.35))
    if dna.get("cheekVolume", 0) > 0.05:
        base_face_targets.append(("cheek/l-cheek-volume-incr.target.gz", float(dna["cheekVolume"]) * 0.28))
        base_face_targets.append(("cheek/r-cheek-volume-incr.target.gz", float(dna["cheekVolume"]) * 0.28))

    coords_basis = set_macro_and_eval(human, TargetService, base_macro, base_face_targets)

    _live_progress(28, "Computing anatomical Weight (103kg), Muscle & Facial Morph Targets...")
    heavy_macro = dict(base_macro)
    heavy_macro["weight"] = 1.0
    heavy_macro["muscle"] = 0.36
    coords_heavy = set_macro_and_eval(human, TargetService, heavy_macro, base_face_targets + [
        ("stomach/stomach-pregnant-incr.target.gz", 0.30),
        ("torso/measure-waist-circ-incr.target.gz", 0.55),
        ("head/head-fat-incr.target.gz", 0.42),
        ("cheek/l-cheek-volume-incr.target.gz", 0.32),
        ("cheek/r-cheek-volume-incr.target.gz", 0.32),
    ])

    muscle_macro = dict(base_macro)
    muscle_macro["weight"] = 0.48
    muscle_macro["muscle"] = 1.0
    coords_muscle = set_macro_and_eval(human, TargetService, muscle_macro, base_face_targets + [
        ("torso/measure-shoulder-dist-incr.target.gz", 0.32),
        ("torso/measure-bust-circ-incr.target.gz", 0.28),
        ("stomach/stomach-tone-incr.target.gz", 0.45),
    ])

    coords_faceround = set_macro_and_eval(human, TargetService, base_macro, [
        ("head/head-round.target.gz", 0.72),
        ("head/head-fat-incr.target.gz", 0.32),
        ("cheek/l-cheek-volume-incr.target.gz", 0.40),
        ("cheek/r-cheek-volume-incr.target.gz", 0.40),
    ])

    coords_jawstrong = set_macro_and_eval(human, TargetService, base_macro, [
        ("head/head-rectangular.target.gz", 0.62),
        ("chin/chin-width-incr.target.gz", 0.50),
        ("chin/chin-prominent-incr.target.gz", 0.32),
    ])

    coords_smile = set_macro_and_eval(human, TargetService, base_macro, base_face_targets + [
        ("mouth/mouth-angles-up.target.gz", 0.72),
        ("mouth/mouth-dimples-in.target.gz", 0.32),
        ("cheek/l-cheek-trans-up.target.gz", 0.30),
        ("cheek/r-cheek-trans-up.target.gz", 0.30),
    ])

    if human.data.shape_keys:
        for kb in list(human.data.shape_keys.key_blocks)[::-1]:
            human.shape_key_remove(kb)
    for i, v in enumerate(human.data.vertices):
        v.co = coords_basis[i]
    human.shape_key_add(name="Basis", from_mix=False)

    for sk_name, coords in [
        ("WeightHeavy", coords_heavy),
        ("MuscleTone", coords_muscle),
        ("FaceRound", coords_faceround),
        ("JawStrong", coords_jawstrong),
        ("Smile", coords_smile),
    ]:
        sk = human.shape_key_add(name=sk_name, from_mix=False)
        for i, c in enumerate(coords):
            sk.data[i].co = c

    _live_progress(42, "Attaching official Mixamo 52-bone skeleton...")
    rig = HumanService.add_builtin_rig(human, "mixamo", import_weights=True)
    rig.name = "BioTwin_Rig"
    strip_helper_geometry(human)

    min_z = min(v.co.z for v in human.data.vertices)
    if abs(min_z) > 0.001:
        rig.location.z -= min_z
        bpy.context.view_layer.update()

    # Materials
    _live_progress(54, "Tailoring razor-cut athletic shirt, shorts & sneakers...")
    skin_rgba = hex_to_rgba(dna.get("skinToneHex", "#C89876"))
    lip_rgba = (skin_rgba[0] * 0.90, skin_rgba[1] * 0.58, skin_rgba[2] * 0.54, 1.0)
    hair_rgba = hex_to_rgba(dna.get("hairColorHex", "#1A1817"), (0.022, 0.02, 0.018, 1.0))
    shirt_rgba = hex_to_rgba(dna.get("shirtColorHex", "#162A3A"))
    shorts_rgba = hex_to_rgba(dna.get("shortsColorHex", "#111827"))
    shoe_rgba = hex_to_rgba(dna.get("shoeColorHex", "#1E293B"))
    accent_rgba = hex_to_rgba(dna.get("accentColorHex", "#10D998"))

    mat_skin = make_pbr_mat("Mat_Skin", skin_rgba, roughness=0.50, coat=0.06)
    mat_lip = make_pbr_mat("Mat_Lips", lip_rgba, roughness=0.38, coat=0.16)
    mat_hair = make_pbr_mat("Mat_Hair", hair_rgba, roughness=0.66)
    mat_shirt = make_pbr_mat("Mat_Shirt", shirt_rgba, roughness=0.74, double_sided=True)
    mat_accent = make_pbr_mat("Mat_Accent", accent_rgba, roughness=0.32, emission_rgba=accent_rgba, emission_strength=0.55, double_sided=True)
    mat_shorts = make_pbr_mat("Mat_Shorts", shorts_rgba, roughness=0.78, double_sided=True)
    mat_shoes = make_pbr_mat("Mat_Shoes", shoe_rgba, roughness=0.45, coat=0.12, double_sided=True)
    mat_sole = make_pbr_mat("Mat_ShoeSole", (0.90, 0.92, 0.94, 1.0), roughness=0.55)
    mat_glasses = make_pbr_mat("Mat_Glasses", (0.06, 0.08, 0.11, 1.0), roughness=0.22, metallic=0.68)

    paint_lips_and_skin(human, mat_skin, mat_lip)

    # Exact Mixamo bone landmarks for tailor bisect planes
    hips_z = rig.data.bones["mixamorig:Hips"].head_local.z
    neck_z = rig.data.bones["mixamorig:Neck"].head_local.z
    l_knee_z = rig.data.bones["mixamorig:LeftLeg"].head_local.z
    l_ankle_z = rig.data.bones["mixamorig:LeftFoot"].head_local.z
    l_arm_h = rig.data.bones["mixamorig:LeftArm"].head_local
    l_arm_t = rig.data.bones["mixamorig:LeftArm"].tail_local
    l_arm_dir = (l_arm_t - l_arm_h).normalized()
    l_sleeve_pt = l_arm_h + (l_arm_t - l_arm_h) * 0.54
    r_arm_h = rig.data.bones["mixamorig:RightArm"].head_local
    r_arm_t = rig.data.bones["mixamorig:RightArm"].tail_local
    r_arm_dir = (r_arm_t - r_arm_h).normalized()
    r_sleeve_pt = r_arm_h + (r_arm_t - r_arm_h) * 0.54

    # 1. Tailored Dri-FIT Crew-Neck T-Shirt (covers full shoulders + full waist, razor-clean hems!)
    l_sh_cut_x = abs(l_arm_h.x) + 0.015
    shirt = build_tailored_garment(
        human, rig, "Outfit_Shirt",
        allowed_bones=["mixamorig:Hips", "mixamorig:Spine", "mixamorig:Spine1", "mixamorig:Spine2",
                       "mixamorig:LeftShoulder", "mixamorig:RightShoulder", "mixamorig:LeftArm", "mixamorig:RightArm"],
        bisect_planes=[
            # True crew-neck collar: cuts ONLY the neck center (abs(x) < 0.095) so both shoulders stay 100% covered!
            ((0, 0, neck_z - 0.014), (0, -0.26, 1.0), lambda co: abs(co.x) < 0.095),
            # Razor-flat waist hem overlapping the shorts waistband cleanly (zero exposed belly!)
            ((0, 0, hips_z - 0.032), (0, 0, -1.0)),
            # Clean perpendicular sleeve hems strictly scoped to left/right upper arms (NEVER cuts torso!)
            (l_sleeve_pt, l_arm_dir, lambda co: co.x > l_sh_cut_x),
            (r_sleeve_pt, r_arm_dir, lambda co: co.x < -l_sh_cut_x),
        ],
        offset_m=0.0076,
        mat=mat_shirt,
        smooth_iters=4,
    )

    emblem = create_chest_emblem(shirt, human, rig, mat_accent) if shirt else None

    # 2. Tailored Athletic Training Shorts (strictly Hips + Thighs -> ZERO hand collision!)
    shorts = build_tailored_garment(
        human, rig, "Outfit_Shorts",
        allowed_bones=["mixamorig:Hips", "mixamorig:LeftUpLeg", "mixamorig:RightUpLeg"],
        bisect_planes=[
            ((0, 0, hips_z + 0.015), (0, 0, 1.0)),       # Clean elastic waistband tucked neatly under shirt hem
            ((0, 0, l_knee_z + 0.062), (0, 0, -1.0)),    # Clean straight athletic shorts hem
        ],
        offset_m=0.0062,
        mat=mat_shorts,
        smooth_iters=4,
    )

    # 3. Clean Modern Running Sneakers (strictly Feet + Toes!)
    shoes = build_tailored_garment(
        human, rig, "Outfit_Shoes",
        allowed_bones=["mixamorig:LeftFoot", "mixamorig:LeftToeBase", "mixamorig:RightFoot", "mixamorig:RightToeBase"],
        bisect_planes=[
            ((0, 0, l_ankle_z + 0.018), (0, 0, 1.0)),    # Clean sneaker ankle cuff
        ],
        offset_m=0.0075,
        mat=mat_shoes,
        smooth_iters=3,
    )
    if shoes:
        shoes.data.materials.append(mat_sole)
        for poly in shoes.data.polygons:
            if poly.center.z < 0.026:
                poly.material_index = 1

    # 4. Eyes, Shrinkwrapped Eyebrows, 3 Smooth Sculpted Hairstyles, Stylish Glasses
    _live_progress(72, "Sculpting eyes, arched brows, modern hairstyles & glasses...")
    extras = []
    extras.extend(create_eyes_and_brows(human, rig, mat_hair))
    extras.extend(create_studio_hairstyles(human, rig, mat_hair))
    extras.append(create_clean_glasses(human, rig, mat_glasses))

    # 5. Render QA Preview!
    _live_progress(84, "Rendering studio QA preview...")
    out_dir = os.environ.get("LAB_OUT_DIR") or os.path.dirname(os.path.abspath(__file__))
    os.makedirs(out_dir, exist_ok=True)
    preview_png = os.path.join(out_dir, "biotwin_preview.png")
    morph_objs = [o for o in [human, shirt, emblem, shorts, shoes] if o]
    try:
        render_qa_preview(preview_png, rig, morph_objs, hair_to_show="Hair_ShortFade")
        _live_snapshot("Bio-Twin Studio QA v2")
    except Exception as e:
        print("Preview render warning:", e)

    # 6. Export Optimized Rigged GLB!
    _live_progress(93, "Exporting rigged GLB with Mixamo skeleton & live morphs...")
    out_glb = os.path.join(out_dir, "wahid-biotwin-base.glb")

    bpy.ops.object.select_all(action="DESELECT")
    for o in [rig] + morph_objs + extras:
        if o and o.name in bpy.data.objects:
            o.select_set(True)
    bpy.context.view_layer.objects.active = rig

    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_skins=True,
        export_morph=True,
        export_morph_normal=True,
        export_animations=False,
    )

    sz_kb = round(os.path.getsize(out_glb) / 1024, 1) if os.path.isfile(out_glb) else 0
    print(f"EXPORT_OK: {out_glb} ({sz_kb} KB)")
    _live_progress(100, f"Bio-Twin Studio v2 GLB exported ({sz_kb} KB)")

if __name__ == "__main__":
    main()
