#!/usr/bin/env python3
"""Generate all 10 photorealistic 2x2 asset sheets via Google Flow (0-credit Nano Banana)."""
import json
import os
import subprocess
import sys
import time

SESSION = "bv_sess_1798222316490_i72k"
PROJECT_URL = "https://flow.google.com/project/0fb8417b-6608-43a6-af28-f9b370ef9e1d"
RAW_DIR = "/home/dev/projects/iron-dominion/public/assets/raw"
os.makedirs(RAW_DIR, exist_ok=True)

STYLE_BLDG = (
    "Clean 2x2 grid of 4 distinct photorealistic AAA 3D isometric strategy game buildings on pure solid flat white #FFFFFF background, "
    "generously spaced apart with wide white margins between all 4 items, no borders, no grid lines, no text, no labels, no floor shadows, "
    "Unreal Engine 5 Age of Empires IV studio 3D render style, 40-degree 3/4 isometric camera, warm golden-hour sunlight: "
)

STYLE_UNIT = (
    "Clean 2x2 grid of 4 distinct photorealistic AAA 3D isometric strategy game war units on pure solid flat white #FFFFFF background, "
    "generously spaced apart with wide white margins between all 4 items, ALL SUBJECTS FACING FRONT-RIGHT, no borders, no grid lines, no text, no labels, no ground shadows, "
    "Unreal Engine 5 Total War Three Kingdoms / Age of Empires IV photorealistic 3D character and vehicle render quality, ultra-realistic human anatomy, armor, muscular horses, weathered steel: "
)

