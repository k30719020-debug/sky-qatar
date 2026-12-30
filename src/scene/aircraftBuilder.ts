import * as THREE from 'three';
import type { AircraftSpec } from '../types';

export interface BuiltAircraft {
  group: THREE.Group;
  gearGroup: THREE.Group;
  propellers: THREE.Object3D[];
  afterburners: THREE.Mesh[];
  strobeLights: THREE.Mesh[];
  vaporCone: THREE.Mesh;
  cockpitFrame: THREE.Group;
  dispose: () => void;
}

/**
 * Helper to loft a crisp 3D wing / stabilizer / tailfin with proper bevels.
 * Shape coords are (spanX, chordZ) where +chordZ = nose (-Z world after rotation).
 */
function buildAirfoilPanel(
  pts: [number, number][],
  thickness: number,
  mat: THREE.Material
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.42,
    bevelSize: Math.min(0.14, thickness * 0.55),
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -thickness * 0.5, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Helper for a sleek vertical tailfin built in the YZ plane (chordZ, heightY).
 * +chordZ points toward tail (+Z world).
 */
function buildVerticalFin(
  pts: [number, number][],
  thickness: number,
  mat: THREE.Material
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.35,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  // Rotate so shape X -> world +Z (tail), shape Y -> world +Y (up), depth -> world X
  geo.rotateY(-Math.PI / 2);
  geo.translate(thickness * 0.5, 0, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds a sleek lofted fuselage from cross-section stations along Z (nose=-Z, tail=+Z).
 * Each station is [z, widthHalf, heightHalf, yOffset].
 */
function buildLoftedFuselage(
  stations: [number, number, number, number][],
  radialSegs: number,
  mat: THREE.Material
): THREE.Mesh {
  const rows = stations.length;
  const cols = radialSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < rows; r++) {
    const [z, rx, ry, yOff] = stations[r];
    const v = r / Math.max(1, rows - 1);
    for (let c = 0; c < cols; c++) {
      const u = c / radialSegs;
      const a = u * Math.PI * 2;
      // Slightly squared lower belly / crisp chine cross-section look via cos/sin
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      positions.push(ca * rx, sa * ry + yOff, z);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < radialSegs; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices.push(a, b, d);
      indices.push(b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function addNavAndStrobeLights(
  group: THREE.Group,
  wingX: number,
  wingY: number,
  wingZ: number,
  tailY: number,
  tailZ: number
): THREE.Mesh[] {
  const strobes: THREE.Mesh[] = [];
  const navGeo = new THREE.SphereGeometry(0.18, 10, 10);

  const red = new THREE.Mesh(navGeo, new THREE.MeshBasicMaterial({ color: '#ff2828' }));
  red.position.set(-wingX, wingY, wingZ);
  const green = new THREE.Mesh(navGeo, new THREE.MeshBasicMaterial({ color: '#24ff6a' }));
  green.position.set(wingX, wingY, wingZ);
  group.add(red, green);

  const strobeGeo = new THREE.SphereGeometry(0.22, 10, 10);
  const whiteMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const tailStrobe = new THREE.Mesh(strobeGeo, whiteMat);
  tailStrobe.position.set(0, tailY, tailZ);
  group.add(tailStrobe);
  strobes.push(tailStrobe);

  const wingStrobeL = new THREE.Mesh(strobeGeo, whiteMat);
  wingStrobeL.position.set(-wingX, wingY + 0.04, wingZ + 0.25);
  const wingStrobeR = wingStrobeL.clone();
  wingStrobeR.position.x = wingX;
  group.add(wingStrobeL, wingStrobeR);
  strobes.push(wingStrobeL, wingStrobeR);

  // Pulsing red anti-collision dorsal & belly beacons
  const beaconGeo = new THREE.SphereGeometry(0.16, 10, 10);
  const beaconMat = new THREE.MeshBasicMaterial({ color: '#ff2b2b' });
  const topBeacon = new THREE.Mesh(beaconGeo, beaconMat);
  topBeacon.position.set(0, Math.min(tailY * 0.52, 2.55), 0.8);
  const bellyBeacon = new THREE.Mesh(beaconGeo, beaconMat);
  bellyBeacon.position.set(0, -0.75, 0.2);
  group.add(topBeacon, bellyBeacon);
  strobes.push(topBeacon, bellyBeacon);

  return strobes;
}

function addTricycleGear(
  gearGroup: THREE.Group,
  noseZ: number,
  mainX: number,
  mainZ: number,
  height: number,
  wheelR: number,
  strutMat: THREE.Material,
  tireMat: THREE.Material,
  hubMat: THREE.Material,
  mainWheelsPerSide: 2 | 4 | 6 = 2
): void {
  const lampMat = new THREE.MeshBasicMaterial({ color: '#fff2cc' });
  const buildStrut = (x: number, z: number, count: number, isNose: boolean) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.075, height, 10), strutMat);
    leg.position.set(x, -height * 0.5, z);
    gearGroup.add(leg);

    // Hydraulic torque link brace
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.055, height * 0.34, 0.14), strutMat);
    brace.position.set(x, -height * 0.62, z + wheelR * 0.35);
    brace.rotation.x = 0.55;
    gearGroup.add(brace);

    const door = new THREE.Mesh(new THREE.BoxGeometry(0.08, height * 0.55, wheelR * 2.2), strutMat);
    door.position.set(x + (x >= 0 ? wheelR * 0.72 : -wheelR * 0.72), -0.35, z);
    gearGroup.add(door);

    if (isNose) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(wheelR * 0.28, 8, 8), lampMat);
      lamp.position.set(x, -height * 0.38, z - wheelR * 0.48);
      gearGroup.add(lamp);
    }

    const tireGeo = new THREE.CylinderGeometry(wheelR, wheelR, wheelR * 0.62, 16);
    tireGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(wheelR * 0.52, wheelR * 0.52, wheelR * 0.66, 12);
    hubGeo.rotateZ(Math.PI / 2);

    const xOffsets = count >= 2 ? [-wheelR * 0.56, wheelR * 0.56] : [0];
    const zOffsets =
      count === 6
        ? [-wheelR * 1.45, 0, wheelR * 1.45]
        : count === 4
        ? [-wheelR * 0.9, wheelR * 0.9]
        : [0];
    if (zOffsets.length > 1) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(wheelR * 0.42, wheelR * 0.28, wheelR * (zOffsets.length * 1.15)), strutMat);
      beam.position.set(x, -height + wheelR, z);
      gearGroup.add(beam);
    }
    for (const oz of zOffsets) {
      for (const ox of xOffsets) {
        const tire = new THREE.Mesh(tireGeo, tireMat);
        tire.position.set(x + ox, -height + wheelR, z + oz);
        const hub = new THREE.Mesh(hubGeo, hubMat);
        hub.position.copy(tire.position);
        gearGroup.add(tire, hub);
      }
    }
  };
  buildStrut(0, noseZ, 1, true);
  buildStrut(-mainX, mainZ, mainWheelsPerSide, false);
  buildStrut(mainX, mainZ, mainWheelsPerSide, false);
}

function addTurbofanEngine(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  radius: number,
  length: number,
  cowlingMat: THREE.Material,
  pylonMat: THREE.Material,
  titaniumMat: THREE.Material,
  metalDark: THREE.Material,
  spinList: THREE.Object3D[],
  pylonHeight = 1.4,
  chevron = false
): void {
  const pylon = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.42, pylonHeight, length * 0.8), pylonMat);
  pylon.position.set(x, y + radius * 0.68, z + length * 0.14);
  const cowling = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.89, length, 24), cowlingMat);
  cowling.rotation.x = Math.PI / 2;
  cowling.position.set(x, y, z);
  cowling.castShadow = true;
  const lip = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.96, radius * 0.095, 12, 24), titaniumMat);
  lip.position.set(x, y, z - length * 0.5);

  // Spinning turbofan intake blade hub
  const fanGroup = new THREE.Group();
  fanGroup.position.set(x, y, z - length * 0.43);
  const backDisc = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.88, 20), metalDark);
  backDisc.position.z = -0.05;
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.24, radius * 0.46, 12), titaniumMat);
  spinner.rotation.x = -Math.PI / 2;
  spinner.position.z = 0.08;
  fanGroup.add(backDisc, spinner);
  for (let b = 0; b < 10; b++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.14, radius * 0.86, 0.03), titaniumMat);
    blade.rotation.z = (b / 10) * Math.PI * 2;
    blade.rotation.x = 0.32;
    blade.position.set(Math.sin((b / 10) * Math.PI * 2) * radius * 0.38, Math.cos((b / 10) * Math.PI * 2) * radius * 0.38, 0.02);
    fanGroup.add(blade);
  }
  spinList.push(fanGroup);

  const exhaust = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.52, length * 0.42, 16), metalDark);
  exhaust.rotation.x = Math.PI / 2;
  exhaust.position.set(x, y, z + length * 0.62);
  parent.add(pylon, cowling, lip, fanGroup, exhaust);

  if (chevron) {
    const toothGeo = new THREE.ConeGeometry(radius * 0.18, radius * 0.4, 3);
    toothGeo.rotateX(Math.PI / 2);
    for (let t = 0; t < 12; t++) {
      const ang = (t / 12) * Math.PI * 2;
      const tooth = new THREE.Mesh(toothGeo, cowlingMat);
      tooth.position.set(x + Math.cos(ang) * radius * 0.84, y + Math.sin(ang) * radius * 0.84, z + length * 0.54);
      parent.add(tooth);
    }
  }
}

function addAirlinerFairingsAndAntennas(
  group: THREE.Group,
  wingSpan: number,
  wingY: number,
  wingZ: number,
  roofY: number,
  accentMat: THREE.Material,
  whiteMat: THREE.Material
): void {
  // Underwing flap-track fairings ("canoes")
  for (const frac of [0.28, 0.46, 0.64, 0.8]) {
    for (const sx of [-1, 1]) {
      const canoe = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.08, 2.4, 8), accentMat);
      canoe.rotation.x = Math.PI / 2;
      canoe.position.set(sx * wingSpan * frac, wingY - 0.34, wingZ + frac * 4.2);
      group.add(canoe);
    }
  }
  // Satcom dome + dorsal VHF blade antennas
  const satcom = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10), whiteMat);
  satcom.scale.set(0.85, 0.36, 2.4);
  satcom.position.set(0, roofY + 0.08, -1.8);
  const vhfF = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.68, 0.38), accentMat);
  vhfF.position.set(0, roofY + 0.34, -6.2);
  const vhfR = vhfF.clone();
  vhfR.position.set(0, roofY + 0.28, 5.2);
  group.add(satcom, vhfF, vhfR);
}

