/**
 * look-50 — Muhasabah Cutout (กระดาษตัดส่องใจ)
 * Disciplined 5-color slate-indigo & warm-parchment papercut palette.
 */
export const C = {
  // Backdrop slate-indigo twilight paper
  skyTop: '#545A7E',
  sky: '#5B6185',
  skyDeep: '#4F5579',
  floor: '#4B5175',
  floorLine: '#666C92',

  // Soft layered paper clouds
  cloudBack: '#61678C',
  cloudFront: '#6A7096',

  // Primary structural deep plum-indigo (ink, robes, frames, shelves)
  plum: '#443B69',
  plumDark: '#352D54',
  plumSoft: '#53497A',

  // Secondary muted lavender-blue (inner screens, shadow silhouettes, other heart)
  lavender: '#7E84A8',
  lavenderSoft: '#969CBE',
  lavenderPale: '#B4B9D4',

  // Warm torn parchment paper (subtitle strip, polaroids, cards, speech bubbles)
  cream: '#ECE9CF',
  creamWarm: '#F3F0D9',
  creamShade: '#DCD8BC',

  // Soft honey gold (heart of self, sticky notes, mirror frame, dawn sparks)
  gold: '#ECC96D',
  goldBright: '#F5DA8A',
  goldDeep: '#D6AE4B',

  // Translucent masking tape & gentle muted alert coral
  tape: 'rgba(238, 235, 214, 0.58)',
  tapeEdge: 'rgba(255, 253, 240, 0.35)',
  coral: '#D87A61',

  // Unified paper drop shadow
  shadowFilter: 'drop-shadow(3px 7px 9px rgba(24, 20, 44, 0.32))',
  shadowSoft: 'drop-shadow(2px 4px 6px rgba(24, 20, 44, 0.24))',
  shadowDeep: 'drop-shadow(5px 12px 16px rgba(20, 16, 38, 0.38))',
} as const;

export const STAGE_W = 1080;
export const STAGE_H = 1920;
