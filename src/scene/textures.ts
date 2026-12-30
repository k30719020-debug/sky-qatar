import * as THREE from 'three';

export interface ProceduralTextureSet {
  towerFacades: THREE.CanvasTexture[];
  towerEmissive: THREE.CanvasTexture[];
  towerRoughness: THREE.CanvasTexture;
  towerRoughnessMaps: THREE.CanvasTexture[];
  diagridColor: THREE.CanvasTexture;
  diagridEmissive: THREE.CanvasTexture;
  diagridRoughness: THREE.CanvasTexture;
  suburbGround: THREE.CanvasTexture;
  suburbEmissive: THREE.CanvasTexture;
  sandstoneAlbedo: THREE.CanvasTexture;
  runwayAlbedoR: THREE.CanvasTexture;
  runwayAlbedoL: THREE.CanvasTexture;
  lusailStadiumMap: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  softGlow: THREE.CanvasTexture;
  cityGround: THREE.CanvasTexture;
  cityGroundEmissive: THREE.CanvasTexture;
  aircraftPanelBump: THREE.CanvasTexture;
  villaFacade: THREE.CanvasTexture;
  villaEmissive: THREE.CanvasTexture;
  villaRoughness: THREE.CanvasTexture;
  midriseFacade: THREE.CanvasTexture;
  midriseEmissive: THREE.CanvasTexture;
  midriseRoughness: THREE.CanvasTexture;
  roofAlbedo: THREE.CanvasTexture;
  roadAsphalt: THREE.CanvasTexture;
  roadEmissive: THREE.CanvasTexture;
  cartoonGradient: THREE.DataTexture;
  cartoonWindowFacade: THREE.CanvasTexture;
  cartoonRoof: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCurtainWallPair(
  seed: number,
  baseGlassHex: [number, number, number],
  mullionColor: string,
  spandrelColor: string,
  cols: number,
  rows: number,
  maxAnisotropy: number,
  accentStyle: 'modern' | 'arabian' | 'gold' | 'teal'
): { color: THREE.CanvasTexture; emissive: THREE.CanvasTexture; roughness: THREE.CanvasTexture } {
  const w = 512;
  const h = 1024;
  const rand = seededRand(seed);

  const cColor = document.createElement('canvas');
  cColor.width = w;
  cColor.height = h;
  const ctx = cColor.getContext('2d')!;

  const cEm = document.createElement('canvas');
  cEm.width = w;
  cEm.height = h;
  const eCtx = cEm.getContext('2d')!;

  const cRough = document.createElement('canvas');
  cRough.width = w;
  cRough.height = h;
  const rCtx = cRough.getContext('2d')!;

  // Base bright reflective sky-tinted glass gradient (kept luminous so instanceColor never crushes to black!)
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, `rgb(${Math.min(255, baseGlassHex[0] + 68)}, ${Math.min(255, baseGlassHex[1] + 78)}, ${Math.min(255, baseGlassHex[2] + 86)})`);
  grad.addColorStop(0.5, `rgb(${baseGlassHex[0]}, ${baseGlassHex[1]}, ${baseGlassHex[2]})`);
  grad.addColorStop(1, `rgb(${Math.max(0, baseGlassHex[0] - 24)}, ${Math.max(0, baseGlassHex[1] - 18)}, ${Math.max(0, baseGlassHex[2] - 10)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  // Near-mirror smooth glass baseline (~0.08 roughness)
  rCtx.fillStyle = '#141414';
  rCtx.fillRect(0, 0, w, h);

  const cw = w / cols;
  const rh = h / rows;

  for (let r = 0; r < rows; r++) {
    // Mechanical refuge floor band every 16 stories (matte louvers)
    if (r > 0 && r % 16 === 0) {
      ctx.fillStyle = spandrelColor;
      ctx.fillRect(0, r * rh, w, rh);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      for (let ly = 4; ly < rh - 2; ly += 6) ctx.fillRect(0, r * rh + ly, w, 2);
      rCtx.fillStyle = '#d4d4d4';
      rCtx.fillRect(0, r * rh, w, rh);
      continue;
    }

    const floorLitBias = r < 2 ? 0.62 : rand() < 0.16 ? 0.1 : 0.24 + rand() * 0.48;
    const floorWarm = rand() < 0.65;
    for (let c = 0; c < cols; c++) {
      const px = c * cw + 2;
      const py = r * rh + 4;
      const pw = cw - 4;
      const ph = rh - 7;

      // Subtle per-pane glass reflection variance (simulates slight real curtain-wall panel bowing!)
      const tintShift = (rand() - 0.5) * 44;
      const pg = ctx.createLinearGradient(px, py, px + pw * 0.3, py + ph);
      pg.addColorStop(
        0,
        `rgb(${Math.min(255, Math.max(20, Math.round(baseGlassHex[0] + tintShift + 52)))}, ${Math.min(255, Math.max(30, Math.round(baseGlassHex[1] + tintShift + 62)))}, ${Math.min(255, Math.max(40, Math.round(baseGlassHex[2] + tintShift + 74)))})`
      );
      pg.addColorStop(
        0.55,
        `rgb(${Math.min(255, Math.max(20, Math.round(baseGlassHex[0] + tintShift * 0.5)))}, ${Math.min(255, Math.max(25, Math.round(baseGlassHex[1] + tintShift * 0.5)))}, ${Math.min(255, Math.max(35, Math.round(baseGlassHex[2] + tintShift * 0.5)))})`
      );
      pg.addColorStop(
        1,
        `rgb(${Math.min(255, Math.max(12, Math.round(baseGlassHex[0] - 26 + tintShift * 0.3)))}, ${Math.min(255, Math.max(18, Math.round(baseGlassHex[1] - 20 + tintShift * 0.3)))}, ${Math.min(255, Math.max(24, Math.round(baseGlassHex[2] - 12 + tintShift * 0.3)))})`
      );
      ctx.fillStyle = pg;
      ctx.fillRect(px, py, pw, ph);

      // Realistic faint interior office ceiling slab + occasional pulled blinds
      if (rand() < 0.32) {
        const blindH = ph * (0.25 + rand() * 0.45);
        ctx.fillStyle = 'rgba(215, 224, 232, 0.24)';
        ctx.fillRect(px, py, pw, blindH);
      }
      ctx.fillStyle = 'rgba(16, 28, 42, 0.22)';
      ctx.fillRect(px, py, pw, 3);

      // Diagonal daylight sky-sheen glint across glass panes
      if (rand() < 0.6) {
        ctx.fillStyle = `rgba(230, 246, 255, ${(0.08 + rand() * 0.14).toFixed(2)})`;
        ctx.beginPath();
        ctx.moveTo(px, py + ph * 0.35);
        ctx.lineTo(px + pw * 0.72, py);
        ctx.lineTo(px + pw, py);
        ctx.lineTo(px + pw * 0.18, py + ph * 0.55);
        ctx.closePath();
        ctx.fill();
      }

      if (rand() < floorLitBias) {
        const a = 0.42 + rand() * 0.52;
        eCtx.fillStyle = floorWarm
          ? `rgba(255,${204 + Math.floor(rand() * 34)},${132 + Math.floor(rand() * 44)},${a.toFixed(2)})`
          : `rgba(215,232,255,${a.toFixed(2)})`;
        eCtx.fillRect(px + 1, py + 1, pw - 2, ph - 2);
      }
    }

    // Crisp opaque structural horizontal spandrel beam (matte aluminum/stone in roughness map)
    const spH = Math.max(4, Math.round(rh * 0.2));
    ctx.fillStyle = spandrelColor;
    ctx.fillRect(0, r * rh, w, spH);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(0, r * rh + spH, w, 1.5);
    rCtx.fillStyle = '#cfcfcf';
    rCtx.fillRect(0, r * rh, w, spH);
  }

  if (accentStyle === 'arabian') {
    ctx.strokeStyle = 'rgba(226, 210, 182, 0.42)';
    ctx.lineWidth = 3;
    rCtx.strokeStyle = '#c8c8c8';
    rCtx.lineWidth = 3;
    for (let i = -h; i < w + h; i += 64) {
      for (const t of [ctx, rCtx]) {
        t.beginPath();
        t.moveTo(i, 0);
        t.lineTo(i + h * 0.5, h);
        t.stroke();
        t.beginPath();
        t.moveTo(i + h * 0.5, 0);
        t.lineTo(i, h);
        t.stroke();
      }
    }
  } else if (accentStyle === 'gold') {
    ctx.fillStyle = 'rgba(228, 186, 108, 0.62)';
    rCtx.fillStyle = '#a8a8a8';
    for (let c = 0; c <= cols; c += 2) {
      ctx.fillRect(c * cw - 2, 0, 4, h);
      rCtx.fillRect(c * cw - 2, 0, 4, h);
    }
  }

  // Crisp vertical brushed-aluminum mullions (1:1 matched between albedo & roughness!)
  ctx.fillStyle = mullionColor;
  rCtx.fillStyle = '#c9c9c9';
  for (let c = 0; c <= cols; c++) {
    ctx.fillRect(c * cw - 1.5, 0, 3, h);
    rCtx.fillRect(c * cw - 1.5, 0, 3, h);
  }

  const color = new THREE.CanvasTexture(cColor);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.anisotropy = maxAnisotropy;

  const emissive = new THREE.CanvasTexture(cEm);
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.wrapS = THREE.RepeatWrapping;
  emissive.wrapT = THREE.RepeatWrapping;
  emissive.anisotropy = maxAnisotropy;

  const roughness = new THREE.CanvasTexture(cRough);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.anisotropy = maxAnisotropy;

  return { color, emissive, roughness };
}

function makeTowerRoughnessMap(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#242424';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#b5b5b5';
  for (let r = 0; r <= 28; r++) ctx.fillRect(0, (r * h) / 28, w, 4);
  for (let c = 0; c <= 10; c++) ctx.fillRect((c * w) / 10 - 1, 0, 2, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeBurjDohaDiagrid(maxAnisotropy: number) {
  const size = 512;
  const cColor = document.createElement('canvas');
  cColor.width = size;
  cColor.height = size;
  const ctx = cColor.getContext('2d')!;
  const cEm = document.createElement('canvas');
  cEm.width = size;
  cEm.height = size;
  const eCtx = cEm.getContext('2d')!;
  const cRough = document.createElement('canvas');
  cRough.width = size;
  cRough.height = size;
  const rCtx = cRough.getContext('2d')!;

  // Reflective sapphire-blue curtain glass behind the cream mashrabiya lattice
  const glassGrad = ctx.createLinearGradient(0, 0, 0, size);
  glassGrad.addColorStop(0, '#72a8cf');
  glassGrad.addColorStop(0.5, '#3b6d96');
  glassGrad.addColorStop(1, '#264c6c');
  ctx.fillStyle = glassGrad;
  ctx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);
  // Mirror-smooth glass behind lattice
  rCtx.fillStyle = '#121212';
  rCtx.fillRect(0, 0, size, size);

  const rand = seededRand(9012);
  for (let y = 0; y < size; y += 16) {
    ctx.fillStyle = 'rgba(20, 38, 56, 0.25)';
    ctx.fillRect(0, y, size, 2);
    if (rand() < 0.78) {
      const a = 0.25 + rand() * 0.55;
      eCtx.fillStyle = rand() < 0.58 ? `rgba(255, 206, 130, ${a})` : `rgba(230, 236, 255, ${a * 0.65})`;
      eCtx.fillRect(0, y + 3, size, 9);
    }
  }
  const drawLattice = (t: CanvasRenderingContext2D, step: number, lw: number, color: string) => {
    t.strokeStyle = color;
    t.lineWidth = lw;
    for (let i = -size; i <= size * 2; i += step) {
      t.beginPath();
      t.moveTo(i, 0);
      t.lineTo(i + size, size);
      t.stroke();
      t.beginPath();
      t.moveTo(i, size);
      t.lineTo(i + size, 0);
      t.stroke();
    }
  };
  drawLattice(ctx, 64, 7, '#e2d9cb');
  drawLattice(ctx, 32, 3, '#d0c6b6');
  drawLattice(ctx, 16, 1.2, '#b8ad9c');
  drawLattice(eCtx, 64, 8, '#0c0c10');
  drawLattice(eCtx, 32, 3, '#101015');
  drawLattice(rCtx, 64, 7, '#dcdcdc');
  drawLattice(rCtx, 32, 3, '#cfcfcf');

  const color = new THREE.CanvasTexture(cColor);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.repeat.set(4, 3);
  color.anisotropy = maxAnisotropy;

  const emissive = new THREE.CanvasTexture(cEm);
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.wrapS = THREE.RepeatWrapping;
  emissive.wrapT = THREE.RepeatWrapping;
  emissive.repeat.set(4, 3);
  emissive.anisotropy = maxAnisotropy;

  const roughness = new THREE.CanvasTexture(cRough);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(4, 3);
  roughness.anisotropy = maxAnisotropy;

  return { color, emissive, roughness };
}

/**
 * Dense suburban Qatar street-grid + villa compound lots + courtyards + parks + glowing night streetlamps!
 * Covers the entire peninsula so there is ZERO bare desert anywhere.
 */
function makeSuburbCityGrid(maxAnisotropy: number) {
  const size = 1024;
  const cColor = document.createElement('canvas');
  cColor.width = size;
  cColor.height = size;
  const ctx = cColor.getContext('2d')!;

  const cEm = document.createElement('canvas');
  cEm.width = size;
  cEm.height = size;
  const eCtx = cEm.getContext('2d')!;

  const rand = seededRand(5150);

  // Warm paved limestone city ground base
  ctx.fillStyle = '#c4baab';
  ctx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  const cell = 128;
  for (let gx = 0; gx < size; gx += cell) {
    for (let gy = 0; gy < size; gy += cell) {
      // Residential block interior: manicured green park OR walled villa compound lots
      const roll = rand();
      if (roll < 0.14) {
        // Neighborhood green park with paths & roundabout lawn
        ctx.fillStyle = '#4e7544';
        ctx.fillRect(gx + 14, gy + 14, cell - 28, cell - 28);
        ctx.fillStyle = '#d4ccb8';
        ctx.beginPath();
        ctx.arc(gx + cell / 2, gy + cell / 2, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3b6434';
        ctx.beginPath();
        ctx.arc(gx + cell / 2, gy + cell / 2, 10, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Subdivided Qatari residential villa lots (4x4 walled plots per block!)
        const lot = (cell - 28) / 2;
        for (let lx = 0; lx < 2; lx++) {
          for (let ly = 0; ly < 2; ly++) {
            const x = gx + 14 + lx * lot;
            const y = gy + 14 + ly * lot;
            // Courtyard compound tile
            ctx.fillStyle = rand() > 0.5 ? '#d6ccbc' : '#c9beae';
            ctx.fillRect(x + 2, y + 2, lot - 4, lot - 4);
            // Tiny rooftop footprint & shaded courtyard garden
            ctx.fillStyle = rand() > 0.3 ? '#ebe4d8' : '#d9c4ad';
            ctx.fillRect(x + 8, y + 8, lot - 18, lot - 20);
            ctx.fillStyle = rand() > 0.4 ? '#4d7343' : '#9c9586';
            ctx.fillRect(x + 6, y + lot - 11, lot - 14, 5);
            // Subtle courtyard wall
            ctx.strokeStyle = '#9c9282';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(x + 2, y + 2, lot - 4, lot - 4);

            // Warm interior/courtyard glow at night
            if (rand() < 0.55) {
              eCtx.fillStyle = `rgba(255, 200, 122, ${(0.18 + rand() * 0.38).toFixed(2)})`;
              eCtx.fillRect(x + 9, y + 9, lot - 20, lot - 22);
            }
          }
        }
      }

      // Secondary neighborhood side streets
      ctx.fillStyle = '#363b42';
      ctx.fillRect(gx + cell / 2 - 4, gy + 10, 8, cell - 20);
      ctx.fillRect(gx + 10, gy + cell / 2 - 4, cell - 20, 8);
    }
  }

  // Wide primary asphalt boulevards with lane dashes & glowing sodium streetlights
  for (let i = 0; i < size; i += cell * 2) {
    ctx.fillStyle = '#252930';
    ctx.fillRect(i, 0, 22, size);
    ctx.fillRect(0, i, size, 22);

    // Sidewalks
    ctx.fillStyle = '#ded7c8';
    ctx.fillRect(i - 4, 0, 4, size);
    ctx.fillRect(i + 22, 0, 4, size);
    ctx.fillRect(0, i - 4, size, 4);
    ctx.fillRect(0, i + 22, size, 4);

    // Median & lane markings
    ctx.fillStyle = '#d4b46a';
    ctx.fillRect(i + 10, 0, 2, size);
    ctx.fillRect(0, i + 10, size, 2);

    ctx.fillStyle = '#d8d4cc';
    for (let j = 8; j < size; j += 28) {
      ctx.fillRect(i + 5, j, 1.5, 11);
      ctx.fillRect(i + 15.5, j, 1.5, 11);
      ctx.fillRect(j, i + 5, 11, 1.5);
      ctx.fillRect(j, i + 15.5, 11, 1.5);

      // Glowing amber streetlight pools along every avenue!
      eCtx.fillStyle = 'rgba(255, 198, 108, 0.85)';
      eCtx.beginPath();
      eCtx.arc(i + 2, j, 3.6, 0, Math.PI * 2);
      eCtx.arc(i + 20, j, 3.6, 0, Math.PI * 2);
      eCtx.arc(j, i + 2, 3.6, 0, Math.PI * 2);
      eCtx.arc(j, i + 20, 3.6, 0, Math.PI * 2);
      eCtx.fill();
    }
  }

  const albedo = new THREE.CanvasTexture(cColor);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(1, 1);
  albedo.anisotropy = maxAnisotropy;

  const emissive = new THREE.CanvasTexture(cEm);
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.wrapS = THREE.RepeatWrapping;
  emissive.wrapT = THREE.RepeatWrapping;
  emissive.repeat.set(1, 1);
  emissive.anisotropy = maxAnisotropy;

  return { albedo, emissive };
}

function makeCityGroundMaps(maxAnisotropy: number) {
  const size = 512;
  const cColor = document.createElement('canvas');
  cColor.width = size;
  cColor.height = size;
  const ctx = cColor.getContext('2d')!;
  const cEm = document.createElement('canvas');
  cEm.width = size;
  cEm.height = size;
  const eCtx = cEm.getContext('2d')!;

  ctx.fillStyle = '#c4baa8';
  ctx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < size; i += 128) {
    ctx.fillStyle = '#252930';
    ctx.fillRect(i, 0, 18, size);
    ctx.fillRect(0, i, size, 18);
    ctx.fillStyle = '#3b4048';
    ctx.fillRect(i + 64, 0, 8, size);
    ctx.fillRect(0, i + 64, size, 8);
    for (let j = 8; j < size; j += 24) {
      ctx.fillStyle = '#e0dcd2';
      ctx.fillRect(i + 8, j, 2, 10);
      ctx.fillRect(j, i + 8, 10, 2);
      eCtx.fillStyle = 'rgba(255, 200, 118, 0.85)';
      eCtx.beginPath();
      eCtx.arc(i + 2, j, 3, 0, Math.PI * 2);
      eCtx.arc(i + 16, j, 3, 0, Math.PI * 2);
      eCtx.arc(j, i + 2, 3, 0, Math.PI * 2);
      eCtx.arc(j, i + 16, 3, 0, Math.PI * 2);
      eCtx.fill();
    }
  }

  const albedo = new THREE.CanvasTexture(cColor);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(6, 6);
  albedo.anisotropy = maxAnisotropy;

  const emissive = new THREE.CanvasTexture(cEm);
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.wrapS = THREE.RepeatWrapping;
  emissive.wrapT = THREE.RepeatWrapping;
  emissive.repeat.set(6, 6);
  emissive.anisotropy = maxAnisotropy;
  return { albedo, emissive };
}

function makeSandstoneTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(3344);
  ctx.fillStyle = '#e0d3be';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 3500; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,248,236,0.16)' : 'rgba(138,112,84,0.12)';
    ctx.fillRect(rand() * size, rand() * size, 2 + rand() * 3, 1 + rand() * 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeRunwayTexture(labelSouth: string, labelNorth: string, maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(labelSouth.charCodeAt(2) * 199);

  ctx.fillStyle = '#202328';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 8000; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(rand() * w, rand() * h, 2, 4);
  }
  const grad = ctx.createLinearGradient(w * 0.22, 0, w * 0.78, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.5, 'rgba(6,7,9,0.62)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(w * 0.18, 80, w * 0.64, h - 160);

  ctx.fillStyle = '#ecece8';
  ctx.fillRect(22, 20, 9, h - 40);
  ctx.fillRect(w - 31, 20, 9, h - 40);
  for (let i = 0; i < 8; i++) {
    if (i === 4) continue;
    ctx.fillRect(56 + i * 50, 36, 28, 96);
    ctx.fillRect(56 + i * 50, h - 132, 28, 96);
  }
  ctx.font = 'bold 76px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(labelSouth, w / 2, h - 224);
  ctx.save();
  ctx.translate(w / 2, 224);
  ctx.rotate(Math.PI);
  ctx.fillText(labelNorth, 0, 0);
  ctx.restore();
  for (let d = 0; d < 3; d++) {
    const len = d === 0 ? 120 : 72;
    ctx.fillRect(w / 2 - 120, 320 + d * 125, 42, len);
    ctx.fillRect(w / 2 + 78, 320 + d * 125, 42, len);
    ctx.fillRect(w / 2 - 120, h - 320 - len - d * 125, 42, len);
    ctx.fillRect(w / 2 + 78, h - 320 - len - d * 125, 42, len);
  }
  for (let y = 300; y < h - 300; y += 92) ctx.fillRect(w / 2 - 5, y, 10, 48);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeLusailStadiumTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#f5d080');
  g.addColorStop(0.45, '#d49d40');
  g.addColorStop(1, '#7a5216');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#3f280c';
  ctx.lineWidth = 4.5;
  for (let x = -h; x < w + h; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + h * 0.7, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + h * 0.7, 0);
    ctx.stroke();
  }
  ctx.strokeStyle = '#ffe8b0';
  ctx.lineWidth = 1.6;
  for (let y = 0; y < h; y += 26) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(4, 1);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeAircraftPanelBump(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#5c5c5c';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function makeRadialGradient(inner: string, outer: string, size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeVillaFacadePair(maxAnisotropy: number) {
  const w = 256;
  const h = 256;
  const cColor = document.createElement('canvas');
  cColor.width = w;
  cColor.height = h;
  const ctx = cColor.getContext('2d')!;
  const cEm = document.createElement('canvas');
  cEm.width = w;
  cEm.height = h;
  const eCtx = cEm.getContext('2d')!;
  const rand = seededRand(7741);

  // Warm Qatari stucco limestone gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#f3ecdf');
  grad.addColorStop(0.5, '#e8dcc8');
  grad.addColorStop(1, '#cfc1a8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  // Subtle plaster grain
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,252,244,0.14)' : 'rgba(130,110,82,0.08)';
    ctx.fillRect(rand() * w, rand() * h, 2, 2);
  }

  // Parapet coping cornice at top & horizontal belt course molding between floors
  ctx.fillStyle = '#c4b195';
  ctx.fillRect(0, 0, w, 12);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 12, w, 5);
  ctx.fillStyle = '#bda98c';
  ctx.fillRect(0, 122, w, 9);
  ctx.fillStyle = '#f6f1e6';
  ctx.fillRect(0, 131, w, 4);
  // Darkened plinth skirt at ground level so villas sit grounded
  ctx.fillStyle = '#9e8e76';
  ctx.fillRect(0, h - 18, w, 18);

  // Arched recessed villa windows on both floors
  const drawArchWin = (x: number, y: number, ww: number, wh: number, lit: boolean) => {
    // Recessed limestone frame
    ctx.fillStyle = '#d3c2a6';
    ctx.fillRect(x - 4, y - 4, ww + 8, wh + 8);
    // Dark tinted glass interior
    ctx.fillStyle = '#1d2d3b';
    ctx.beginPath();
    ctx.arc(x + ww / 2, y + ww / 2, ww / 2, Math.PI, 0);
    ctx.lineTo(x + ww, y + wh);
    ctx.lineTo(x, y + wh);
    ctx.closePath();
    ctx.fill();
    // Window mullion cross
    ctx.strokeStyle = '#6f6556';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + ww / 2, y);
    ctx.lineTo(x + ww / 2, y + wh);
    ctx.moveTo(x, y + wh * 0.55);
    ctx.lineTo(x + ww, y + wh * 0.55);
    ctx.stroke();
    // Sill
    ctx.fillStyle = '#c2b093';
    ctx.fillRect(x - 6, y + wh, ww + 12, 5);

    if (lit) {
      eCtx.fillStyle = `rgba(255, ${198 + Math.floor(rand() * 34)}, ${118 + Math.floor(rand() * 38)}, ${(0.6 + rand() * 0.35).toFixed(2)})`;
      eCtx.beginPath();
      eCtx.arc(x + ww / 2, y + ww / 2, ww / 2 - 2, Math.PI, 0);
      eCtx.lineTo(x + ww - 2, y + wh - 2);
      eCtx.lineTo(x + 2, y + wh - 2);
      eCtx.closePath();
      eCtx.fill();
    }
  };

  for (let c = 0; c < 4; c++) {
    const wx = 18 + c * 60;
    drawArchWin(wx, 40, 28, 54, rand() < 0.58);
    if (c === 1) {
      // Grand entry portal on ground floor
      ctx.fillStyle = '#5a3d28';
      ctx.fillRect(wx - 2, 162, 34, 76);
      ctx.fillStyle = '#c9a66b';
      ctx.fillRect(wx + 12, 198, 4, 14);
      eCtx.fillStyle = 'rgba(255, 210, 128, 0.72)';
      eCtx.fillRect(wx - 10, 160, 6, 12);
      eCtx.fillRect(wx + 36, 160, 6, 12);
    } else {
      drawArchWin(wx, 158, 28, 52, rand() < 0.65);
    }
  }

  const color = new THREE.CanvasTexture(cColor);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.ClampToEdgeWrapping;
  color.anisotropy = maxAnisotropy;

  const emissive = new THREE.CanvasTexture(cEm);
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.wrapS = THREE.RepeatWrapping;
  emissive.wrapT = THREE.ClampToEdgeWrapping;
  emissive.anisotropy = maxAnisotropy;
  return { color, emissive };
}

function makeMidriseFacadePair(maxAnisotropy: number) {
  const w = 512;
  const h = 512;
  const cColor = document.createElement('canvas');
  cColor.width = w;
  cColor.height = h;
  const ctx = cColor.getContext('2d')!;
  const cEm = document.createElement('canvas');
  cEm.width = w;
  cEm.height = h;
  const eCtx = cEm.getContext('2d')!;
  const rand = seededRand(8832);

  // Warm sand-grey concrete & limestone piers
  ctx.fillStyle = '#d8cdba';
  ctx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  const floors = 8;
  const bays = 6;
  const fh = h / floors;
  const bw = w / bays;

  for (let r = 0; r < floors; r++) {
    const y = r * fh;
    const isGround = r === floors - 1;
    // Deep horizontal recessed balcony band shadow
    ctx.fillStyle = isGround ? '#6e6456' : '#a89b87';
    ctx.fillRect(0, y, w, 9);
    for (let c = 0; c < bays; c++) {
      const x = c * bw;
      // Dark interior balcony recess & glass slider
      ctx.fillStyle = isGround ? '#232f3a' : '#25394a';
      ctx.fillRect(x + 8, y + 11, bw - 16, fh - (isGround ? 14 : 26));

      // Balcony glass railing on upper floors
      if (!isGround) {
        ctx.fillStyle = 'rgba(130, 178, 204, 0.55)';
        ctx.fillRect(x + 5, y + fh - 22, bw - 10, 14);
        ctx.fillStyle = '#ede6d8';
        ctx.fillRect(x + 3, y + fh - 24, bw - 6, 3);
        ctx.fillRect(x + 3, y + fh - 9, bw - 6, 9);
      } else {
        // Retail shopfront awning
        ctx.fillStyle = c % 2 === 0 ? '#5c0632' : '#2c5a6e';
        ctx.fillRect(x + 6, y + 8, bw - 12, 9);
      }

      // Vertical limestone pilasters with shading
      ctx.fillStyle = '#e5dccb';
      ctx.fillRect(x, y, 7, fh);
      ctx.fillStyle = '#bfb19a';
      ctx.fillRect(x + bw - 6, y, 6, fh);

      if (rand() < (isGround ? 0.85 : 0.44)) {
        const warm = rand() < 0.72;
        eCtx.fillStyle = warm
          ? `rgba(255, ${198 + Math.floor(rand() * 38)}, ${118 + Math.floor(rand() * 44)}, ${(0.45 + rand() * 0.48).toFixed(2)})`
          : `rgba(206, 228, 255, ${(0.38 + rand() * 0.42).toFixed(2)})`;
        eCtx.fillRect(x + 11, y + 14, bw - 22, fh - (isGround ? 18 : 30));
      }
    }
  }

  const color = new THREE.CanvasTexture(cColor);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.anisotropy = maxAnisotropy;

  const emissive = new THREE.CanvasTexture(cEm);
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.wrapS = THREE.RepeatWrapping;
  emissive.wrapT = THREE.RepeatWrapping;
  emissive.anisotropy = maxAnisotropy;
  return { color, emissive };
}

function makeRoadAsphaltPair(maxAnisotropy: number) {
  const w = 256;
  const h = 512;
  const cColor = document.createElement('canvas');
  cColor.width = w;
  cColor.height = h;
  const ctx = cColor.getContext('2d')!;
  const cEm = document.createElement('canvas');
  cEm.width = w;
  cEm.height = h;
  const eCtx = cEm.getContext('2d')!;
  const rand = seededRand(6022);

  // Dark slate asphalt base
  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  // Crisp micro-aggregate asphalt grain
  for (let i = 0; i < 6500; i++) {
    const shade = rand() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${(0.02 + rand() * 0.045).toFixed(3)})`;
    ctx.fillRect(rand() * w, rand() * h, 1.5, 2.5);
  }

