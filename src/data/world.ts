import type { FlightChallenge, StartLocation, TimeOfDay } from '../types';

export interface TimePreset {
  id: TimeOfDay;
  label: string;
  description: string;
  sunDir: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  fogColor: string;
  fogDensity: number;
  skyZenith: string;
  skyMid: string;
  skyHorizon: string;
  sunDiscColor: string;
  starIntensity: number;
  waterShallow: string;
  waterDeep: string;
  satTint: string;
  satNightGlow: number;
  windowEmissive: number;
  streetEmissive: number;
  beaconIntensity: number;
  exposure: number;
}

export const TIME_PRESETS: Record<TimeOfDay, TimePreset> = {
  dawn: {
    id: 'dawn',
    label: 'Dawn',
    description: 'Pastel horizon mist & calm Gulf reflections',
    sunDir: [0.78, 0.24, -0.56],
    sunColor: '#ffc896',
    sunIntensity: 2.35,
    hemiSky: '#c4d4ee',
    hemiGround: '#c49d7e',
    hemiIntensity: 1.12,
    fogColor: '#dfbda8',
    fogDensity: 0.00009,
    skyZenith: '#335a92',
    skyMid: '#94a2c8',
    skyHorizon: '#f2c5a2',
    sunDiscColor: '#ffe7c4',
    starIntensity: 0.08,
    waterShallow: '#279aa3',
    waterDeep: '#1a4969',
    satTint: '#e8d0c0',
    satNightGlow: 0.2,
    windowEmissive: 0.45,
    streetEmissive: 0.55,
    beaconIntensity: 1.3,
    exposure: 1.06,
  },
  noon: {
    id: 'noon',
    label: 'Noon',
    description: 'Crisp Arabian sun & turquoise Gulf shallows',
    sunDir: [-0.32, 0.84, 0.42],
    sunColor: '#fff6e3',
    sunIntensity: 3.15,
    hemiSky: '#9ed2ff',
    hemiGround: '#dfc49c',
    hemiIntensity: 1.25,
    fogColor: '#c4dced',
    fogDensity: 0.000068,
    skyZenith: '#1a5fb0',
    skyMid: '#64a8e0',
    skyHorizon: '#deedf5',
    sunDiscColor: '#fffdf2',
    starIntensity: 0.0,
    waterShallow: '#1faec0',
    waterDeep: '#0d4e7a',
    satTint: '#d8d8d4',
    satNightGlow: 0.0,
    windowEmissive: 0.05,
    streetEmissive: 0.0,
    beaconIntensity: 0.45,
    exposure: 1.0,
  },
  dusk: {
    id: 'dusk',
    label: 'Dusk',
    description: 'Golden amber twilight & glowing Doha spires',
    sunDir: [-0.82, 0.16, -0.44],
    sunColor: '#ff9048',
    sunIntensity: 2.55,
    hemiSky: '#6b6599',
    hemiGround: '#684439',
    hemiIntensity: 0.94,
    fogColor: '#7a525c',
    fogDensity: 0.000095,
    skyZenith: '#152242',
    skyMid: '#6d476c',
    skyHorizon: '#ee8e4c',
    sunDiscColor: '#ffbe6e',
    starIntensity: 0.42,
    waterShallow: '#1b6e78',
    waterDeep: '#0f2745',
    satTint: '#8e737c',
    satNightGlow: 0.72,
    windowEmissive: 1.55,
    streetEmissive: 1.5,
    beaconIntensity: 2.0,
    exposure: 1.12,
  },
  night: {
    id: 'night',
    label: 'Night',
    description: 'Constellation skyline & illuminated runways',
    sunDir: [0.42, 0.54, -0.7],
    sunColor: '#86aee6',
    sunIntensity: 0.88,
    hemiSky: '#263c6b',
    hemiGround: '#1b2030',
    hemiIntensity: 0.7,
    fogColor: '#0c1629',
    fogDensity: 0.000098,
    skyZenith: '#040812',
    skyMid: '#0b1830',
    skyHorizon: '#1d2d4a',
    sunDiscColor: '#dbe8ff',
    starIntensity: 1.0,
    waterShallow: '#0c3447',
    waterDeep: '#051222',
    satTint: '#2b3952',
    satNightGlow: 1.35,
    windowEmissive: 2.6,
    streetEmissive: 2.2,
    beaconIntensity: 3.0,
    exposure: 1.22,
  },
};

