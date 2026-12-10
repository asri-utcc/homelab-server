/**
 * look-49 "Paper Parable" palette — muted vintage poster tones measured from the reference reel.
 * Everything sits under a warm paper wash (PaperGrade), so keep fills desaturated; never pure white/black.
 */
export const P = {
  // skies
  skyDay: ['#B9CDD0', '#D6DCD3'],
  skyGold: ['#E2B97E', '#F1D6A4'],
  skyStorm: ['#5E6B73', '#8C979A'],
  skyNight: ['#2E355A', '#5B5A7E'],
  skyDawn: ['#9DB9C2', '#F0C78E'],
  cloud: '#EFE6D4',
  cloudShade: '#DCD0BA',
  sun: '#FFE2A6',
  // land
  mountain: '#A6A891',
  mountainFar: '#BDBBA6',
  grass: '#82A452',
  grassDark: '#6F9045',
  path: '#D9BC8E',
  earth: '#8C5D38',
  earthDeep: '#7A4E2E',
  pebble: '#6F4527',
  asphalt: '#6C6863',
  asphaltTop: '#7F7A73',
  wood: '#9C6A43',
  woodDark: '#7D5233',
  // sea
  sea: '#3F7E99',
  seaDeep: '#2F6680',
  seaStorm: '#38596A',
  waveLine: '#CFE2E3',
  // city
  tower: ['#C9BFAE', '#B9B1A2', '#D3CBBB', '#A9A598', '#BFB8AA'],
  towerDusk: ['#8E8A93', '#9C96A0', '#7F7C88', '#A6A0A6'],
  window: '#8C9AA0',
  windowLit: '#F2D79B',
  // everyman
  thobe: '#ECE8DE',
  thobeShade: '#D2CDC0',
  skin: '#B97B4D',
  skinShade: '#A0663D',
  hair: '#2A211C',
  pants: '#7E8189',
  pantsShade: '#6C6F77',
  shoe: '#7A3B22',
  // text
  caption: '#FFFDF6',
  accent: '#FFE2A6',
} as const;

export type Gradient = readonly [string, string];