SHEETS = [
    ("sheet_base_1.png", STYLE_BLDG + (
        "TOP-LEFT: Arabian Sultanate sandstone citadel palace headquarters with gleaming turquoise-and-gold ribbed onion domes, slender carved minarets, Moorish arches. "
        "TOP-RIGHT: Advanced armored fusion power reactor building with octagonal titanium containment dome surrounded by glowing cyan-blue plasma energy rings and heavy cooling pylons. "
        "BOTTOM-LEFT: Heavy gold and ore refinery foundry building with stone-and-iron smelter, glowing molten gold furnace, ore unloading ramp, and stacked gleaming gold ingots. "
        "BOTTOM-RIGHT: Military garrison barracks training hall of fortified stone and dark timber with pitched tiled roof, weapon racks, stacked shields, archery target, red-gold banners."
    )),
    ("sheet_base_2.png", STYLE_BLDG + (
        "TOP-LEFT: Massive heavy armored war factory and siege foundry hangar with vaulted steel roof, open reinforced doors, overhead iron gantry crane, smokestacks. "
        "TOP-RIGHT: Strategic military radar and intelligence tower with fortified stone-and-steel command bastion topped by rotating brass-and-steel parabolic radar dish. "
        "BOTTOM-LEFT: Tactical armored helipad airfield with elevated reinforced concrete and steel landing deck, weathered gold H landing markings, small flight control shack, fuel barrels. "
        "BOTTOM-RIGHT: Grand imperial war academy and research laboratory with classical stone-and-brass domed observatory, rotating brass astrolabe, glowing cyan arcane coils, marble steps."
    )),
    ("sheet_base_3.png", STYLE_BLDG + (
        "TOP-LEFT: Colossal armored octagonal superweapon launch citadel silo monolith with glowing golden-orange energy core hatch in center and four towering conductor pylons. "
        "TOP-RIGHT: Strategic military oil well derrick with tall weathered riveted steel lattice tower, mechanical pumpjack beam, heavy pipes, and dark iron oil barrels at base. "
        "BOTTOM-LEFT: Compact heavy fortified cut-stone and iron castle wall block segment with thick masonry, crenellated battlements, iron bands, and arrow slit. "
        "BOTTOM-RIGHT: Wide reinforced stone-and-steel fortress siege artillery bastion mounting a massive long-barrel brass-and-steel howitzer cannon with stacked shells."
    )),
    ("sheet_turrets_1.png", STYLE_BLDG + (
        "TOP-LEFT: Tall elegant white marble and gilded gold Roman Solar Prism laser defense obelisk tower crowned with radiant glowing sky-blue crystal prism lens between golden arcs. "
        "TOP-RIGHT: Dark iron-and-stone Gothic Tesla lightning coil defense spire wrapped in gleaming copper induction rings and metal sphere crackling with blue-white electric arcs. "
        "BOTTOM-LEFT: Ornate tiered crimson-and-jade Chinese pagoda dragon fire defense watchtower topped with sculpted bronze dragon heads breathing glowing orange flame. "
        "BOTTOM-RIGHT: White stucco and gilded gold Ayutthaya Thai citadel defense bastion topped with twin ornate engraved golden-bronze royal cannons and naga finials."
    )),
    ("sheet_turrets_2.png", STYLE_BLDG + (
        "TOP-LEFT: Japanese Shogunate dark-timber and white-plaster yagura samurai watchtower on sloped stone fortress base with curved dark tiled roof and gun ports. "
        "TOP-RIGHT: Arabian Sultanate sandstone and turquoise-tiled minaret defense bastion crowned with ornate brass Greek-fire projector cauldron glowing with green-gold flame. "
        "BOTTOM-LEFT: Lush photorealistic golden-amber and crimson autumn maple forest tree with gnarled brown bark trunk and rich autumn leaf canopy. "
        "BOTTOM-RIGHT: Natural weathered gray-brown stratified granite mountain boulder rock cluster with realistic crevices and green moss tufts."
    )),
    ("sheet_troops_1.png", STYLE_UNIT + (
        "TOP-LEFT: Single photorealistic armored military combat siege engineer standing facing front-right in rugged leather-and-iron armor, brass goggles, tool satchel, holding heavy forged iron wrench. "
        "TOP-RIGHT: Single photorealistic elite stealth shadow assassin commando standing facing front-right in dark charcoal hooded cloak over lamellar armor holding precision sniper carbine and dagger. "
        "BOTTOM-LEFT: Single photorealistic heavily armored knight riding a muscular chestnut warhorse wearing steel-and-crimson barding charging front-right gripping steel war lance and shield. "
        "BOTTOM-RIGHT: Single photorealistic swift light cavalry outrider on a majestic white Arabian warhorse galloping front-right in leather-and-gold armor holding recurve war bow."
    )),
    ("sheet_troops_2.png", STYLE_UNIT + (
        "TOP-LEFT: Single photorealistic Takeda elite Japanese samurai general in crimson-lacquered o-yoroi armor and golden horned kabuto helmet riding a muscular black armored warhorse charging front-right with long yari spear. "
        "TOP-RIGHT: Single photorealistic elite Arabian Mamluk cavalryman in gilded chainmail and turquoise-and-gold turbaned helmet riding a dappled gray warhorse charging front-right raising curved scimitar and shield. "
        "BOTTOM-LEFT: Single photorealistic legendary Three Kingdoms Imperial Supreme Warlord General in ornate golden dragon armor and billowing crimson cape riding a majestic black-and-gold armored warhorse holding gilded dragon halberd front-right. "
        "BOTTOM-RIGHT: Photorealistic rich raw gold ore mineral outcrop of craggy dark granite rocks generously veined and studded with gleaming metallic gold nuggets."
    )),
    ("sheet_vehicles_1.png", STYLE_UNIT + (
        "TOP-LEFT: Photorealistic armored main battle tank facing front-right with olive-bronze and gunmetal sloped steel hull, caterpillar tracks, rotating turret with long rifled main cannon. "
        "TOP-RIGHT: Photorealistic super-heavy siege battle tank facing front-right with wide dark gunmetal and crimson-trimmed armored body, thick reactive armor skirts, oversized siege cannon turret. "
        "BOTTOM-LEFT: Photorealistic tracked self-propelled siege artillery vehicle facing front-right mounting a huge elevated long-barrel steel-and-brass howitzer cannon with recoil pistons. "
        "BOTTOM-RIGHT: Photorealistic sleek matte dark-steel tactical military attack gunship helicopter angled front-right with tinted cockpit canopy, stub wings with rocket pods, nose gun, main and tail rotors."
    )),
    ("sheet_vehicles_2.png", STYLE_UNIT + (
        "TOP-LEFT: Photorealistic Solar Imperium white-marble-and-gilded-gold tracked Prism Laser Tank facing front-right mounting a radiant glowing sky-blue crystal prism emitter turret. "
        "TOP-RIGHT: Photorealistic Crimson Syndicate Apocalypse mammoth super tank facing front-right with monstrous dark-steel and crimson quad tracks, twin massive main cannon barrels and missile pods. "
        "BOTTOM-LEFT: Photorealistic Jade Dynasty Zhuge armored dark-timber, bronze, and crimson war vehicle facing front-right mounting a sculpted bronze dragon-head multi-tube fire-rocket battery. "
        "BOTTOM-RIGHT: Photorealistic glowing azure energy crystal ore cluster of jagged dark obsidian rocks bursting with radiant translucent cyan-blue faceted crystals."
    )),
    ("sheet_terrain_1.png", (
        "Clean 2x2 grid of 4 square top-down flat seamless photorealistic ground texture swatches for an RTS game map, strictly flat overhead 90-degree orthographic view, even soft lighting, no buildings, no characters, no text, no labels, separated by thin white space: "
        "TOP-LEFT: Lush natural green meadow grass blades and tiny clover terrain texture. "
        "TOP-RIGHT: Ancient worn imperial cobblestone and packed warm brown earth road texture. "
        "BOTTOM-LEFT: Rugged gray-brown highland mountain rock and mossy cliff stone ground texture. "
        "BOTTOM-RIGHT: Natural golden-tan desert sand ripples and arid cracked earth texture."
    )),
]

def run_one(filename, prompt):
    out_path = os.path.join(RAW_DIR, filename)
    if os.path.exists(out_path) and os.path.getsize(out_path) > 30000:
        print(f"[SKIP] {filename} already exists", flush=True)
        return True
    cmd = [
        "/home/dev/.local/bin/google-flow", "generate", prompt,
        "--session", SESSION,
        "--project-url", PROJECT_URL,
        "--aspect", "1:1",
        "-o", out_path,
        "--compact",
    ]
    for attempt in range(2):
        t0 = time.time()
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=150)
        elapsed = time.time() - t0
        if p.returncode == 0 and os.path.exists(out_path) and os.path.getsize(out_path) > 20000:
            print(f"[OK] {filename} ({os.path.getsize(out_path)//1024} KB, {elapsed:.1f}s)", flush=True)
            return True
        if p.returncode == 2:
            print(f"[HANDOFF/PAUSED] {filename}: {p.stdout} {p.stderr}", flush=True)
            sys.exit(2)
        print(f"[RETRY {attempt+1}] {filename} rc={p.returncode}: {p.stdout[-300:]} {p.stderr[-300:]}", flush=True)
        time.sleep(3)
    return False

if __name__ == "__main__":
    ok_count = 0
    for fn, pr in SHEETS:
        if run_one(fn, pr):
            ok_count += 1
    print(f"DONE: {ok_count}/{len(SHEETS)} sheets ready", flush=True)
    sys.exit(0 if ok_count == len(SHEETS) else 1)