export const TIME_OPTIONS: TimeOfDay[] = ['dawn', 'noon', 'dusk', 'night'];

/**
 * Exact Web Mercator projection matching stitched real Esri World Imagery
 * satellite tiles at zoom 13 (x: 5264..5271, y: 3496..3503) in public/tiles/.
 * Scale: 1 world unit = 3.0 real meters.
 */
export const GEO_CONFIG = {
  zoom: 14,
  tileXStart: 10528,
  tileXEnd: 10543,
  tileYStart: 6992,
  tileYEnd: 7007,
  tileSize: 256,
  worldW: 11791.7,
  worldH: 11709.1,
  scale: 1 / 3.0,
  n: 16384,
};

const _X0 = GEO_CONFIG.tileXStart / GEO_CONFIG.n;
const _Y0 = GEO_CONFIG.tileYStart / GEO_CONFIG.n;
const _X1 = (GEO_CONFIG.tileXEnd + 1) / GEO_CONFIG.n;
const _Y1 = (GEO_CONFIG.tileYEnd + 1) / GEO_CONFIG.n;
const _CX = (_X0 + _X1) * 0.5;
const _CY = (_Y0 + _Y1) * 0.5;

export function latLonToWorld(lat: number, lon: number): [number, number] {
  const mx = (lon + 180) / 360;
  const latR = (lat * Math.PI) / 180;
  const my = (1 - Math.asinh(Math.tan(latR)) / Math.PI) / 2;
  return [
    ((mx - _CX) / (_X1 - _X0)) * GEO_CONFIG.worldW,
    ((my - _CY) / (_Y1 - _Y0)) * GEO_CONFIG.worldH,
  ];
}

export function worldToTile(wx: number, wz: number, zoom: number): [number, number] {
  const n = Math.pow(2, zoom);
  const mx = _CX + (wx / GEO_CONFIG.worldW) * (_X1 - _X0);
  const my = _CY + (wz / GEO_CONFIG.worldH) * (_Y1 - _Y0);
  return [Math.floor(mx * n), Math.floor(my * n)];
}

export function tileToWorldBounds(zoom: number, tx: number, ty: number): {
  centerX: number;
  centerZ: number;
  width: number;
  depth: number;
} {
  const n = Math.pow(2, zoom);
  const mx0 = tx / n;
  const mx1 = (tx + 1) / n;
  const my0 = ty / n;
  const my1 = (ty + 1) / n;
  const x0 = ((mx0 - _CX) / (_X1 - _X0)) * GEO_CONFIG.worldW;
  const x1 = ((mx1 - _CX) / (_X1 - _X0)) * GEO_CONFIG.worldW;
  const z0 = ((my0 - _CY) / (_Y1 - _Y0)) * GEO_CONFIG.worldH;
  const z1 = ((my1 - _CY) / (_Y1 - _Y0)) * GEO_CONFIG.worldH;
  return {
    centerX: (x0 + x1) * 0.5,
    centerZ: (z0 + z1) * 0.5,
    width: x1 - x0,
    depth: z1 - z0,
  };
}

export interface RunwayDef {
  id: '34R' | '34L';
  centerX: number;
  centerZ: number;
  southX: number;
  southZ: number;
  northX: number;
  northZ: number;
  dirX: number; // unit vector pointing from south threshold toward north (heading ~338.14°)
  dirZ: number;
  length: number;
  width: number;
  elevation: number;
  headingDeg: number; // compass heading from south to north
  headingRad: number; // Three.js rotation.y aligning local -Z along runway direction
}

