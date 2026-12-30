import { useEffect, useRef, useState } from 'react';
import { Compass, Maximize2, X } from 'lucide-react';
import type { MapStyle, StartLocationId, TelemetrySnapshot } from '../types';
import {
  FLIGHT_CHALLENGES,
  GEO_CONFIG,
  HAMAD_RUNWAY,
  HAMAD_RUNWAY_L,
  LANDMARKS,
  START_LOCATIONS,
} from '../data/world';

interface DohaMapProps {
  telemetry: TelemetrySnapshot;
  mapStyle: MapStyle;
  expanded: boolean;
  hidden: boolean;
  onToggleExpanded: (open: boolean) => void;
  onTeleportCoords: (x: number, z: number, headingDeg: number, label?: string) => void;
  onTeleportLocation: (id: StartLocationId) => void;
}

const MAP_RES = 512;
let sharedMapCanvas: HTMLCanvasElement | null = null;
let sharedCartoonCanvas: HTMLCanvasElement | null = null;
let sharedMapStarted = false;
let sharedCartoonReady = false;
let cachedRoads: [number, number[]][] | null = null;
let cachedBuildings: [number, number, number, number, number, number, number][] | null = null;
let satDone = false;
const mapReadyListeners = new Set<() => void>();

function notifyListeners() {
  mapReadyListeners.forEach((fn) => fn());
}