function addJetExhaustAndBurner(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  radius: number,
  colorHex: string,
  metalDark: THREE.Material,
  afterburners: THREE.Mesh[]
): void {
  // Petal-ring metallic nozzle shroud
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.08, radius * 0.92, 1.3, 18), metalDark);
  nozzle.rotation.x = Math.PI / 2;
  nozzle.position.set(x, y, z);
  parent.add(nozzle);

  // Hot glowing turbine core disc inside nozzle
  const coreDisc = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.82, 16),
    new THREE.MeshBasicMaterial({ color: '#ff9d42' })
  );
  coreDisc.position.set(x, y, z + 0.62);
  parent.add(coreDisc);

  // Outer volumetric afterburner plume + inner white-hot Mach diamond core
  const outerGeo = new THREE.ConeGeometry(radius * 0.86, 7.6, 16, 1, true);
  outerGeo.rotateX(Math.PI / 2);
  outerGeo.translate(0, 0, 3.8);
  const outer = new THREE.Mesh(
    outerGeo,
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  outer.position.set(x, y, z + 0.55);

  const innerGeo = new THREE.ConeGeometry(radius * 0.44, 4.4, 12, 1, true);
  innerGeo.rotateX(Math.PI / 2);
  innerGeo.translate(0, 0, 2.2);
  const inner = new THREE.Mesh(
    innerGeo,
    new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  // Mach shock diamond rings glowing along the exhaust plume
  for (let d = 0; d < 3; d++) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius * (0.42 - d * 0.08), radius * 0.09, 6, 12),
      new THREE.MeshBasicMaterial({
        color: '#fff4d6',
        transparent: true,
        opacity: 0.75 - d * 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    ring.position.z = 1.2 + d * 1.45;
    outer.add(ring);
  }
  outer.add(inner);
  outer.visible = false;
  parent.add(outer);
  afterburners.push(outer);
}

function buildMissileOrTank(length: number, radius: number, bodyMat: THREE.Material, tipMat: THREE.Material): THREE.Group {
  const m = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 10), bodyMat);
  body.rotation.x = Math.PI / 2;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, length * 0.25, 10), tipMat);
  cone.rotation.x = -Math.PI / 2;
  cone.position.z = -length * 0.62;
  const fin = new THREE.Mesh(new THREE.BoxGeometry(radius * 4.5, 0.03, length * 0.16), tipMat);
  fin.position.z = length * 0.42;
  m.add(body, cone, fin);
  return m;
}

function buildCockpitFrame(spec: AircraftSpec): THREE.Group {
  const frame = new THREE.Group();
  const [ox, oy, oz] = spec.physics.cockpitOffset;
  frame.position.set(ox, oy, oz);
  frame.visible = false;

  const dashMat = new THREE.MeshStandardMaterial({ color: '#10151d', roughness: 0.72, metalness: 0.25 });
  const barMat = new THREE.MeshStandardMaterial({ color: '#222a36', roughness: 0.4, metalness: 0.65 });
  const mfdMat = new THREE.MeshBasicMaterial({ color: '#2dd4bf' });
  const hudGlassMat = new THREE.MeshBasicMaterial({
    color: '#34e8c4',
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.34, 0.62), dashMat);
  dash.position.set(0, -0.36, -0.82);
  const mfdL = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.18), mfdMat);
  mfdL.position.set(-0.34, -0.28, -0.5);
  const mfdR = mfdL.clone();
  mfdR.position.x = 0.34;
  frame.add(dash, mfdL, mfdR);

  const leftBar = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.85, 0.055), barMat);
  leftBar.position.set(-0.62, 0.04, -0.78);
  leftBar.rotation.z = -0.34;
  leftBar.rotation.x = 0.26;
  const rightBar = leftBar.clone();
  rightBar.position.x = 0.62;
  rightBar.rotation.z = 0.34;
  frame.add(leftBar, rightBar);

  const hudGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.28), hudGlassMat);
  hudGlass.position.set(0, -0.02, -0.68);
  hudGlass.rotation.x = -0.22;
  frame.add(hudGlass);

  return frame;
}