function buildRunwayFromGps(
  id: '34R' | '34L',
  southLat: number,
  southLon: number,
  northLat: number,
  northLon: number,
  width = 22
): RunwayDef {
  const [southX, southZ] = latLonToWorld(southLat, southLon);
  const [northX, northZ] = latLonToWorld(northLat, northLon);
  const dx = northX - southX;
  const dz = northZ - southZ;
  const length = Math.hypot(dx, dz);
  const dirX = dx / length;
  const dirZ = dz / length;
  const headingDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  // In Three.js right-hand coords, forward -Z rotated by +theta around +Y becomes (-sin(theta), 0, -cos(theta))
  const headingRad = Math.atan2(-dirX, -dirZ);
  return {
    id,
    centerX: (southX + northX) * 0.5,
    centerZ: (southZ + northZ) * 0.5,
    southX,
    southZ,
    northX,
    northZ,
    dirX,
    dirZ,
    length,
    width,
    elevation: 0.48,
    headingDeg,
    headingRad,
  };
}

// Exact OpenStreetMap GPS coordinates for Hamad International Airport parallel runways
export const HAMAD_RUNWAY = buildRunwayFromGps(
  '34R',
  25.2554639,
  51.626784,
  25.2960631,
  51.6089012,
  22
);

export const HAMAD_RUNWAY_L = buildRunwayFromGps(
  '34L',
  25.2553263,
  51.6054424,
  25.2909262,
  51.5897598,
  22
);

/** Returns a world [x, z] at distance `s` forward from Runway 34R south threshold (negative = final approach). */
function along34R(s: number, lateral = 0): [number, number] {
  const rightX = -HAMAD_RUNWAY.dirZ;
  const rightZ = HAMAD_RUNWAY.dirX;
  return [
    HAMAD_RUNWAY.southX + HAMAD_RUNWAY.dirX * s + rightX * lateral,
    HAMAD_RUNWAY.southZ + HAMAD_RUNWAY.dirZ * s + rightZ * lateral,
  ];
}

// Exact GPS-aligned real Doha landmark positions
export const LANDMARKS = {
  burjDoha: latLonToWorld(25.31743, 51.52835),
  tornado: latLonToWorld(25.31929, 51.52798),
  palm1: latLonToWorld(25.3183, 51.52614),
  palm2: latLonToWorld(25.3183, 51.52739),
  alBidda: latLonToWorld(25.31639, 51.52621),
  wtcDoha: latLonToWorld(25.31692, 51.52719),
  sheraton: latLonToWorld(25.3204, 51.5315),
  cityCenter: latLonToWorld(25.32476, 51.53031),
  mia: latLonToWorld(25.29554, 51.5394),
  nmoq: latLonToWorld(25.28791, 51.5492),
  oldPort: latLonToWorld(25.294, 51.552),
  fanar: latLonToWorld(25.28898, 51.53566),
  souqWaqif: latLonToWorld(25.28652, 51.53625),
  theTorch: latLonToWorld(25.26252, 51.44475),
  khalifaStadium: latLonToWorld(25.26365, 51.44829),
  villaggio: latLonToWorld(25.25971, 51.44242),
  mallOfQatar: latLonToWorld(25.32666, 51.34988),
  dfc: latLonToWorld(25.38575, 51.44165),
  kataraVillage: latLonToWorld(25.36, 51.5255),
  thePearl: latLonToWorld(25.3712, 51.5515),
  kataraTowers: latLonToWorld(25.38942, 51.53125),
  placeVendome: latLonToWorld(25.40444, 51.52054),
  lusailStadium: latLonToWorld(25.42079, 51.49038),
  qetaifanTower: latLonToWorld(25.43149, 51.52914),
  hamadTerminal: latLonToWorld(25.26128, 51.61349),
  hamadAtc: latLonToWorld(25.27479, 51.60912),
  dohaBay: latLonToWorld(25.308, 51.542),
  stadium974: latLonToWorld(25.2889, 51.5665),
  alThumamaStadium: latLonToWorld(25.2352, 51.5322),
  alJanoubStadium: latLonToWorld(25.1598, 51.5742),
  educationCityStadium: latLonToWorld(25.3108, 51.4244),
  ahmadBinAliStadium: latLonToWorld(25.3298, 51.3424),
  msheireb: latLonToWorld(25.2856, 51.5256),
  alSadd: latLonToWorld(25.2832, 51.4988),
  alGharafa: latLonToWorld(25.3672, 51.4545),
  alWakrah: latLonToWorld(25.1715, 51.6032),
  alRayyan: latLonToWorld(25.2919, 51.4245),
  educationCity: latLonToWorld(25.313, 51.434),
  westBayCenter: latLonToWorld(25.3185, 51.5275),
};