function buildCartoonMapCanvas() {
  if (!sharedMapCanvas || !satDone) return;
  const c = sharedCartoonCanvas ?? document.createElement('canvas');
  c.width = MAP_RES;
  c.height = MAP_RES;
  const ctx = c.getContext('2d');
  if (!ctx) return;

  // Classify land vs Gulf water from real Doha satellite tiles (same logic as 3D ocean)
  const sampleCtx = sharedMapCanvas.getContext('2d');
  if (!sampleCtx) return;
  const srcData = sampleCtx.getImageData(0, 0, MAP_RES, MAP_RES).data;
  const rawWater = new Uint8Array(MAP_RES * MAP_RES);
  for (let i = 0; i < MAP_RES * MAP_RES; i++) {
    const r = srcData[i * 4];
    const g = srcData[i * 4 + 1];
    const b = srcData[i * 4 + 2];
    const lum = r * 0.299 + g * 0.587 + b * 0.114;
    const deepBlue = b > r + 6 && b >= g - 4 && lum < 98;
    const deepEmerald = lum < 74 && g > r + 6 && b >= r - 4;
    const veryDarkWater = lum < 16 && g >= r && b >= r;
    const openTeal = b > r + 10 && g > r + 6 && r < 118 && b >= g * 0.85;
    const shallowAqua = g > r + 14 && b > r + 10 && r < 132 && b >= g * 0.82;
    rawWater[i] = deepBlue || deepEmerald || veryDarkWater || openTeal || shallowAqua ? 1 : 0;
  }

  // Keep connected Gulf ocean & coastal lagoons; protect inland green parks/shadows as land
  const isLand = new Uint8Array(MAP_RES * MAP_RES);
  isLand.fill(1);
  const visited = new Uint8Array(MAP_RES * MAP_RES);
  const queue = new Int32Array(MAP_RES * MAP_RES);
  const comp = new Int32Array(MAP_RES * MAP_RES);
  const coastalMinX = Math.floor(MAP_RES * 0.5);

  for (let start = 0; start < MAP_RES * MAP_RES; start++) {
    if (!rawWater[start] || visited[start]) continue;
    let qHead = 0;
    let qTail = 0;
    let cLen = 0;
    let touchesSea = false;
    let maxX = 0;
    queue[qTail++] = start;
    visited[start] = 1;
    while (qHead < qTail) {
      const idx = queue[qHead++];
      comp[cLen++] = idx;
      const ry = (idx / MAP_RES) | 0;
      const rx = idx - ry * MAP_RES;
      if (rx > maxX) maxX = rx;
      if (rx === MAP_RES - 1 || ry === 0 || ry === MAP_RES - 1) touchesSea = true;
      if (rx > 0 && rawWater[idx - 1] && !visited[idx - 1]) { visited[idx - 1] = 1; queue[qTail++] = idx - 1; }
      if (rx < MAP_RES - 1 && rawWater[idx + 1] && !visited[idx + 1]) { visited[idx + 1] = 1; queue[qTail++] = idx + 1; }
      if (ry > 0 && rawWater[idx - MAP_RES] && !visited[idx - MAP_RES]) { visited[idx - MAP_RES] = 1; queue[qTail++] = idx - MAP_RES; }
      if (ry < MAP_RES - 1 && rawWater[idx + MAP_RES] && !visited[idx + MAP_RES]) { visited[idx + MAP_RES] = 1; queue[qTail++] = idx + MAP_RES; }
    }
    if (touchesSea || (cLen >= 24 && maxX >= coastalMinX)) {
      for (let k = 0; k < cLen; k++) isLand[comp[k]] = 0;
    }
  }

  // Paint bright cartoon turquoise ocean, sandy golden beach rim, white surf & striped toy-green lawn!
  const imgData = ctx.createImageData(MAP_RES, MAP_RES);
  const out = imgData.data;

  // Quick 2-pass Manhattan distance proxy for crisp foam/sand coastline rings
  const distToLand = new Uint8Array(MAP_RES * MAP_RES);
  const distToWater = new Uint8Array(MAP_RES * MAP_RES);
  for (let i = 0; i < MAP_RES * MAP_RES; i++) {
    distToLand[i] = isLand[i] ? 0 : 255;
    distToWater[i] = isLand[i] ? 255 : 0;
  }
  for (let y = 0; y < MAP_RES; y++) {
    for (let x = 0; x < MAP_RES; x++) {
      const i = y * MAP_RES + x;
      if (x > 0) {
        if (distToLand[i - 1] + 1 < distToLand[i]) distToLand[i] = distToLand[i - 1] + 1;
        if (distToWater[i - 1] + 1 < distToWater[i]) distToWater[i] = distToWater[i - 1] + 1;
      }
      if (y > 0) {
        if (distToLand[i - MAP_RES] + 1 < distToLand[i]) distToLand[i] = distToLand[i - MAP_RES] + 1;
        if (distToWater[i - MAP_RES] + 1 < distToWater[i]) distToWater[i] = distToWater[i - MAP_RES] + 1;
      }
    }
  }
  for (let y = MAP_RES - 1; y >= 0; y--) {
    for (let x = MAP_RES - 1; x >= 0; x--) {
      const i = y * MAP_RES + x;
      if (x < MAP_RES - 1) {
        if (distToLand[i + 1] + 1 < distToLand[i]) distToLand[i] = distToLand[i + 1] + 1;
        if (distToWater[i + 1] + 1 < distToWater[i]) distToWater[i] = distToWater[i + 1] + 1;
      }
      if (y < MAP_RES - 1) {
        if (distToLand[i + MAP_RES] + 1 < distToLand[i]) distToLand[i] = distToLand[i + MAP_RES] + 1;
        if (distToWater[i + MAP_RES] + 1 < distToWater[i]) distToWater[i] = distToWater[i + MAP_RES] + 1;
      }
    }
  }

  for (let y = 0; y < MAP_RES; y++) {
    for (let x = 0; x < MAP_RES; x++) {
      const i = y * MAP_RES + x;
      const p = i * 4;
      if (isLand[i]) {
        const dw = distToWater[i];
        if (dw <= 1) {
          // Crisp cartoon navy coastline ink
          out[p] = 28; out[p + 1] = 48; out[p + 2] = 74; out[p + 3] = 255;
        } else if (dw <= 5) {
          // Warm golden cartoon beach rim
          out[p] = 255; out[p + 1] = 224; out[p + 2] = 130; out[p + 3] = 255;
        } else {
          // Lush mower-striped emerald/lime Cartoon World floor!
          const stripe = ((x + y) >> 4) & 1;
          const checker = ((x >> 5) + (y >> 5)) & 1;
          if (stripe === 0) {
            out[p] = checker ? 64 : 74;
            out[p + 1] = checker ? 216 : 226;
            out[p + 2] = checker ? 98 : 108;
          } else {
            out[p] = checker ? 48 : 56;
            out[p + 1] = checker ? 196 : 206;
            out[p + 2] = checker ? 82 : 90;
          }
          out[p + 3] = 255;
        }
      } else {
        const dl = distToLand[i];
        if (dl <= 2) {
          // Bright white comic surf foam
          out[p] = 238; out[p + 1] = 252; out[p + 2] = 255; out[p + 3] = 255;
        } else if (dl <= 8) {
          // Shallow bright aqua bay water
          out[p] = 56; out[p + 1] = 222; out[p + 2] = 255; out[p + 3] = 255;
        } else if (dl <= 20) {
          out[p] = 28; out[p + 1] = 192; out[p + 2] = 248; out[p + 3] = 255;
        } else {
          // Deep playful sky-blue Gulf ocean
          out[p] = 18; out[p + 1] = 158; out[p + 2] = 232; out[p + 3] = 255;
        }
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Cute comic wave squiggles across open water
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let wy = 24; wy < MAP_RES; wy += 40) {
    for (let wx = (wy % 80 === 24 ? 18 : 38); wx < MAP_RES - 20; wx += 52) {
      const idx = wy * MAP_RES + wx;
      if (isLand[idx] || distToLand[idx] < 10) continue;
      ctx.beginPath();
      ctx.moveTo(wx - 10, wy);
      ctx.quadraticCurveTo(wx - 5, wy - 4, wx, wy);
      ctx.quadraticCurveTo(wx + 5, wy + 4, wx + 10, wy);
      ctx.stroke();
    }
  }

  // Chunky cartoon roads overlay
  if (cachedRoads && cachedRoads.length > 0) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Navy ink road border pass
    ctx.strokeStyle = 'rgba(24, 38, 66, 0.65)';
    for (let r = 0; r < cachedRoads.length; r++) {
      const [kind, coords] = cachedRoads[r];
      if (kind > 1) continue;
      ctx.lineWidth = kind === 0 ? 4.4 : 2.6;
      ctx.beginPath();
      for (let i = 0; i < coords.length; i += 2) {
        const [u, v] = worldToNorm(coords[i], coords[i + 1]);
        if (i === 0) ctx.moveTo(u * MAP_RES, v * MAP_RES);
        else ctx.lineTo(u * MAP_RES, v * MAP_RES);
      }
      ctx.stroke();
    }
    // Bright cartoon asphalt pass
    for (let r = 0; r < cachedRoads.length; r++) {
      const [kind, coords] = cachedRoads[r];
      if (kind > 1) continue;
      ctx.strokeStyle = kind === 0 ? '#6e83a8' : '#8ea3c4';
      ctx.lineWidth = kind === 0 ? 2.6 : 1.5;
      ctx.beginPath();
      for (let i = 0; i < coords.length; i += 2) {
        const [u, v] = worldToNorm(coords[i], coords[i + 1]);
        if (i === 0) ctx.moveTo(u * MAP_RES, v * MAP_RES);
        else ctx.lineTo(u * MAP_RES, v * MAP_RES);
      }
      ctx.stroke();
    }
  }

  // Candy-colored toy building blocks matching Cartoon World skyline!
  if (cachedBuildings && cachedBuildings.length > 0) {
    const candy = ['#ff4d6d', '#00d4ff', '#ffe033', '#a66cff', '#ff8c24', '#ff70a6'];
    for (let i = 0; i < cachedBuildings.length; i++) {
      const b = cachedBuildings[i];
      const kind = b[6];
      if (kind === 0 && i % 5 !== 0) continue; // Keep cartoon map clean & crisp
      const [u, v] = worldToNorm(b[0], b[1]);
      const bx = u * MAP_RES;
      const by = v * MAP_RES;
      const sz = kind === 2 ? 3.8 : kind === 1 ? 2.2 : 1.4;
      ctx.fillStyle = kind === 2 ? candy[i % candy.length] : '#fff8e1';
      ctx.fillRect(bx - sz * 0.5, by - sz * 0.5, sz, sz);
      if (kind === 2) {
        ctx.strokeStyle = '#18243c';
        ctx.lineWidth = 0.7;
        ctx.strokeRect(bx - sz * 0.5, by - sz * 0.5, sz, sz);
      }
    }
  }

  sharedCartoonCanvas = c;
  sharedCartoonReady = true;
  notifyListeners();
}

function ensureDohaMapCanvas(): HTMLCanvasElement {
  if (sharedMapCanvas) return sharedMapCanvas;
  const c = document.createElement('canvas');
  c.width = MAP_RES;
  c.height = MAP_RES;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0d2236';
    ctx.fillRect(0, 0, MAP_RES, MAP_RES);
  }
  sharedMapCanvas = c;

  if (!sharedMapStarted) {
    sharedMapStarted = true;
    const perAxis = GEO_CONFIG.tileXEnd - GEO_CONFIG.tileXStart + 1;
    const tileDraw = MAP_RES / perAxis;
    let done = 0;
    const total = perAxis * perAxis;
    for (let ty = GEO_CONFIG.tileYStart; ty <= GEO_CONFIG.tileYEnd; ty++) {
      for (let tx = GEO_CONFIG.tileXStart; tx <= GEO_CONFIG.tileXEnd; tx++) {
        const img = new Image();
        const dx = (tx - GEO_CONFIG.tileXStart) * tileDraw;
        const dy = (ty - GEO_CONFIG.tileYStart) * tileDraw;
        img.onload = () => {
          ctx?.drawImage(img, dx, dy, tileDraw + 0.5, tileDraw + 0.5);
          done++;
          if (done === total) {
            satDone = true;
            buildCartoonMapCanvas();
            notifyListeners();
          } else if (done % 32 === 0) {
            notifyListeners();
          }
        };
        img.onerror = () => {
          done++;
          if (done === total) {
            satDone = true;
            buildCartoonMapCanvas();
            notifyListeners();
          }
        };
        img.src = `/tiles-14/${tx}_${ty}.jpg`;
      }
    }

    fetch('/data/doha-roads.json')
      .then((r) => (r.ok ? r.json() : []))
      .then((roads) => {
        if (Array.isArray(roads)) {
          cachedRoads = roads;
          buildCartoonMapCanvas();
        }
      })
      .catch(() => {});

    fetch('/data/doha-buildings.json')
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        if (Array.isArray(rows)) {
          cachedBuildings = rows;
          buildCartoonMapCanvas();
        }
      })
      .catch(() => {});
  }
  return c;
}