  // Subtle tire wear ruts in each lane
  const drawTrack = (x: number, tw: number) => {
    const g = ctx.createLinearGradient(x - tw / 2, 0, x + tw / 2, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(8,10,13,0.34)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - tw / 2, 0, tw, h);
  };
  drawTrack(62, 34);
  drawTrack(104, 30);
  drawTrack(152, 30);
  drawTrack(194, 34);

  // Outer raised sandstone/concrete curbs & shoulders
  ctx.fillStyle = '#b9afa0';
  ctx.fillRect(0, 0, 13, h);
  ctx.fillRect(w - 13, 0, 13, h);
  ctx.fillStyle = '#eceae4';
  ctx.fillRect(13, 0, 5, h);
  ctx.fillRect(w - 18, 0, 5, h);

  // Warm yellow double median line
  ctx.fillStyle = '#e5b84b';
  ctx.fillRect(w / 2 - 4, 0, 2.8, h);
  ctx.fillRect(w / 2 + 1.2, 0, 2.8, h);

  // Razor-sharp dashed white lane dividers
  ctx.fillStyle = '#f2f2ee';
  for (let y = 16; y < h; y += 64) {
    ctx.fillRect(74, y, 3.5, 32);
    ctx.fillRect(w - 77.5, y, 3.5, 32);
  }