export interface LandmarkPoi {
  id: string;
  name: string;
  category: 'stadium' | 'tower' | 'landmark' | 'mall' | 'airport' | 'island' | 'city';
  x: number;
  y: number;
  z: number;
}

export const LANDMARK_POIS: LandmarkPoi[] = [
  // Towers & Skyline
  { id: 'burj_doha', name: 'Burj Doha', category: 'tower', x: LANDMARKS.burjDoha[0], y: 120, z: LANDMARKS.burjDoha[1] },
  { id: 'tornado', name: 'Tornado Tower', category: 'tower', x: LANDMARKS.tornado[0], y: 108, z: LANDMARKS.tornado[1] },
  { id: 'palm_towers', name: 'Palm Towers', category: 'tower', x: LANDMARKS.palm1[0], y: 112, z: LANDMARKS.palm1[1] },
  { id: 'al_bidda', name: 'Al Bidda Tower', category: 'tower', x: LANDMARKS.alBidda[0], y: 105, z: LANDMARKS.alBidda[1] },
  { id: 'wtc_doha', name: 'WTC Doha', category: 'tower', x: LANDMARKS.wtcDoha[0], y: 114, z: LANDMARKS.wtcDoha[1] },
  { id: 'katara_towers', name: 'Katara Towers', category: 'tower', x: LANDMARKS.kataraTowers[0], y: 122, z: LANDMARKS.kataraTowers[1] },
  { id: 'the_torch', name: 'The Torch Doha', category: 'tower', x: LANDMARKS.theTorch[0], y: 128, z: LANDMARKS.theTorch[1] },
  { id: 'qetaifan_tower', name: 'Qetaifan Icon Tower', category: 'tower', x: LANDMARKS.qetaifanTower[0], y: 98, z: LANDMARKS.qetaifanTower[1] },
  // World Cup Stadiums
  { id: 'lusail_stadium', name: 'Lusail Stadium', category: 'stadium', x: LANDMARKS.lusailStadium[0], y: 68, z: LANDMARKS.lusailStadium[1] },
  { id: 'khalifa_stadium', name: 'Khalifa Int’l Stadium', category: 'stadium', x: LANDMARKS.khalifaStadium[0], y: 64, z: LANDMARKS.khalifaStadium[1] },
  { id: 'stadium_974', name: 'Stadium 974', category: 'stadium', x: LANDMARKS.stadium974[0], y: 58, z: LANDMARKS.stadium974[1] },
  { id: 'ed_city_stadium', name: 'Education City Stadium', category: 'stadium', x: LANDMARKS.educationCityStadium[0], y: 60, z: LANDMARKS.educationCityStadium[1] },
  { id: 'al_thumama', name: 'Al Thumama Stadium', category: 'stadium', x: LANDMARKS.alThumamaStadium[0], y: 58, z: LANDMARKS.alThumamaStadium[1] },
  { id: 'al_janoub', name: 'Al Janoub Stadium', category: 'stadium', x: LANDMARKS.alJanoubStadium[0], y: 58, z: LANDMARKS.alJanoubStadium[1] },
  { id: 'ahmad_bin_ali', name: 'Ahmad bin Ali Stadium', category: 'stadium', x: LANDMARKS.ahmadBinAliStadium[0], y: 60, z: LANDMARKS.ahmadBinAliStadium[1] },
  // Iconic Landmarks, Museums & Cultural
  { id: 'mia', name: 'Museum of Islamic Art', category: 'landmark', x: LANDMARKS.mia[0], y: 54, z: LANDMARKS.mia[1] },
  { id: 'nmoq', name: 'National Museum (Desert Rose)', category: 'landmark', x: LANDMARKS.nmoq[0], y: 54, z: LANDMARKS.nmoq[1] },
  { id: 'sheraton', name: 'Sheraton Grand Doha', category: 'landmark', x: LANDMARKS.sheraton[0], y: 58, z: LANDMARKS.sheraton[1] },
  { id: 'fanar', name: 'Fanar Islamic Center', category: 'landmark', x: LANDMARKS.fanar[0], y: 60, z: LANDMARKS.fanar[1] },
  { id: 'souq_waqif', name: 'Souq Waqif', category: 'landmark', x: LANDMARKS.souqWaqif[0], y: 42, z: LANDMARKS.souqWaqif[1] },
  { id: 'katara', name: 'Katara Cultural Village', category: 'landmark', x: LANDMARKS.kataraVillage[0], y: 46, z: LANDMARKS.kataraVillage[1] },
  { id: 'old_port', name: 'Old Doha Port', category: 'landmark', x: LANDMARKS.oldPort[0], y: 42, z: LANDMARKS.oldPort[1] },
  // Malls & Islands
  { id: 'place_vendome', name: 'Place Vendôme Mall', category: 'mall', x: LANDMARKS.placeVendome[0], y: 56, z: LANDMARKS.placeVendome[1] },
  { id: 'villaggio', name: 'Villaggio Mall', category: 'mall', x: LANDMARKS.villaggio[0], y: 46, z: LANDMARKS.villaggio[1] },
  { id: 'city_center', name: 'City Center Doha', category: 'mall', x: LANDMARKS.cityCenter[0], y: 54, z: LANDMARKS.cityCenter[1] },
  { id: 'mall_of_qatar', name: 'Mall of Qatar', category: 'mall', x: LANDMARKS.mallOfQatar[0], y: 54, z: LANDMARKS.mallOfQatar[1] },
  { id: 'dfc', name: 'Doha Festival City', category: 'mall', x: LANDMARKS.dfc[0], y: 52, z: LANDMARKS.dfc[1] },
  { id: 'the_pearl', name: 'The Pearl-Qatar', category: 'island', x: LANDMARKS.thePearl[0], y: 60, z: LANDMARKS.thePearl[1] },
  { id: 'hamad_atc', name: 'Hamad ATC Tower', category: 'airport', x: LANDMARKS.hamadAtc[0], y: 66, z: LANDMARKS.hamadAtc[1] },
  { id: 'hamad_terminal', name: 'Hamad Int’l Airport', category: 'airport', x: LANDMARKS.hamadTerminal[0], y: 52, z: LANDMARKS.hamadTerminal[1] },
];