function worldToNorm(x: number, z: number): [number, number] {
  return [
    (x + GEO_CONFIG.worldW * 0.5) / GEO_CONFIG.worldW,
    (z + GEO_CONFIG.worldH * 0.5) / GEO_CONFIG.worldH,
  ];
}

function normToWorld(u: number, v: number): [number, number] {
  return [
    (u - 0.5) * GEO_CONFIG.worldW,
    (v - 0.5) * GEO_CONFIG.worldH,
  ];
}

const LABELED_POINTS: Array<{ label: string; pos: [number, number]; accent?: boolean; stadium?: boolean }> = [
  { label: 'Lusail City', pos: LANDMARKS.placeVendome },
  { label: 'Lusail Stadium', pos: LANDMARKS.lusailStadium, stadium: true },
  { label: 'The Pearl', pos: LANDMARKS.thePearl },
  { label: 'Katara', pos: LANDMARKS.kataraVillage },
  { label: 'West Bay', pos: LANDMARKS.westBayCenter, accent: true },
  { label: 'Corniche / MIA', pos: LANDMARKS.mia },
  { label: 'Msheireb', pos: LANDMARKS.msheireb },
  { label: 'Al Sadd', pos: LANDMARKS.alSadd },
  { label: 'Al Gharafa', pos: LANDMARKS.alGharafa },
  { label: 'Al Rayyan', pos: LANDMARKS.alRayyan },
  { label: 'Al Wakrah', pos: LANDMARKS.alWakrah },
  { label: "Hamad Int'l", pos: LANDMARKS.hamadTerminal, accent: true },
  { label: 'Stadium 974', pos: LANDMARKS.stadium974, stadium: true },
  { label: 'Al Thumama', pos: LANDMARKS.alThumamaStadium, stadium: true },
  { label: 'Al Janoub', pos: LANDMARKS.alJanoubStadium, stadium: true },
  { label: 'Khalifa Stadium', pos: LANDMARKS.khalifaStadium, stadium: true },
  { label: 'Ed. City Stadium', pos: LANDMARKS.educationCityStadium, stadium: true },
  { label: 'Ahmad bin Ali', pos: LANDMARKS.ahmadBinAliStadium, stadium: true },
  { label: 'Al Safliya', pos: [LANDMARKS.dohaBay[0] + 550, LANDMARKS.dohaBay[1] - 900] },
  { label: 'Mall of Qatar', pos: LANDMARKS.mallOfQatar },
];

