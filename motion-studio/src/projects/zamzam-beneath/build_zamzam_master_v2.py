#!/usr/bin/env python3
"""
Master 3D Architectural & Geological Cutaway Set:
  "ใต้พื้นลานกะอ์บะฮ์ มีอะไรอยู่? — เส้นทางของน้ำซัมซัม" (v2)

True 1:1 Meter Scale & Authentic Geographic Alignment:
  - Origin (0, 0, 0) = Zamzam Well center at Mataf marble plaza level (z = 0m)
  - +X = East (Abu Qubays / Safa), -X = West (Kaaba / Hajar al-Aswad)
  - +Y = North (Marwah / Hijr Ismail), -Y = South (Kudai 5km)
  - Kaaba centered at (-25.5, +2.0, 0): 11.0m (X) x 12.8m (Y) x 13.1m (Z)
      -> Eastern Door wall at x = -20.0m (exact 20.0m west of Zamzam Well!)
      -> Hajar al-Aswad at SE corner (-20.0, -4.4, 1.5)
      -> Hijr Ismail semicircular wall on NW/North side (+Y)
      -> Maqam Ibrahim golden pavilion at (-10.0, +2.0, 0)
  - Subterranean Linear 1:1 Scale Cutaway:
      -> z =  0.0m .. -0.4m  : White Thassos Marble Mataf Plaza
      -> z = -0.4m .. -3.2m  : 1964 Vaulted Underground Chamber (arches, pumps, glass parapet)
      -> z = -3.2m .. -16.7m : Wadi Ibrahim Alluvial Sand & Gravel (exact 13.5m thick!)
      -> z = -16.7m .. -30.5m: Fractured Diorite/Granite Bedrock (~14m, total depth 30.5m)
      -> Well shaft diameter = 2.0m (authentic narrow deep masonry -> rock-cut shaft)
      -> 3 Luminous Bedrock Fissures entering from true 3D compass directions:
         1) Hajar al-Aswad (-X)   2) Abu Qubays & Safa (+X)   3) Marwah (+Y)
  - Historical Evolution Eras (same world coordinates for s6 & s7):
      -> Era 0: Wadi Ibrahim valley + spring (Hajar & Ismail AS)
      -> Era 1: Jurhum era sand dune burial
      -> Era 2: Abdul Muttalib stone-rimmed excavation
      -> Era 3: Classical / Ottoman Qubbat Zamzam dome pavilion & wooden pulley
      -> Era 4: 1964 Mataf marble expansion + underground chamber reveal
      -> Era 5: 2010 King Abdullah Zamzam Project underground pipeline -> Kudai plant

Usage:
  1) Default / agent-ctl blender (build GLB + hero preview + live Browser Vision stream):
       agent-ctl blender --script build_zamzam_master_v2.py --gpu --live-session <bv> --wait
  2) Render individual 1080x1920 30fps MP4 shot on worker node:
       blender --background --python build_zamzam_master_v2.py -- --shot s2_portal --out s2_portal.mp4
       Shots: s2_portal (226f), s3_layers (713f), s4_core (775f),
              s6_history_early (631f), s7_history_modern (603f)
"""

import bpy
import bmesh
import math
import os
import sys
import random
from mathutils import Vector, Euler

# Live streaming helpers injected by agent-ctl blender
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


def parse_cli_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    args = {"shot": "", "out": "", "samples": 12, "scale": 80, "raytrace": 0, "step": 1, "end_override": 0}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == "--shot" and i + 1 < len(argv):
            args["shot"] = argv[i + 1]; i += 2
        elif k == "--out" and i + 1 < len(argv):
            args["out"] = argv[i + 1]; i += 2
        elif k == "--samples" and i + 1 < len(argv):
            args["samples"] = int(argv[i + 1]); i += 2
        elif k == "--scale" and i + 1 < len(argv):
            args["scale"] = int(argv[i + 1]); i += 2
        elif k == "--raytrace" and i + 1 < len(argv):
            args["raytrace"] = int(argv[i + 1]); i += 2
        elif k == "--step" and i + 1 < len(argv):
            args["step"] = int(argv[i + 1]); i += 2
        elif k == "--end" and i + 1 < len(argv):
            args["end_override"] = int(argv[i + 1]); i += 2
        else:
            i += 1
    return args


CLI = parse_cli_args()
SHOT = CLI["shot"]
IS_RENDER_SHOT = bool(SHOT)

out_file = os.environ.get("BLENDER_OUTPUT_FILE", "zamzam_cutaway_v2.glb")
preview_file = os.environ.get("BLENDER_PREVIEW_FILE", "zamzam_cutaway_v2_preview.png")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
live_progress(4, "เตรียมพื้นที่ฉาก Master 3D สเกล 1:1 จริง")