export function buildAircraftModel(spec: AircraftSpec, panelBump?: THREE.Texture): BuiltAircraft {
  const group = new THREE.Group();
  const gearGroup = new THREE.Group();
  const propellers: THREE.Object3D[] = [];
  const afterburners: THREE.Mesh[] = [];
  let strobeLights: THREE.Mesh[] = [];

  const primaryMat = new THREE.MeshPhysicalMaterial({
    color: spec.livery.primary,
    roughness: 0.26,
    metalness: 0.62,
    clearcoat: 0.88,
    clearcoatRoughness: 0.14,
    bumpMap: panelBump,
    bumpScale: 0.045,
  });
  const secondaryMat = new THREE.MeshPhysicalMaterial({
    color: spec.livery.secondary,
    roughness: 0.28,
    metalness: 0.58,
    clearcoat: 0.68,
    clearcoatRoughness: 0.18,
    bumpMap: panelBump,
    bumpScale: 0.035,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: spec.livery.accent,
    roughness: 0.26,
    metalness: 0.55,
    clearcoat: 0.72,
  });
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: spec.livery.canopy,
    roughness: 0.05,
    metalness: 0.92,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.78,
  });
  const metalDark = new THREE.MeshStandardMaterial({ color: '#1f252e', roughness: 0.34, metalness: 0.9 });
  const titaniumMat = new THREE.MeshStandardMaterial({ color: '#8f98a3', roughness: 0.28, metalness: 0.92 });
  const tireMat = new THREE.MeshStandardMaterial({ color: '#14161a', roughness: 0.9, metalness: 0.04 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#f2f0eb', roughness: 0.35, metalness: 0.2 });

  if (spec.modelType === 'typhoon') {
    // === GTA 5 Lazer / Typhoon F-2K Fighter Jet ===
    // Sharp sculpted nose-to-tail fuselage
    const fuse = buildLoftedFuselage(
      [
        [-8.6, 0.06, 0.06, -0.08],
        [-7.2, 0.42, 0.38, -0.04],
        [-5.2, 0.78, 0.68, 0.0],
        [-2.8, 1.05, 0.82, 0.05],
        [0.0, 1.18, 0.86, 0.05],
        [3.0, 1.12, 0.82, 0.02],
        [5.4, 0.98, 0.72, 0.0],
        [6.1, 0.85, 0.62, 0.0],
      ],
      20,
      primaryMat
    );
    group.add(fuse);

    // Dark matte radar nosecone & pitot needle
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.0, 16), secondaryMat);
    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, -0.04, -7.8);
    const pitot = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.03, 1.1, 6), titaniumMat);
    pitot.rotation.x = -Math.PI / 2;
    pitot.position.set(0, -0.06, -9.2);
    group.add(nose, pitot);

    // Side-mounted sleek swept jet intakes with dark intake voids
    for (const sx of [-1.0, 1.0]) {
      const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.62, 5.2), secondaryMat);
      scoop.position.set(sx, -0.24, -0.4);
      const hole = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.46, 0.16), metalDark);
      hole.position.set(sx, -0.24, -3.02);
      group.add(scoop, hole);
    }

    // Framed gold-tinted bubble cockpit canopy + pilot silhouette + headrest!
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.62, 20, 14), canopyMat);
    canopy.scale.set(0.86, 0.84, 3.25);
    canopy.position.set(0, 0.74, -2.5);
    const frameArch = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.045, 8, 18, Math.PI), metalDark);
    frameArch.position.set(0, 0.62, -2.2);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), whiteMat);
    helmet.position.set(0, 0.66, -2.7);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.56, 0.2), metalDark);
    seat.position.set(0, 0.58, -2.25);
    group.add(canopy, frameArch, helmet, seat);

    // Dorsal spine fairing running cleanly to the tailfin
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.46, 6.2), secondaryMat);
    spine.position.set(0, 0.72, 2.2);
    group.add(spine);

    // Razor-sharp swept delta main wings + Burgundy livery trim
    const leftWing = buildAirfoilPanel(
      [
        [-0.95, 1.4],
        [-6.35, -3.2],
        [-6.35, -4.2],
        [-0.95, -4.7],
      ],
      0.16,
      primaryMat
    );
    const rightWing = buildAirfoilPanel(
      [
        [0.95, 1.4],
        [6.35, -3.2],
        [6.35, -4.2],
        [0.95, -4.7],
      ],
      0.16,
      primaryMat
    );
    leftWing.position.y = -0.05;
    rightWing.position.y = -0.05;
    group.add(leftWing, rightWing);

    // Swept forward canards
    const lc = buildAirfoilPanel(
      [
        [-0.62, 4.9],
        [-2.45, 3.85],
        [-2.45, 3.25],
        [-0.62, 3.45],
      ],
      0.1,
      accentMat
    );
    const rc = buildAirfoilPanel(
      [
        [0.62, 4.9],
        [2.45, 3.85],
        [2.45, 3.25],
        [0.62, 3.45],
      ],
      0.1,
      accentMat
    );
    lc.position.y = 0.08;
    rc.position.y = 0.08;
    group.add(lc, rc);

    // Tall swept vertical tailfin (Qatari burgundy stripe!)
    const fin = buildVerticalFin(
      [
        [1.4, 0.65],
        [5.75, 0.55],
        [6.3, 3.35],
        [5.0, 3.45],
      ],
      0.18,
      accentMat
    );
    group.add(fin);

    // Under-wing realistic drop tanks + wingtip missiles
    for (const sx of [-6.45, 6.45]) {
      const m = buildMissileOrTank(2.9, 0.09, whiteMat, accentMat);
      m.position.set(sx, -0.02, 3.55);
      group.add(m);
    }
    for (const sx of [-2.85, 2.85]) {
      const tank = buildMissileOrTank(3.6, 0.22, secondaryMat, primaryMat);
      tank.position.set(sx, -0.45, 2.1);
      group.add(tank);
    }

    // Twin detailed nozzles + blue Mach-diamond afterburners
    addJetExhaustAndBurner(group, -0.48, 0.0, 6.35, 0.44, spec.livery.afterburner, metalDark, afterburners);
    addJetExhaustAndBurner(group, 0.48, 0.0, 6.35, 0.44, spec.livery.afterburner, metalDark, afterburners);

    addTricycleGear(gearGroup, -4.6, 2.0, 1.45, spec.physics.gearHeight, 0.36, titaniumMat, tireMat, whiteMat);
    strobeLights = addNavAndStrobeLights(group, 6.5, 0.05, 3.6, 3.48, 6.2);
  } else if (spec.modelType === 'falcon') {
    // === Stealth Twin-Tail F-22 / Falcon X Interceptor ===
    const fuse = buildLoftedFuselage(
      [
        [-8.8, 0.06, 0.06, -0.06],
        [-6.6, 0.65, 0.46, 0.0],
        [-3.4, 1.38, 0.72, 0.08],
        [0.0, 1.85, 0.82, 0.1],
        [3.6, 1.72, 0.74, 0.06],
        [6.0, 1.32, 0.56, 0.02],
      ],
      16,
      primaryMat
    );
    group.add(fuse);

    // Diamond stealth wings
    const leftWing = buildAirfoilPanel(
      [
        [-1.35, 2.8],
        [-7.1, -1.8],
        [-6.8, -3.5],
        [-1.35, -3.6],
      ],
      0.18,
      primaryMat
    );
    const rightWing = buildAirfoilPanel(
      [
        [1.35, 2.8],
        [7.1, -1.8],
        [6.8, -3.5],
        [1.35, -3.6],
      ],
      0.18,
      primaryMat
    );
    group.add(leftWing, rightWing);

    // All-moving horizontal stabilators
    const ls = buildAirfoilPanel(
      [
        [-1.2, -3.9],
        [-4.2, -5.6],
        [-4.0, -6.5],
        [-1.2, -6.0],
      ],
      0.12,
      secondaryMat
    );
    const rs = buildAirfoilPanel(
      [
        [1.2, -3.9],
        [4.2, -5.6],
        [4.0, -6.5],
        [1.2, -6.0],
      ],
      0.12,
      secondaryMat
    );
    group.add(ls, rs);

    // Canted twin stealth vertical tails with gold accent tip
    const tL = buildVerticalFin(
      [
        [2.2, 0.5],
        [5.7, 0.4],
        [6.6, 2.95],
        [5.0, 3.05],
      ],
      0.15,
      secondaryMat
    );
    tL.position.x = -1.2;
    tL.rotation.z = 0.42;
    const tR = buildVerticalFin(
      [
        [2.2, 0.5],
        [5.7, 0.4],
        [6.6, 2.95],
        [5.0, 3.05],
      ],
      0.15,
      secondaryMat
    );
    tR.position.x = 1.2;
    tR.rotation.z = -0.42;
    group.add(tL, tR);

    // Gold-tinted stealth canopy + intakes
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.66, 20, 14), canopyMat);
    canopy.scale.set(0.95, 0.72, 3.15);
    canopy.position.set(0, 0.72, -3.0);
    group.add(canopy);
    for (const sx of [-1.42, 1.42]) {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.58, 0.3), metalDark);
      intake.position.set(sx, -0.02, -3.1);
      intake.rotation.y = sx > 0 ? 0.28 : -0.28;
      group.add(intake);
    }

    // Gold trim stripes along leading edge
    const stripeL = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.08, 0.24), accentMat);
    stripeL.position.set(-4.0, 0.14, 0.6);
    stripeL.rotation.y = 0.66;
    const stripeR = stripeL.clone();
    stripeR.position.x = 4.0;
    stripeR.rotation.y = -0.66;
    group.add(stripeL, stripeR);

    addJetExhaustAndBurner(group, -0.68, 0.0, 6.25, 0.48, spec.livery.afterburner, metalDark, afterburners);
    addJetExhaustAndBurner(group, 0.68, 0.0, 6.25, 0.48, spec.livery.afterburner, metalDark, afterburners);
    addTricycleGear(gearGroup, -4.8, 2.2, 1.5, spec.physics.gearHeight, 0.38, titaniumMat, tireMat, whiteMat);
    strobeLights = addNavAndStrobeLights(group, 7.0, 0.08, 2.8, 3.1, 6.3);
  } else if (spec.modelType === 'a350') {
    // === Doha Airliner A350-Q Widebody Flagship ===
    const fuse = buildLoftedFuselage(
      [
        [-19.5, 0.08, 0.08, -0.25],
        [-17.8, 1.45, 1.25, -0.15],
        [-15.2, 2.15, 2.08, 0.0],
        [-12.0, 2.35, 2.38, 0.05],
        [9.5, 2.35, 2.38, 0.05],
        [15.0, 1.78, 1.85, 0.3],
        [19.2, 0.42, 0.56, 0.72],
      ],
      28,
      primaryMat
    );
    group.add(fuse);

    // Smooth contoured burgundy livery aft fuselage wrap
    const aftWrap = buildLoftedFuselage(
      [
        [5.2, 2.38, 2.41, 0.05],
        [9.5, 2.38, 2.41, 0.05],
        [15.0, 1.81, 1.88, 0.3],
        [19.25, 0.44, 0.58, 0.72],
      ],
      28,
      secondaryMat
    );
    group.add(aftWrap);

    // Passenger window row dots on both sides
    const winMat = new THREE.MeshBasicMaterial({ color: '#1b2a3c' });
    for (let z = -12.5; z <= 11.5; z += 1.05) {
      for (const sx of [-2.36, 2.36]) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 0.24), winMat);
        w.position.set(sx, 0.52, z);
        group.add(w);
      }
    }

    // Iconic A350 wrap-around black raccoon cockpit glass (facing up & forward)
    const mask = new THREE.Mesh(new THREE.CylinderGeometry(1.86, 2.1, 1.55, 20, 1, false, -0.95, 1.9), canopyMat);
    mask.rotation.x = -Math.PI / 2;
    mask.position.set(0, 0.46, -15.65);
    group.add(mask);

    // Swept graceful widebody wings + blended sharklet winglets
    const lw = buildAirfoilPanel(
      [
        [-1.8, 3.8],
        [-21.2, -5.2],
        [-21.2, -6.5],
        [-1.8, -5.0],
      ],
      0.44,
      primaryMat
    );
    lw.position.y = -0.68;
    lw.rotation.z = -0.05;
    const rw = buildAirfoilPanel(
      [
        [1.8, 3.8],
        [21.2, -5.2],
        [21.2, -6.5],
        [1.8, -5.0],
      ],
      0.44,
      primaryMat
    );
    rw.position.y = -0.68;
    rw.rotation.z = 0.05;
    group.add(lw, rw);

    const wlL = buildVerticalFin(
      [
        [5.2, 0.2],
        [6.6, 0.2],
        [7.4, 3.4],
        [6.6, 3.4],
      ],
      0.16,
      secondaryMat
    );
    wlL.position.set(-21.1, 0.45, 0);
    wlL.rotation.z = 0.28;
    const wlR = wlL.clone();
    wlR.position.x = 21.1;
    wlR.rotation.z = -0.28;
    group.add(wlL, wlR);

    // Twin massive underwing turbofans with spinning fan blades + flap-track canoes + Satcom
    for (const sx of [-7.4, 7.4]) {
      addTurbofanEngine(group, sx, -2.65, -1.4, 1.48, 5.2, primaryMat, accentMat, titaniumMat, metalDark, propellers, 1.45);
    }
    addAirlinerFairingsAndAntennas(group, 20.5, -0.75, 1.4, 2.38, accentMat, whiteMat);

    // Swept horizontal stabilizers & tall burgundy swept vertical tailfin
    const lh = buildAirfoilPanel(
      [
        [-1.0, -13.2],
        [-7.8, -17.2],
        [-7.8, -18.4],
        [-1.0, -17.0],
      ],
      0.26,
      primaryMat
    );
    const rh = buildAirfoilPanel(
      [
        [1.0, -13.2],
        [7.8, -17.2],
        [7.8, -18.4],
        [1.0, -17.0],
      ],
      0.26,
      primaryMat
    );
    lh.position.y = 0.65;
    rh.position.y = 0.65;
    group.add(lh, rh);

    const vFin = buildVerticalFin(
      [
        [10.2, 1.4],
        [18.2, 0.8],
        [20.2, 9.2],
        [17.0, 9.2],
      ],
      0.42,
      secondaryMat
    );
    group.add(vFin);

    addTricycleGear(gearGroup, -14.2, 4.6, 0.9, spec.physics.gearHeight, 0.66, titaniumMat, tireMat, whiteMat, 4);
    strobeLights = addNavAndStrobeLights(group, 21.2, 1.2, 5.9, 9.8, 19.8);
  } else if (spec.modelType === 'commuter') {
    // === Regional High-Wing Twin Turboprop ===
    const fuse = buildLoftedFuselage(
      [
        [-8.6, 0.08, 0.08, -0.15],
        [-7.2, 0.88, 0.82, -0.05],
        [-5.2, 1.18, 1.2, 0.0],
        [4.8, 1.18, 1.2, 0.0],
        [8.4, 0.56, 0.72, 0.35],
        [10.2, 0.14, 0.22, 0.62],
      ],
      22,
      primaryMat
    );
    group.add(fuse);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.24, 13.0), accentMat);
    stripe.position.set(0, 0.08, -0.2);
    const wind = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.68, 1.15), canopyMat);
    wind.position.set(0, 0.66, -6.1);
    wind.rotation.x = 0.26;
    group.add(stripe, wind);

    const wing = buildAirfoilPanel(
      [
        [-12.2, 0.8],
        [12.2, 0.8],
        [12.2, -0.45],
        [1.9, -1.7],
        [-1.9, -1.7],
        [-12.2, -0.45],
      ],
      0.28,
      primaryMat
    );
    wing.position.set(0, 1.22, 0);
    group.add(wing);

    for (const sx of [-3.8, 3.8]) {
      const nac = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.34, 3.6, 16), secondaryMat);
      nac.rotation.x = Math.PI / 2;
      nac.position.set(sx, 0.78, -1.2);
      const propGroup = new THREE.Group();
      propGroup.position.set(sx, 0.78, -3.1);
      const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.7, 12), accentMat);
      spinner.rotation.x = -Math.PI / 2;
      propGroup.add(spinner);
      for (let b = 0; b < 4; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.75, 0.04), metalDark);
        blade.rotation.z = (b * Math.PI) / 2;
        propGroup.add(blade);
      }
      group.add(nac, propGroup);
      propellers.push(propGroup);
    }

    const vFin = buildVerticalFin(
      [
        [6.8, 0.7],
        [9.8, 0.65],
        [10.9, 4.6],
        [9.1, 4.65],
      ],
      0.24,
      secondaryMat
    );
    const hTail = buildAirfoilPanel(
      [
        [-3.6, -9.2],
        [3.6, -9.2],
        [3.2, -10.5],
        [-3.2, -10.5],
      ],
      0.16,
      secondaryMat
    );
    hTail.position.y = 4.6;
    group.add(vFin, hTail);

    addTricycleGear(gearGroup, -5.6, 2.5, 0.4, spec.physics.gearHeight, 0.4, titaniumMat, tireMat, whiteMat);
    strobeLights = addNavAndStrobeLights(group, 12.2, 1.25, -0.2, 4.85, 10.5);
  } else if (spec.modelType === 'vip_jet') {
    // === GTA 5 Luxor Deluxe / Pearl VIP Global 8000 ===
    const fuse = buildLoftedFuselage(
      [
        [-11.8, 0.06, 0.06, -0.1],
        [-10.2, 0.78, 0.68, -0.02],
        [-7.2, 1.16, 1.12, 0.04],
        [6.2, 1.16, 1.12, 0.04],
        [10.4, 0.56, 0.64, 0.25],
        [12.2, 0.14, 0.2, 0.42],
      ],
      26,
      primaryMat
    );
    group.add(fuse);

    const goldLine = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.14, 15.2), secondaryMat);
    goldLine.position.set(0, -0.14, -0.4);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.56, 1.55), canopyMat);
    visor.position.set(0, 0.64, -8.3);
    visor.rotation.x = 0.26;
    group.add(goldLine, visor);

    const lw = buildAirfoilPanel(
      [
        [-1.0, 1.5],
        [-12.8, -3.6],
        [-12.8, -4.5],
        [-1.0, -2.8],
      ],
      0.22,
      primaryMat
    );
    lw.position.y = -0.35;
    const rw = buildAirfoilPanel(
      [
        [1.0, 1.5],
        [12.8, -3.6],
        [12.8, -4.5],
        [1.0, -2.8],
      ],
      0.22,
      primaryMat
    );
    rw.position.y = -0.35;
    group.add(lw, rw);

    const wlL = buildVerticalFin(
      [
        [3.7, -0.2],
        [4.5, -0.2],
        [5.1, 1.6],
        [4.5, 1.6],
      ],
      0.12,
      secondaryMat
    );
    wlL.position.x = -12.75;
    wlL.rotation.z = 0.22;
    const wlR = wlL.clone();
    wlR.position.x = 12.75;
    wlR.rotation.z = -0.22;
    group.add(wlL, wlR);

    for (const sx of [-1.78, 1.78]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.28, 1.8), secondaryMat);
      pylon.position.set(sx * 0.66, 0.45, 6.4);
      const nac = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.58, 3.6, 20), primaryMat);
      nac.rotation.x = Math.PI / 2;
      nac.position.set(sx, 0.45, 6.4);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.06, 10, 20), secondaryMat);
      ring.position.set(sx, 0.45, 4.6);
      group.add(pylon, nac, ring);
    }

    const vFin = buildVerticalFin(
      [
        [7.4, 0.6],
        [11.2, 0.5],
        [12.6, 4.6],
        [10.2, 4.65],
      ],
      0.22,
      primaryMat
    );
    const hTail = buildAirfoilPanel(
      [
        [-3.8, -10.1],
        [3.8, -10.1],
        [3.2, -11.4],
        [-3.2, -11.4],
      ],
      0.16,
      secondaryMat
    );
    hTail.position.y = 4.55;
    group.add(vFin, hTail);

    addTricycleGear(gearGroup, -8.2, 2.3, 0.5, spec.physics.gearHeight, 0.35, titaniumMat, tireMat, whiteMat);
    strobeLights = addNavAndStrobeLights(group, 12.8, 0.6, 4.0, 4.75, 11.8);
  } else if (spec.modelType === 'oryx') {
    // === Oryx X-1 Forward-Swept Experimental Prototype ===
    const fuse = buildLoftedFuselage(
      [
        [-8.4, 0.06, 0.06, -0.05],
        [-6.0, 0.68, 0.52, 0.0],
        [-2.2, 1.12, 0.78, 0.05],
        [2.6, 1.1, 0.78, 0.04],
        [5.8, 0.82, 0.68, 0.0],
      ],
      20,
      primaryMat
    );
    group.add(fuse);

    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.6, 18, 14), canopyMat);
    canopy.scale.set(0.88, 0.78, 3.25);
    canopy.position.set(0, 0.64, -2.2);
    group.add(canopy);

    // Aggressive Forward-Swept Wings!
    const lw = buildAirfoilPanel(
      [
        [-0.85, -0.2],
        [-6.2, 2.35],
        [-6.0, 3.35],
        [-0.85, -3.5],
      ],
      0.16,
      secondaryMat
    );
    const rw = buildAirfoilPanel(
      [
        [0.85, -0.2],
        [6.2, 2.35],
        [6.0, 3.35],
        [0.85, -3.5],
      ],
      0.16,
      secondaryMat
    );
    group.add(lw, rw);

    const lc = buildAirfoilPanel(
      [
        [-0.55, 4.7],
        [-2.9, 3.9],
        [-2.9, 3.3],
        [-0.55, 3.5],
      ],
      0.1,
      accentMat
    );
    const rc = buildAirfoilPanel(
      [
        [0.55, 4.7],
        [2.9, 3.9],
        [2.9, 3.3],
        [0.55, 3.5],
      ],
      0.1,
      accentMat
    );
    group.add(lc, rc);

    // Canted V-Tail
    const vL = buildVerticalFin(
      [
        [3.2, 0.4],
        [5.6, 0.35],
        [6.3, 2.8],
        [4.8, 2.85],
      ],
      0.14,
      secondaryMat
    );
    vL.position.x = -0.65;
    vL.rotation.z = 0.62;
    const vR = vL.clone();
    vR.position.x = 0.65;
    vR.rotation.z = -0.62;
    group.add(vL, vR);

    for (const sx of [-6.15, 6.15]) {
      const pod = buildMissileOrTank(2.5, 0.14, accentMat, whiteMat);
      pod.position.set(sx, 0.08, -2.75);
      group.add(pod);
    }

    addJetExhaustAndBurner(group, 0, 0, 6.0, 0.56, spec.livery.afterburner, metalDark, afterburners);
    addTricycleGear(gearGroup, -4.4, 2.0, 1.2, spec.physics.gearHeight, 0.35, titaniumMat, tireMat, whiteMat);
    strobeLights = addNavAndStrobeLights(group, 6.2, 0.1, -2.75, 2.6, 5.8);
  } else if (spec.modelType === 'eagle') {
    // === Desert Hawk F-15QA Heavy Twin-Tail Air Superiority Fighter ===
    const fuse = buildLoftedFuselage(
      [
        [-9.2, 0.06, 0.06, -0.08],
        [-7.2, 0.52, 0.44, -0.04],
        [-4.5, 1.05, 0.72, 0.04],
        [-1.0, 1.65, 0.85, 0.08],
        [3.4, 1.68, 0.82, 0.04],
        [6.4, 1.38, 0.68, 0.0],
      ],
      18,
      primaryMat
    );
    group.add(fuse);

    // Massive rectangular shoulder engine intakes + conformal fuel tanks
    for (const sx of [-1.45, 1.45]) {
      const intakeBox = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.78, 7.6), secondaryMat);
      intakeBox.position.set(sx, 0.02, -0.2);
      const hole = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.62, 0.18), metalDark);
      hole.position.set(sx, 0.04, -4.02);
      const cft = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.62, 5.6), primaryMat);
      cft.position.set(sx * 1.12, -0.18, 0.8);
      group.add(intakeBox, hole, cft);
    }

    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.66, 20, 14), canopyMat);
    canopy.scale.set(0.84, 0.82, 3.6);
    canopy.position.set(0, 0.82, -3.2);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), whiteMat);
    helmet.position.set(0, 0.74, -3.4);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.56, 0.2), metalDark);
    seat.position.set(0, 0.64, -2.95);
    group.add(canopy, helmet, seat);

    const lw = buildAirfoilPanel(
      [
        [-1.35, 2.2],
        [-6.85, -1.5],
        [-6.85, -2.8],
        [-1.35, -3.5],
      ],
      0.18,
      primaryMat
    );
    const rw = buildAirfoilPanel(
      [
        [1.35, 2.2],
        [6.85, -1.5],
        [6.85, -2.8],
        [1.35, -3.5],
      ],
      0.18,
      primaryMat
    );
    const ls = buildAirfoilPanel(
      [
        [-1.25, -4.2],
        [-4.55, -5.9],
        [-4.4, -7.0],
        [-1.25, -6.4],
      ],
      0.12,
      secondaryMat
    );
    const rs = buildAirfoilPanel(
      [
        [1.25, -4.2],
        [4.55, -5.9],
        [4.4, -7.0],
        [1.25, -6.4],
      ],
      0.12,
      secondaryMat
    );
    group.add(lw, rw, ls, rs);

    // Tall twin straight vertical tails with burgundy Qatari fin caps
    for (const sx of [-1.25, 1.25]) {
      const fin = buildVerticalFin(
        [
          [3.1, 0.5],
          [6.35, 0.45],
          [6.95, 3.65],
          [5.45, 3.7],
        ],
        0.16,
        accentMat
      );
      fin.position.x = sx;
      group.add(fin);
    }

    for (const sx of [-3.4, 3.4]) {
      const tank = buildMissileOrTank(3.8, 0.24, secondaryMat, accentMat);
      tank.position.set(sx, -0.52, 0.9);
      group.add(tank);
    }
    for (const sx of [-6.8, 6.8]) {
      const m = buildMissileOrTank(2.9, 0.09, whiteMat, accentMat);
      m.position.set(sx, 0.02, 2.35);
      group.add(m);
    }

    addJetExhaustAndBurner(group, -0.66, 0.0, 6.65, 0.5, spec.livery.afterburner, metalDark, afterburners);
    addJetExhaustAndBurner(group, 0.66, 0.0, 6.65, 0.5, spec.livery.afterburner, metalDark, afterburners);
    addTricycleGear(gearGroup, -5.1, 2.15, 1.35, spec.physics.gearHeight, 0.38, titaniumMat, tireMat, whiteMat);
    strobeLights = addNavAndStrobeLights(group, 6.85, 0.08, 2.4, 3.72, 6.8);
  } else if (spec.modelType === 'lightning') {
    // === Mirage F-35Q Lightning Stealth Multirole Fighter ===
    const fuse = buildLoftedFuselage(
      [
        [-8.0, 0.06, 0.06, -0.05],
        [-5.8, 0.68, 0.52, 0.02],
        [-2.8, 1.48, 0.84, 0.12],
        [0.8, 1.62, 0.88, 0.1],
        [4.2, 1.24, 0.72, 0.04],
        [5.6, 0.88, 0.66, 0.0],
      ],
      16,
      primaryMat
    );
    group.add(fuse);

    // Diverterless Supersonic Intakes (DSI)
    for (const sx of [-1.25, 1.25]) {
      const dsi = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.66, 3.8), secondaryMat);
      dsi.position.set(sx, 0.05, -0.8);
      const hole = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.52, 0.14), metalDark);
      hole.position.set(sx, 0.05, -2.72);
      group.add(dsi, hole);
    }

    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.66, 20, 14), canopyMat);
    canopy.scale.set(0.88, 0.78, 3.05);
    canopy.position.set(0, 0.78, -2.6);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), whiteMat);
    helmet.position.set(0, 0.68, -2.75);
    group.add(canopy, helmet);

    const lw = buildAirfoilPanel(
      [
        [-1.15, 2.2],
        [-5.95, -1.0],
        [-5.85, -2.5],
        [-1.15, -2.8],
      ],
      0.18,
      primaryMat
    );
    const rw = buildAirfoilPanel(
      [
        [1.15, 2.2],
        [5.95, -1.0],
        [5.85, -2.5],
        [1.15, -2.8],
      ],
      0.18,
      primaryMat
    );
    const ls = buildAirfoilPanel(
      [
        [-0.95, -3.5],
        [-3.55, -5.0],
        [-3.4, -5.9],
        [-0.95, -5.4],
      ],
      0.12,
      secondaryMat
    );
    const rs = buildAirfoilPanel(
      [
        [0.95, -3.5],
        [3.55, -5.0],
        [3.4, -5.9],
        [0.95, -5.4],
      ],
      0.12,
      secondaryMat
    );
    group.add(lw, rw, ls, rs);

    // Wide-canted stealth twin tails with gold trim
    const tL = buildVerticalFin(
      [
        [2.2, 0.45],
        [5.2, 0.4],
        [6.1, 2.7],
        [4.55, 2.75],
      ],
      0.15,
      secondaryMat
    );
    tL.position.x = -1.05;
    tL.rotation.z = 0.48;
    const tR = tL.clone();
    tR.position.x = 1.05;
    tR.rotation.z = -0.48;
    group.add(tL, tR);

    addJetExhaustAndBurner(group, 0, 0, 5.85, 0.62, spec.livery.afterburner, metalDark, afterburners);
    addTricycleGear(gearGroup, -4.3, 1.9, 1.15, spec.physics.gearHeight, 0.36, titaniumMat, tireMat, whiteMat);
    strobeLights = addNavAndStrobeLights(group, 5.95, 0.08, 2.1, 2.85, 5.9);
  } else if (spec.modelType === 'a380') {
    // === Queen of Doha A380-Q Double-Deck Quad-Engine Superjumbo ===
    const fuse = buildLoftedFuselage(
      [
        [-22.2, 0.08, 0.08, -0.35],
        [-20.2, 1.75, 1.65, -0.1],
        [-17.4, 2.65, 2.85, 0.45],
        [-13.5, 2.95, 3.45, 0.85],
        [10.2, 2.95, 3.45, 0.85],
        [16.2, 2.15, 2.55, 1.15],
        [21.6, 0.48, 0.72, 1.65],
      ],
      30,
      primaryMat
    );
    group.add(fuse);

    // Signature full-length double-deck window rows on both decks!
    const winMat = new THREE.MeshBasicMaterial({ color: '#1b2a3c' });
    for (let z = -14.2; z <= 12.2; z += 1.05) {
      for (const sx of [-2.96, 2.96]) {
        const wLower = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 0.26), winMat);
        wLower.position.set(sx, 0.28, z);
        const wUpper = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 0.26), winMat);
        wUpper.position.set(sx * 0.94, 1.62, z);
        group.add(wLower, wUpper);
      }
    }

    // Aft burgundy fuselage sweep
    const aftWrap = buildLoftedFuselage(
      [
        [6.8, 2.98, 3.48, 0.85],
        [10.5, 2.98, 3.48, 0.85],
        [16.2, 2.18, 2.58, 1.15],
        [21.65, 0.5, 0.74, 1.65],
      ],
      30,
      secondaryMat
    );
    group.add(aftWrap);

    const cockpitGlass = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.65, 1.55), canopyMat);
    cockpitGlass.position.set(0, 1.02, -17.8);
    cockpitGlass.rotation.x = 0.24;
    group.add(cockpitGlass);

    // Colossal swept wings + iconic double-arrow wingtip fences
    const lw = buildAirfoilPanel(
      [
        [-2.2, 4.9],
        [-25.5, -5.8],
        [-25.5, -7.6],
        [-2.2, -5.8],
      ],
      0.56,
      primaryMat
    );
    lw.position.y = -0.92;
    lw.rotation.z = -0.055;
    const rw = buildAirfoilPanel(
      [
        [2.2, 4.9],
        [25.5, -5.8],
        [25.5, -7.6],
        [2.2, -5.8],
      ],
      0.56,
      primaryMat
    );
    rw.position.y = -0.92;
    rw.rotation.z = 0.055;
    group.add(lw, rw);

    for (const sx of [-25.5, 25.5]) {
      const fence = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.8, 1.85), secondaryMat);
      fence.position.set(sx, 0.52, 6.7);
      group.add(fence);
    }

    // Four massive underwing turbofans with spinning fan blades!
    for (const [sx, sz, sy] of [
      [-8.6, -1.6, -2.8],
      [8.6, -1.6, -2.8],
      [-15.4, 2.1, -2.1],
      [15.4, 2.1, -2.1],
    ]) {
      addTurbofanEngine(group, sx, sy, sz, 1.48, 4.9, primaryMat, accentMat, titaniumMat, metalDark, propellers, 1.45);
    }
    addAirlinerFairingsAndAntennas(group, 24.5, -0.7, 1.8, 4.25, accentMat, whiteMat);

    // Horizontal stabilizers & towering A380 burgundy vertical fin
    const lh = buildAirfoilPanel(
      [
        [-1.3, -15.2],
        [-9.8, -20.0],
        [-9.8, -21.6],
        [-1.3, -19.8],
      ],
      0.34,
      primaryMat
    );
    const rh = buildAirfoilPanel(
      [
        [1.3, -15.2],
        [9.8, -20.0],
        [9.8, -21.6],
        [1.3, -19.8],
      ],
      0.34,
      primaryMat
    );
    lh.position.y = 1.65;
    rh.position.y = 1.65;
    group.add(lh, rh);

    const vFin = buildVerticalFin(
      [
        [11.8, 2.4],
        [20.6, 1.8],
        [22.8, 11.8],
        [19.2, 11.8],
      ],
      0.48,
      secondaryMat
    );
    group.add(vFin);

    addTricycleGear(gearGroup, -16.8, 5.4, 1.4, spec.physics.gearHeight, 0.72, titaniumMat, tireMat, whiteMat, 6);
    strobeLights = addNavAndStrobeLights(group, 25.5, 0.88, 6.8, 12.1, 22.3);
  } else if (spec.modelType === 'dreamliner') {
    // === Katara Dreamliner 787-Q Composite Twinjet (Chevron Nacelles & Raked Wingtips!) ===
    const fuse = buildLoftedFuselage(
      [
        [-17.2, 0.08, 0.08, -0.22],
        [-15.5, 1.38, 1.18, -0.1],
        [-13.0, 2.02, 1.98, 0.0],
        [-10.2, 2.15, 2.18, 0.05],
        [8.2, 2.15, 2.18, 0.05],
        [13.4, 1.56, 1.62, 0.28],
        [17.0, 0.36, 0.5, 0.65],
      ],
      28,
      primaryMat
    );
    group.add(fuse);

    // Sweeping gold-and-azure cheatline stripe
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.32, 0.28, 24.5), secondaryMat);
    stripe.position.set(0, -0.02, -0.4);
    const goldLine = new THREE.Mesh(new THREE.BoxGeometry(4.34, 0.1, 23.0), accentMat);
    goldLine.position.set(0, 0.18, -0.4);
    group.add(stripe, goldLine);

    const winMat = new THREE.MeshBasicMaterial({ color: '#1b2a3c' });
    for (let z = -10.5; z <= 9.2; z += 1.08) {
      for (const sx of [-2.16, 2.16]) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.26), winMat);
        w.position.set(sx, 0.55, z);
        group.add(w);
      }
    }

    const mask = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.94, 1.35, 20, 1, false, -0.95, 1.9), canopyMat);
    mask.rotation.x = -Math.PI / 2;
    mask.position.set(0, 0.45, -13.75);
    group.add(mask);

    // Graceful curved composite wings with raked tips (no vertical fence!)
    const lw = buildAirfoilPanel(
      [
        [-1.6, 3.4],
        [-19.2, -5.0],
        [-19.5, -5.9],
        [-1.6, -4.4],
      ],
      0.38,
      primaryMat
    );
    lw.position.y = -0.58;
    lw.rotation.z = -0.065;
    const rw = buildAirfoilPanel(
      [
        [1.6, 3.4],
        [19.2, -5.0],
        [19.5, -5.9],
        [1.6, -4.4],
      ],
      0.38,
      primaryMat
    );
    rw.position.y = -0.58;
    rw.rotation.z = 0.065;
    group.add(lw, rw);

    // Signature 787 serrated chevron turbofan nacelles with spinning blades!
    for (const sx of [-6.8, 6.8]) {
      addTurbofanEngine(group, sx, -2.35, -1.2, 1.38, 4.7, primaryMat, accentMat, titaniumMat, metalDark, propellers, 1.35, true);
    }
    addAirlinerFairingsAndAntennas(group, 18.4, -0.55, 1.2, 2.22, accentMat, whiteMat);

    const lh = buildAirfoilPanel(
      [
        [-0.9, -11.8],
        [-6.9, -15.3],
        [-6.9, -16.4],
        [-0.9, -15.1],
      ],
      0.24,
      primaryMat
    );
    const rh = buildAirfoilPanel(
      [
        [0.9, -11.8],
        [6.9, -15.3],
        [6.9, -16.4],
        [0.9, -15.1],
      ],
      0.24,
      primaryMat
    );
    lh.position.y = 0.58;
    rh.position.y = 0.58;
    group.add(lh, rh);

    const vFin = buildVerticalFin(
      [
        [9.0, 1.2],
        [16.0, 0.7],
        [18.0, 8.2],
        [15.0, 8.2],
      ],
      0.38,
      secondaryMat
    );
    group.add(vFin);

    addTricycleGear(gearGroup, -12.6, 4.1, 0.6, spec.physics.gearHeight, 0.58, titaniumMat, tireMat, whiteMat, 4);
    strobeLights = addNavAndStrobeLights(group, 19.3, 1.15, 5.4, 8.6, 17.5);
  } else if (spec.modelType === 'seaplane') {
    // === Corniche Seaplane A5 Amphibious Flying Boat ===
    const hull = buildLoftedFuselage(
      [
        [-5.2, 0.08, 0.08, -0.25],
        [-4.2, 0.72, 0.62, -0.2],
        [-2.2, 0.92, 0.85, -0.15],
        [1.4, 0.86, 0.78, -0.18],
        [4.8, 0.28, 0.42, 0.25],
        [6.2, 0.14, 0.2, 0.45],
      ],
      18,
      primaryMat
    );
    group.add(hull);

    // Side buoyant sponsons ("seawings")
    for (const sx of [-1.25, 1.25]) {
      const sponson = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.28, 3.6), secondaryMat);
      sponson.position.set(sx, -0.45, -0.35);
      group.add(sponson);
    }

    // Wrap-around glass sports canopy + pilot silhouette
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.76, 18, 12), canopyMat);
    canopy.scale.set(0.96, 0.76, 2.15);
    canopy.position.set(0, 0.56, -1.6);
    const pilot = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), accentMat);
    pilot.position.set(0, 0.52, -1.45);
    group.add(canopy, pilot);

    // High straight sightseeing wing + turquoise accent tips
    const wing = buildAirfoilPanel(
      [
        [-6.6, 0.75],
        [6.6, 0.75],
        [6.6, -0.65],
        [-6.6, -0.65],
      ],
      0.18,
      primaryMat
    );
    wing.position.set(0, 1.02, -0.1);
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.05, 1.65), secondaryMat);
    pylon.position.set(0, 1.48, 0.55);
    group.add(wing, pylon);

    // Dorsal pusher engine nacelle + spinning 3-blade rear propeller!
    const propGroup = new THREE.Group();
    propGroup.position.set(0, 1.72, 1.65);
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 10), accentMat);
    spinner.rotation.x = Math.PI / 2;
    propGroup.add(spinner);
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.38, 0.04), metalDark);
      blade.rotation.z = (b * Math.PI * 2) / 3;
      propGroup.add(blade);
    }
    group.add(propGroup);
    propellers.push(propGroup);

    const vFin = buildVerticalFin(
      [
        [4.2, 0.3],
        [6.2, 0.28],
        [6.85, 2.75],
        [5.5, 2.8],
      ],
      0.15,
      secondaryMat
    );
    const hTail = buildAirfoilPanel(
      [
        [-2.3, -5.5],
        [2.3, -5.5],
        [2.1, -6.3],
        [-2.1, -6.3],
      ],
      0.12,
      accentMat
    );
    hTail.position.y = 2.68;
    group.add(vFin, hTail);

    addTricycleGear(gearGroup, -3.2, 1.55, 0.1, spec.physics.gearHeight, 0.28, titaniumMat, tireMat, whiteMat);
    strobeLights = addNavAndStrobeLights(group, 6.6, 1.04, -0.2, 2.9, 6.4);
  } else if (spec.modelType === 'concorde') {
    // === Gulf Concorde Supersonic Transport (Droop Needle Nose + Ogival Delta + 4 Burners!) ===
    const fuse = buildLoftedFuselage(
      [
        [-19.8, 0.05, 0.05, -0.58],
        [-16.2, 0.45, 0.42, -0.24],
        [-12.2, 0.96, 0.98, 0.02],
        [-8.0, 1.16, 1.24, 0.06],
        [9.8, 1.16, 1.24, 0.06],
        [15.4, 0.62, 0.78, 0.16],
        [18.8, 0.12, 0.18, 0.24],
      ],
      24,
      primaryMat
    );
    group.add(fuse);

    // Burgundy & gold razor cheatline
    const cheatline = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.18, 25.0), secondaryMat);
    cheatline.position.set(0, -0.05, 0.4);
    const goldTrim = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.08, 24.0), accentMat);
    goldTrim.position.set(0, 0.1, 0.4);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.36, 1.65), canopyMat);
    visor.position.set(0, 0.88, -11.4);
    visor.rotation.x = 0.28;
    group.add(cheatline, goldTrim, visor);

    // Signature ogival double-delta supersonic wing!
    const lw = buildAirfoilPanel(
      [
        [-0.95, 6.8],
        [-3.4, 1.8],
        [-10.8, -8.2],
        [-10.8, -10.8],
        [-0.95, -10.4],
      ],
      0.24,
      primaryMat
    );
    const rw = buildAirfoilPanel(
      [
        [0.95, 6.8],
        [3.4, 1.8],
        [10.8, -8.2],
        [10.8, -10.8],
        [0.95, -10.4],
      ],
      0.24,
      primaryMat
    );
    lw.position.y = -0.35;
    rw.position.y = -0.35;
    group.add(lw, rw);

    // Tall swept burgundy Concorde vertical tailfin (no horizontal tail!)
    const vFin = buildVerticalFin(
      [
        [7.4, 0.95],
        [15.8, 0.65],
        [17.8, 6.45],
        [14.2, 6.45],
      ],
      0.24,
      secondaryMat
    );
    group.add(vFin);

    // Twin underwing rectangular engine pods housing 4 roaring Olympus afterburners!
    for (const sx of [-4.15, 4.15]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.78, 6.6), secondaryMat);
      pod.position.set(sx, -0.78, 7.6);
      const inlet = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.62, 0.2), metalDark);
      inlet.position.set(sx, -0.78, 4.25);
      group.add(pod, inlet);
      addJetExhaustAndBurner(group, sx - 0.42, -0.78, 10.9, 0.36, spec.livery.afterburner, metalDark, afterburners);
      addJetExhaustAndBurner(group, sx + 0.42, -0.78, 10.9, 0.36, spec.livery.afterburner, metalDark, afterburners);
    }

    addTricycleGear(gearGroup, -11.4, 3.2, 4.8, spec.physics.gearHeight, 0.5, titaniumMat, tireMat, whiteMat, 4);
    strobeLights = addNavAndStrobeLights(group, 10.7, -0.35, 10.2, 6.7, 17.5);
  } else if (spec.modelType === 'su57') {
    // === Q-57 Felon 5th-Gen Twin-Engine Stealth Fighter (Flat Blended Body + LEVCONs + Twin Wide Tails!) ===
    const fuse = buildLoftedFuselage(
      [
        [-9.4, 0.06, 0.06, -0.06],
        [-7.2, 0.62, 0.42, -0.02],
        [-4.2, 1.38, 0.62, 0.06],
        [-0.8, 2.05, 0.68, 0.06],
        [3.6, 2.08, 0.66, 0.02],
        [6.4, 1.72, 0.56, 0.0],
      ],
      18,
      primaryMat
    );
    group.add(fuse);

    // Wide flat engine nacelles separated by central weapons tunnel
    for (const sx of [-1.25, 1.25]) {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.54, 7.2), secondaryMat);
      intake.position.set(sx, -0.22, -0.4);
      const inletHole = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.42, 0.16), metalDark);
      inletHole.position.set(sx, -0.22, -4.02);
      group.add(intake, inletHole);
    }

    // Gold-tinted stealth teardrop canopy + helmet + seat
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.68, 20, 14), canopyMat);
    canopy.scale.set(0.82, 0.72, 3.35);
    canopy.position.set(0, 0.72, -3.1);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 10), whiteMat);
    helmet.position.set(0, 0.64, -3.35);
    group.add(canopy, helmet);

    // Signature trapezoidal main wings + movable LEVCONs
    const lw = buildAirfoilPanel(
      [
        [-1.6, 2.9],
        [-7.35, -1.6],
        [-7.2, -3.2],
        [-1.6, -4.2],
      ],
      0.16,
      primaryMat
    );
    const rw = buildAirfoilPanel(
      [
        [1.6, 2.9],
        [7.35, -1.6],
        [7.2, -3.2],
        [1.6, -4.2],
      ],
      0.16,
      primaryMat
    );
    const lLev = buildAirfoilPanel(
      [
        [-1.0, 5.1],
        [-2.3, 3.0],
        [-2.2, 2.2],
        [-1.0, 3.1],
      ],
      0.12,
      secondaryMat
    );
    const rLev = buildAirfoilPanel(
      [
        [1.0, 5.1],
        [2.3, 3.0],
        [2.2, 2.2],
        [1.0, 3.1],
      ],
      0.12,
      secondaryMat
    );
    const ls = buildAirfoilPanel(
      [
        [-1.55, -4.3],
        [-4.9, -6.2],
        [-4.7, -7.2],
        [-1.55, -6.4],
      ],
      0.11,
      accentMat
    );
    const rs = buildAirfoilPanel(
      [
        [1.55, -4.3],
        [4.9, -6.2],
        [4.7, -7.2],
        [1.55, -6.4],
      ],
      0.11,
      accentMat
    );
    group.add(lw, rw, lLev, rLev, ls, rs);

    // Wide outward-canted all-moving twin vertical tails
    const tL = buildVerticalFin(
      [
        [3.6, 0.35],
        [6.1, 0.3],
        [6.9, 2.9],
        [5.35, 2.95],
      ],
      0.14,
      secondaryMat
    );
    tL.position.x = -1.65;
    tL.rotation.z = 0.44;
    const tR = tL.clone();
    tR.position.x = 1.65;
    tR.rotation.z = -0.44;
    group.add(tL, tR);

    for (const sx of [-7.3, 7.3]) {
      const m = buildMissileOrTank(2.5, 0.08, accentMat, whiteMat);
      m.position.set(sx, 0.02, 2.4);
      group.add(m);
    }

    // Widely spaced thrust-vectoring twin nozzles
    addJetExhaustAndBurner(group, -1.25, -0.05, 6.65, 0.54, spec.livery.afterburner, metalDark, afterburners);
    addJetExhaustAndBurner(group, 1.25, -0.05, 6.65, 0.54, spec.livery.afterburner, metalDark, afterburners);
    addTricycleGear(gearGroup, -5.2, 2.3, 1.3, spec.physics.gearHeight, 0.38, titaniumMat, tireMat, whiteMat);
    strobeLights = addNavAndStrobeLights(group, 7.35, 0.08, 2.45, 3.0, 6.9);
  } else if (spec.modelType === 'b777') {
    // === Qatar Cargo 777F Heavy Widebody Freighter (Massive Twin GE90 Fans + Cargo Livery!) ===
    const fuse = buildLoftedFuselage(
      [
        [-20.6, 0.08, 0.08, -0.22],
        [-18.8, 1.58, 1.48, -0.08],
        [-15.8, 2.28, 2.26, 0.0],
        [-12.2, 2.48, 2.52, 0.05],
        [10.2, 2.48, 2.52, 0.05],
        [15.8, 1.85, 1.94, 0.32],
        [20.2, 0.44, 0.62, 0.78],
      ],
      28,
      primaryMat
    );
    group.add(fuse);

    // Bold burgundy cargo cheatline & aft belly band (no passenger windows!)
    const cargoBand = new THREE.Mesh(new THREE.BoxGeometry(5.02, 0.85, 29.0), secondaryMat);
    cargoBand.position.set(0, 0.25, -0.8);
    const cargoGold = new THREE.Mesh(new THREE.BoxGeometry(5.06, 0.16, 28.0), accentMat);
    cargoGold.position.set(0, -0.28, -0.8);
    const cargoDoor = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.65, 3.8), accentMat);
    cargoDoor.position.set(-2.48, 0.85, -8.5);
    group.add(cargoBand, cargoGold, cargoDoor);

    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.62, 1.45), canopyMat);
    cockpit.position.set(0, 0.78, -16.8);
    cockpit.rotation.x = 0.24;
    group.add(cockpit);

    // Long heavy swept wings with raked tips
    const lw = buildAirfoilPanel(
      [
        [-2.0, 4.2],
        [-22.2, -5.8],
        [-22.6, -6.9],
        [-2.0, -5.4],
      ],
      0.48,
      primaryMat
    );
    lw.position.y = -0.78;
    lw.rotation.z = -0.055;
    const rw = buildAirfoilPanel(
      [
        [2.0, 4.2],
        [22.2, -5.8],
        [22.6, -6.9],
        [2.0, -5.4],
      ],
      0.48,
      primaryMat
    );
    rw.position.y = -0.78;
    rw.rotation.z = 0.055;
    group.add(lw, rw);

    // Twin colossal GE90 turbofan nacelles with spinning blades!
    for (const sx of [-7.9, 7.9]) {
      addTurbofanEngine(group, sx, -2.85, -1.6, 1.78, 5.6, primaryMat, accentMat, titaniumMat, metalDark, propellers, 1.72, false);
    }
    addAirlinerFairingsAndAntennas(group, 21.4, -0.72, 1.5, 2.52, accentMat, whiteMat);

    const lh = buildAirfoilPanel(
      [
        [-1.1, -14.2],
        [-8.4, -18.4],
        [-8.4, -19.8],
        [-1.1, -18.0],
      ],
      0.28,
      primaryMat
    );
    const rh = buildAirfoilPanel(
      [
        [1.1, -14.2],
        [8.4, -18.4],
        [8.4, -19.8],
        [1.1, -18.0],
      ],
      0.28,
      primaryMat
    );
    lh.position.y = 0.72;
    rh.position.y = 0.72;
    group.add(lh, rh);

    const vFin = buildVerticalFin(
      [
        [10.8, 1.5],
        [19.2, 0.9],
        [21.4, 10.2],
        [17.8, 10.2],
      ],
      0.44,
      secondaryMat
    );
    group.add(vFin);

    addTricycleGear(gearGroup, -15.2, 5.0, 1.2, spec.physics.gearHeight, 0.7, titaniumMat, tireMat, whiteMat, 6);
    strobeLights = addNavAndStrobeLights(group, 22.4, 1.25, 6.4, 10.6, 20.8);
  } else if (spec.modelType === 'stunt') {
    // === Al-Racer Edge 540 Red Bull Air-Race Aerobatic Monoplane ===
    const fuse = buildLoftedFuselage(
      [
        [-4.2, 0.56, 0.52, 0.0],
        [-2.8, 0.72, 0.68, 0.02],
        [0.4, 0.68, 0.64, 0.02],
        [3.4, 0.34, 0.42, 0.06],
        [4.9, 0.12, 0.24, 0.12],
      ],
      16,
      primaryMat
    );
    group.add(fuse);

    // Racing stripe & tall bubble canopy
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.18, 6.4), accentMat);
    stripe.position.set(0, 0.06, -0.4);
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.56, 16, 12), canopyMat);
    canopy.scale.set(0.84, 0.88, 2.2);
    canopy.position.set(0, 0.58, 0.2);
    const pilot = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), whiteMat);
    pilot.position.set(0, 0.54, 0.35);
    group.add(stripe, canopy, pilot);

    // Razor-straight wide aerobatic mid-wing with colored wingtips
    const wing = buildAirfoilPanel(
      [
        [-5.6, 0.68],
        [5.6, 0.68],
        [5.6, -0.78],
        [-5.6, -0.78],
      ],
      0.16,
      primaryMat
    );
    wing.position.set(0, -0.04, -0.4);
    for (const sx of [-5.55, 5.55]) {
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 1.5), secondaryMat);
      tip.position.set(sx, -0.04, -0.05);
      group.add(tip);
    }
    group.add(wing);

    const hTail = buildAirfoilPanel(
      [
        [-2.05, -4.15],
        [2.05, -4.15],
        [1.9, -4.95],
        [-1.9, -4.95],
      ],
      0.1,
      secondaryMat
    );
    hTail.position.y = 0.2;
    const vFin = buildVerticalFin(
      [
        [3.1, 0.18],
        [4.8, 0.18],
        [5.1, 2.25],
        [3.9, 2.25],
      ],
      0.12,
      secondaryMat
    );
    group.add(hTail, vFin);

    // Huge spinning 3-blade racing propeller & pointed spinner
    const propGroup = new THREE.Group();
    propGroup.position.set(0, 0, -4.35);
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.92, 14), secondaryMat);
    spinner.rotation.x = -Math.PI / 2;
    spinner.position.z = -0.35;
    propGroup.add(spinner);
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.45, 0.05), metalDark);
      blade.rotation.z = (b * Math.PI * 2) / 3;
      const tipL = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.34, 0.06), accentMat);
      tipL.position.y = 1.05;
      blade.add(tipL);
      propGroup.add(blade);
    }
    group.add(propGroup);
    propellers.push(propGroup);

    // Fixed sleek aerobatic wheel pants (taildragger feel via compact gear struts)
    for (const sx of [-1.25, 1.25]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.14, spec.physics.gearHeight, 0.38), titaniumMat);
      strut.position.set(sx * 0.72, -spec.physics.gearHeight * 0.48, -1.35);
      strut.rotation.z = sx > 0 ? -0.32 : 0.32;
      const pant = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), accentMat);
      pant.scale.set(0.65, 0.75, 1.75);
      pant.position.set(sx, -spec.physics.gearHeight + 0.16, -1.35);
      gearGroup.add(strut, pant);
    }
    strobeLights = addNavAndStrobeLights(group, 5.6, 0.02, -0.05, 2.35, 4.9);
  } else if (spec.modelType === 'mustang') {
    // === Desert Mustang P-51Q Classic Heritage Warbird (Ventral Scoop + Bubble Canopy + 4-Blade Prop!) ===
    const fuse = buildLoftedFuselage(
      [
        [-5.2, 0.52, 0.56, 0.02],
        [-3.4, 0.68, 0.76, 0.04],
        [0.0, 0.72, 0.78, 0.04],
        [3.8, 0.44, 0.58, 0.08],
        [6.1, 0.16, 0.32, 0.16],
      ],
      18,
      primaryMat
    );
    group.add(fuse);

    // Signature ventral belly radiator scoop + desert invasion stripes
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.46, 2.1), secondaryMat);
    scoop.position.set(0, -0.78, 1.45);
    const noseBand = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.72, 1.4, 16), accentMat);
    noseBand.rotation.x = Math.PI / 2;
    noseBand.position.set(0, 0.04, -4.15);
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.56, 16, 12), canopyMat);
    canopy.scale.set(0.8, 0.85, 2.35);
    canopy.position.set(0, 0.72, -0.25);
    group.add(scoop, noseBand, canopy);

    // Iconic laminar-flow tapered warbird wings
    const lw = buildAirfoilPanel(
      [
        [-0.65, 1.45],
        [-6.65, 0.52],
        [-6.65, -0.45],
        [-0.65, -1.25],
      ],
      0.2,
      primaryMat
    );
    const rw = buildAirfoilPanel(
      [
        [0.65, 1.45],
        [6.65, 0.52],
        [6.65, -0.45],
        [0.65, -1.25],
      ],
      0.2,
      primaryMat
    );
    lw.position.y = -0.32;
    rw.position.y = -0.32;
    group.add(lw, rw);

    // Subtle burgundy heritage stripe on each wing
    for (const sx of [-3.6, 3.6]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.24, 1.9), secondaryMat);
      band.position.set(sx, -0.32, 0.05);
      group.add(band);
    }

    const hTail = buildAirfoilPanel(
      [
        [-2.5, -5.05],
        [2.5, -5.05],
        [2.25, -5.95],
        [-2.25, -5.95],
      ],
      0.12,
      primaryMat
    );
    hTail.position.y = 0.22;
    const vFin = buildVerticalFin(
      [
        [3.6, 0.25],
        [5.85, 0.22],
        [6.35, 2.55],
        [5.1, 2.6],
      ],
      0.14,
      secondaryMat
    );
    group.add(hTail, vFin);

    // 4-blade Hamilton Standard warbird propeller + burgundy/gold spinner
    const propGroup = new THREE.Group();
    propGroup.position.set(0, 0.04, -5.35);
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.05, 16), secondaryMat);
    spinner.rotation.x = -Math.PI / 2;
    spinner.position.z = -0.4;
    propGroup.add(spinner);
    for (let b = 0; b < 4; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.9, 0.05), metalDark);
      blade.rotation.z = (b * Math.PI) / 2;
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.36, 0.06), accentMat);
      tip.position.y = 1.25;
      blade.add(tip);
      propGroup.add(blade);
    }
    group.add(propGroup);
    propellers.push(propGroup);

    addTricycleGear(gearGroup, -4.1, 2.1, -0.4, spec.physics.gearHeight, 0.36, titaniumMat, tireMat, whiteMat);
    strobeLights = addNavAndStrobeLights(group, 6.65, -0.25, 0.05, 2.68, 6.1);
  }

  // Supersonic Prandtl-Glauert vapor shockwave cone
  const vaporGeo = new THREE.ConeGeometry(spec.physics.wingtipX * 1.15, 9.5, 28, 1, true);
  vaporGeo.rotateX(Math.PI / 2);
  const vaporMat = new THREE.MeshBasicMaterial({
    color: '#eef6ff',
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const vaporCone = new THREE.Mesh(vaporGeo, vaporMat);
  vaporCone.position.set(0, 0, 1.8);
  group.add(vaporCone);

  const cockpitFrame = buildCockpitFrame(spec);
  group.add(cockpitFrame);
  group.add(gearGroup);

  const dispose = () => {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  };

  return {
    group,
    gearGroup,
    propellers,
    afterburners,
    strobeLights,
    vaporCone,
    cockpitFrame,
    dispose,
  };
}

/**
 * Builds a lightweight yet realistic sculpted 3D aircraft for ambient sky traffic
 * and parked Hamad International Airport apron jets.
 */
export function buildTrafficAircraft(
  kind: 'airliner' | 'fighter' | 'regional',
  primaryHex: string,
  tailHex: string,
  accentHex = '#d49a3a',
  parked = false
): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: primaryHex, roughness: 0.32, metalness: 0.45 });
  const tailMat = new THREE.MeshStandardMaterial({ color: tailHex, roughness: 0.36, metalness: 0.35 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.35, metalness: 0.5 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#1b222c', roughness: 0.5, metalness: 0.6 });
  const glassMat = new THREE.MeshStandardMaterial({ color: '#1a2736', roughness: 0.12, metalness: 0.9 });

  if (kind === 'fighter') {
    const fuse = buildLoftedFuselage(
      [
        [-7.5, 0.06, 0.06, 0],
        [-4.2, 0.72, 0.54, 0],
        [0.0, 1.05, 0.68, 0],
        [5.2, 0.85, 0.58, 0],
      ],
      10,
      bodyMat
    );
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.48, 10, 8), glassMat);
    canopy.scale.set(0.85, 0.75, 2.8);
    canopy.position.set(0, 0.58, -2.2);
    const wing = buildAirfoilPanel(
      [
        [-5.8, -2.6],
        [0, 2.4],
        [5.8, -2.6],
        [5.6, -3.7],
        [-5.6, -3.7],
      ],
      0.16,
      bodyMat
    );
    const tail = buildVerticalFin(
      [
        [2.2, 0.4],
        [5.0, 0.35],
        [5.6, 2.6],
        [4.2, 2.65],
      ],
      0.14,
      tailMat
    );
    const burner = new THREE.Mesh(
      new THREE.ConeGeometry(0.32, 3.2, 8),
      new THREE.MeshBasicMaterial({ color: '#ff9d42', transparent: true, opacity: 0.85 })
    );
    burner.rotation.x = Math.PI / 2;
    burner.position.set(0, 0, 6.8);
    g.add(fuse, canopy, wing, tail);
    if (!parked) g.add(burner);
  } else if (kind === 'regional') {
    const fuse = buildLoftedFuselage(
      [
        [-7.8, 0.08, 0.08, 0],
        [-5.2, 0.92, 0.86, 0],
        [4.8, 0.92, 0.86, 0],
        [8.4, 0.25, 0.35, 0.35],
      ],
      12,
      bodyMat
    );
    const wing = buildAirfoilPanel(
      [
        [-10.2, 0.6],
        [10.2, 0.6],
        [10.2, -0.5],
        [-10.2, -0.5],
      ],
      0.22,
      bodyMat
    );
    wing.position.y = 0.85;
    const fin = buildVerticalFin(
      [
        [5.8, 0.5],
        [8.1, 0.45],
        [8.9, 3.6],
        [7.4, 3.65],
      ],
      0.18,
      tailMat
    );
    const hTail = buildAirfoilPanel(
      [
        [-2.8, -7.8],
        [2.8, -7.8],
        [2.5, -8.8],
        [-2.5, -8.8],
      ],
      0.14,
      tailMat
    );
    hTail.position.y = 3.55;
    g.add(fuse, wing, fin, hTail);
  } else {
    // Realistic swept-wing widebody airliner (for Doha skies & Hamad Concourse A/B gates!)
    const fuse = buildLoftedFuselage(
      [
        [-16.2, 0.08, 0.08, -0.15],
        [-13.8, 1.55, 1.48, 0],
        [-10.2, 1.95, 1.98, 0],
        [8.8, 1.95, 1.98, 0],
        [15.6, 0.38, 0.48, 0.55],
      ],
      14,
      bodyMat
    );
    const cheatline = new THREE.Mesh(new THREE.BoxGeometry(3.92, 0.28, 22.0), tailMat);
    cheatline.position.set(0, 0.05, -0.5);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.52, 1.25), glassMat);
    glass.position.set(0, 0.65, -13.2);
    glass.rotation.x = 0.25;
    const lw = buildAirfoilPanel(
      [
        [-1.4, 2.8],
        [-17.2, -4.4],
        [-17.2, -5.4],
        [-1.4, -4.0],
      ],
      0.34,
      bodyMat
    );
    const rw = buildAirfoilPanel(
      [
        [1.4, 2.8],
        [17.2, -4.4],
        [17.2, -5.4],
        [1.4, -4.0],
      ],
      0.34,
      bodyMat
    );
    lw.position.y = -0.5;
    rw.position.y = -0.5;
    const fin = buildVerticalFin(
      [
        [8.4, 1.0],
        [14.8, 0.65],
        [16.6, 7.6],
        [13.8, 7.6],
      ],
      0.32,
      tailMat
    );
    const lh = buildAirfoilPanel(
      [
        [-0.8, -11.0],
        [-6.2, -14.2],
        [-6.2, -15.2],
        [-0.8, -14.0],
      ],
      0.2,
      accentMat
    );
    const rh = buildAirfoilPanel(
      [
        [0.8, -11.0],
        [6.2, -14.2],
        [6.2, -15.2],
        [0.8, -14.0],
      ],
      0.2,
      accentMat
    );
    lh.position.y = 0.45;
    rh.position.y = 0.45;
    for (const sx of [-6.0, 6.0]) {
      const eng = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 0.98, 3.8, 14), darkMat);
      eng.rotation.x = Math.PI / 2;
      eng.position.set(sx, -1.75, -1.2);
      g.add(eng);
    }
    const wlL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.1, 1.1), tailMat);
    wlL.position.set(-17.2, 0.45, 4.9);
    const wlR = wlL.clone();
    wlR.position.x = 17.2;
    g.add(fuse, cheatline, glass, lw, rw, fin, lh, rh, wlL, wlR);
  }

  // Wingtip red/green nav lights + nose landing light (for active traffic)
  const navGeo = new THREE.SphereGeometry(parked ? 0.22 : 0.42, 6, 6);
  const span = kind === 'fighter' ? 5.8 : kind === 'regional' ? 10.2 : 17.2;
  const red = new THREE.Mesh(navGeo, new THREE.MeshBasicMaterial({ color: '#ff2b2b' }));
  red.position.set(-span, 0.2, kind === 'airliner' ? 4.8 : 2.2);
  const green = new THREE.Mesh(navGeo, new THREE.MeshBasicMaterial({ color: '#24ff6a' }));
  green.position.set(span, 0.2, kind === 'airliner' ? 4.8 : 2.2);
  g.add(red, green);

  if (!parked) {
    const landing = new THREE.Mesh(new THREE.SphereGeometry(0.65, 6, 6), new THREE.MeshBasicMaterial({ color: '#fff3c4' }));
    landing.position.set(0, -0.8, kind === 'airliner' ? -15.5 : -7.5);
    g.add(landing);
  } else {
    // Simple grounded gear struts for parked apron aircraft
    const gearH = kind === 'airliner' ? 2.6 : 1.6;
    const gearMat = new THREE.MeshStandardMaterial({ color: '#22262c', roughness: 0.8 });
    for (const [gx, gz] of [
      [0, kind === 'airliner' ? -11.5 : -4.5],
      [kind === 'airliner' ? -3.6 : -2.2, 0.8],
      [kind === 'airliner' ? 3.6 : 2.2, 0.8],
    ]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, gearH, 6), gearMat);
      leg.position.set(gx, -gearH * 0.5, gz);
      g.add(leg);
    }
  }

  return g;
}