function drawRunway(
  ctx: CanvasRenderingContext2D,
  rw: typeof HAMAD_RUNWAY,
  mapSize: number,
  color: string,
  lineW: number,
  borderColor?: string
) {
  const [u1, v1] = worldToNorm(rw.southX, rw.southZ);
  const [u2, v2] = worldToNorm(rw.northX, rw.northZ);
  ctx.lineCap = 'round';
  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = lineW + 2.4;
    ctx.beginPath();
    ctx.moveTo(u1 * mapSize, v1 * mapSize);
    ctx.lineTo(u2 * mapSize, v2 * mapSize);
    ctx.stroke();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = lineW;
  ctx.beginPath();
  ctx.moveTo(u1 * mapSize, v1 * mapSize);
  ctx.lineTo(u2 * mapSize, v2 * mapSize);
  ctx.stroke();
}

function drawPlaneArrow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  hdgDeg: number,
  size: number,
  fill: string,
  stroke = '#090e1a',
  lineWidth = 1.2
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((hdgDeg * Math.PI) / 180);
  ctx.beginPath();
  ctx.moveTo(0, -size * 1.25);
  ctx.lineTo(size * 0.9, size * 0.95);
  ctx.lineTo(0, size * 0.45);
  ctx.lineTo(-size * 0.9, size * 0.95);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();
}