const _spawn34R = along34R(125);
const _rFinal = along34R(-220);
const _rOuter = along34R(-640);
const _rDownwind = along34R(-1100);
const _rApproachStart = along34R(-1420);

export const HAMAD_APPROACH_START: [number, number, number] = [
  _rApproachStart[0],
  238,
  _rApproachStart[1],
];

export const START_LOCATIONS: StartLocation[] = [
  {
    id: 'hamad_runway',
    name: 'Hamad Runway 34R',
    subtitle: 'Full takeoff roll toward Doha Bay',
    position: [_spawn34R[0], HAMAD_RUNWAY.elevation + 2.1, _spawn34R[1]],
    headingDeg: Math.round(HAMAD_RUNWAY.headingDeg),
    initialSpeedKts: 0,
    onGround: true,
  },
  {
    id: 'west_bay',
    name: 'West Bay Skyline',
    subtitle: 'Sweep across Doha Bay past Sheraton & Burj Doha',
    position: [LANDMARKS.dohaBay[0] + 240, 128, LANDMARKS.dohaBay[1] + 80],
    headingDeg: 312,
    initialSpeedKts: 280,
    onGround: false,
  },
  {
    id: 'corniche',
    name: 'Doha Corniche',
    subtitle: 'Low scenic pass past MIA, Desert Rose & Fanar',
    position: [LANDMARKS.nmoq[0] + 180, 74, LANDMARKS.nmoq[1] + 220],
    headingDeg: 325,
    initialSpeedKts: 220,
    onGround: false,
  },
  {
    id: 'the_pearl',
    name: 'The Pearl Marina',
    subtitle: 'Lagoon approach over the real island harbors',
    position: [LANDMARKS.thePearl[0] + 540, 118, LANDMARKS.thePearl[1] + 260],
    headingDeg: 295,
    initialSpeedKts: 250,
    onGround: false,
  },
  {
    id: 'lusail',
    name: 'Lusail Corridor',
    subtitle: 'High-speed line past Katara Towers & Stadium',
    position: [LANDMARKS.lusailStadium[0] + 260, 160, LANDMARKS.lusailStadium[1] - 420],
    headingDeg: 148,
    initialSpeedKts: 310,
    onGround: false,
  },
  {
    id: 'place_vendome',
    name: 'Place Vendôme Mall',
    subtitle: 'Low pass over the Lusail canal palace & Qetaifan Island',
    position: [LANDMARKS.placeVendome[0] + 420, 108, LANDMARKS.placeVendome[1] - 280],
    headingDeg: 228,
    initialSpeedKts: 240,
    onGround: false,
  },
  {
    id: 'villaggio',
    name: 'Villaggio & Aspire',
    subtitle: 'Glide past the Venetian mall, Torch Doha & Khalifa Stadium',
    position: [LANDMARKS.villaggio[0] + 560, 122, LANDMARKS.villaggio[1] + 320],
    headingDeg: 298,
    initialSpeedKts: 240,
    onGround: false,
  },
  {
    id: 'mall_of_qatar',
    name: 'Mall of Qatar',
    subtitle: 'Sweep over Al Rayyan villas and the grand dome mall',
    position: [LANDMARKS.mallOfQatar[0] + 480, 126, LANDMARKS.mallOfQatar[1] + 280],
    headingDeg: 306,
    initialSpeedKts: 250,
    onGround: false,
  },
];

