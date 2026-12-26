// Sprite key mapping shared by the isometric renderer (assets/iso/<key>.webp) and the HUD
// build/train cards (assets/sprites/<key>.webp full-frame icons).
const SPRITE_BASE = 'assets/sprites/';

// Exact mapping from building type (+ optional faction for HQ) -> photorealistic sprite filename
export function getBuildingSpriteKey(type, factionId = 'siam') {
  if (type === 'hq') {
    const valid = ['siam', 'jade', 'solar', 'crimson', 'shogun', 'sultan'];
    const f = valid.includes(factionId) ? factionId : 'siam';
    return `bld_hq_${f}`;
  }
  const map = {
    power: 'bld_power',
    reactor: 'bld_reactor',
    refinery: 'bld_refinery',
    barracks: 'bld_barracks',
    factory: 'bld_factory',
    radar: 'bld_radar',
    helipad: 'bld_helipad',
    tech_center: 'bld_tech_center',
    superweapon: 'bld_superweapon',
    oil_derrick: 'bld_oil_derrick',
    wall: 'bld_wall',
    gate: 'bld_gate',
    pillbox: 'bld_pillbox',
    sam_turret: 'bld_sam_turret',
    howitzer: 'bld_howitzer',
    prism_tower: 'bld_prism_tower',
    tesla_coil: 'bld_tesla_coil',
    flame_tower: 'bld_flame_tower',
    naga_cannon: 'bld_naga_cannon',
    shogun_tower: 'bld_shogun_tower',
    siphon_tower: 'bld_siphon_tower'
  };
  return map[type] || 'bld_barracks';
}

export function getUnitSpriteKey(type, factionId = 'siam', isHero = false) {
  if (type === 'hero' || isHero) {
    if (factionId === 'siam') return 'unit_war_elephant';
    if (factionId === 'shogun') return 'unit_samurai_cavalry';
    if (factionId === 'sultan') return 'unit_mamluk_cavalry';
    return 'unit_hero_horse';
  }
  const map = {
    rifle: 'unit_rifle',
    rocket: 'unit_rocket',
    engineer: 'unit_engineer',
    commando: 'unit_commando',
    cavalry: 'unit_cavalry',
    scout: 'unit_scout',
    harvester: 'unit_harvester',
    tank: 'unit_tank',
    heavy_tank: 'unit_heavy_tank',
    artillery: 'unit_artillery',
    chopper: 'unit_chopper',
    war_elephant: 'unit_war_elephant',
    prism_tank: 'unit_prism_tank',
    apocalypse_tank: 'unit_apocalypse_tank',
    zhuge_rocket: 'unit_zhuge_rocket',
    samurai_cavalry: 'unit_samurai_cavalry',
    mamluk_cavalry: 'unit_mamluk_cavalry'
  };
  return map[type] || 'unit_rifle';
}

export function getBuildingIconUrl(type, factionId = 'siam') {
  return `${SPRITE_BASE}${getBuildingSpriteKey(type, factionId)}.webp`;
}

export function getUnitIconUrl(type, factionId = 'siam', isHero = false) {
  return `${SPRITE_BASE}${getUnitSpriteKey(type, factionId, isHero)}.webp`;
}