export function DohaMap({
  telemetry,
  mapStyle,
  expanded,
  hidden,
  onToggleExpanded,
  onTeleportCoords,
  onTeleportLocation,
}: DohaMapProps) {
  const miniCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mapVersion, setMapVersion] = useState(0);
  const [trackUp, setTrackUp] = useState(true);
  const isCartoon = mapStyle === 'cartoon';

  useEffect(() => {
    ensureDohaMapCanvas();
    const listener = () => setMapVersion((v) => v + 1);
    mapReadyListeners.add(listener);
    return () => {
      mapReadyListeners.delete(listener);
    };
  }, []);

  // Draw compact radar / cartoon minimap
  useEffect(() => {
    if (hidden || expanded) return;
    const canvas = miniCanvasRef.current;
    const base = isCartoon && sharedCartoonReady && sharedCartoonCanvas ? sharedCartoonCanvas : sharedMapCanvas;
    if (!canvas || !base) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const S = canvas.width;
    const half = S * 0.5;
    const zoom = 2.65;

    ctx.save();
    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = isCartoon ? '#129ee8' : '#091523';
    ctx.fillRect(0, 0, S, S);

    const [pu, pv] = worldToNorm(telemetry.worldX, telemetry.worldZ);
    const rotRad = trackUp ? (-telemetry.headingDeg * Math.PI) / 180 : 0;

    ctx.translate(half, half);
    ctx.rotate(rotRad);
    ctx.scale(zoom, zoom);
    ctx.translate(-pu * S, -pv * S);

    ctx.drawImage(base, 0, 0, S, S);
    if (!isCartoon) {
      ctx.fillStyle = 'rgba(7, 16, 28, 0.24)';
      ctx.fillRect(0, 0, S, S);
    }

    drawRunway(ctx, HAMAD_RUNWAY, S, isCartoon ? '#ffe033' : '#e5a94c', isCartoon ? 2.2 : 1.6, isCartoon ? '#18243c' : undefined);
    drawRunway(ctx, HAMAD_RUNWAY_L, S, isCartoon ? '#ffffff' : '#f5f0e8', isCartoon ? 1.8 : 1.2, isCartoon ? '#18243c' : undefined);

    if (telemetry.activeChallengeId && !telemetry.challengeCompleted) {
      const ch = FLIGHT_CHALLENGES.find((c) => c.id === telemetry.activeChallengeId);
      const ring = ch?.rings[telemetry.challengeRingIndex];
      if (ring) {
        const [ru, rv] = worldToNorm(ring.position[0], ring.position[2]);
        ctx.strokeStyle = isCartoon ? '#ff4d6d' : '#ffbf47';
        ctx.lineWidth = isCartoon ? 1.8 : 1.1;
        ctx.beginPath();
        ctx.arc(ru * S, rv * S, 3.2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    for (const tp of telemetry.trafficPlanes) {
      const [tu, tv] = worldToNorm(tp.x, tp.z);
      const col = tp.kind === 'fighter' ? '#ff9d42' : tp.kind === 'regional' ? '#4de2f0' : '#f5f0e8';
      drawPlaneArrow(ctx, tu * S, tv * S, tp.headingDeg, isCartoon ? 2.5 : 2.1, col, '#18243c');
    }

    for (const rp of telemetry.remotePlayers) {
      const [ru, rv] = worldToNorm(rp.x, rp.z);
      drawPlaneArrow(ctx, ru * S, rv * S, rp.headingDeg, isCartoon ? 3.2 : 2.8, '#30d158', '#18243c');
    }

    ctx.restore();

    ctx.strokeStyle = isCartoon ? 'rgba(255, 255, 255, 0.42)' : 'rgba(229, 169, 76, 0.2)';
    ctx.lineWidth = isCartoon ? 1.4 : 1;
    ctx.beginPath();
    ctx.arc(half, half, S * 0.25, 0, Math.PI * 2);
    ctx.arc(half, half, S * 0.44, 0, Math.PI * 2);
    ctx.stroke();

    const playerDrawHdg = trackUp ? 0 : telemetry.headingDeg;
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate((playerDrawHdg * Math.PI) / 180);
    ctx.strokeStyle = isCartoon ? 'rgba(255, 255, 255, 0.85)' : 'rgba(229, 169, 76, 0.55)';
    ctx.lineWidth = isCartoon ? 1.8 : 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(0, -half * 0.72);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    drawPlaneArrow(
      ctx,
      half,
      half,
      playerDrawHdg,
      isCartoon ? 7.2 : 6.2,
      isCartoon ? '#ffe033' : '#e5a94c',
      isCartoon ? '#18243c' : '#090e1a',
      isCartoon ? 2.0 : 1.2
    );

    const nAng = rotRad - Math.PI / 2;
    const nx = half + Math.cos(nAng) * (half - 11);
    const ny = half + Math.sin(nAng) * (half - 11);
    ctx.fillStyle = isCartoon ? '#ff4d6d' : '#090e1a';
    ctx.beginPath();
    ctx.arc(nx, ny, 7.5, 0, Math.PI * 2);
    ctx.fill();
    if (isCartoon) {
      ctx.strokeStyle = '#18243c';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.fillStyle = isCartoon ? '#ffffff' : '#e5a94c';
    ctx.font = 'bold 9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 0.5);
  }, [telemetry, hidden, expanded, mapVersion, trackUp, isCartoon]);

  // Draw full interactive Realistic OR Cartoon Doha Map
  useEffect(() => {
    if (!expanded) return;
    const canvas = fullCanvasRef.current;
    const base = isCartoon && sharedCartoonReady && sharedCartoonCanvas ? sharedCartoonCanvas : sharedMapCanvas;
    if (!canvas || !base) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const S = canvas.width;
    ctx.clearRect(0, 0, S, S);
    ctx.drawImage(base, 0, 0, S, S);
    if (!isCartoon) {
      ctx.fillStyle = 'rgba(7, 15, 26, 0.18)';
      ctx.fillRect(0, 0, S, S);
    }

    ctx.strokeStyle = isCartoon ? 'rgba(255, 255, 255, 0.25)' : 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = isCartoon ? 1.5 : 1;
    for (let i = 1; i < 6; i++) {
      const p = (i / 6) * S;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, S);
      ctx.moveTo(0, p);
      ctx.lineTo(S, p);
      ctx.stroke();
    }

    drawRunway(ctx, HAMAD_RUNWAY, S, isCartoon ? '#ffe033' : '#e5a94c', isCartoon ? 5.5 : 4.5, isCartoon ? '#18243c' : undefined);
    drawRunway(ctx, HAMAD_RUNWAY_L, S, isCartoon ? '#ffffff' : '#f5f0e8', isCartoon ? 4.2 : 3.5, isCartoon ? '#18243c' : undefined);

    if (telemetry.activeChallengeId) {
      const ch = FLIGHT_CHALLENGES.find((c) => c.id === telemetry.activeChallengeId);
      if (ch) {
        ctx.strokeStyle = isCartoon ? '#ff4d6d' : 'rgba(245, 176, 65, 0.68)';
        ctx.lineWidth = isCartoon ? 3 : 2;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ch.rings.forEach((r, idx) => {
          const [ru, rv] = worldToNorm(r.position[0], r.position[2]);
          if (idx === 0) ctx.moveTo(ru * S, rv * S);
          else ctx.lineTo(ru * S, rv * S);
        });
        ctx.stroke();
        ctx.setLineDash([]);
        ch.rings.forEach((r, idx) => {
          const [ru, rv] = worldToNorm(r.position[0], r.position[2]);
          const isNext = !telemetry.challengeCompleted && idx === telemetry.challengeRingIndex;
          ctx.fillStyle = isNext ? (isCartoon ? '#ffe033' : '#ffbf47') : isCartoon ? '#ff4d6d' : 'rgba(245,176,65,0.45)';
          ctx.beginPath();
          ctx.arc(ru * S, rv * S, isNext ? 7.5 : 4.2, 0, Math.PI * 2);
          ctx.fill();
          if (isCartoon) {
            ctx.strokeStyle = '#18243c';
            ctx.lineWidth = 1.8;
            ctx.stroke();
          }
        });
      }
    }

    ctx.font = isCartoon ? '800 12px ui-sans-serif, system-ui, sans-serif' : '600 11px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    for (const lp of LABELED_POINTS) {
      const [u, v] = worldToNorm(lp.pos[0], lp.pos[1]);
      const px = u * S;
      const py = v * S;
      if (isCartoon) {
        if (lp.stadium) {
          // Cute golden comic diamond badge for World Cup stadiums
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = '#ffe033';
          ctx.strokeStyle = '#18243c';
          ctx.lineWidth = 2;
          ctx.fillRect(-4.5, -4.5, 9, 9);
          ctx.strokeRect(-4.5, -4.5, 9, 9);
          ctx.restore();
        } else {
          ctx.fillStyle = lp.accent ? '#ff4d6d' : '#ffffff';
          ctx.strokeStyle = '#18243c';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, lp.accent ? 5.2 : 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#18243c';
        ctx.strokeText(lp.label, px, py - 7);
        ctx.fillStyle = lp.stadium ? '#ffe033' : lp.accent ? '#75ecff' : '#ffffff';
        ctx.fillText(lp.label, px, py - 7);
      } else {
        ctx.fillStyle = lp.stadium ? '#ffbf47' : lp.accent ? '#e5a94c' : '#f5f0e8';
        ctx.beginPath();
        ctx.arc(px, py, lp.accent ? 4 : lp.stadium ? 3.8 : 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(9, 14, 26, 0.9)';
        ctx.strokeText(lp.label, px, py - 5);
        ctx.fillText(lp.label, px, py - 5);
      }
    }

    for (const tp of telemetry.trafficPlanes) {
      const [tu, tv] = worldToNorm(tp.x, tp.z);
      const col = tp.kind === 'fighter' ? '#ff8c24' : tp.kind === 'regional' ? '#4de2f0' : '#ffffff';
      drawPlaneArrow(ctx, tu * S, tv * S, tp.headingDeg, isCartoon ? 7 : 6.2, col, '#18243c', isCartoon ? 1.8 : 1.2);
    }

    for (const rp of telemetry.remotePlayers) {
      const [ru, rv] = worldToNorm(rp.x, rp.z);
      const rx = ru * S;
      const ry = rv * S;
      drawPlaneArrow(ctx, rx, ry, rp.headingDeg, isCartoon ? 9 : 8.2, '#30d158', '#18243c', isCartoon ? 2 : 1.2);
      ctx.font = isCartoon ? 'bold 10px ui-monospace, monospace' : '600 10px ui-monospace, monospace';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#18243c';
      ctx.strokeText(rp.callsign, rx, ry - 12);
      ctx.fillStyle = '#5aff82';
      ctx.fillText(rp.callsign, rx, ry - 12);
    }

    const [pu, pv] = worldToNorm(telemetry.worldX, telemetry.worldZ);
    const px = pu * S;
    const py = pv * S;
    const hdgRad = (telemetry.headingDeg * Math.PI) / 180;
    ctx.strokeStyle = isCartoon ? 'rgba(255, 255, 255, 0.9)' : 'rgba(229, 169, 76, 0.78)';
    ctx.lineWidth = isCartoon ? 2.8 : 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + Math.sin(hdgRad) * 65, py - Math.cos(hdgRad) * 65);
    ctx.stroke();
    ctx.setLineDash([]);
    drawPlaneArrow(
      ctx,
      px,
      py,
      telemetry.headingDeg,
      isCartoon ? 11.2 : 9.5,
      isCartoon ? '#ffe033' : '#e5a94c',
      isCartoon ? '#18243c' : '#090e1a',
      isCartoon ? 2.4 : 1.2
    );
  }, [telemetry, expanded, mapVersion, isCartoon]);

  const handleFullMapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const u = Math.max(0.03, Math.min(0.97, (e.clientX - rect.left) / rect.width));
    const v = Math.max(0.03, Math.min(0.97, (e.clientY - rect.top) / rect.height));
    const [wx, wz] = normToWorld(u, v);
    onTeleportCoords(wx, wz, telemetry.headingDeg);
    onToggleExpanded(false);
  };

  return (
    <>
      {/* Compact Radar / Cartoon Minimap */}
      {!hidden && !expanded && (
        <div className="pointer-events-auto fixed top-20 left-5 z-20 hidden sm:flex flex-col gap-1">
          <div
            className={`group relative overflow-hidden rounded-lg p-1 shadow-xl ${
              isCartoon
                ? 'border-2 border-[#18243c] bg-[#38d6ff]'
                : 'border border-white/18 bg-[#090e1a]/86'
            }`}
          >
            <canvas
              ref={miniCanvasRef}
              width={156}
              height={156}
              onClick={() => onToggleExpanded(true)}
              className={`block h-[142px] w-[142px] cursor-pointer rounded-md sm:h-[156px] sm:w-[156px] ${
                isCartoon ? 'border border-[#18243c]/50' : ''
              }`}
              title={isCartoon ? 'Click to open Cartoon Map (M)' : 'Click to open Full Doha Map (M)'}
            />
            <button
              type="button"
              onClick={() => setTrackUp((t) => !t)}
              title={trackUp ? 'Switch to North-Up' : 'Switch to Track-Up'}
              className={`absolute top-2 right-2 flex h-6 items-center gap-0.5 rounded px-1.5 font-mono text-[9px] font-bold cursor-pointer ${
                isCartoon
                  ? 'bg-[#ffe033] text-[#18243c] border border-[#18243c]'
                  : 'bg-[#090e1a]/82 text-[#e5a94c] border border-white/12 hover:border-[#e5a94c]/60'
              }`}
            >
              <Compass className="h-2.5 w-2.5" />
              {trackUp ? 'TRK' : 'N'}
            </button>
            <button
              type="button"
              onClick={() => onToggleExpanded(true)}
              className={`absolute bottom-2 left-2 right-2 flex items-center justify-between rounded px-2 py-0.5 font-mono text-[9px] cursor-pointer ${
                isCartoon
                  ? 'bg-[#18243c] text-white border border-white/30 font-bold'
                  : 'bg-[#090e1a]/78 text-[#f5f0e8]/85 border border-white/10 hover:border-[#e5a94c]/60'
              }`}
            >
              <span>{telemetry.trafficPlanes.length} TRAFFIC</span>
              <span className={`flex items-center gap-1 ${isCartoon ? 'text-[#ffe033]' : 'text-[#e5a94c]'}`}>
                MAP (M)
                <Maximize2 className="h-2.5 w-2.5" />
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Full-Screen Interactive Realistic OR Cartoon Doha Map */}
      {expanded && (
        <div
          className={`pointer-events-auto fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-4 ${
            isCartoon ? 'bg-[#0d3b66]/86' : 'bg-[#060b14]/90'
          }`}
          onClick={() => onToggleExpanded(false)}
        >
          <div
            className={`flex max-h-[94vh] w-full max-w-[980px] flex-col gap-3 rounded-xl p-4 shadow-2xl md:flex-row ${
              isCartoon
                ? 'border-[3px] border-[#18243c] bg-[#164b78]'
                : 'border border-white/18 bg-[#090e1a]/96'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Interactive Map Canvas */}
            <div
              className={`relative flex-1 overflow-hidden rounded-lg ${
                isCartoon ? 'border-2 border-[#18243c] bg-[#129ee8]' : 'border border-white/12 bg-[#0b1b2c]'
              }`}
            >
              <canvas
                ref={fullCanvasRef}
                width={680}
                height={680}
                onClick={handleFullMapClick}
                className="block aspect-square h-full w-full max-h-[82vh] cursor-crosshair object-contain"
              />
              <div
                className={`pointer-events-none absolute top-2.5 left-2.5 rounded px-2.5 py-1 text-[11px] font-semibold ${
                  isCartoon
                    ? 'bg-[#ffe033] text-[#18243c] border-2 border-[#18243c]'
                    : 'bg-[#090e1a]/82 text-[#f5f0e8]/90 border border-white/12'
                }`}
              >
                Tap anywhere on the map to fly straight there!
              </div>
              <div
                className={`pointer-events-none absolute bottom-2.5 left-2.5 flex flex-wrap items-center gap-3 rounded px-2.5 py-1 font-mono text-[10px] ${
                  isCartoon
                    ? 'bg-[#18243c]/95 text-white border border-white/30 font-semibold'
                    : 'bg-[#090e1a]/82 text-[#f5f0e8]/80 border border-white/12'
                }`}
              >
                <span className="flex items-center gap-1">
                  <span className={`inline-block h-2.5 w-2.5 rounded-full ${isCartoon ? 'bg-[#ffe033]' : 'bg-[#e5a94c]'}`} /> You
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#30d158]" /> Players
                </span>
                <span className="flex items-center gap-1">
                  <span className={`inline-block h-2.5 w-2.5 ${isCartoon ? 'rotate-45 bg-[#ffe033]' : 'rounded-full bg-[#ffbf47]'}`} /> Stadiums
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-white" /> Airliners
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#ff8c24]" /> Fighters
                </span>
              </div>
            </div>

            {/* Right Sidebar */}
            <div className="flex w-full shrink-0 flex-col justify-between gap-3 md:w-[235px]">
              <div>
                <div className="flex items-center justify-between">
                  <div>
                    <div className={`text-[10px] font-bold tracking-wider ${isCartoon ? 'text-[#75ecff]' : 'text-[#e5a94c]'}`}>
                      {isCartoon ? 'CARTOON DOHA WORLD' : 'DOHA AIRSPACE'}
                    </div>
                    <h3 className="font-display text-xl font-bold text-white">
                      {isCartoon ? 'Cartoon Map' : 'Live Map'}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleExpanded(false)}
                    aria-label="Close map"
                    className={`flex h-8 w-8 items-center justify-center rounded-md cursor-pointer ${
                      isCartoon
                        ? 'border-2 border-[#18243c] bg-[#ff4d6d] text-white hover:bg-[#ff6d87]'
                        : 'border border-white/15 bg-white/5 text-[#f5f0e8]/85 hover:border-[#e5a94c]/70 hover:text-white'
                    }`}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div
                  className={`mt-3 grid grid-cols-2 gap-2 rounded-md p-2.5 font-mono text-xs tabular-nums ${
                    isCartoon
                      ? 'border-2 border-[#18243c] bg-[#0f3659]'
                      : 'border border-white/10 bg-white/4'
                  }`}
                >
                  <div>
                    <div className="text-[9px] text-white/60">HDG</div>
                    <div className={isCartoon ? 'text-[#ffe033] font-bold' : 'text-[#e5a94c]'}>
                      {String(telemetry.headingDeg).padStart(3, '0')}°
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] text-white/60">SPEED</div>
                    <div className="text-white">{telemetry.speedKts} kts</div>
                  </div>
                  <div>
                    <div className="text-[9px] text-white/60">ALT</div>
                    <div className="text-white">{telemetry.altitudeFt} ft</div>
                  </div>
                  <div>
                    <div className="text-[9px] text-white/60">TRAFFIC</div>
                    <div className="text-white">{telemetry.trafficPlanes.length} active</div>
                  </div>
                </div>

                <div className="mt-3 text-[10px] font-bold tracking-wider text-white/65">
                  QUICK JUMP
                </div>
                <div className="mt-1.5 flex max-h-[340px] flex-col gap-1 overflow-y-auto pr-0.5">
                  {START_LOCATIONS.map((loc) => (
                    <button
                      key={loc.id}
                      type="button"
                      onClick={() => {
                        onTeleportLocation(loc.id);
                        onToggleExpanded(false);
                      }}
                      className={`flex flex-col rounded px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                        isCartoon
                          ? 'border border-[#18243c] bg-[#38d6ff]/20 hover:bg-[#ffe033] hover:text-[#18243c] text-white'
                          : 'border border-white/10 bg-white/5 hover:border-[#e5a94c]/70 hover:bg-[#e5a94c]/12'
                      }`}
                    >
                      <span className="text-xs font-semibold">{loc.name}</span>
                      <span className="text-[10px] opacity-70">{loc.subtitle}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-[10px] text-white/55">
                Press <span className="font-mono text-white/85">M</span> or <span className="font-mono text-white/85">Esc</span> to close
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