export const FLIGHT_CHALLENGES: FlightChallenge[] = [
  {
    id: 'doha_skyline_tour',
    title: 'Doha Skyline Tour',
    subtitle: '6 gates · Desert Rose to The Pearl',
    type: 'flyover',
    rings: [
      { id: 'r1', label: 'Desert Rose', position: [LANDMARKS.nmoq[0], 92, LANDMARKS.nmoq[1]], radius: 56, headingDeg: 325 },
      { id: 'r2', label: 'MIA Peninsula', position: [LANDMARKS.mia[0] + 60, 96, LANDMARKS.mia[1]], radius: 54, headingDeg: 335 },
      { id: 'r3', label: 'Doha Bay', position: [LANDMARKS.dohaBay[0], 108, LANDMARKS.dohaBay[1]], radius: 56, headingDeg: 325 },
      { id: 'r4', label: 'Burj Doha', position: [LANDMARKS.burjDoha[0] + 150, 132, LANDMARKS.burjDoha[1]], radius: 56, headingDeg: 350 },
      { id: 'r5', label: 'Katara Shore', position: [LANDMARKS.kataraVillage[0] + 120, 118, LANDMARKS.kataraVillage[1]], radius: 56, headingDeg: 28 },
      { id: 'r6', label: 'Pearl Marina', position: [LANDMARKS.thePearl[0], 124, LANDMARKS.thePearl[1]], radius: 60, headingDeg: 45 },
    ],
  },
  {
    id: 'lusail_sprint',
    title: 'Lusail Speed Run',
    subtitle: '5 gates · Supersonic corridor',
    type: 'canyon',
    recommendedClass: 'military',
    rings: [
      { id: 'l1', label: 'West Bay Crown', position: [LANDMARKS.westBayCenter[0] + 180, 158, LANDMARKS.westBayCenter[1]], radius: 56, headingDeg: 0 },
      { id: 'l2', label: 'Katara Coast', position: [LANDMARKS.kataraVillage[0] + 90, 138, LANDMARKS.kataraVillage[1]], radius: 56, headingDeg: 10 },
      { id: 'l3', label: 'Katara Towers', position: [LANDMARKS.kataraTowers[0], 145, LANDMARKS.kataraTowers[1]], radius: 58, headingDeg: 335 },
      { id: 'l4', label: 'Place Vendôme', position: [LANDMARKS.placeVendome[0], 130, LANDMARKS.placeVendome[1]], radius: 56, headingDeg: 245 },
      { id: 'l5', label: 'Lusail Stadium', position: [LANDMARKS.lusailStadium[0], 148, LANDMARKS.lusailStadium[1]], radius: 62, headingDeg: 240 },
    ],
  },
  {
    id: 'hamad_approach',
    title: 'Hamad 34R Approach',
    subtitle: '4 gates · Align & touch down',
    type: 'touch_and_go',
    recommendedClass: 'commercial',
    rings: [
      { id: 'h1', label: 'Final Inbound', position: [_rDownwind[0], 195, _rDownwind[1]], radius: 64, headingDeg: Math.round(HAMAD_RUNWAY.headingDeg) },
      { id: 'h2', label: 'Outer Marker', position: [_rOuter[0], 118, _rOuter[1]], radius: 56, headingDeg: Math.round(HAMAD_RUNWAY.headingDeg) },
      { id: 'h3', label: 'Final Gate', position: [_rFinal[0], 56, _rFinal[1]], radius: 48, headingDeg: Math.round(HAMAD_RUNWAY.headingDeg) },
      { id: 'h4', label: 'Threshold 34R', position: [HAMAD_RUNWAY.southX, 24, HAMAD_RUNWAY.southZ], radius: 42, headingDeg: Math.round(HAMAD_RUNWAY.headingDeg) },
    ],
  },
  {
    id: 'world_cup_stadiums',
    title: 'World Cup Stadiums',
    subtitle: '5 gates · Stadium 974 to Lusail Stadium',
    type: 'flyover',
    rings: [
      { id: 's1', label: 'Stadium 974', position: [LANDMARKS.stadium974[0], 112, LANDMARKS.stadium974[1]], radius: 60, headingDeg: 255 },
      { id: 's2', label: 'Khalifa Int’l', position: [LANDMARKS.khalifaStadium[0], 128, LANDMARKS.khalifaStadium[1]], radius: 60, headingDeg: 325 },
      { id: 's3', label: 'Education City', position: [LANDMARKS.educationCityStadium[0], 124, LANDMARKS.educationCityStadium[1]], radius: 62, headingDeg: 315 },
      { id: 's4', label: 'Ahmad bin Ali', position: [LANDMARKS.ahmadBinAliStadium[0], 122, LANDMARKS.ahmadBinAliStadium[1]], radius: 64, headingDeg: 55 },
      { id: 's5', label: 'Lusail Stadium', position: [LANDMARKS.lusailStadium[0], 138, LANDMARKS.lusailStadium[1]], radius: 66, headingDeg: 90 },
    ],
  },
  {
    id: 'west_bay_slalom',
    title: 'Tower Slalom Run',
    subtitle: '5 gates · Buzz Doha’s iconic skyscrapers',
    type: 'canyon',
    recommendedClass: 'special',
    rings: [
      { id: 't1', label: 'MIA Gate', position: [LANDMARKS.mia[0] + 65, 92, LANDMARKS.mia[1]], radius: 52, headingDeg: 332 },
      { id: 't2', label: 'Sheraton', position: [LANDMARKS.sheraton[0] + 95, 118, LANDMARKS.sheraton[1]], radius: 52, headingDeg: 300 },
      { id: 't3', label: 'Burj Doha', position: [LANDMARKS.burjDoha[0] + 120, 145, LANDMARKS.burjDoha[1]], radius: 52, headingDeg: 345 },
      { id: 't4', label: 'Tornado Tower', position: [LANDMARKS.tornado[0] + 110, 138, LANDMARKS.tornado[1]], radius: 52, headingDeg: 10 },
      { id: 't5', label: 'Katara Towers', position: [LANDMARKS.kataraTowers[0], 150, LANDMARKS.kataraTowers[1]], radius: 56, headingDeg: 350 },
    ],
  },
];