  // Subtle amber sodium streetlamp pools on outer curbs for night driving beauty
  for (const ly of [64, 192, 320, 448]) {
    const drawPool = (px: number) => {
      const rg = eCtx.createRadialGradient(px, ly, 2, px, ly, 42);
      rg.addColorStop(0, 'rgba(255, 206, 128, 0.85)');
      rg.addColorStop(0.45, 'rgba(255, 168, 72, 0.25)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      eCtx.fillStyle = rg;
      eCtx.fillRect(px - 44, ly - 44, 88, 88);
    };
    drawPool(16);
    drawPool(w - 16);
  }

  const color = new THREE.CanvasTexture(cColor);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = THREE.ClampToEdgeWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.anisotropy = maxAnisotropy;

  const emissive = new THREE.CanvasTexture(cEm);
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.wrapS = THREE.ClampToEdgeWrapping;
  emissive.wrapT = THREE.RepeatWrapping;
  emissive.anisotropy = maxAnisotropy;
  return { color, emissive };
}

function makeRoofGravelTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(4488);

  // Realistic sunlit Arabian concrete/gravel roof membrane
  ctx.fillStyle = '#8b8479';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 4200; i++) {
    const shade = rand() > 0.5 ? 245 : 38;
    ctx.fillStyle = `rgba(${shade},${shade - 6},${shade - 14},${(0.05 + rand() * 0.09).toFixed(2)})`;
    ctx.fillRect(rand() * size, rand() * size, 2 + rand() * 3, 2 + rand() * 3);
  }
  // Subtle roof waterproof seam grid & concrete parapet border shadow
  ctx.strokeStyle = 'rgba(42, 38, 34, 0.25)';
  ctx.lineWidth = 2;
  for (let i = 0; i < size; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(30, 26, 22, 0.42)';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, size - 10, size - 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeStuccoWindowRoughness(
  maxAnisotropy: number,
  cols: number,
  rows: number,
  padX: number,
  padTop: number,
  padBot: number
): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  // Matte limestone/stucco walls (~0.9 roughness)
  ctx.fillStyle = '#e5e5e5';
  ctx.fillRect(0, 0, w, h);
  const cw = w / cols;
  const rh = h / rows;
  // Glossy recessed glass windows (~0.16 roughness) catch sunlight realistically
  ctx.fillStyle = '#292929';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillRect(c * cw + padX, r * rh + padTop, cw - padX * 2, rh - padTop - padBot);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeCartoonGradientMap(): THREE.DataTexture {
  // Crisp 3-band cel-shading ramp: deep shadow -> vibrant midtone -> bright highlight
  const data = new Uint8Array([
    126, 126, 126, 255,
    196, 196, 196, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function makeCartoonWindowFacade(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Pure bright white base so instanceColor / material color multiplies cleanly into vivid candy colors!
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  // Subtle cheerful horizontal comic floor bands
  const cols = 4;
  const rows = 8;
  const cw = w / cols;
  const rh = h / rows;
  for (let r = 0; r < rows; r++) {
    ctx.fillStyle = r % 2 === 0 ? 'rgba(255,255,255,0.1)' : 'rgba(20,38,70,0.06)';
    ctx.fillRect(0, r * rh, w, rh);
    ctx.fillStyle = 'rgba(24,42,74,0.22)';
    ctx.fillRect(0, r * rh, w, 4);

    for (let c = 0; c < cols; c++) {
      const wx = c * cw + 11;
      const wy = r * rh + 12;
      const ww = cw - 22;
      const wh = rh - 22;
      const rad = 8;

      // Chunky comic dark-navy border outline around each rounded window
      ctx.fillStyle = '#203252';
      ctx.beginPath();
      ctx.roundRect(wx - 3, wy - 3, ww + 6, wh + 6, rad + 2);
      ctx.fill();

      // Bright cheerful sky-blue cartoon glass interior
      const wg = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      wg.addColorStop(0, '#a6ecff');
      wg.addColorStop(1, '#44b8f5');
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.roundRect(wx, wy, ww, wh, rad);
      ctx.fill();

      // Cute diagonal comic gloss shine streak
      ctx.fillStyle = 'rgba(255,255,255,0.78)';
      ctx.beginPath();
      ctx.moveTo(wx + 5, wy + wh * 0.45);
      ctx.lineTo(wx + ww * 0.55, wy + 4);
      ctx.lineTo(wx + ww * 0.78, wy + 4);
      ctx.lineTo(wx + 5, wy + wh * 0.68);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Bold white cornice top bar
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, 10);
  ctx.fillStyle = '#203252';
  ctx.fillRect(0, 10, w, 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeCartoonRoofTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  // Soft playful diagonal comic roof stripes
  ctx.fillStyle = 'rgba(130, 195, 255, 0.22)';
  for (let i = -size; i < size * 2; i += 48) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 24, 0);
    ctx.lineTo(i - size + 24, size);
    ctx.lineTo(i - size, size);
    ctx.closePath();
    ctx.fill();
  }

  // Cute helipad / rooftop toy border frame
  ctx.strokeStyle = 'rgba(32, 50, 82, 0.45)';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, size - 14, size - 14);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 18, size - 36, size - 36);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTextureSet {
  const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);

  const pairA = makeCurtainWallPair(101, [92, 146, 188], '#98aab8', '#465a6e', 12, 32, maxAnisotropy, 'modern');
  const pairB = makeCurtainWallPair(202, [76, 122, 162], '#cfc2ae', '#645a4e', 10, 26, maxAnisotropy, 'arabian');
  const pairC = makeCurtainWallPair(303, [112, 138, 164], '#e2dbd0', '#8d8476', 14, 34, maxAnisotropy, 'gold');
  const pairD = makeCurtainWallPair(404, [66, 152, 168], '#89a3ae', '#36545f', 11, 28, maxAnisotropy, 'teal');

  const towerRoughness = makeTowerRoughnessMap(maxAnisotropy);
  const diagrid = makeBurjDohaDiagrid(maxAnisotropy);
  const suburb = makeSuburbCityGrid(maxAnisotropy);
  const sandstoneAlbedo = makeSandstoneTexture(maxAnisotropy);
  const runwayAlbedoR = makeRunwayTexture('34R', '16L', maxAnisotropy);
  const runwayAlbedoL = makeRunwayTexture('34L', '16R', maxAnisotropy);
  const lusailStadiumMap = makeLusailStadiumTexture(maxAnisotropy);
  const cityMaps = makeCityGroundMaps(maxAnisotropy);
  const aircraftPanelBump = makeAircraftPanelBump();
  const villaPair = makeVillaFacadePair(maxAnisotropy);
  const villaRoughness = makeStuccoWindowRoughness(maxAnisotropy, 4, 2, 18, 36, 26);
  const midrisePair = makeMidriseFacadePair(maxAnisotropy);
  const midriseRoughness = makeStuccoWindowRoughness(maxAnisotropy, 6, 8, 5, 5, 8);
  const roofAlbedo = makeRoofGravelTexture(maxAnisotropy);
  const roadPair = makeRoadAsphaltPair(maxAnisotropy);
  const cartoonGradient = makeCartoonGradientMap();
  const cartoonWindowFacade = makeCartoonWindowFacade(maxAnisotropy);
  const cartoonRoof = makeCartoonRoofTexture(maxAnisotropy);
  const contactShadow = makeRadialGradient('rgba(0,0,0,0.52)', 'rgba(0,0,0,0)', 128);
  const softGlow = makeRadialGradient('rgba(255,214,140,0.95)', 'rgba(255,160,60,0)', 128);

  const all: THREE.Texture[] = [
    pairA.color, pairA.emissive, pairA.roughness,
    pairB.color, pairB.emissive, pairB.roughness,
    pairC.color, pairC.emissive, pairC.roughness,
    pairD.color, pairD.emissive, pairD.roughness,
    towerRoughness,
    diagrid.color, diagrid.emissive, diagrid.roughness,
    suburb.albedo, suburb.emissive,
    sandstoneAlbedo,
    runwayAlbedoR, runwayAlbedoL,
    lusailStadiumMap,
    cityMaps.albedo, cityMaps.emissive,
    aircraftPanelBump,
    villaPair.color, villaPair.emissive, villaRoughness,
    midrisePair.color, midrisePair.emissive, midriseRoughness,
    roofAlbedo,
    roadPair.color, roadPair.emissive,
    cartoonGradient, cartoonWindowFacade, cartoonRoof,
    contactShadow,
    softGlow,
  ];

  return {
    towerFacades: [pairA.color, pairB.color, pairC.color, pairD.color],
    towerEmissive: [pairA.emissive, pairB.emissive, pairC.emissive, pairD.emissive],
    towerRoughness,
    towerRoughnessMaps: [pairA.roughness, pairB.roughness, pairC.roughness, pairD.roughness],
    diagridColor: diagrid.color,
    diagridEmissive: diagrid.emissive,
    diagridRoughness: diagrid.roughness,
    suburbGround: suburb.albedo,
    suburbEmissive: suburb.emissive,
    sandstoneAlbedo,
    runwayAlbedoR,
    runwayAlbedoL,
    lusailStadiumMap,
    cityGround: cityMaps.albedo,
    cityGroundEmissive: cityMaps.emissive,
    aircraftPanelBump,
    villaFacade: villaPair.color,
    villaEmissive: villaPair.emissive,
    villaRoughness,
    midriseFacade: midrisePair.color,
    midriseEmissive: midrisePair.emissive,
    midriseRoughness,
    roofAlbedo,
    roadAsphalt: roadPair.color,
    roadEmissive: roadPair.emissive,
    cartoonGradient,
    cartoonWindowFacade,
    cartoonRoof,
    contactShadow,
    softGlow,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