# ==============================================================================
# 1. STUDIO LIGHTING, WORLD & CAMERA TARGET SETUP
# ==============================================================================
def setup_world_and_lights(warm_mood="cutaway"):
    world = bpy.data.worlds.new("StudioParchmentWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()

    out_n = nt.nodes.new("ShaderNodeOutputWorld")
    bg_n = nt.nodes.new("ShaderNodeBackground")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    sep_xyz = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[1].position = 0.55

    if warm_mood == "history_early":
        # Rich golden-hour desert sky gradient
        ramp.color_ramp.elements[0].color = (0.76, 0.62, 0.44, 1.0)
        ramp.color_ramp.elements[1].color = (0.94, 0.87, 0.74, 1.0)
        bg_n.inputs["Strength"].default_value = 0.65
    else:
        # Clean warm editorial parchment studio sky (matches Remotion #EFE6D3)
        ramp.color_ramp.elements[0].color = (0.80, 0.74, 0.64, 1.0)
        ramp.color_ramp.elements[1].color = (0.94, 0.90, 0.82, 1.0)
        bg_n.inputs["Strength"].default_value = 0.62

    nt.links.new(tex_coord.outputs["Generated"], sep_xyz.inputs["Vector"])
    nt.links.new(sep_xyz.outputs["Z"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg_n.inputs["Color"])
    nt.links.new(bg_n.outputs["Background"], out_n.inputs["Surface"])

    # Warm Golden Key Sun (crisp architectural shadows & highlights)
    sun_d = bpy.data.lights.new("KeySun", type="SUN")
    sun_d.energy = 5.4
    sun_d.color = (1.0, 0.94, 0.82)
    sun_d.angle = math.radians(3.2)
    sun_o = bpy.data.objects.new("KeySun", sun_d)
    scene.collection.objects.link(sun_o)
    sun_o.rotation_euler = (math.radians(52), math.radians(18), math.radians(36))

    # Cool Sky Fill Area Light (subtle architectural bounce without washing out shadows)
    fill_d = bpy.data.lights.new("SkyFill", type="AREA")
    fill_d.energy = 950.0
    fill_d.color = (0.78, 0.88, 1.0)
    fill_d.size = 40.0
    fill_o = bpy.data.objects.new("SkyFill", fill_d)
    scene.collection.objects.link(fill_o)
    fill_o.location = (-18.0, -34.0, 22.0)
    fill_o.rotation_euler = (math.radians(62), 0.0, math.radians(-26))

    # Front Cutaway Reveal Fill (illuminates underground geological strata cleanly)
    cut_d = bpy.data.lights.new("CutawayFill", type="AREA")
    cut_d.energy = 1550.0
    cut_d.color = (1.0, 0.95, 0.88)
    cut_d.size = 28.0
    cut_o = bpy.data.objects.new("CutawayFill", cut_d)
    scene.collection.objects.link(cut_o)
    cut_o.location = (4.0, -32.0, -14.0)
    cut_o.rotation_euler = (math.radians(88), 0.0, math.radians(8))

    # Subterranean Turquoise Water Glow (illuminates bedrock & shaft from within)
    for idx, wz in enumerate([-9.0, -19.0, -26.5]):
        wl_d = bpy.data.lights.new(f"WaterGlow_{idx}", type="POINT")
        wl_d.energy = 900.0 if idx < 2 else 1800.0
        wl_d.color = (0.14, 0.82, 1.0)
        wl_d.shadow_soft_size = 1.6
        wl_o = bpy.data.objects.new(f"WaterGlow_{idx}", wl_d)
        scene.collection.objects.link(wl_o)
        wl_o.location = (0.0, -1.6, wz)

    # Warm Architectural Chamber Light inside 1964 Basement
    bl_d = bpy.data.lights.new("BasementGlow", type="AREA")
    bl_d.energy = 280.0
    bl_d.color = (1.0, 0.88, 0.65)
    bl_d.size = 6.0
    bl_o = bpy.data.objects.new("BasementGlow", bl_d)
    scene.collection.objects.link(bl_o)
    bl_o.location = (0.0, 1.2, -0.8)
    bl_o.rotation_euler = (0.0, 0.0, 0.0)


def setup_camera():
    cam_d = bpy.data.cameras.new("MainCam")
    cam_d.lens = 36.0
    cam_d.clip_start = 0.1
    cam_d.clip_end = 600.0
    cam_o = bpy.data.objects.new("MainCam", cam_d)
    scene.collection.objects.link(cam_o)

    tgt = bpy.data.objects.new("CamTarget", None)
    tgt.empty_display_type = 'PLAIN_AXES'
    scene.collection.objects.link(tgt)

    c = cam_o.constraints.new(type='TRACK_TO')
    c.target = tgt
    c.track_axis = 'TRACK_NEGATIVE_Z'
    c.up_axis = 'UP_Y'

    # Default hero architectural cutaway view for live snapshots & preview
    cam_o.location = (18.0, -48.0, 6.0)
    tgt.location = (-5.5, 0.0, -9.5)
    scene.camera = cam_o
    return cam_o, tgt


setup_world_and_lights("history_early" if SHOT == "s6_history_early" else "cutaway")
CAM, CAM_TGT = setup_camera()

# Configure fast high-quality EEVEE Next
scene.render.engine = 'BLENDER_EEVEE_NEXT'
if hasattr(scene.eevee, "taa_render_samples"):
    scene.eevee.taa_render_samples = CLI["samples"] if IS_RENDER_SHOT else 16
if hasattr(scene.eevee, "use_raytracing"):
    scene.eevee.use_raytracing = bool(CLI["raytrace"]) if IS_RENDER_SHOT else True
if hasattr(scene.eevee, "use_shadow_jitter_viewport"):
    scene.eevee.use_shadow_jitter_viewport = False
scene.view_settings.view_transform = 'AgX'
try:
    scene.view_settings.look = 'AgX - Medium High Contrast'
except Exception:
    pass
scene.view_settings.exposure = 0.08


# ==============================================================================
# 2. PROCEDURAL PBR MATERIALS LIBRARY
# ==============================================================================
def make_pbr_mat(name, base_col, metallic=0.0, roughness=0.5, bump_scale=0.0, bump_strength=0.15,
                 emission_col=None, emission_strength=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_col, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness

    if emission_col and emission_strength > 0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission_col, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 1.0:
        if "Alpha" in bsdf.inputs:
            bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(m, "blend_method"):
            m.blend_method = 'BLEND'
        if hasattr(m, "surface_render_method"):
            m.surface_render_method = 'BLENDED'

    if bump_scale > 0:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = bump_scale
        noise.inputs["Detail"].default_value = 6.0
        noise.inputs["Roughness"].default_value = 0.65
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.08
        nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def make_stratified_sand_mat():
    """Realistic Wadi Ibrahim sedimentary alluvial sand & gravel strata (museum diorama quality)."""
    m = bpy.data.materials.new("WadiAlluvialSand")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.90

    tc = nt.nodes.new("ShaderNodeTexCoord")
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = 'BANDS'
    wave.bands_direction = 'Z'
    wave.inputs["Scale"].default_value = 0.28
    wave.inputs["Distortion"].default_value = 7.5
    wave.inputs["Detail"].default_value = 6.0

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.85
    noise.inputs["Detail"].default_value = 10.0
    noise.inputs["Roughness"].default_value = 0.78

    mix_f = nt.nodes.new("ShaderNodeMix")
    mix_f.data_type = 'FLOAT'
    mix_f.inputs["Factor"].default_value = 0.58

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    e0 = ramp.color_ramp.elements[0]
    e0.position = 0.22; e0.color = (0.46, 0.35, 0.24, 1.0)   # compacted gravel lens
    e1 = ramp.color_ramp.elements[1]
    e1.position = 0.82; e1.color = (0.82, 0.71, 0.52, 1.0)   # warm wadi sand
    e_mid = ramp.color_ramp.elements.new(0.52)
    e_mid.color = (0.68, 0.54, 0.37, 1.0)                    # ochre sandstone alluvium

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.52
    bump.inputs["Distance"].default_value = 0.16

    nt.links.new(tc.outputs["Object"], wave.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(wave.outputs["Fac"], mix_f.inputs["A"])
    nt.links.new(noise.outputs["Fac"], mix_f.inputs["B"])
    nt.links.new(mix_f.outputs["Result"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(mix_f.outputs["Result"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def make_bedrock_mat():
    """Weathered fractured Makkah diorite/granite bedrock."""
    m = bpy.data.materials.new("MakkahBedrock")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.86

    tc = nt.nodes.new("ShaderNodeTexCoord")
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = 'DISTANCE_TO_EDGE'
    vor.inputs["Scale"].default_value = 0.42

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.25
    noise.inputs["Detail"].default_value = 11.0
    noise.inputs["Roughness"].default_value = 0.80

    mix_f = nt.nodes.new("ShaderNodeMix")
    mix_f.data_type = 'FLOAT'
    mix_f.inputs["Factor"].default_value = 0.52

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.08
    ramp.color_ramp.elements[0].color = (0.09, 0.09, 0.10, 1.0)   # deep fracture crack
    ramp.color_ramp.elements[1].position = 0.82
    ramp.color_ramp.elements[1].color = (0.30, 0.27, 0.25, 1.0)   # granite face
    em = ramp.color_ramp.elements.new(0.36)
    em.color = (0.19, 0.18, 0.17, 1.0)

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.72
    bump.inputs["Distance"].default_value = 0.22

    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(vor.outputs["Distance"], mix_f.inputs["A"])
    nt.links.new(noise.outputs["Fac"], mix_f.inputs["B"])
    nt.links.new(mix_f.outputs["Result"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(mix_f.outputs["Result"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def make_masonry_mat():
    """Historic dressed Makkah stone masonry for Zamzam well lining."""
    m = bpy.data.materials.new("WellMasonry")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.80

    tc = nt.nodes.new("ShaderNodeTexCoord")
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.inputs["Color1"].default_value = (0.64, 0.56, 0.45, 1.0)
    brick.inputs["Color2"].default_value = (0.50, 0.43, 0.34, 1.0)
    brick.inputs["Mortar"].default_value = (0.28, 0.24, 0.20, 1.0)
    brick.inputs["Scale"].default_value = 1.8
    brick.inputs["Mortar Size"].default_value = 0.035

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35
    bump.inputs["Distance"].default_value = 0.08

    nt.links.new(tc.outputs["Object"], brick.inputs["Vector"])
    nt.links.new(brick.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(brick.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def make_marble_mataf_mat():
    """Polished white Thassos marble with subtle radial grid tile bump."""
    m = bpy.data.materials.new("MatafMarble")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.22
    bsdf.inputs["Specular IOR Level"].default_value = 0.58 if "Specular IOR Level" in bsdf.inputs else 0.5

    tc = nt.nodes.new("ShaderNodeTexCoord")
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.offset = 0.0
    brick.inputs["Color1"].default_value = (0.93, 0.91, 0.87, 1.0)
    brick.inputs["Color2"].default_value = (0.89, 0.87, 0.83, 1.0)
    brick.inputs["Mortar"].default_value = (0.76, 0.73, 0.68, 1.0)
    brick.inputs["Scale"].default_value = 0.65
    brick.inputs["Mortar Size"].default_value = 0.012
    brick.inputs["Brick Width"].default_value = 1.0
    brick.inputs["Row Height"].default_value = 1.0

    nt.links.new(tc.outputs["Object"], brick.inputs["Vector"])
    nt.links.new(brick.outputs["Color"], bsdf.inputs["Base Color"])
    return m


MAT = {
    "kiswa":      make_pbr_mat("KiswaBlack", (0.028, 0.026, 0.030), metallic=0.04, roughness=0.72, bump_scale=24.0, bump_strength=0.10),
    "gold":       make_pbr_mat("KaabaGold", (0.90, 0.70, 0.18), metallic=0.92, roughness=0.26, bump_scale=18.0, bump_strength=0.12),
    "silver":     make_pbr_mat("HajarSilver", (0.82, 0.84, 0.87), metallic=0.95, roughness=0.18),
    "blackstone": make_pbr_mat("HajarStone", (0.04, 0.03, 0.03), metallic=0.10, roughness=0.22),
    "marble":     make_marble_mataf_mat(),
    "marble_w":   make_pbr_mat("MarbleWhite", (0.94, 0.92, 0.88), metallic=0.02, roughness=0.25),
    "roof":       make_pbr_mat("KaabaRoof", (0.78, 0.75, 0.69), metallic=0.0, roughness=0.55),
    "basement":   make_pbr_mat("BasementMarble", (0.86, 0.82, 0.74), metallic=0.04, roughness=0.34, bump_scale=6.0, bump_strength=0.06),
    "arch_trim":  make_pbr_mat("BasementTrim", (0.68, 0.60, 0.48), metallic=0.08, roughness=0.45),
    "sand":       make_stratified_sand_mat(),
    "bedrock":    make_bedrock_mat(),
    "masonry":    make_masonry_mat(),
    "water":      make_pbr_mat("ZamzamWater", (0.04, 0.54, 0.78), metallic=0.05, roughness=0.06,
                               bump_scale=4.5, bump_strength=0.08, emission_col=(0.05, 0.50, 0.76), emission_strength=0.22, alpha=0.50),
    "vein":       make_pbr_mat("WaterVeinGlow", (0.16, 0.86, 1.0), metallic=0.0, roughness=0.14,
                               emission_col=(0.14, 0.84, 1.0), emission_strength=3.6),
    "ring_gold":  make_pbr_mat("TargetRingGold", (0.98, 0.76, 0.16), metallic=0.85, roughness=0.22,
                               emission_col=(0.98, 0.76, 0.16), emission_strength=1.4),
    "steel":      make_pbr_mat("StainlessSteel", (0.78, 0.82, 0.86), metallic=0.92, roughness=0.22),
    "glass":      make_pbr_mat("ChamberGlass", (0.70, 0.88, 0.96), metallic=0.1, roughness=0.08, alpha=0.35),
    "pawn_body":  make_pbr_mat("PilgrimWhite", (0.96, 0.95, 0.92), metallic=0.0, roughness=0.65),
    "pawn_head":  make_pbr_mat("PilgrimHead", (0.30, 0.25, 0.21), metallic=0.0, roughness=0.68),
    "desert":     make_pbr_mat("WadiDesert", (0.76, 0.62, 0.42), metallic=0.0, roughness=0.92, bump_scale=0.5, bump_strength=0.28),
    "mountain":   make_pbr_mat("MakkahMountain", (0.34, 0.27, 0.22), metallic=0.0, roughness=0.90, bump_scale=0.35, bump_strength=0.48),
    "qubba":      make_pbr_mat("QubbaSandstone", (0.85, 0.78, 0.64), metallic=0.02, roughness=0.62, bump_scale=4.0, bump_strength=0.12),
    "qubba_dome": make_pbr_mat("QubbaDome", (0.89, 0.84, 0.74), metallic=0.05, roughness=0.48),
    "wood":       make_pbr_mat("CedarWood", (0.38, 0.23, 0.11), metallic=0.0, roughness=0.72, bump_scale=12.0, bump_strength=0.12),
    "kudai_wall": make_pbr_mat("KudaiModern", (0.92, 0.94, 0.96), metallic=0.10, roughness=0.30),
    "kudai_blue": make_pbr_mat("KudaiAccent", (0.14, 0.48, 0.74), metallic=0.35, roughness=0.25,
                               emission_col=(0.14, 0.58, 0.90), emission_strength=0.65),
}

live_progress(12, "เตรียมวัสดุหินอ่อน ทรายตะกอน หินแกรนิต และน้ำเรืองแสง")


# ==============================================================================
# 3. COLLECTION & GEOMETRY HELPERS
# ==============================================================================
def make_collection(name):
    col = bpy.data.collections.new(name)
    scene.collection.children.link(col)
    return col


def link_to(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def add_box(name, size, loc, mat, col, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        mod = o.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
    if mat:
        o.data.materials.append(mat)
    return link_to(o, col)


def add_cyl(name, r, h, loc, mat, col, verts=32, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    if mat:
        o.data.materials.append(mat)
    return link_to(o, col)


def add_half_pipe_shell(name, r_in, r_out, z_bot, z_top, mat, col, segs=36, roughness_amp=0.0, seed=1):
    """Half-cylinder (y >= 0, angle 0..pi) cutaway shell for Zamzam well shaft."""
    rng = random.Random(seed)
    bm = bmesh.new()
    rings = max(6, int((z_top - z_bot) / 1.2))
    ring_verts_in = []
    ring_verts_out = []

    for iz in range(rings + 1):
        z = z_bot + (z_top - z_bot) * (iz / rings)
        vin = []
        vout = []
        for ia in range(segs + 1):
            ang = math.pi * (ia / segs)  # 0 (+X) -> pi (-X), all y >= 0
            jit_in = (rng.uniform(-roughness_amp, roughness_amp) if (0 < ia < segs and 0 < iz < rings) else 0.0)
            ri = r_in + jit_in
            ro = r_out + jit_in * 0.5
            vin.append(bm.verts.new((math.cos(ang) * ri, math.sin(ang) * ri, z)))
            vout.append(bm.verts.new((math.cos(ang) * ro, math.sin(ang) * ro, z)))
        ring_verts_in.append(vin)
        ring_verts_out.append(vout)

    # Inner & outer curved walls
    for iz in range(rings):
        for ia in range(segs):
            # inner face (facing inward)
            bm.faces.new((ring_verts_in[iz][ia], ring_verts_in[iz][ia+1],
                          ring_verts_in[iz+1][ia+1], ring_verts_in[iz+1][ia]))
            # outer face
            bm.faces.new((ring_verts_out[iz][ia+1], ring_verts_out[iz][ia],
                          ring_verts_out[iz+1][ia], ring_verts_out[iz+1][ia+1]))
        # Front cutaway end caps at ia=0 and ia=segs
        bm.faces.new((ring_verts_out[iz][0], ring_verts_in[iz][0],
                      ring_verts_in[iz+1][0], ring_verts_out[iz+1][0]))
        bm.faces.new((ring_verts_in[iz][segs], ring_verts_out[iz][segs],
                      ring_verts_out[iz+1][segs], ring_verts_in[iz+1][segs]))

    # Top & bottom rims
    for ia in range(segs):
        bm.faces.new((ring_verts_in[rings][ia], ring_verts_in[rings][ia+1],
                      ring_verts_out[rings][ia+1], ring_verts_out[rings][ia]))
        bm.faces.new((ring_verts_out[0][ia], ring_verts_out[0][ia+1],
                      ring_verts_in[0][ia+1], ring_verts_in[0][ia]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new(name, mesh)
    if mat:
        o.data.materials.append(mat)
    return link_to(o, col)


def add_cutaway_geology_slab(name, x_min, x_max, y_front, y_back, z_bot, z_top, well_r, mat, col,
                             nx=28, nz=14, wave_amp=0.45, front_rough=0.18, seed=42):
    """
    3D geological slab with a clean semicircular notch cut around (0, 0) of radius well_r
    and realistic undulating top/bottom horizon + subtle organic cutaway front face!
    Splits cleanly into Left (x <= -well_r) and Right (x >= +well_r) + Rear (y >= well_r)
    or builds a unified notched block so Zamzam shaft is never occluded!
    """
    rng = random.Random(seed)
    bm = bmesh.new()

    def build_block(xa, xb, ya, yb, r_front=front_rough, sub_x=14, sub_z=8):
        # Build subdivided front-to-back box with wavy z_top/z_bot and organic front face
        verts = {}
        for ix in range(sub_x + 1):
            fx = ix / sub_x
            x = xa + (xb - xa) * fx
            for iy in (0, 1):
                y = ya if iy == 0 else yb
                for iz in range(sub_z + 1):
                    fz = iz / sub_z
                    # Undulating geological boundary
                    z_wave = math.sin(x * 0.22 + seed) * wave_amp + math.cos(x * 0.47 - seed) * (wave_amp * 0.45)
                    z = z_bot + (z_top - z_bot) * fz
                    if iz == 0 and z_bot > -30.0:
                        z += z_wave
                    elif iz == sub_z and z_top < -3.5:
                        z += z_wave
                    # Subtle craggy cutaway front relief (keep edges straight so blocks join cleanly)
                    dy = 0.0
                    if iy == 0 and 0 < ix < sub_x and 0 < iz < sub_z:
                        dy = rng.uniform(-r_front, r_front)
                    verts[(ix, iy, iz)] = bm.verts.new((x, y + dy, z))

        # Front (iy=0) and Back (iy=1)
        for ix in range(sub_x):
            for iz in range(sub_z):
                bm.faces.new((verts[(ix, 0, iz)], verts[(ix+1, 0, iz)], verts[(ix+1, 0, iz+1)], verts[(ix, 0, iz+1)]))
                bm.faces.new((verts[(ix+1, 1, iz)], verts[(ix, 1, iz)], verts[(ix, 1, iz+1)], verts[(ix+1, 1, iz+1)]))
        # Left (ix=0) and Right (ix=sub_x)
        for iz in range(sub_z):
            bm.faces.new((verts[(0, 1, iz)], verts[(0, 0, iz)], verts[(0, 0, iz+1)], verts[(0, 1, iz+1)]))
            bm.faces.new((verts[(sub_x, 0, iz)], verts[(sub_x, 1, iz)], verts[(sub_x, 1, iz+1)], verts[(sub_x, 0, iz+1)]))
        # Top (iz=sub_z) and Bottom (iz=0)
        for ix in range(sub_x):
            bm.faces.new((verts[(ix, 0, sub_z)], verts[(ix+1, 0, sub_z)], verts[(ix+1, 1, sub_z)], verts[(ix, 1, sub_z)]))
            bm.faces.new((verts[(ix+1, 0, 0)], verts[(ix, 0, 0)], verts[(ix, 1, 0)], verts[(ix+1, 1, 0)]))

    # Left flank (west of well shaft)
    build_block(x_min, -well_r, y_front, y_back, r_front=front_rough, sub_x=16, sub_z=nz)
    # Right flank (east of well shaft)
    build_block(well_r, x_max, y_front, y_back, r_front=front_rough, sub_x=12, sub_z=nz)
    # Back core behind well shaft (so no gap behind shaft when orbiting)
    build_block(-well_r, well_r, well_r, y_back, r_front=0.0, sub_x=4, sub_z=nz)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new(name, mesh)
    if mat:
        o.data.materials.append(mat)
    return link_to(o, col)


def add_curved_tube(name, points, radius, mat, col):
    """Smooth 3D glowing water fissure / pipeline curve with bevel depth."""
    cd = bpy.data.curves.new(name, type='CURVE')
    cd.dimensions = '3D'
    cd.bevel_depth = radius
    cd.bevel_resolution = 6
    sp = cd.splines.new('NURBS')
    sp.points.add(len(points) - 1)
    for i, p in enumerate(points):
        sp.points[i].co = (p[0], p[1], p[2], 1.0)
    sp.use_endpoint_u = True
    o = bpy.data.objects.new(name, cd)
    if mat:
        o.data.materials.append(mat)
    return link_to(o, col)


# ==============================================================================
# 4. BUILD KAABA, HIJR ISMAIL, MAQAM IBRAHIM & MATAF PLAZA (GEOGRAPHICALLY EXACT)
# ==============================================================================
COL_KAABA = make_collection("01_Kaaba_Sacred_Landmark")
COL_MATAF = make_collection("02_Mataf_Modern_Plaza")
COL_UNDER = make_collection("03_Subterranean_Cutaway")
COL_VEINS = make_collection("04_Bedrock_Fissures_Pump")
COL_HIST  = make_collection("05_History_Eras")

KX, KY = -25.5, 2.0  # Center of Kaaba (East Door wall at x = -20.0m -> EXACT 20m from Zamzam (0,0)!)
KW, KD, KH = 11.0, 12.8, 13.1

# Shadharwan white marble base plinth around Kaaba
add_box("Kaaba_Shadharwan", (KW + 0.9, KD + 0.9, 0.55), (KX, KY, 0.275), MAT["marble_w"], COL_KAABA, bevel=0.06)
# Main Kiswa body
add_box("Kaaba_Body", (KW, KD, KH), (KX, KY, KH / 2.0), MAT["kiswa"], COL_KAABA, bevel=0.14)
# Flat light stone roof inset + parapet rim
add_box("Kaaba_RoofSlab", (KW - 0.8, KD - 0.8, 0.25), (KX, KY, KH - 0.15), MAT["roof"], COL_KAABA)
# Golden Hizam (calligraphic belt wrapping all 4 faces at z = 9.3m)
add_box("Kaaba_Hizam_Main", (KW + 0.16, KD + 0.16, 1.05), (KX, KY, 9.35), MAT["gold"], COL_KAABA, bevel=0.03)
# Secondary decorative gold cartouches under Hizam (East & South faces)
for dy in (-3.8, 0.0, 3.8):
    add_box(f"Kaaba_Cartouche_E_{dy:.1f}", (0.14, 2.1, 0.58), (KX + KW/2 + 0.04, KY + dy, 7.65), MAT["gold"], COL_KAABA)
for dx in (-3.2, 0.0, 3.2):
    add_box(f"Kaaba_Cartouche_S_{dx:.1f}", (2.1, 0.14, 0.58), (KX + dx, KY - KD/2 - 0.04, 7.65), MAT["gold"], COL_KAABA)

# Bab al-Kaaba (Gold Door on EASTERN wall x = -20.0m, slightly south of center -> facing Zamzam!)
DOOR_X = KX + KW / 2.0
DOOR_Y = KY - 1.5
add_box("Kaaba_DoorFrame", (0.28, 2.35, 3.55), (DOOR_X + 0.08, DOOR_Y, 3.75), MAT["gold"], COL_KAABA, bevel=0.04)
add_box("Kaaba_DoorInner", (0.34, 1.85, 3.10), (DOOR_X + 0.10, DOOR_Y, 3.68), MAT["gold"], COL_KAABA, bevel=0.02)
# Sitara curtain gold accents above door
add_box("Kaaba_Sitara", (0.22, 2.55, 1.55), (DOOR_X + 0.06, DOOR_Y, 6.25), MAT["gold"], COL_KAABA)

# Hajar al-Aswad (Black Stone in Silver Bezel at SE Corner: x = -20.0, y = -4.4, z = 1.5m!)
add_cyl("Hajar_SilverFrame", 0.36, 0.62, (DOOR_X + 0.08, KY - KD/2 + 0.12, 1.55), MAT["silver"], COL_KAABA,
        verts=24, rot=(0, math.radians(90), math.radians(-45)))
add_cyl("Hajar_BlackStone", 0.18, 0.66, (DOOR_X + 0.12, KY - KD/2 + 0.08, 1.55), MAT["blackstone"], COL_KAABA,
        verts=20, rot=(0, math.radians(90), math.radians(-45)))

# Mizab al-Rahmah (Gold Roof Waterspout on Northern/NW wall overhanging Hijr Ismail!)
add_box("Kaaba_Mizab", (0.45, 2.1, 0.28), (KX, KY + KD/2 + 0.95, KH - 0.25), MAT["gold"], COL_KAABA)

# Hijr Ismail (Hatim) — Semicircular white marble wall on the NORTH (+Y) side of Kaaba!
HIJR_CY = KY + KD / 2.0 + 0.5
HIJR_R = 5.4
hijr_segs = 24
for i in range(hijr_segs):
    a1 = math.radians(12 + (156.0 * i / hijr_segs))
    a2 = math.radians(12 + (156.0 * (i + 1) / hijr_segs))
    am = (a1 + a2) * 0.5
    seg_len = HIJR_R * (a2 - a1) + 0.08
    px = KX + math.cos(am) * HIJR_R
    py = HIJR_CY + math.sin(am) * HIJR_R
    add_box(f"Hijr_Seg_{i}", (seg_len, 0.85, 1.32), (px, py, 0.66), MAT["marble_w"], COL_KAABA,
            rot=(0, 0, am + math.pi/2), bevel=0.05)

# Maqam Ibrahim (Small Golden Glass Pavilion between Kaaba Door and Zamzam!)
MX, MY = -10.2, 1.8
add_cyl("Maqam_Base", 1.15, 0.55, (MX, MY, 0.275), MAT["marble_w"], COL_KAABA, verts=24)
add_cyl("Maqam_Glass", 0.78, 1.75, (MX, MY, 1.42), MAT["glass"], COL_KAABA, verts=24)
add_cyl("Maqam_GoldFrame", 0.86, 0.16, (MX, MY, 2.32), MAT["gold"], COL_KAABA, verts=24)
bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=0.82, location=(MX, MY, 2.40))
dome = bpy.context.active_object
dome.name = "Maqam_GoldDome"
dome.scale = (1.0, 1.0, 1.25)
bpy.ops.object.transform_apply(scale=True)
dome.data.materials.append(MAT["gold"])
link_to(dome, COL_KAABA)

live_progress(26, "สร้างกะอ์บะฮ์ ประตูทอง หินดำ ฮิจร์อิสมาอีล และมะกอมอิบรอฮีม (สเกลจริง)")
live_snapshot("กะอ์บะฮ์และฮิจร์อิสมาอีล")


# ==============================================================================
# 5. MATAF MARBLE PLAZA + FACELESS TAWAF PILGRIMS + ZAMZAM SURFACE RING
# ==============================================================================
# Modern Mataf plaza slab (aligned cleanly with y = 0.0 cutaway plane — zero floating overhangs!)
add_box("Mataf_MainRear", (50.0, 22.0, 0.44), (-9.0, 11.0, -0.22), MAT["marble"], COL_MATAF)
# Front-East/West Mataf cover (covers cutaway during s2_portal surface view, hides cleanly during dive!)
MATAF_FRONT_COVER = add_box("Mataf_FrontCover", (50.0, 24.0, 0.44), (-9.0, -12.0, -0.22), MAT["marble"], COL_MATAF)

# Zamzam Well glowing surface marker ring at (0, 0, 0.05) — true ~2.2m diameter!
add_cyl("Zamzam_SurfaceRingOuter", 1.32, 0.12, (0.0, 0.0, 0.06), MAT["ring_gold"], COL_MATAF, verts=48)
add_cyl("Zamzam_SurfaceRingInner", 1.02, 0.14, (0.0, 0.0, 0.07), MAT["water"], COL_MATAF, verts=48)

# Subtle 20m measurement bar markers on surface (subtle brass inlay dots between Door x=-20 and Zamzam x=0)
for step in range(1, 10):
    px = -20.0 + step * 2.0
    add_cyl(f"DistDot_{step}", 0.16, 0.05, (px, -1.5 + (step * 0.15), 0.03), MAT["ring_gold"], COL_MATAF, verts=12)

# Minimalist faceless Tawaf pilgrims in concentric rings around Kaaba (purely symbolic pawns)
rng_p = random.Random(77)
for ring_r, count in [(10.5, 22), (14.2, 28), (18.2, 32)]:
    for i in range(count):
        ang = (2.0 * math.pi * i / count) + rng_p.uniform(-0.08, 0.08)
        px = KX + math.cos(ang) * ring_r
        py = KY + math.sin(ang) * ring_r
        # Keep pilgrims clear of Zamzam cutaway front edge & Hijr Ismail
        if px > -2.5 and py < 2.0:
            continue
        if math.hypot(px - MX, py - MY) < 2.2:
            continue
        add_cyl(f"PawnB_{ring_r:.0f}_{i}", 0.24, 1.35, (px, py, 0.68), MAT["pawn_body"], COL_MATAF, verts=10)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.19, location=(px, py, 1.52))
        hd = bpy.context.active_object
        hd.name = f"PawnH_{ring_r:.0f}_{i}"
        hd.data.materials.append(MAT["pawn_head"])
        link_to(hd, COL_MATAF)

live_progress(40, "สร้างลานหินอ่อนมะฏอฟและวงแหวนบอกตำแหน่งบ่อซัมซัม")
live_snapshot("ลานหินอ่อนมะฏอฟ")


# ==============================================================================
# 6. SUBTERRANEAN TRUE 1:1 CUTAWAY BLOCK (0m -> -3.2m -> -16.7m -> -30.5m)
# ==============================================================================
# 6A. 1964 Underground Vaulted Chamber (z = -0.4m .. -3.2m, centered at (0, +2.5))
add_box("Chamber_Floor", (15.0, 9.5, 0.35), (0.0, 4.75, -3.10), MAT["basement"], COL_UNDER, bevel=0.04)
add_box("Chamber_BackWall", (15.0, 0.45, 2.85), (0.0, 9.25, -1.70), MAT["basement"], COL_UNDER)
add_box("Chamber_LeftWall", (0.50, 9.5, 2.85), (-7.25, 4.75, -1.70), MAT["basement"], COL_UNDER)
add_box("Chamber_RightWall", (0.50, 9.5, 2.85), (7.25, 4.75, -1.70), MAT["basement"], COL_UNDER)
# Vaulted architectural ceiling ribs & columns inside chamber
for cx in (-5.0, -2.5, 2.5, 5.0):
    add_cyl(f"Chamber_Col_{cx:.1f}", 0.24, 2.75, (cx, 3.2, -1.72), MAT["arch_trim"], COL_UNDER, verts=16)
    add_box(f"Chamber_Beam_{cx:.1f}", (0.32, 9.0, 0.28), (cx, 4.75, -0.52), MAT["arch_trim"], COL_UNDER)
# Protective circular marble & glass parapet around the ancient wellhead inside basement
add_half_pipe_shell("Chamber_GlassParapet", 1.55, 1.72, -2.95, -1.75, MAT["glass"], COL_UNDER, segs=28)
add_half_pipe_shell("Chamber_MarbleRim", 1.48, 1.85, -3.05, -2.60, MAT["marble_w"], COL_UNDER, segs=28)

# 6B. Wadi Ibrahim Alluvial Sand & Gravel Layer (z = -3.2m .. -16.7m -> EXACT 13.5m!)
add_cutaway_geology_slab(
    "Stratum_AlluvialSand_13.5m",
    x_min=-34.0, x_max=16.0, y_front=0.0, y_back=16.0,
    z_bot=-16.7, z_top=-3.2, well_r=1.46,
    mat=MAT["sand"], col=COL_UNDER,
    nx=28, nz=12, wave_amp=0.55, front_rough=0.14, seed=11,
)
# Also flanking soil around the 1964 basement (z = -0.42m .. -3.2m, outside x = ±7.5m)
add_box("UpperSoil_West", (26.5, 16.0, 2.8), (-20.75, 8.0, -1.82), MAT["sand"], COL_UNDER)
add_box("UpperSoil_East", (8.5, 16.0, 2.8), (11.75, 8.0, -1.82), MAT["sand"], COL_UNDER)

# Embedded smooth river pebbles along the alluvial cutaway face for tactile realism
rng_g = random.Random(2026)
for i in range(34):
    gx = rng_g.uniform(-22.0, 14.0)
    if abs(gx) < 2.2:
        continue
    gz = rng_g.uniform(-15.8, -4.2)
    gr = rng_g.uniform(0.22, 0.52)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=gr, location=(gx, -0.05, gz))
    pb = bpy.context.active_object
    pb.name = f"AlluvialPebble_{i}"
    pb.scale = (1.35, 0.55, 0.72)
    pb.rotation_euler = (0, rng_g.uniform(-0.4, 0.4), 0)
    pb.data.materials.append(MAT["mountain"])
    link_to(pb, COL_UNDER)

# 6C. Weathered & Fractured Diorite/Granite Bedrock (z = -16.7m .. -30.5m -> total ~30.5m!)
add_cutaway_geology_slab(
    "Stratum_FracturedBedrock_30m",
    x_min=-34.0, x_max=16.0, y_front=0.0, y_back=16.0,
    z_bot=-30.5, z_top=-16.7, well_r=1.35,
    mat=MAT["bedrock"], col=COL_UNDER,
    nx=28, nz=12, wave_amp=0.55, front_rough=0.28, seed=29,
)
# Solid base slab beneath -30.5m
add_box("Bedrock_FloorBase", (50.0, 16.5, 1.4), (-9.0, 8.2, -31.2), MAT["bedrock"], COL_UNDER)

# 6D. Zamzam Well Half-Cylinder Cutaway Shaft (authentic 2.0m inner diameter!)
# Upper dressed stone masonry lining (z = -2.6m .. -16.7m)
add_half_pipe_shell("WellShaft_MasonryUpper", 1.00, 1.48, -16.7, -2.6, MAT["masonry"], COL_UNDER, segs=32, roughness_amp=0.02, seed=5)
# Lower hand-carved bedrock shaft (z = -30.5m .. -16.7m)
add_half_pipe_shell("WellShaft_BedrockLower", 0.96, 1.38, -30.5, -16.7, MAT["bedrock"], COL_UNDER, segs=32, roughness_amp=0.07, seed=9)

# Luminous Zamzam Water Column inside shaft (z = -4.3m .. -30.4m)
add_half_pipe_shell("WellWater_Column", 0.04, 0.94, -30.4, -4.3, MAT["water"], COL_UNDER, segs=28)
# Glowing water surface disk at z = -4.3m
add_cyl("WellWater_SurfaceDisc", 0.94, 0.08, (0.0, 0.0, -4.3), MAT["water"], COL_UNDER, verts=28)

live_progress(58, "สร้างห้องใต้ดินปี 1964 ชั้นทรายตะกอน 13.5 ม. และชั้นหินแข็งลึก 30 ม.")
live_snapshot("ภาพตัดขวางชั้นดินและบ่อซัมซัม 30 ม.")


# ==============================================================================
# 7. THREE TRUE COMPASS-BEARING BEDROCK WATER FISSURES & SUBMERSIBLE PUMP
# ==============================================================================
# Fissure 1: West (-X) -> Hajar al-Aswad direction (continuous organic vein cleanly proud of cutaway face!)
add_curved_tube("Fissure_HajarAswad_Main",
                [(-18.0, -0.35, -21.8), (-12.5, -0.38, -23.3), (-7.2, -0.36, -24.3), (-3.2, -0.32, -24.9), (-0.88, 0.0, -25.3)],
                0.24, MAT["vein"], COL_VEINS)
add_curved_tube("Fissure_HajarAswad_Branch",
                [(-14.2, -0.36, -26.8), (-8.5, -0.38, -26.3), (-4.0, -0.34, -25.6), (-0.88, 0.0, -25.3)],
                0.15, MAT["vein"], COL_VEINS)

# Fissure 2: East (+X) -> Mount Abu Qubays & Safa direction
add_curved_tube("Fissure_AbuQubays_Main",
                [(15.6, -0.35, -20.8), (11.2, -0.38, -22.2), (6.5, -0.36, -23.4), (2.8, -0.32, -24.0), (0.88, 0.0, -24.3)],
                0.24, MAT["vein"], COL_VEINS)
add_curved_tube("Fissure_AbuQubays_Branch",
                [(13.8, -0.36, -26.8), (8.2, -0.38, -25.7), (3.6, -0.34, -24.7), (0.88, 0.0, -24.3)],
                0.15, MAT["vein"], COL_VEINS)

# Fissure 3: North (+Y depth!) -> Marwah direction (glowing portal entering REAR curved rock wall!)
add_curved_tube("Fissure_Marwah_Rear",
                [(2.6, 13.5, -23.8), (1.6, 8.2, -25.0), (0.9, 3.8, -26.0), (0.15, 0.85, -26.6)],
                0.22, MAT["vein"], COL_VEINS)
bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=0.38, location=(0.15, 0.85, -26.6))
mp = bpy.context.active_object
mp.name = "Fissure_Marwah_PortalGlow"
mp.data.materials.append(MAT["vein"])
link_to(mp, COL_VEINS)

# Modern Stainless-Steel Submersible Pump & Vertical Riser Pipe (11–18.5 L/s)
add_cyl("Pump_MotorUnit", 0.26, 2.2, (0.0, 0.35, -18.8), MAT["steel"], COL_VEINS, verts=20)
add_cyl("Pump_IntakeScreen", 0.30, 0.65, (0.0, 0.35, -20.1), MAT["gold"], COL_VEINS, verts=20)
add_cyl("Pump_RiserPipe", 0.13, 16.8, (0.0, 0.35, -9.8), MAT["steel"], COL_VEINS, verts=16)
# Horizontal manifold pipe inside 1964 basement
add_curved_tube("Pump_BasementManifold",
                [(0.0, 0.35, -1.45), (0.0, 0.8, -1.15), (2.2, 1.5, -1.15), (5.8, 2.2, -1.15)],
                0.14, MAT["steel"], COL_VEINS)

# Rising glowing water flow rings inside well shaft (animated upward in s3 & s4!)
FLOW_RINGS = []
for i in range(8):
    r_z = -28.0 + i * 3.0
    bpy.ops.mesh.primitive_torus_add(major_radius=0.52, minor_radius=0.055, location=(0.0, 0.25, r_z))
    tr = bpy.context.active_object
    tr.name = f"WaterFlowRing_{i}"
    tr.data.materials.append(MAT["vein"])
    link_to(tr, COL_VEINS)
    FLOW_RINGS.append((tr, r_z))

live_progress(70, "สร้างรอยแยกน้ำซึม 3 ทิศทางและชุดปั๊มสูบน้ำสแตนเลส")
live_snapshot("รอยแยกหินและปั๊มสูบน้ำ")


# ==============================================================================
# 8. HISTORICAL EVOLUTION SETS (FOR s6_history_early & s7_history_modern)
# ==============================================================================
# Surroundings for early eras: Wadi Ibrahim desert valley + distant Makkah hills (Jabal Abu Qubays)
COL_VALLEY = make_collection("05A_Valley_Backdrop")
add_box("Wadi_DesertFloor", (120.0, 100.0, 1.0), (-8.0, 8.0, -0.52), MAT["desert"], COL_VALLEY)
# Stylized sculptural Makkah mountain ridges behind (+Y and +X)
for m_idx, (mx, my, mz, sx, sy, sz) in enumerate([
    (28.0, 28.0, 6.0, 26.0, 18.0, 14.0),   # Jabal Abu Qubays (East)
    (-4.0, 38.0, 7.5, 34.0, 18.0, 17.0),   # Northern ridge
    (-46.0, 28.0, 6.5, 28.0, 20.0, 15.0),  # Western hills
    (36.0, -6.0, 4.5, 20.0, 24.0, 10.0),   # Eastern slope
]):
    bpy.ops.mesh.primitive_cone_add(vertices=7, radius1=1.0, radius2=0.22, depth=1.0, location=(mx, my, mz))
    mt = bpy.context.active_object
    mt.name = f"MakkahHill_{m_idx}"
    mt.scale = (sx, sy, sz)
    mt.rotation_euler = (0, 0, m_idx * 0.7)
    mt.data.materials.append(MAT["mountain"])
    link_to(mt, COL_VALLEY)

# Era 0: Hajar & Ismail AS — Natural desert spring bubbling at (0, 0, 0)
COL_ERA0 = make_collection("05B_Era0_Spring")
add_cyl("Era0_SpringPool", 2.6, 0.16, (0.0, 0.0, 0.05), MAT["water"], COL_ERA0, verts=32)
add_cyl("Era0_SpringCore", 1.15, 0.24, (0.0, 0.0, 0.10), MAT["vein"], COL_ERA0, verts=24)
for i in range(12):
    a = 2.0 * math.pi * i / 12
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.45 + (i % 3) * 0.15,
                                          location=(math.cos(a) * 2.5, math.sin(a) * 2.5, 0.22))
    st = bpy.context.active_object
    st.name = f"Era0_Rock_{i}"
    st.scale = (1.2, 1.0, 0.55)
    st.data.materials.append(MAT["mountain"])
    link_to(st, COL_ERA0)

# Era 1: Jurhum Burial — Golden sand dune covering the buried well site
COL_ERA1 = make_collection("05C_Era1_JurhumDune")
bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=14, radius=1.0, location=(0.0, 0.0, -0.4))
dune = bpy.context.active_object
dune.name = "Era1_BurialDune"
dune.scale = (7.2, 6.2, 2.35)
dune.data.materials.append(MAT["desert"])
link_to(dune, COL_ERA1)

# Era 2: Abdul Muttalib Rediscovery — Excavated stone-rimmed wellhead
COL_ERA2 = make_collection("05D_Era2_AbdulMuttalib")
add_cyl("Era2_StoneRimOuter", 1.85, 1.15, (0.0, 0.0, 0.55), MAT["masonry"], COL_ERA2, verts=28)
add_cyl("Era2_WaterInside", 1.25, 1.18, (0.0, 0.0, 0.57), MAT["water"], COL_ERA2, verts=28)
for i in range(10):
    a = 2.0 * math.pi * i / 10
    add_box(f"Era2_ExcavStone_{i}", (0.75, 0.55, 0.42),
            (math.cos(a) * 2.65, math.sin(a) * 2.65, 0.20), MAT["qubba"], COL_ERA2, rot=(0, 0, a))

# Era 3: Classical / Ottoman Qubbat Zamzam Dome Pavilion + Wooden Pulley
COL_ERA3 = make_collection("05E_Era3_QubbatZamzam")
add_box("Qubba_Plinth", (7.4, 7.4, 0.55), (0.0, 0.0, 0.275), MAT["qubba"], COL_ERA3, bevel=0.05)
# 4 Corner stone piers (leaving open arched view into well & wooden pulley!)
for px in (-2.9, 2.9):
    for py in (-2.9, 2.9):
        add_box(f"Qubba_Pier_{px:.0f}_{py:.0f}", (1.15, 1.15, 4.4), (px, py, 2.75), MAT["qubba"], COL_ERA3, bevel=0.04)
# Upper cornice / frieze & parapet
add_box("Qubba_Cornice", (7.2, 7.2, 1.15), (0.0, 0.0, 5.45), MAT["qubba"], COL_ERA3, bevel=0.06)
add_box("Qubba_ParapetTrim", (7.45, 7.45, 0.24), (0.0, 0.0, 6.12), MAT["gold"], COL_ERA3)
# Octagonal drum + ribbed sandstone dome + golden finial
add_cyl("Qubba_Drum", 2.85, 1.05, (0.0, 0.0, 6.55), MAT["qubba"], COL_ERA3, verts=8)
bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, radius=2.75, location=(0.0, 0.0, 7.0))
qd = bpy.context.active_object
qd.name = "Qubba_Dome"
qd.scale = (1.0, 1.0, 0.92)
qd.data.materials.append(MAT["qubba_dome"])
link_to(qd, COL_ERA3)
add_cyl("Qubba_Finial", 0.08, 1.15, (0.0, 0.0, 9.95), MAT["gold"], COL_ERA3, verts=12)
# Inside Qubba: stone wellhead + wooden pulley A-frame + wheel!
add_cyl("Qubba_WellCurb", 1.55, 1.05, (0.0, 0.0, 1.05), MAT["masonry"], COL_ERA3, verts=24)
add_cyl("Qubba_WellWater", 1.15, 1.08, (0.0, 0.0, 1.06), MAT["water"], COL_ERA3, verts=24)
add_box("Qubba_PulleyPostL", (0.20, 0.20, 2.8), (-1.45, 0.0, 2.45), MAT["wood"], COL_ERA3)
add_box("Qubba_PulleyPostR", (0.20, 0.20, 2.8), ( 1.45, 0.0, 2.45), MAT["wood"], COL_ERA3)
add_box("Qubba_PulleyBeam",  (3.25, 0.22, 0.22), (0.0, 0.0, 3.85), MAT["wood"], COL_ERA3)
add_cyl("Qubba_PulleyWheel", 0.42, 0.16, (0.0, 0.0, 3.45), MAT["gold"], COL_ERA3, verts=20, rot=(math.radians(90), 0, 0))
add_cyl("Qubba_Rope",        0.04, 2.35, (0.0, 0.0, 2.25), MAT["wood"], COL_ERA3, verts=8)

# Era 5: 2010 King Abdullah Zamzam Project — Underground stainless pipeline + Kudai Filtration Plant!
COL_ERA5 = make_collection("05F_Era5_Kudai2010")
add_curved_tube("Kudai_Pipeline_Main",
                [(0.0, 0.2, -1.3), (4.0, 0.0, -1.3), (10.5, -1.5, -1.1), (16.5, -3.0, -0.6), (21.0, -3.5, 0.6)],
                0.28, MAT["steel"], COL_ERA5)
add_curved_tube("Kudai_Pipeline_Glow",
                [(0.0, 0.2, -1.3), (4.0, 0.0, -1.3), (10.5, -1.5, -1.1), (16.5, -3.0, -0.6), (21.0, -3.5, 0.6)],
                0.33, MAT["kudai_blue"], COL_ERA5)
# Sleek modern Kudai Filtration & Bottling Plant miniature at (+24.0, -3.5, 0)
add_box("Kudai_MainHall", (7.8, 5.4, 3.2), (24.5, -3.5, 1.6), MAT["kudai_wall"], COL_ERA5, bevel=0.10)
add_box("Kudai_BlueRoofBand", (8.1, 5.7, 0.38), (24.5, -3.5, 3.25), MAT["kudai_blue"], COL_ERA5)
for tx in (22.2, 24.5, 26.8):
    add_cyl(f"Kudai_FilterTank_{tx:.1f}", 0.78, 3.8, (tx, -6.8, 1.9), MAT["steel"], COL_ERA5, verts=20)
    add_cyl(f"Kudai_TankBand_{tx:.1f}",   0.82, 0.22, (tx, -6.8, 3.3), MAT["kudai_blue"], COL_ERA5, verts=20)

# Era 1 & 2 Historic Stone Kaaba (unclad dressed Makkah limestone — historically accurate before modern Kiswa/glass Maqam!)
COL_ANCIENT_KAABA = make_collection("05G_AncientStoneKaaba")
add_box("AncientKaaba_StoneWalls", (KW, KD, 8.8), (KX, KY, 4.4), MAT["masonry"], COL_ANCIENT_KAABA, bevel=0.14)
# Simple ancient foundation mound for Era 0 (Hajar & Ismail AS — before Ibrahim AS raised the foundations!)
COL_ERA0_MOUND = make_collection("05H_Era0_FoundationMound")
add_box("Era0_AncientMound", (KW + 1.5, KD + 1.5, 1.1), (KX, KY, 0.45), MAT["desert"], COL_ERA0_MOUND, bevel=0.35)

# Helper to toggle collection visibility (and keyframe for animated transitions!)
def set_col_visible(col, visible, frame=None):
    for obj in col.objects:
        obj.hide_viewport = not visible
        obj.hide_render = not visible
        if frame is not None:
            obj.keyframe_insert(data_path="hide_render", frame=frame)
            obj.keyframe_insert(data_path="hide_viewport", frame=frame)


def set_col_z_offset(col, dz, frame):
    """Smoothly animate an entire collection vertically (for clean architectural morphs)."""
    for obj in col.objects:
        if "orig_z" not in obj:
            obj["orig_z"] = obj.location.z
        obj.location.z = obj["orig_z"] + dz
        obj.keyframe_insert(data_path="location", index=2, frame=frame)


def key_cam(frame, cam_loc, tgt_loc, lens=36.0):
    CAM.location = cam_loc
    CAM.keyframe_insert(data_path="location", frame=frame)
    CAM_TGT.location = tgt_loc
    CAM_TGT.keyframe_insert(data_path="location", frame=frame)
    CAM.data.lens = lens
    CAM.data.keyframe_insert(data_path="lens", frame=frame)


def smooth_all_fcurves():
    for obj in (CAM, CAM_TGT, CAM.data):
        if obj.animation_data and obj.animation_data.action:
            for fc in obj.animation_data.action.fcurves:
                for kp in fc.keyframe_points:
                    kp.interpolation = 'BEZIER'
                    kp.handle_left_type = 'AUTO_CLAMPED'
                    kp.handle_right_type = 'AUTO_CLAMPED'


def animate_water_rings(start_f, end_f):
    """Smooth rising luminous water rings inside Zamzam well shaft."""
    for idx, (tr, base_z) in enumerate(FLOW_RINGS):
        for f in range(start_f, end_f + 1, 15):
            # Continuous upward loop from -29.5m to -5.5m
            span = 24.0
            z = -29.5 + ((base_z + 29.5 + (f * 0.085)) % span)
            tr.location.z = z
            tr.keyframe_insert(data_path="location", index=2, frame=f)


# Default visibility for Master Build (Hero Cutaway GLB & Preview!)
set_col_visible(COL_KAABA, True)
set_col_visible(COL_MATAF, True)
set_col_visible(COL_UNDER, True)
set_col_visible(COL_VEINS, True)
set_col_visible(COL_VALLEY, False)
set_col_visible(COL_ERA0, False)
set_col_visible(COL_ERA1, False)
set_col_visible(COL_ERA2, False)
set_col_visible(COL_ERA3, False)
set_col_visible(COL_ERA5, False)
set_col_visible(COL_ANCIENT_KAABA, False)
set_col_visible(COL_ERA0_MOUND, False)
# Hide front Mataf cover in cutaway hero view so full 30m strata are clearly visible!
MATAF_FRONT_COVER.hide_render = True
MATAF_FRONT_COVER.hide_viewport = True


# ==============================================================================
# 9. SHOT-SPECIFIC ANIMATION CHOREOGRAPHY (EXACT FRAME COUNTS FROM timeline.json)
# ==============================================================================
SHOT_FRAMES = {
    "s2_portal":         226,
    "s3_layers":         713,
    "s4_core":           775,
    "s6_history_early":  631,
    "s7_history_modern": 603,
}

if IS_RENDER_SHOT:
    total_f = SHOT_FRAMES[SHOT]
    scene.frame_start = 1
    scene.frame_end = CLI["end_override"] if CLI["end_override"] > 0 else total_f
    scene.frame_step = CLI["step"]
    if CLI["step"] > 1:
        scene.render.fps = max(1, 30 // CLI["step"])
    scene.render.resolution_x = 1080
    scene.render.resolution_y = 1920
    scene.render.resolution_percentage = CLI["scale"]
    scene.render.image_settings.file_format = 'FFMPEG'
    scene.render.ffmpeg.format = 'MPEG4'
    scene.render.ffmpeg.codec = 'H264'
    scene.render.ffmpeg.constant_rate_factor = 'MEDIUM'
    scene.render.ffmpeg.ffmpeg_preset = 'REALTIME'
    scene.render.filepath = CLI["out"] or f"{SHOT}.mp4"

    if SHOT == "s2_portal":
        # Starts matching hook_tawaf.mp4 angle (SE aerial view of Kaaba Door + Eastern Mataf)
        # -> sweeps cleanly over Zamzam glowing ring -> plunges through marble floor to match s3_layers frame 1!
        MATAF_FRONT_COVER.hide_render = False
        MATAF_FRONT_COVER.hide_viewport = False
        MATAF_FRONT_COVER.keyframe_insert(data_path="hide_render", frame=1)
        MATAF_FRONT_COVER.keyframe_insert(data_path="hide_render", frame=130)
        MATAF_FRONT_COVER.hide_render = True
        MATAF_FRONT_COVER.keyframe_insert(data_path="hide_render", frame=132)

        key_cam(1,   (14.0, -34.0, 26.0), (-11.0,  0.5,  3.5), lens=34.0)
        key_cam(80,  (12.0, -28.0, 17.5), ( -5.5,  0.0,  1.2), lens=36.0)
        key_cam(150, ( 8.5, -24.0,  7.5), ( -1.2,  0.0, -1.8), lens=38.0)
        key_cam(226, ( 5.0, -23.0,  2.2), (  0.0,  0.0, -2.5), lens=38.0)
        animate_water_rings(1, total_f)

    elif SHOT == "s3_layers":
        # Seamless handoff from s2_portal frame 226!
        # Cues in timeline.json: [0: marble, 97: basement, 187: 1964, 300: 13.5m, 369: sand, 511: bedrock, 640: 30m]
        key_cam(1,   ( 5.0, -23.0,   2.2), ( 0.0,  0.0,  -2.5), lens=38.0)
        key_cam(110, ( 3.2, -19.5,  -0.5), ( 0.0,  1.0,  -2.2), lens=40.0)   # 1964 Vaulted Chamber close-up
        key_cam(220, (-2.8, -21.0,  -2.2), ( 0.0,  1.0,  -3.2), lens=39.0)   # Smooth orbit across basement
        key_cam(360, (-5.5, -25.5,  -8.5), (-0.5,  0.0, -10.0), lens=36.0)   # Wadi Ibrahim 13.5m alluvial sand strata
        key_cam(520, ( 4.5, -27.5, -16.5), ( 0.0,  0.0, -18.5), lens=36.0)   # Transition into fractured bedrock
        key_cam(640, ( 6.0, -30.5, -22.0), ( 0.0,  0.0, -23.8), lens=35.0)   # Deep ~30m bedrock & glowing fissures
        key_cam(713, ( 7.0, -29.0, -23.5), ( 0.0,  0.0, -24.5), lens=36.0)   # Exact handoff to s4_core!
        animate_water_rings(1, total_f)

    elif SHOT == "s4_core":
        # Seamless handoff from s3_layers frame 713!
        # Continuous 3D orbital camera around -25m fractured bedrock so 3 horizontal compass bearings are crystal clear!
        # Cues: [0: seepage, 95: bedrock cracks, 196: ancient records, 301: Hajar al-Aswad & Abu Qubays, 406: Marwah, 554: pump 11-18.5 L/s]
        key_cam(1,   (  7.0, -29.0, -23.5), ( 0.0, 0.0, -24.5), lens=36.0)
        key_cam(170, ( -9.5, -24.0, -23.0), (-2.0, 0.0, -24.8), lens=38.0)   # Swing left toward Hajar al-Aswad fissure (-X)
        key_cam(330, (-12.0, -22.0, -22.2), (-2.5, 0.2, -24.6), lens=40.0)   # Highlight Hajar al-Aswad + Abu Qubays
        key_cam(480, ( 11.5, -22.5, -22.8), ( 1.8, 1.0, -24.8), lens=39.0)   # Swing right revealing Abu Qubays (+X) & Marwah (+Y depth!)
        key_cam(600, (  5.5, -19.5, -16.2), ( 0.0, 0.5, -17.5), lens=40.0)   # Crane up to stainless steel submersible pump
        key_cam(775, ( -3.5, -21.0, -12.5), ( 0.0, 0.5, -14.8), lens=38.0)   # Rising turquoise water column & pump riser
        animate_water_rings(1, total_f)

    elif SHOT == "s6_history_early":
        # Historically faithful Wadi Ibrahim valley + single evolving well site (0, 0, 0)!
        # Era 0 (Hajar & Ismail AS): Barren valley + ancient foundation mound (NO modern Kiswa/Maqam!)
        # Era 1 (Jurhum) & Era 2 (Abdul Muttalib): Ancient stone-walled Kaaba in background!
        # Cues: [11: Hajar, 172: Ismail, 255: Jurhum buried, 345: Abdul Muttalib, 479: rediscovered]
        set_col_visible(COL_MATAF, False)
        set_col_visible(COL_UNDER, False)
        set_col_visible(COL_VEINS, False)
        set_col_visible(COL_KAABA, False)
        set_col_visible(COL_VALLEY, True)

        # Era 0 (f1..245): Foundation mound + bubbling spring in barren Wadi Ibrahim
        set_col_visible(COL_ERA0_MOUND, True, 1)
        set_col_visible(COL_ERA0_MOUND, True, 240)
        set_col_visible(COL_ERA0_MOUND, False, 245)

        set_col_visible(COL_ANCIENT_KAABA, False, 1)
        set_col_visible(COL_ANCIENT_KAABA, True, 245)

        set_col_visible(COL_ERA0, True, 1)
        set_col_visible(COL_ERA0, True, 245)
        set_col_visible(COL_ERA0, False, 250)

        # Era 1 (f240..365): Jurhum sand dune rises up and buries the well, then clears
        set_col_visible(COL_ERA1, False, 1)
        set_col_visible(COL_ERA1, True, 238)
        set_col_z_offset(COL_ERA1, -3.5, 238)
        set_col_z_offset(COL_ERA1,  0.0, 272)
        set_col_z_offset(COL_ERA1,  0.0, 342)
        set_col_z_offset(COL_ERA1, -3.5, 378)
        set_col_visible(COL_ERA1, False, 380)

        # Era 2 (f355..631): Abdul Muttalib excavates stone-rimmed wellhead
        set_col_visible(COL_ERA2, False, 1)
        set_col_visible(COL_ERA2, True, 355)
        set_col_z_offset(COL_ERA2, -2.2, 355)
        set_col_z_offset(COL_ERA2,  0.0, 395)

        # Continuous slow cinematic 3D orbit (never static!)
        key_cam(1,   ( 14.0, -24.0, 12.5), (-3.0,  0.5, 1.2), lens=35.0)
        key_cam(210, (  8.5, -21.0, 10.5), (-1.0,  0.0, 0.8), lens=37.0)
        key_cam(330, ( -4.0, -23.0, 11.8), (-2.0,  0.0, 1.4), lens=36.0)
        key_cam(480, ( -9.5, -19.5,  9.5), (-2.0,  0.0, 1.2), lens=38.0)
        key_cam(631, (  9.0, -22.5, 12.0), (-2.5,  0.0, 1.5), lens=36.0)

    elif SHOT == "s7_history_modern":
        # Classical Qubbat Zamzam -> 1964 Demolition & Underground Chamber -> 2010 Kudai Pipeline!
        # Cues: [0: pavilion & pulley, 117: center of courtyard, 165: 1964 demolish, 286: expand Mataf, 414: 2010 Kudai, 499: bottling]
        set_col_visible(COL_VALLEY, False)
        set_col_visible(COL_MATAF, True)
        set_col_visible(COL_UNDER, True)
        set_col_visible(COL_VEINS, True)
        set_col_visible(COL_KAABA, True)

        # Era 3 (f1..185): Qubbat Zamzam stands on courtyard, then lifts away cleanly at 1964!
        set_col_visible(COL_ERA3, True, 1)
        set_col_z_offset(COL_ERA3, 0.0, 1)
        set_col_z_offset(COL_ERA3, 0.0, 162)
        set_col_z_offset(COL_ERA3, 18.0, 212)
        set_col_visible(COL_ERA3, False, 215)

        # Mataf front cover solid during Qubba, opens cleanly at f205 to reveal 1964 underground chamber!
        MATAF_FRONT_COVER.hide_render = False
        MATAF_FRONT_COVER.keyframe_insert(data_path="hide_render", frame=1)
        MATAF_FRONT_COVER.keyframe_insert(data_path="hide_render", frame=200)
        MATAF_FRONT_COVER.hide_render = True
        MATAF_FRONT_COVER.keyframe_insert(data_path="hide_render", frame=205)

        # Era 5 (f400..603): 2010 Kudai underground pipeline & modern plant rises cleanly
        set_col_visible(COL_ERA5, False, 1)
        set_col_visible(COL_ERA5, True, 398)
        set_col_z_offset(COL_ERA5, -5.0, 398)
        set_col_z_offset(COL_ERA5,  0.0, 445)

        # Continuous sweeping orbital camera across all 3 modern milestones
        key_cam(1,   ( 13.0, -24.0, 11.5), ( 0.0,  0.0,  3.5), lens=36.0)   # Qubbat Zamzam hero angle
        key_cam(150, (  7.5, -21.0,  9.0), ( 0.0,  0.0,  3.2), lens=38.0)   # Closer on arched pulley
        key_cam(235, ( -4.5, -24.5,  6.5), (-1.5,  0.0, -0.5), lens=36.0)   # 1964 Qubba gone -> expanded Mataf + basement cutaway!
        key_cam(380, (  6.0, -26.0,  7.5), ( 2.5,  0.0, -0.8), lens=34.0)   # Panning east toward pipeline path
        key_cam(480, ( 18.0, -34.0, 13.5), (12.0, -2.0,  1.2), lens=34.0)   # 2010 Kudai underground pipeline & bottling facility
        key_cam(603, ( 22.0, -32.0, 12.0), (13.5, -2.2,  1.5), lens=35.0)
        animate_water_rings(1, total_f)

    smooth_all_fcurves()
    live_progress(75, f"เริ่มเรนเดอร์แอนิเมชัน {SHOT} ({total_f} เฟรม @ 1080x1920)")
    bpy.ops.render.render(animation=True)
    live_progress(100, f"เรนเดอร์ {SHOT} เสร็จสมบูรณ์")
else:
    # ==========================================================================
    # BUILD MODE: Export GLB + Render 1080x1920 Hero Architectural Cutaway Preview
    # ==========================================================================
    live_progress(78, "ส่งออกโมเดล 3D Master (GLB) สำหรับ 3D Asset Vault")
    ext = os.path.splitext(out_file)[1].lower()
    if ext in [".glb", ".gltf"]:
        bpy.ops.export_scene.gltf(
            filepath=out_file,
            export_format="GLB" if ext == ".glb" else "GLTF_SEPARATE",
            use_visible=True,
        )
    else:
        bpy.ops.export_scene.gltf(filepath=out_file, export_format="GLB", use_visible=True)

    live_progress(88, "เรนเดอร์ภาพพรีวิว Master Cutaway 1080x1920 (EEVEE Next)")
    live_snapshot("มุมพรีวิว Master Cutaway")

    # Hero 9:16 architectural cutaway shot showing Kaaba + Mataf + 1964 Basement + 13.5m Sand + 30m Bedrock + 3 Fissures!
    CAM.location = (18.5, -56.0, 4.5)
    CAM_TGT.location = (-7.5, 0.0, -10.0)
    CAM.data.lens = 35.0

    scene.render.resolution_x = 1080
    scene.render.resolution_y = 1920
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = preview_file
    bpy.ops.render.render(write_still=True)

    live_progress(100, "สร้างฉาก Master 3D และภาพพรีวิวเสร็จสมบูรณ์")
    live_snapshot("เสร็จสมบูรณ์")