export interface DistrictZone {
  name: string;
  x: number;
  z: number;
  radius: number;
}

export const DISTRICT_ZONES: DistrictZone[] = [
  { name: 'West Bay · Doha', x: LANDMARKS.westBayCenter[0], z: LANDMARKS.westBayCenter[1], radius: 480 },
  { name: 'City Center Doha', x: LANDMARKS.cityCenter[0], z: LANDMARKS.cityCenter[1], radius: 220 },
  { name: 'Doha Corniche & Bay', x: LANDMARKS.dohaBay[0], z: LANDMARKS.dohaBay[1], radius: 460 },
  { name: 'Souq Waqif · Doha', x: LANDMARKS.souqWaqif[0], z: LANDMARKS.souqWaqif[1], radius: 320 },
  { name: 'Msheireb Downtown', x: LANDMARKS.msheireb[0], z: LANDMARKS.msheireb[1], radius: 320 },
  { name: 'Al Sadd · Doha', x: LANDMARKS.alSadd[0], z: LANDMARKS.alSadd[1], radius: 480 },
  { name: 'MIA Park', x: LANDMARKS.mia[0], z: LANDMARKS.mia[1], radius: 240 },
  { name: 'National Museum of Qatar', x: LANDMARKS.nmoq[0], z: LANDMARKS.nmoq[1], radius: 240 },
  { name: 'Old Doha Port', x: LANDMARKS.oldPort[0], z: LANDMARKS.oldPort[1], radius: 260 },
  { name: 'Stadium 974 · Ras Abu Aboud', x: LANDMARKS.stadium974[0], z: LANDMARKS.stadium974[1], radius: 320 },
  { name: 'Al Thumama Stadium', x: LANDMARKS.alThumamaStadium[0], z: LANDMARKS.alThumamaStadium[1], radius: 460 },
  { name: 'Al Wakrah City', x: LANDMARKS.alWakrah[0], z: LANDMARKS.alWakrah[1], radius: 1300 },
  { name: 'Al Janoub Stadium · Al Wakrah', x: LANDMARKS.alJanoubStadium[0], z: LANDMARKS.alJanoubStadium[1], radius: 460 },
  { name: 'Villaggio Mall · Aspire', x: LANDMARKS.villaggio[0], z: LANDMARKS.villaggio[1], radius: 240 },
  { name: 'Aspire Zone · Khalifa Stadium', x: LANDMARKS.theTorch[0], z: LANDMARKS.theTorch[1], radius: 580 },
  { name: 'Education City', x: LANDMARKS.educationCity[0], z: LANDMARKS.educationCity[1], radius: 680 },
  { name: 'Al Gharafa', x: LANDMARKS.alGharafa[0], z: LANDMARKS.alGharafa[1], radius: 750 },
  { name: 'Mall of Qatar · Al Rayyan', x: LANDMARKS.mallOfQatar[0], z: LANDMARKS.mallOfQatar[1], radius: 440 },
  { name: 'Ahmad bin Ali Stadium', x: LANDMARKS.ahmadBinAliStadium[0], z: LANDMARKS.ahmadBinAliStadium[1], radius: 420 },
  { name: 'Katara Cultural Village', x: LANDMARKS.kataraVillage[0], z: LANDMARKS.kataraVillage[1], radius: 380 },
  { name: 'The Pearl-Qatar', x: LANDMARKS.thePearl[0], z: LANDMARKS.thePearl[1], radius: 680 },
  { name: 'Katara Towers · Lusail', x: LANDMARKS.kataraTowers[0], z: LANDMARKS.kataraTowers[1], radius: 320 },
  { name: 'Place Vendôme · Lusail', x: LANDMARKS.placeVendome[0], z: LANDMARKS.placeVendome[1], radius: 360 },
  { name: 'Lusail Stadium · Lusail City', x: LANDMARKS.lusailStadium[0], z: LANDMARKS.lusailStadium[1], radius: 560 },
  { name: 'Qetaifan Island · Lusail', x: LANDMARKS.qetaifanTower[0], z: LANDMARKS.qetaifanTower[1], radius: 460 },
  { name: 'Doha Festival City · Umm Salal', x: LANDMARKS.dfc[0], z: LANDMARKS.dfc[1], radius: 520 },
  { name: "Hamad Int'l Airport", x: HAMAD_RUNWAY.centerX - 240, z: HAMAD_RUNWAY.centerZ, radius: 1180 },
  { name: 'Al Rayyan City', x: LANDMARKS.alRayyan[0], z: LANDMARKS.alRayyan[1], radius: 1750 },
  { name: 'Lusail City', x: LANDMARKS.placeVendome[0] - 250, z: LANDMARKS.placeVendome[1] + 200, radius: 1350 },
  { name: 'Greater Doha', x: 300, z: 1200, radius: 2400 },
];

export function getDistrictName(x: number, z: number): string {
  let closest = 'Persian Gulf';
  let bestDist = Infinity;
  for (const zone of DISTRICT_ZONES) {
    const d = Math.hypot(x - zone.x, z - zone.z);
    if (d < zone.radius && d < bestDist) {
      bestDist = d;
      closest = zone.name;
    }
  }
  return closest;
}
