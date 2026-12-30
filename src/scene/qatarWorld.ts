import * as THREE from 'three';
import {
  GEO_CONFIG,
  HAMAD_RUNWAY,
  HAMAD_RUNWAY_L,
  LANDMARKS,
  TIME_PRESETS,
  tileToWorldBounds,
  worldToTile,
  type RunwayDef,
} from '../data/world';
import type { MapStyle, TimeOfDay, TrafficPlaneMarker } from '../types';
import { buildTrafficAircraft } from './aircraftBuilder';
import type { ProceduralTextureSet } from './textures';

export interface BuildingCollider {
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}

export interface QatarWorldHandle {
  root: THREE.Group;
  colliders: BuildingCollider[];
  isOnLand: (x: number, z: number) => boolean;
  getTrafficSnapshot: () => TrafficPlaneMarker[];
  applyTimeOfDay: (tod: TimeOfDay) => void;
  applyMapStyle: (style: MapStyle) => void;
  update: (elapsed: number, dt: number, cameraPos: THREE.Vector3) => void;
  dispose: () => void;
}

type OsmBuildingTuple = [number, number, number, number, number, number, number];
// [wx, wz, width, depth, height, rotDeg, kind (0=villa, 1=midrise, 2=highrise)]

interface MovingDhow {
  mesh: THREE.Group;
  centerX: number;
  centerZ: number;
  radius: number;
  speed: number;
  phase: number;
}

interface OrbitingJet {
  mesh: THREE.Group;
  kind: 'airliner' | 'fighter' | 'regional';
  radiusX: number;
  radiusZ: number;
  centerX: number;
  centerZ: number;
  alt: number;
  speed: number;
  phase: number;
  bankRad: number;
  lastX: number;
  lastZ: number;
  lastHdg: number;
}

interface RoadCar {
  curve: THREE.CatmullRomCurve3;
  t: number;
  speed: number;
  laneOffset: number;
  dir: number;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _carPos = new THREE.Vector3();
const _carTan = new THREE.Vector3();
const _carRight = new THREE.Vector3();

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Builds a realistic palm frond crown BufferGeometry (7 arched drooping leaves!) */
function createPalmCrownGeo(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const fronds = 7;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const px = -sa;
    const pz = ca;
    const segs = 4;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const r0 = t0 * 3.1;
      const r1 = t1 * 3.1;
      const y0 = Math.sin(t0 * Math.PI * 0.72) * 0.9 - t0 * t0 * 1.15;
      const y1 = Math.sin(t1 * Math.PI * 0.72) * 0.9 - t1 * t1 * 1.15;
      const w0 = (1 - t0 * 0.65) * 0.48;
      const w1 = (1 - t1 * 0.85) * 0.48;

      const x0L = ca * r0 + px * w0;
      const z0L = sa * r0 + pz * w0;
      const x0R = ca * r0 - px * w0;
      const z0R = sa * r0 - pz * w0;
      const x1L = ca * r1 + px * w1;
      const z1L = sa * r1 + pz * w1;
      const x1R = ca * r1 - px * w1;
      const z1R = sa * r1 - pz * w1;

      positions.push(
        x0L, y0, z0L, x1L, y1, z1L, x0R, y0, z0R,
        x0R, y0, z0R, x1L, y1, z1L, x1R, y1, z1R
      );
      for (let k = 0; k < 6; k++) normals.push(0, 1, 0);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.computeVertexNormals();
  return geo;
}

export function createQatarWorld(textures: ProceduralTextureSet, isMobile = false): QatarWorldHandle {
  const root = new THREE.Group();
  const colliders: BuildingCollider[] = [];
  const beacons: THREE.Mesh[] = [];
  const windowEmissiveMats: THREE.MeshStandardMaterial[] = [];
  const runwayGlowMats: THREE.MeshBasicMaterial[] = [];
  const approachStrobes: THREE.Mesh[] = [];
  const dhows: MovingDhow[] = [];
  const orbitingJets: OrbitingJet[] = [];
  const clouds: THREE.Group[] = [];
  const cartoonBalloons: Array<{ mesh: THREE.Group; baseX: number; baseY: number; baseZ: number; phase: number; radius: number }> = [];
  const instancedMeshes: THREE.InstancedMesh[] = [];
  const disposableGeos: THREE.BufferGeometry[] = [];
  let radarDish: THREE.Object3D | null = null;
  let disposed = false;

  const addBoxCollider = (name: string, x: number, z: number, halfX: number, halfZ: number, height: number) => {
    colliders.push({ name, minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ, height });
  };

  // --- Shared live Doha sky/horizon/sun Fresnel glass reflection uniforms ---
  const glassReflUniforms = {
    uGlassSkyZenith: { value: new THREE.Color(TIME_PRESETS.dusk.skyZenith) },
    uGlassSkyHorizon: { value: new THREE.Color(TIME_PRESETS.dusk.skyHorizon) },
    uGlassSunDir: { value: new THREE.Vector3(...TIME_PRESETS.dusk.sunDir).normalize() },
    uGlassSunColor: { value: new THREE.Color(TIME_PRESETS.dusk.sunColor) },
    uGlassStrength: { value: 1.08 },
  };

  // --- Building world-scale facade, ground-AO & live sky-glass reflection shader enhancer ---
  const attachArchitecturalShader = (
    mat: THREE.MeshStandardMaterial,
    unitW: number,
    unitH: number,
    repeatY: boolean,
    aoHeight: number,
    aoStrength: number,
    isCylindrical = false,
    scaleUv = true,
    glassReflBoost = 0.0
  ) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uArchTile = { value: new THREE.Vector2(unitW, unitH) };
      shader.uniforms.uRepeatY = { value: repeatY ? 1.0 : 0.0 };
      shader.uniforms.uIsCyl = { value: isCylindrical ? 1.0 : 0.0 };
      shader.uniforms.uScaleUv = { value: scaleUv ? 1.0 : 0.0 };
      shader.uniforms.uAoParams = { value: new THREE.Vector2(aoHeight, aoStrength) };
      shader.uniforms.uGlassReflBoost = { value: glassReflBoost };
      shader.uniforms.uGlassSkyZenith = glassReflUniforms.uGlassSkyZenith;
      shader.uniforms.uGlassSkyHorizon = glassReflUniforms.uGlassSkyHorizon;
      shader.uniforms.uGlassSunDir = glassReflUniforms.uGlassSunDir;
      shader.uniforms.uGlassSunColor = glassReflUniforms.uGlassSunColor;
      shader.uniforms.uGlassStrength = glassReflUniforms.uGlassStrength;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform vec2 uArchTile;
          uniform float uRepeatY;
          uniform float uIsCyl;
          uniform float uScaleUv;
          varying float vArchWorldY;
          varying float vArchTopFrac;
          varying vec3 vGlassWorldPos;
          varying vec3 vGlassWorldN;`
        )
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          if (uScaleUv > 0.5) {
            float _archSX = 1.0;
            float _archSY = 1.0;
            float _archSZ = 1.0;
            #ifdef USE_INSTANCING
              _archSX = length(instanceMatrix[0].xyz);
              _archSY = length(instanceMatrix[1].xyz);
              _archSZ = length(instanceMatrix[2].xyz);
            #endif
            vec3 _archN = abs(normal);
            float _faceW = uIsCyl > 0.5 ? max(_archSX, _archSZ) * 2.8 : (_archN.x > 0.5 ? _archSZ : _archSX);
            float _repX = max(1.0, floor(_faceW / uArchTile.x + 0.5));
            float _repY = uRepeatY > 0.5 ? max(1.0, floor(_archSY / uArchTile.y + 0.5)) : 1.0;
            #ifdef USE_MAP
              vMapUv = vec2(vMapUv.x * _repX, vMapUv.y * _repY);
            #endif
            #ifdef USE_EMISSIVEMAP
              vEmissiveMapUv = vec2(vEmissiveMapUv.x * _repX, vEmissiveMapUv.y * _repY);
            #endif
            #ifdef USE_ROUGHNESSMAP
              vRoughnessMapUv = vec2(vRoughnessMapUv.x * _repX, vRoughnessMapUv.y * _repY);
            #endif
          }
          vArchTopFrac = clamp(position.y + 0.5, 0.0, 1.0);`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vec4 _gWp = vec4(transformed, 1.0);
          vec3 _gWN = objectNormal;
          #ifdef USE_INSTANCING
            _gWp = instanceMatrix * _gWp;
            _gWN = instanceMatrix[0].xyz * (_gWN.x / max(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), 0.0001))
                 + instanceMatrix[1].xyz * (_gWN.y / max(dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), 0.0001))
                 + instanceMatrix[2].xyz * (_gWN.z / max(dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz), 0.0001));
          #endif
          _gWp = modelMatrix * _gWp;
          vGlassWorldPos = _gWp.xyz;
          vGlassWorldN = normalize(mat3(modelMatrix) * _gWN);
          vArchWorldY = _gWp.y;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uScaleUv;
          uniform vec2 uAoParams;
          uniform float uGlassReflBoost;
          uniform vec3 uGlassSkyZenith;
          uniform vec3 uGlassSkyHorizon;
          uniform vec3 uGlassSunDir;
          uniform vec3 uGlassSunColor;
          uniform float uGlassStrength;
          varying float vArchWorldY;
          varying float vArchTopFrac;
          varying vec3 vGlassWorldPos;
          varying vec3 vGlassWorldN;`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float _baseAo = mix(1.0 - uAoParams.y, 1.0, smoothstep(0.0, uAoParams.x, vArchWorldY));
          float _skyLift = 0.96 + 0.08 * vArchTopFrac;
          diffuseColor.rgb *= _baseAo * _skyLift;
          float _isFlatRoof = uScaleUv > 0.5 ? smoothstep(0.68, 0.84, abs(vGlassWorldN.y)) : 0.0;
          if (_isFlatRoof > 0.01) {
            float _rfGrain = sin(vGlassWorldPos.x * 0.45) * cos(vGlassWorldPos.z * 0.45) * 0.03;
            vec3 _roofTone = vec3(0.46 + _rfGrain, 0.45 + _rfGrain, 0.43 + _rfGrain) * _baseAo;
            diffuseColor.rgb = mix(diffuseColor.rgb, _roofTone, _isFlatRoof);
          }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          if (uScaleUv > 0.5) {
            float _rfMatte = smoothstep(0.68, 0.84, abs(vGlassWorldN.y));
            roughnessFactor = mix(roughnessFactor, 0.90, _rfMatte);
          }`
        )
        .replace(
          '#include <opaque_fragment>',
          `if (uGlassReflBoost > 0.001) {
            float _gMask = (1.0 - smoothstep(0.18, 0.50, roughnessFactor)) * uGlassReflBoost;
            if (_gMask > 0.005) {
              vec3 _gv = normalize(cameraPosition - vGlassWorldPos);
              vec3 _gn = normalize(vGlassWorldN);
              vec3 _gr = reflect(-_gv, _gn);
              float _ndv = clamp(abs(dot(_gv, _gn)), 0.0, 1.0);
              float _gFres = clamp(0.18 + 0.72 * pow(max(1.0 - _ndv, 0.0), 2.8), 0.0, 1.0);

              float _grY = _gr.y;
              float _skyT = pow(max(clamp(_grY, 0.0, 1.0), 0.0), 0.44);
              vec3 _gSky = mix(uGlassSkyHorizon, uGlassSkyZenith, _skyT);
              float _cloudWave = sin(_gr.x * 5.2 + _gr.z * 3.7) * 0.5 + 0.5;
              float _cloudBand = smoothstep(0.08, 0.55, _grY) * (1.0 - smoothstep(0.55, 0.92, _grY));
              _gSky += uGlassSkyHorizon * (_cloudWave * _cloudBand * 0.16);
              float _horBand = exp(-abs(_grY) * 10.0);
              _gSky = mix(_gSky, uGlassSkyHorizon * 1.15, _horBand * 0.45);
              vec3 _gGround = mix(uGlassSkyHorizon * 0.48, vec3(0.54, 0.46, 0.38), 0.45);
              vec3 _gEnv = _grY >= 0.0 ? _gSky : mix(_gSky, _gGround, clamp(-_grY * 2.8, 0.0, 1.0));

              // Tint reflected sky with each building's own architectural glass coating so towers keep distinct colors!
              float _dMax = max(max(diffuseColor.r, diffuseColor.g), max(diffuseColor.b, 0.06));
              vec3 _glassCoat = mix(vec3(1.0), clamp(diffuseColor.rgb / _dMax, 0.25, 1.0), 0.58);
              float _glassRipple = 0.93 + 0.07 * sin(vGlassWorldPos.y * 0.55 + (vGlassWorldPos.x + vGlassWorldPos.z) * 0.31);
              float _gSun = clamp(dot(_gr, normalize(uGlassSunDir)), 0.0, 1.0);
              vec3 _gSunSpec = uGlassSunColor * (pow(max(_gSun, 0.0), 38.0) * 0.44 + pow(max(_gSun, 0.0), 175.0) * 1.65);

              float _luma = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
              float _emPreserve = clamp(1.0 - smoothstep(0.45, 1.35, _luma) * 0.65, 0.35, 1.0);
              float _mixAmt = clamp(_gMask * _gFres * 0.48 * uGlassStrength * _emPreserve, 0.0, 0.54);
              outgoingLight = mix(outgoingLight, _gEnv * _glassCoat * _glassRipple, _mixAmt) + _gSunSpec * _gMask * uGlassStrength;
            }
          }
          #include <opaque_fragment>`
        );
    };
    mat.customProgramCacheKey = () =>
      `arch_${unitW}_${unitH}_${repeatY ? 1 : 0}_${aoHeight}_${aoStrength}_${isCylindrical ? 1 : 0}_${scaleUv ? 1 : 0}_${glassReflBoost}`;
  };

  // --- Shared PBR & Emissive Architectural Materials ---
  const makeGlassMat = (
    idx: number,
    tint = '#ffffff',
    metalness = 0.36,
    roughness = 0.92,
    instancedWorldScale = false,
    isCylindrical = false
  ) => {
    const m = new THREE.MeshStandardMaterial({
      color: tint,
      map: textures.towerFacades[idx % textures.towerFacades.length],
      emissive: new THREE.Color('#ffcf86'),
      emissiveMap: textures.towerEmissive[idx % textures.towerEmissive.length],
      emissiveIntensity: 1.0,
      roughnessMap: textures.towerRoughnessMaps[idx % textures.towerRoughnessMaps.length],
      roughness,
      metalness,
    });
    attachArchitecturalShader(
      m,
      isCylindrical ? 15.0 : 12.0,
      26.0,
      true,
      12.0,
      instancedWorldScale ? 0.28 : 0.18,
      isCylindrical,
      instancedWorldScale,
      1.0
    );
    windowEmissiveMats.push(m);
    return m;
  };

  // Hero landmark curtain-wall glass (high roughness scalar * matched roughnessMap = mirror glass + matte mullions)
  const glassA = makeGlassMat(0, '#d6ebff', 0.36, 0.92, false, false);
  const glassB = makeGlassMat(1, '#e4eef7', 0.34, 0.92, false, false);
  const glassC = makeGlassMat(2, '#f2e7d3', 0.32, 0.92, false, false);
  const glassD = makeGlassMat(3, '#c4edf2', 0.38, 0.92, false, false);

  // World-scale instanced skyscraper curtain walls (white base so bright instanceColor tints cleanly)
  const instGlassA = makeGlassMat(0, '#ffffff', 0.36, 0.92, true, false);
  const instGlassB = makeGlassMat(1, '#ffffff', 0.34, 0.92, true, true);
  const instGlassC = makeGlassMat(2, '#ffffff', 0.32, 0.92, true, true);
  const instGlassD = makeGlassMat(3, '#ffffff', 0.38, 0.92, true, true);

  const buildingRoofMat = new THREE.MeshStandardMaterial({
    color: '#9c9487',
    map: textures.roofAlbedo,
    roughness: 0.92,
    metalness: 0.04,
  });

  const sandstoneMat = new THREE.MeshStandardMaterial({
    color: '#e2d4bc',
    map: textures.sandstoneAlbedo,
    roughness: 0.86,
    metalness: 0.04,
  });

  const whiteStoneMat = new THREE.MeshStandardMaterial({
    color: '#efeae0',
    roughness: 0.54,
    metalness: 0.08,
  });

  const podiumMat = new THREE.MeshStandardMaterial({
    color: '#e6e2dc',
    roughness: 0.78,
    metalness: 0.1,
  });

  const metalMat = new THREE.MeshStandardMaterial({
    color: '#c2cad4',
    roughness: 0.28,
    metalness: 0.84,
  });

  const goldMat = new THREE.MeshStandardMaterial({
    color: '#dda744',
    roughness: 0.26,
    metalness: 0.88,
  });

  const burjDiagridMat = new THREE.MeshStandardMaterial({
    map: textures.diagridColor,
    emissive: new THREE.Color('#ffd08a'),
    emissiveMap: textures.diagridEmissive,
    emissiveIntensity: 1.0,
    roughnessMap: textures.diagridRoughness,
    roughness: 0.94,
    metalness: 0.28,
  });
  attachArchitecturalShader(burjDiagridMat, 12.0, 26.0, true, 12.0, 0.24, true, false, 1.0);
  windowEmissiveMats.push(burjDiagridMat);

  const beaconMat = new THREE.MeshBasicMaterial({ color: '#ff2828' });
  const beaconGeo = new THREE.SphereGeometry(1.2, 8, 8);
  disposableGeos.push(beaconGeo);
  const addBeacon = (x: number, y: number, z: number, parent: THREE.Object3D = root) => {
    const b = new THREE.Mesh(beaconGeo, beaconMat);
    b.position.set(x, y, z);
    parent.add(b);
    beacons.push(b);
  };

  // --- 1. Atmospheric Sky Dome ---
  const skyUniforms = {
    uZenith: { value: new THREE.Color(TIME_PRESETS.dusk.skyZenith) },
    uMid: { value: new THREE.Color(TIME_PRESETS.dusk.skyMid) },
    uHorizon: { value: new THREE.Color(TIME_PRESETS.dusk.skyHorizon) },
    uSunDir: { value: new THREE.Vector3(...TIME_PRESETS.dusk.sunDir).normalize() },
    uSunColor: { value: new THREE.Color(TIME_PRESETS.dusk.sunDiscColor) },
    uStars: { value: TIME_PRESETS.dusk.starIntensity },
  };
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uStars;
      varying vec3 vWorldDir;
      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, h));
        col = mix(col, uZenith, smoothstep(0.22, 0.85, h));
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunDot, 16.0) * 0.28;
        col += uSunColor * smoothstep(0.9986, 0.9996, sunDot) * 1.45;
        if (uStars > 0.01 && h > 0.04) {
          float g = fract(sin(dot(floor(d * 340.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          if (g > 0.9965) {
            col += vec3(0.9, 0.94, 1.0) * uStars * smoothstep(0.04, 0.35, h) * ((g - 0.9965) * 285.0);
          }
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(14500, 32, 20), skyMat);
  root.add(skyDome);

  // --- 2. High-Resolution 512x512 Smooth Water/Land Mask (shared by 3D ocean, base land & HD tiles) ---
  const maskRes = 512;
  const maskBytes = new Uint8Array(maskRes * maskRes * 4);
  for (let i = 0; i < maskRes * maskRes; i++) {
    maskBytes[i * 4] = 255;
    maskBytes[i * 4 + 3] = 255;
  }
  const waterMaskTex = new THREE.DataTexture(maskBytes, maskRes, maskRes, THREE.RGBAFormat);
  waterMaskTex.flipY = false;
  waterMaskTex.minFilter = THREE.LinearFilter;
  waterMaskTex.magFilter = THREE.LinearFilter;
  waterMaskTex.needsUpdate = true;

  // --- 2b. TRUE 3D Vertex-Displaced Gerstner Wave Persian Gulf Ocean (per-pixel mask, seamless horizon!) ---
  const oceanUniforms = {
    uTime: { value: 0 },
    uWaterMask: { value: waterMaskTex },
    uWorldSize: { value: new THREE.Vector2(GEO_CONFIG.worldW, GEO_CONFIG.worldH) },
    uDeepColor: { value: new THREE.Color(TIME_PRESETS.dusk.waterDeep) },
    uShallowColor: { value: new THREE.Color(TIME_PRESETS.dusk.waterShallow) },
    uSkyZenith: { value: new THREE.Color(TIME_PRESETS.dusk.skyZenith) },
    uSkyHorizon: { value: new THREE.Color(TIME_PRESETS.dusk.skyHorizon) },
    uSunDir: { value: new THREE.Vector3(...TIME_PRESETS.dusk.sunDir).normalize() },
    uSunColor: { value: new THREE.Color(TIME_PRESETS.dusk.sunColor) },
    uFogColor: { value: new THREE.Color(TIME_PRESETS.dusk.fogColor) },
    uFogDensity: { value: TIME_PRESETS.dusk.fogDensity },
    uFoamBright: { value: 0.72 },
    uCoreCenter: { value: new THREE.Vector2(0, 0) },
    uCoreHalf: { value: 3200.0 },
    uIsSkirt: { value: 0.0 },
    uCartoon: { value: 0.0 },
  };

  // Gentle, physically proportioned 4-wave Persian Gulf swells (extra bouncy in Cartoon mode!)
  const gerstnerVert = `
    uniform float uTime;
    uniform sampler2D uWaterMask;
    uniform vec2 uWorldSize;
    uniform vec2 uCoreCenter;
    uniform float uCoreHalf;
    uniform float uIsSkirt;
    uniform float uCartoon;
    varying vec3 vWPos;
    varying vec3 vWaveN;
    varying float vCrest;

    vec3 gerstner(vec2 pos, vec2 dir, float amp, float freq, float speed, float steep, float t, inout vec3 tDelta, inout vec3 bDelta) {
      float phase = dot(dir, pos) * freq + t * speed;
      float s = sin(phase);
      float c = cos(phase);
      float d = steep * amp;
      tDelta += vec3(-dir.x * dir.x * d * freq * s, dir.x * amp * freq * c, -dir.x * dir.y * d * freq * s);
      bDelta += vec3(-dir.x * dir.y * d * freq * s, dir.y * amp * freq * c, -dir.y * dir.y * d * freq * s);
      return vec3(dir.x * d * c, amp * s, dir.y * d * c);
    }

    void main() {
      vec4 baseWp = modelMatrix * vec4(position, 1.0);
      vec2 wUv = vec2(baseWp.x / uWorldSize.x + 0.5, 0.5 - baseWp.z / uWorldSize.y);
      float inBounds = step(0.0, wUv.x) * step(wUv.x, 1.0) * step(0.0, wUv.y) * step(wUv.y, 1.0);
      float landMask = inBounds > 0.5 ? texture2D(uWaterMask, wUv).r : 0.0;

      // Flatten waves completely near shore & push well under land so water NEVER clips onto streets/beaches
      float shoreDamp = 1.0 - smoothstep(0.02, 0.26, landMask);
      float damp = shoreDamp;
      if (uIsSkirt > 0.5) {
        damp = 0.0;
      } else {
        float distCore = max(abs(baseWp.x - uCoreCenter.x), abs(baseWp.z - uCoreCenter.y));
        float edgeFade = 1.0 - smoothstep(uCoreHalf - 460.0, uCoreHalf - 30.0, distCore);
        damp *= edgeFade;
      }

      float ampMul = mix(1.0, 1.25, uCartoon);
      vec3 tDelta = vec3(0.0);
      vec3 bDelta = vec3(0.0);
      vec3 disp = vec3(0.0);

      disp += gerstner(baseWp.xz, normalize(vec2( 0.84,  0.54)), 0.36 * ampMul, 0.018, 1.05, 1.15, uTime, tDelta, bDelta);
      disp += gerstner(baseWp.xz, normalize(vec2(-0.58,  0.81)), 0.24 * ampMul, 0.029, 1.32, 1.05, uTime, tDelta, bDelta);
      disp += gerstner(baseWp.xz, normalize(vec2( 0.31, -0.95)), 0.14 * ampMul, 0.044, 1.65, 0.95, uTime, tDelta, bDelta);
      disp += gerstner(baseWp.xz, normalize(vec2(-0.90, -0.43)), 0.08 * ampMul, 0.064, 1.95, 0.85, uTime, tDelta, bDelta);

      disp *= damp;
      disp.y -= smoothstep(0.18, 0.44, landMask) * 2.4;

      vec3 tangent = vec3(1.0, 0.0, 0.0) + tDelta * damp;
      vec3 binormal = vec3(0.0, 0.0, 1.0) + bDelta * damp;
      vec4 wp = vec4(baseWp.xyz + disp, 1.0);
      vWPos = wp.xyz;
      vWaveN = normalize(cross(binormal, tangent));
      vCrest = clamp((disp.y + 0.45 * ampMul) / (1.1 * ampMul), 0.0, 1.0);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `;

  const oceanFrag = `
    uniform float uTime;
    uniform sampler2D uWaterMask;
    uniform vec2 uWorldSize;
    uniform vec3 uDeepColor;
    uniform vec3 uShallowColor;
    uniform vec3 uSkyZenith;
    uniform vec3 uSkyHorizon;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uFogColor;
    uniform float uFogDensity;
    uniform float uFoamBright;
    uniform vec2 uCoreCenter;
    uniform float uCoreHalf;
    uniform float uIsSkirt;
    uniform float uCartoon;
    varying vec3 vWPos;
    varying vec3 vWaveN;
    varying float vCrest;

    float wHash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float wNoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
        mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }
    float rippleH(vec2 p, float t) {
      mat2 rot1 = mat2(0.80, 0.60, -0.60, 0.80);
      mat2 rot2 = mat2(0.55, -0.83, 0.83, 0.55);
      vec2 q = p * 0.055;
      float h = 0.0;
      h += wNoise(q + vec2(t * 0.36, -t * 0.21)) * 0.48;
      q = rot1 * q * 1.93;
      h += wNoise(q + vec2(-t * 0.48, t * 0.33)) * 0.28;
      q = rot2 * q * 2.07;
      h += wNoise(q + vec2(t * 0.62, t * 0.44)) * 0.16;
      q = rot1 * q * 2.13;
      h += wNoise(q + vec2(-t * 0.78, -t * 0.51)) * 0.08;
      return h;
    }

    void main() {
      // Seamless cut between inner high-detail wave core and outer flat Gulf skirt
      if (uIsSkirt > 0.5) {
        float distCore = max(abs(vWPos.x - uCoreCenter.x), abs(vWPos.z - uCoreCenter.y));
        if (distCore < uCoreHalf - 40.0) discard;
      }

      // Per-pixel water/land mask (zero jagged 96m vertex-triangle seams!)
      vec2 wUv = vec2(vWPos.x / uWorldSize.x + 0.5, 0.5 - vWPos.z / uWorldSize.y);
      float inBounds = step(0.0, wUv.x) * step(wUv.x, 1.0) * step(0.0, wUv.y) * step(wUv.y, 1.0);
      float landMask = inBounds > 0.5 ? texture2D(uWaterMask, wUv).r : 0.0;
      // Never draw ocean pixels inside solid land!
      if (landMask > 0.62) discard;

      float dist = length(cameraPosition - vWPos);

      // Smooth rotated wind-driven capillary ripples with clean distance filtering (zero aliasing)
      float eps = clamp(0.65 + dist * 0.0022, 0.65, 5.5);
      float rc = rippleH(vWPos.xz, uTime);
      float rx = rippleH(vWPos.xz + vec2(eps, 0.0), uTime);
      float rz = rippleH(vWPos.xz + vec2(0.0, eps), uTime);
      float ripStrength = mix(0.92, 0.22, smoothstep(260.0, 4200.0, dist));
      float ddx = (rc - rx) * ripStrength;
      float ddz = (rc - rz) * ripStrength;
      vec3 n = normalize(vWaveN + vec3(ddx, 0.0, ddz));

      vec3 v = normalize(cameraPosition - vWPos);
      vec3 lDir = normalize(uSunDir);
      float ndotv = clamp(dot(v, n), 0.0, 1.0);
      // Natural Schlick Fresnel (F0 = 0.02 for seawater)
      float fres = clamp(0.02 + 0.96 * pow(max(1.0 - ndotv, 0.0), 5.0), 0.0, 0.92);

      // Realistic sky dome gradient reflection with sun horizon warmth
      vec3 reflDir = reflect(-v, n);
      float reflY = clamp(reflDir.y, 0.0, 1.0);
      vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, pow(max(reflY, 0.0), 0.45));
      float sunRefl = clamp(dot(reflDir, lDir), 0.0, 1.0);
      skyRefl += uSunColor * pow(max(sunRefl, 0.0), 12.0) * 0.22;

      // Beer-Lambert Persian Gulf depth transition: turquoise shallows -> deep Arabian sapphire
      float shallow = smoothstep(0.02, 0.44, landMask);
      float microDepth = clamp(rc * 0.14 + vCrest * 0.12, 0.0, 0.25);
      vec3 bodyCol = mix(uDeepColor, uShallowColor, clamp(0.06 + shallow * 0.68 + microDepth * (1.0 - shallow * 0.4), 0.0, 1.0));

      // Subtle emerald-cyan subsurface scattering through sunlit crests
      float sss = pow(max(clamp(dot(v, -lDir + n * 0.45), 0.0, 1.0), 0.0), 3.0) * vCrest;
      bodyCol += uShallowColor * uSunColor * sss * 0.28;

      vec3 col = mix(bodyCol, skyRefl, fres * 0.88);

      // Soft sun glitter path + crisp specular sparkle across ripples (no blown-out blob!)
      vec3 h = normalize(lDir + v);
      float ndoth = clamp(dot(n, h), 0.0, 1.0);
      col += uSunColor * (pow(max(ndoth, 0.0), 42.0) * 0.24 + pow(max(ndoth, 0.0), 320.0) * 1.85);

      // Delicate wind whitecaps + soft organic shoreline surf foam (NO zebra contour stripes!)
      float peakFoam = smoothstep(0.76, 0.96, vCrest * 0.55 + rc * 0.62) * (1.0 - shallow * 0.65) * (1.0 - smoothstep(1400.0, 3800.0, dist));
      float shoreBand = smoothstep(0.14, 0.38, landMask) * (1.0 - smoothstep(0.42, 0.58, landMask));
      float surfNoise = wNoise(vWPos.xz * 0.09 + vec2(uTime * 0.35, -uTime * 0.24));
      float shoreFoam = shoreBand * smoothstep(0.28, 0.78, surfNoise + sin(uTime * 1.8 + rc * 4.0) * 0.16) * 0.65;
      float foamTotal = clamp(peakFoam * 0.32 + shoreFoam, 0.0, 0.78);
      col = mix(col, vec3(0.92, 0.96, 0.99) * uFoamBright, foamTotal);

      // Smooth anti-aliased Cartoon Turquoise Ocean (zero flickering floor/step artifacts!)
      if (uCartoon > 0.01) {
        float cWave = clamp(vCrest * 0.52 + shallow * 0.42 + (rc - 0.5) * 0.22, 0.0, 1.0);
        float cBand1 = smoothstep(0.32, 0.42, cWave);
        float cBand2 = smoothstep(0.62, 0.72, cWave);
        vec3 cDeep = vec3(0.06, 0.52, 0.90);
        vec3 cMid = vec3(0.10, 0.74, 0.96);
        vec3 cShallow = vec3(0.26, 0.92, 0.94);
        vec3 cCol = mix(cDeep, cMid, cBand1);
        cCol = mix(cCol, cShallow, cBand2);

        // Soft stylized cartoon white wave sparkles (distance-faded so horizon stays silky smooth)
        float distFade = 1.0 - smoothstep(1200.0, 3600.0, dist);
        float cCrestFoam = smoothstep(0.76, 0.88, vCrest * 0.6 + rc * 0.5) * distFade * (1.0 - shallow * 0.5);
        float cShoreLine = smoothstep(0.22, 0.36, landMask) * (1.0 - smoothstep(0.42, 0.54, landMask));
        float cFoam = clamp(max(cCrestFoam * 0.75, cShoreLine * 0.95), 0.0, 1.0);
        cCol = mix(cCol, vec3(0.96, 0.99, 1.0), cFoam);
        col = mix(col, cCol, uCartoon);
      }

      float fogF = 1.0 - exp(-(uFogDensity * dist) * (uFogDensity * dist));
      col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `;

  const oceanMat = new THREE.ShaderMaterial({
    uniforms: oceanUniforms,
    vertexShader: gerstnerVert,
    fragmentShader: oceanFrag,
  });

  const oceanSkirtUniforms = {
    ...oceanUniforms,
    uIsSkirt: { value: 1.0 },
  };
  const oceanSkirtMat = new THREE.ShaderMaterial({
    uniforms: oceanSkirtUniforms,
    vertexShader: gerstnerVert,
    fragmentShader: oceanFrag,
  });

  // High-detail vertex-displaced 3D ocean grid (180x180 desktop, 112x112 mobile for smooth 60fps!)
  const OCEAN_CORE_SIZE = 6400;
  const OCEAN_SEGMENTS = isMobile ? 112 : 180;
  oceanUniforms.uCoreHalf.value = OCEAN_CORE_SIZE * 0.5;
  const oceanGeo = new THREE.PlaneGeometry(OCEAN_CORE_SIZE, OCEAN_CORE_SIZE, OCEAN_SEGMENTS, OCEAN_SEGMENTS);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = -0.35;
  oceanMesh.frustumCulled = false;
  root.add(oceanMesh);

  // Seamless outer Persian Gulf horizon skirt at the exact same mean Y
  const oceanSkirtGeo = new THREE.PlaneGeometry(36000, 36000, 36, 36);
  oceanSkirtGeo.rotateX(-Math.PI / 2);
  const oceanSkirt = new THREE.Mesh(oceanSkirtGeo, oceanSkirtMat);
  oceanSkirt.position.y = -0.35;
  root.add(oceanSkirt);

  // --- 3. Real Satellite Land Ground (cuts out 100% of water so ZERO 2D photo water remains!) ---
  const tilesPerAxis = GEO_CONFIG.tileXEnd - GEO_CONFIG.tileXStart + 1;
  const stitchSize = tilesPerAxis * GEO_CONFIG.tileSize;
  const satCanvas = document.createElement('canvas');
  satCanvas.width = stitchSize;
  satCanvas.height = stitchSize;
  const satCtx = satCanvas.getContext('2d')!;
  satCtx.fillStyle = '#c4b89f';
  satCtx.fillRect(0, 0, stitchSize, stitchSize);

  const satTexture = new THREE.CanvasTexture(satCanvas);
  satTexture.colorSpace = THREE.SRGBColorSpace;
  satTexture.anisotropy = 8;
  satTexture.minFilter = THREE.LinearMipmapLinearFilter;
  satTexture.magFilter = THREE.LinearFilter;

  const glowSize = 1024;
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = glowSize;
  glowCanvas.height = glowSize;
  const glowCtx = glowCanvas.getContext('2d')!;
  glowCtx.fillStyle = '#000000';
  glowCtx.fillRect(0, 0, glowSize, glowSize);
  const glowTexture = new THREE.CanvasTexture(glowCanvas);
  glowTexture.colorSpace = THREE.SRGBColorSpace;

  const groundUniforms = {
    uSatMap: { value: satTexture },
    uGlowMap: { value: glowTexture },
    uWaterMask: { value: waterMaskTex },
    uTime: { value: 0 },
    uTint: { value: new THREE.Color(TIME_PRESETS.dusk.satTint) },
    uNightGlow: { value: TIME_PRESETS.dusk.satNightGlow },
    uWaterDeep: { value: new THREE.Color(TIME_PRESETS.dusk.waterDeep) },
    uWaterShallow: { value: new THREE.Color(TIME_PRESETS.dusk.waterShallow) },
    uSkyZenith: { value: new THREE.Color(TIME_PRESETS.dusk.skyZenith) },
    uSkyHorizon: { value: new THREE.Color(TIME_PRESETS.dusk.skyHorizon) },
    uSunDir: { value: new THREE.Vector3(...TIME_PRESETS.dusk.sunDir).normalize() },
    uSunColor: { value: new THREE.Color(TIME_PRESETS.dusk.sunColor) },
    uFogColor: { value: new THREE.Color(TIME_PRESETS.dusk.fogColor) },
    uFogDensity: { value: TIME_PRESETS.dusk.fogDensity },
    uCartoon: { value: 0.0 },
    uRunwayCenter: { value: new THREE.Vector2(HAMAD_RUNWAY.centerX, HAMAD_RUNWAY.centerZ) },
  };

  const groundMat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: groundUniforms,
    vertexShader: `
      uniform float uTime;
      uniform float uCartoon;
      uniform sampler2D uWaterMask;
      uniform vec2 uRunwayCenter;
      varying vec2 vUv;
      varying vec3 vWPos;
      varying float vWaveElev;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float elev = 0.0;
        if (uCartoon > 0.01) {
          float landM = texture2D(uWaterMask, uv).r;
          float shoreSafe = smoothstep(0.68, 0.95, landM);
          float rwDist = length(wp.xz - uRunwayCenter);
          float rwSafe = smoothstep(850.0, 1600.0, rwDist);
          float cityOuter = smoothstep(3200.0, 4800.0, length(wp.xz));
          // Strictly NON-NEGATIVE rolling emerald hills (NEVER sinks below sea level!)
          float w1 = sin(wp.x * 0.0024 + uTime * 0.55) * cos(wp.z * 0.0022 - uTime * 0.42);
          float w2 = sin((wp.x + wp.z) * 0.0045 - uTime * 0.78) * 0.35;
          float hill = max(0.0, w1 * 0.5 + 0.5 + w2 * 0.4) * 14.0;
          elev = hill * cityOuter * shoreSafe * rwSafe * uCartoon;
          wp.y += elev;
        }
        vWaveElev = elev;
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uSatMap;
      uniform sampler2D uGlowMap;
      uniform sampler2D uWaterMask;
      uniform float uTime;
      uniform vec3 uTint;
      uniform float uNightGlow;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uCartoon;
      varying vec2 vUv;
      varying vec3 vWPos;
      varying float vWaveElev;

      float waveHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(waveHash(i), waveHash(i + vec2(1.0, 0.0)), u.x),
          mix(waveHash(i + vec2(0.0, 1.0)), waveHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        float landMask = texture2D(uWaterMask, vUv).r;
        // Cut out 100% of water so ONLY our true 3D Gerstner wave ocean shows beneath!
        float alpha = smoothstep(0.36, 0.62, landMask);
        if (alpha < 0.02) discard;

        vec3 sat = texture2D(uSatMap, vUv).rgb;
        vec3 glow = texture2D(uGlowMap, vUv).rgb;
        float dist = length(cameraPosition - vWPos);

        // Subtle micro-relief lighting so the ground matches our 3D architecture cleanly
        float g1 = vnoise(vWPos.xz * 0.14) - 0.5;
        float g2 = vnoise(vWPos.xz * 0.58) - 0.5;
        float g3 = vnoise(vWPos.xz * 1.8) - 0.5;
        float relief = 1.0 + g1 * 0.08 + g2 * 0.055 + g3 * 0.035;
        vec3 col = sat * uTint * relief + glow * vec3(1.0, 0.78, 0.44) * uNightGlow * 1.15;

        // Lush vibrant animated green "4D" cartoon floor (pure vivid emerald-lime turf, NO grey/beige sand!)
        if (uCartoon > 0.01) {
          // Crisp anti-aliased playful diagonal mower stripes + soft rounded meadow checkerboard
          float diag = (vWPos.x + vWPos.z) * 0.026;
          float stripe = smoothstep(-0.22, 0.22, sin(diag));
          float checkX = smoothstep(-0.25, 0.25, sin(vWPos.x * 0.011));
          float checkZ = smoothstep(-0.25, 0.25, sin(vWPos.z * 0.011));
          float checker = abs(checkX - checkZ);

          vec3 grassDeep = vec3(0.08, 0.68, 0.25);
          vec3 grassMid  = vec3(0.18, 0.84, 0.34);
          vec3 grassLime = vec3(0.38, 0.94, 0.36);

          vec3 turf = mix(grassDeep, grassMid, stripe * 0.68 + checker * 0.24);
          // Warm sunlit crest highlight on raised non-negative 4D rolling wave hills
          float hillSun = smoothstep(0.0, 9.0, vWaveElev);
          turf = mix(turf, grassLime, hillSun * 0.48);

          // Flowing animated 4D wind/energy shimmer wave ribbons sweeping across Doha!
          float windWave = sin(vWPos.x * 0.0085 - vWPos.z * 0.0055 + uTime * 1.45);
          float shimmer = smoothstep(0.55, 0.96, windWave) * 0.22;
          turf += vec3(0.28, 0.98, 0.52) * shimmer;

          // Subtle luminous 4D depth grid lines hugging the emerald floor
          vec2 gUv = abs(fract(vWPos.xz * 0.012) - 0.5);
          float gridLine = 1.0 - smoothstep(0.018, 0.042, min(gUv.x, gUv.y));
          float pulse = 0.55 + 0.45 * sin(uTime * 1.9 + length(vWPos.xz) * 0.0022);
          turf += vec3(0.32, 1.0, 0.65) * gridLine * 0.14 * pulse * (1.0 - smoothstep(900.0, 3800.0, dist));

          // Bright sunny cloud shadows drifting lazily across the green floor
          float cloudBand = vnoise(vWPos.xz * 0.0011 + vec2(uTime * 0.035, uTime * 0.015));
          turf *= mix(0.84, 1.08, smoothstep(0.28, 0.72, cloudBand));

          // Lush dappled grass texture grain so close-up flyovers feel rich & crisp
          float bladeNoise = vnoise(vWPos.xz * 0.28) * 0.10 + vnoise(vWPos.xz * 0.85) * 0.06;
          turf *= (0.94 + bladeNoise);

          // Crisp sunny golden-yellow sandy beach rim along Doha Bay, Corniche & The Pearl!
          float beach = 1.0 - smoothstep(0.42, 0.72, landMask);
          vec3 beachCol = vec3(1.0, 0.92, 0.50);
          turf = mix(turf, beachCol, beach * 0.88);

          // Night-time cozy emerald glow
          turf += glow * vec3(1.0, 0.90, 0.45) * uNightGlow * 0.85;
          col = mix(col, turf, uCartoon);
        }

        float fogF = 1.0 - exp(-(uFogDensity * dist) * (uFogDensity * dist));
        col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const groundSegs = isMobile ? 64 : 108;
  const groundGeo = new THREE.PlaneGeometry(GEO_CONFIG.worldW, GEO_CONFIG.worldH, groundSegs, groundSegs);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.position.y = 0.04;
  root.add(groundMesh);

  // Pixel-accurate water/land mask extracted directly from the stitched real satellite image
  let waterMask: Uint8Array | null = null;
  const isOnLand = (x: number, z: number): boolean => {
    const u = (x + GEO_CONFIG.worldW * 0.5) / GEO_CONFIG.worldW;
    const v = (z + GEO_CONFIG.worldH * 0.5) / GEO_CONFIG.worldH;
    if (u < 0 || u > 1 || v < 0 || v > 1) return false;
    if (!waterMask) return true;
    const ix = Math.min(maskRes - 1, Math.max(0, Math.floor(u * maskRes)));
    const iy = Math.min(maskRes - 1, Math.max(0, Math.floor(v * maskRes)));
    return waterMask[iy * maskRes + ix] === 1;
  };

  // --- 4. Distant 3D Desert Dunes (Realistic) & Giant Smooth Rolling Green Hills (Cartoon!) ---
  const duneMat = new THREE.MeshStandardMaterial({ color: '#c8ae87', roughness: 0.96, metalness: 0.0 });
  const duneGeo = new THREE.ConeGeometry(1, 1, 10);
  disposableGeos.push(duneGeo);
  const duneMeshes = new THREE.InstancedMesh(duneGeo, duneMat, 36);
  const cartoonHillsGroup = new THREE.Group();
  cartoonHillsGroup.visible = false;
  const cartoonHillGeo = new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
  disposableGeos.push(cartoonHillGeo);
  const cartoonHillMat = new THREE.MeshToonMaterial({
    color: '#ffffff',
    gradientMap: textures.cartoonGradient,
  });
  const cartoonHills = new THREE.InstancedMesh(cartoonHillGeo, cartoonHillMat, 40);
  const hillPalette = ['#2cd858', '#42eb64', '#1ebf4d', '#58f274'];

  const drand = seededRand(4123);
  for (let i = 0; i < 36; i++) {
    const side = i < 24 ? -1 : 0;
    const dx = side === -1 ? -6100 - drand() * 2200 : -4800 + drand() * 7600;
    const dz = side === -1 ? -5800 + drand() * 11600 : 6000 + drand() * 1800;
    _dummy.position.set(dx, 28 + drand() * 55, dz);
    _dummy.rotation.set(0, drand() * Math.PI, 0);
    _dummy.scale.set(340 + drand() * 480, 68 + drand() * 115, 220 + drand() * 340);
    _dummy.updateMatrix();
    duneMeshes.setMatrixAt(i, _dummy.matrix);
  }
  duneMeshes.instanceMatrix.needsUpdate = true;
  root.add(duneMeshes);
  instancedMeshes.push(duneMeshes);

  const hrand = seededRand(7711);
  for (let i = 0; i < 40; i++) {
    const side = i < 26 ? -1 : 0;
    const hx = side === -1 ? -5900 - hrand() * 2400 : -4900 + hrand() * 7800;
    const hz = side === -1 ? -5900 + hrand() * 11800 : 5900 + hrand() * 2200;
    _dummy.position.set(hx, -10, hz);
    _dummy.rotation.set(0, hrand() * Math.PI, 0);
    _dummy.scale.set(420 + hrand() * 520, 120 + hrand() * 190, 380 + hrand() * 420);
    _dummy.updateMatrix();
    cartoonHills.setMatrixAt(i, _dummy.matrix);
    _color.set(hillPalette[i % hillPalette.length]);
    cartoonHills.setColorAt(i, _color);
  }
  cartoonHills.instanceMatrix.needsUpdate = true;
  if (cartoonHills.instanceColor) cartoonHills.instanceColor.needsUpdate = true;
  cartoonHillsGroup.add(cartoonHills);
  root.add(cartoonHillsGroup);
  instancedMeshes.push(cartoonHills);

  // --- 5. Dense 3D Date Palm Trees (Realistic) & Giant Lollipop Trees + Pastel Balloons (Cartoon!) ---
  const palmGroup = new THREE.Group();
  root.add(palmGroup);
  const cartoonPropsGroup = new THREE.Group();
  cartoonPropsGroup.visible = false;
  root.add(cartoonPropsGroup);

  // Cheerful floating pastel hot-air balloons high over West Bay, Doha Bay & The Pearl (Cartoon mode only!)
  {
    const balloonColors = ['#ff5e7e', '#ffd93d', '#4dd5ff', '#a66cff', '#ff9f43', '#4cd964'];
    const stripeMat = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: textures.cartoonGradient });
    const basketMat = new THREE.MeshToonMaterial({ color: '#a86b32', gradientMap: textures.cartoonGradient });
    const bGeo = new THREE.SphereGeometry(18, 16, 12);
    const bandGeo = new THREE.TorusGeometry(17.8, 1.8, 8, 20);
    bandGeo.rotateX(Math.PI / 2);
    const basketGeo = new THREE.BoxGeometry(6, 5.5, 6);
    disposableGeos.push(bGeo, bandGeo, basketGeo);

    const anchors: [number, number, number][] = [
      [LANDMARKS.westBayCenter[0] + 190, 210, LANDMARKS.westBayCenter[1] + 180],
      [LANDMARKS.dohaBay[0] - 120, 175, LANDMARKS.dohaBay[1] + 80],
      [LANDMARKS.thePearl[0] + 60, 240, LANDMARKS.thePearl[1] + 110],
      [LANDMARKS.mia[0] - 40, 160, LANDMARKS.mia[1] - 130],
      [LANDMARKS.lusailStadium[0] + 120, 220, LANDMARKS.lusailStadium[1] - 90],
      [LANDMARKS.kataraTowers[0] + 90, 250, LANDMARKS.kataraTowers[1] + 120],
      [LANDMARKS.theTorch[0] - 110, 260, LANDMARKS.theTorch[1] + 110],
      [LANDMARKS.hamadTerminal[0] - 240, 180, LANDMARKS.hamadTerminal[1] + 160],
    ];
    anchors.forEach(([bx, by, bz], i) => {
      const bg = new THREE.Group();
      const bMat = new THREE.MeshToonMaterial({
        color: balloonColors[i % balloonColors.length],
        gradientMap: textures.cartoonGradient,
      });
      const env = new THREE.Mesh(bGeo, bMat);
      env.scale.set(1, 1.18, 1);
      const band = new THREE.Mesh(bandGeo, stripeMat);
      band.position.y = -2;
      const basket = new THREE.Mesh(basketGeo, basketMat);
      basket.position.y = -28;
      bg.add(env, band, basket);
      bg.position.set(bx, by, bz);
      cartoonPropsGroup.add(bg);
      cartoonBalloons.push({ mesh: bg, baseX: bx, baseY: by, baseZ: bz, phase: i * 1.1, radius: 38 + (i % 3) * 24 });
    });
  }

  const buildPalms = () => {
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 4.6, 5);
    const crownGeo = createPalmCrownGeo();
    const lolliTrunkGeo = new THREE.CylinderGeometry(0.65, 1.0, 9.0, 6);
    const lolliCrownGeo = new THREE.IcosahedronGeometry(5.6, 1);
    disposableGeos.push(trunkGeo, crownGeo, lolliTrunkGeo, lolliCrownGeo);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#7a5a3a', roughness: 0.95 });
    const leafMat = new THREE.MeshStandardMaterial({ color: '#2f6e34', roughness: 0.78, side: THREE.DoubleSide });
    const lolliTrunkMat = new THREE.MeshToonMaterial({ color: '#9c5a2c', gradientMap: textures.cartoonGradient });
    const lolliCrownMat = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: textures.cartoonGradient });
    const lolliColors = ['#2ee062', '#52f268', '#1ec978', '#ffd93d', '#00e0c6'];

    const spots: [number, number, number][] = [];
    const prand = seededRand(9921);

    // Plant palms around major iconic green zones, waterfronts & boulevards (only on real land!)
    const groves: { x: number; z: number; rx: number; rz: number; count: number }[] = [
      { x: LANDMARKS.mia[0], z: LANDMARKS.mia[1] + 55, rx: 140, rz: 120, count: 140 },
      { x: LANDMARKS.westBayCenter[0] + 100, z: LANDMARKS.westBayCenter[1] + 120, rx: 240, rz: 360, count: 220 },
      { x: LANDMARKS.thePearl[0], z: LANDMARKS.thePearl[1], rx: 520, rz: 460, count: 260 },
      { x: LANDMARKS.kataraVillage[0], z: LANDMARKS.kataraVillage[1], rx: 190, rz: 260, count: 160 },
      { x: LANDMARKS.placeVendome[0], z: LANDMARKS.placeVendome[1], rx: 280, rz: 280, count: 180 },
      { x: LANDMARKS.theTorch[0] + 110, z: LANDMARKS.theTorch[1] - 30, rx: 280, rz: 260, count: 240 },
      { x: LANDMARKS.souqWaqif[0], z: LANDMARKS.souqWaqif[1] - 80, rx: 220, rz: 180, count: 130 },
      { x: LANDMARKS.nmoq[0], z: LANDMARKS.nmoq[1], rx: 180, rz: 160, count: 120 },
      { x: LANDMARKS.lusailStadium[0], z: LANDMARKS.lusailStadium[1], rx: 240, rz: 220, count: 120 },
      { x: LANDMARKS.mallOfQatar[0], z: LANDMARKS.mallOfQatar[1], rx: 280, rz: 240, count: 110 },
      { x: LANDMARKS.dfc[0], z: LANDMARKS.dfc[1], rx: 260, rz: 220, count: 110 },
      { x: LANDMARKS.hamadTerminal[0] - 80, z: LANDMARKS.hamadTerminal[1] + 60, rx: 220, rz: 300, count: 90 },
      { x: -1200, z: 1200, rx: 2200, rz: 2200, count: 480 }, // Doha neighborhoods scatter
    ];

    for (const g of groves) {
      for (let i = 0; i < g.count; i++) {
        const px = g.x + (prand() - 0.5) * 2 * g.rx;
        const pz = g.z + (prand() - 0.5) * 2 * g.rz;
        if (!isOnLand(px, pz)) continue;
        spots.push([px, pz, 0.8 + prand() * 0.72]);
      }
    }
    if (spots.length === 0) return;

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
    const crowns = new THREE.InstancedMesh(crownGeo, leafMat, spots.length);
    const lolliTrunks = new THREE.InstancedMesh(lolliTrunkGeo, lolliTrunkMat, spots.length);
    const lolliCrowns = new THREE.InstancedMesh(lolliCrownGeo, lolliCrownMat, spots.length);

    for (let i = 0; i < spots.length; i++) {
      const [px, pz, sc] = spots[i];
      _dummy.position.set(px, 2.3 * sc, pz);
      _dummy.rotation.set((prand() - 0.5) * 0.14, prand() * Math.PI * 2, (prand() - 0.5) * 0.14);
      _dummy.scale.setScalar(sc);
      _dummy.updateMatrix();
      trunks.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(px, 4.6 * sc, pz);
      _dummy.scale.setScalar(sc * 1.15);
      _dummy.updateMatrix();
      crowns.setMatrixAt(i, _dummy.matrix);

      // Oversized puffy cartoon lollipop trees (extra lush & unmistakable!)
      const lSc = sc * (0.95 + (i % 3) * 0.25);
      _dummy.position.set(px, 4.5 * lSc, pz);
      _dummy.rotation.set(0, prand() * Math.PI * 2, 0);
      _dummy.scale.setScalar(lSc);
      _dummy.updateMatrix();
      lolliTrunks.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(px, 11.2 * lSc, pz);
      _dummy.scale.set(lSc * 1.12, lSc * 0.96, lSc * 1.12);
      _dummy.updateMatrix();
      lolliCrowns.setMatrixAt(i, _dummy.matrix);
      _color.set(i % 11 === 0 ? lolliColors[3] : lolliColors[i % 3]);
      lolliCrowns.setColorAt(i, _color);
    }
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    lolliTrunks.instanceMatrix.needsUpdate = true;
    lolliCrowns.instanceMatrix.needsUpdate = true;
    if (lolliCrowns.instanceColor) lolliCrowns.instanceColor.needsUpdate = true;
    palmGroup.add(trunks, crowns);
    cartoonPropsGroup.add(lolliTrunks, lolliCrowns);
    instancedMeshes.push(trunks, crowns, lolliTrunks, lolliCrowns);
  };

  // --- 6. Animated 3D Road Traffic (Corniche, West Bay, Lusail, Hamad Highway!) ---
  const roadCurves: THREE.CatmullRomCurve3[] = [
    // Corniche Crescent -> West Bay
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(LANDMARKS.nmoq[0] - 40, 0.4, LANDMARKS.nmoq[1] - 40),
      new THREE.Vector3(LANDMARKS.mia[0] - 60, 0.4, LANDMARKS.mia[1] + 90),
      new THREE.Vector3(LANDMARKS.fanar[0] + 60, 0.4, LANDMARKS.fanar[1] - 110),
      new THREE.Vector3(LANDMARKS.westBayCenter[0] + 150, 0.4, LANDMARKS.westBayCenter[1] + 290),
      new THREE.Vector3(LANDMARKS.sheraton[0] + 40, 0.4, LANDMARKS.sheraton[1] + 10),
      new THREE.Vector3(LANDMARKS.cityCenter[0] + 140, 0.4, LANDMARKS.cityCenter[1] - 180),
      new THREE.Vector3(LANDMARKS.kataraVillage[0] + 40, 0.4, LANDMARKS.kataraVillage[1] + 120),
    ]),
    // Lusail Express -> Katara Towers -> Place Vendôme
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(LANDMARKS.kataraVillage[0] - 90, 0.4, LANDMARKS.kataraVillage[1] - 120),
      new THREE.Vector3(LANDMARKS.kataraTowers[0] - 110, 0.4, LANDMARKS.kataraTowers[1] + 60),
      new THREE.Vector3(LANDMARKS.placeVendome[0] - 90, 0.4, LANDMARKS.placeVendome[1] + 120),
      new THREE.Vector3(LANDMARKS.lusailStadium[0] + 160, 0.4, LANDMARKS.lusailStadium[1] + 100),
    ]),
    // Ras Abu Aboud / Hamad Airport Approach Road
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(LANDMARKS.nmoq[0] + 40, 0.4, LANDMARKS.nmoq[1] + 60),
      new THREE.Vector3(LANDMARKS.stadium974[0] - 60, 0.4, LANDMARKS.stadium974[1] + 160),
      new THREE.Vector3(LANDMARKS.hamadTerminal[0] - 260, 0.4, LANDMARKS.hamadTerminal[1] + 40),
      new THREE.Vector3(LANDMARKS.hamadTerminal[0] - 160, 0.4, LANDMARKS.hamadTerminal[1] + 220),
    ]),
    // Al Sadd -> Aspire -> Al Rayyan -> Education City Corridor
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(LANDMARKS.msheireb[0] - 60, 0.4, LANDMARKS.msheireb[1] + 10),
      new THREE.Vector3(LANDMARKS.alSadd[0], 0.4, LANDMARKS.alSadd[1] + 40),
      new THREE.Vector3(LANDMARKS.khalifaStadium[0] + 80, 0.4, LANDMARKS.khalifaStadium[1] - 120),
      new THREE.Vector3(LANDMARKS.educationCityStadium[0] + 40, 0.4, LANDMARKS.educationCityStadium[1] + 80),
      new THREE.Vector3(LANDMARKS.alGharafa[0] - 80, 0.4, LANDMARKS.alGharafa[1] + 60),
    ]),
    // The Pearl Marina Ring Drive
    new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(LANDMARKS.thePearl[0] + 140, 0.4, LANDMARKS.thePearl[1]),
        new THREE.Vector3(LANDMARKS.thePearl[0], 0.4, LANDMARKS.thePearl[1] + 140),
        new THREE.Vector3(LANDMARKS.thePearl[0] - 140, 0.4, LANDMARKS.thePearl[1]),
        new THREE.Vector3(LANDMARKS.thePearl[0], 0.4, LANDMARKS.thePearl[1] - 140),
      ],
      true
    ),
  ];

  const cars: RoadCar[] = [];
  const carGeo = new THREE.BoxGeometry(1.15, 0.65, 2.35);
  disposableGeos.push(carGeo);
  const carMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0.65 });
  const headlightGeo = new THREE.BoxGeometry(1.0, 0.25, 0.35);
  disposableGeos.push(headlightGeo);
  const headlightMat = new THREE.MeshBasicMaterial({ color: '#fff3c4' });
  const taillightMat = new THREE.MeshBasicMaterial({ color: '#ff3030' });
  runwayGlowMats.push(headlightMat, taillightMat);

  const carCount = 220;
  const carInst = new THREE.InstancedMesh(carGeo, carMat, carCount);
  const carLightsInst = new THREE.InstancedMesh(headlightGeo, headlightMat, carCount);
  const carTailInst = new THREE.InstancedMesh(headlightGeo, taillightMat, carCount);
  const carPalette = ['#f2f4f7', '#d8413a', '#1e242c', '#3c6ea8', '#c8b698', '#2a7b6f', '#e5a94c'];
  const crand = seededRand(3141);
  for (let i = 0; i < carCount; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    cars.push({
      curve: roadCurves[i % roadCurves.length],
      t: crand(),
      speed: (0.016 + crand() * 0.018) * dir,
      laneOffset: dir * (2.6 + (i % 2) * 1.4),
      dir,
    });
    _color.set(carPalette[i % carPalette.length]);
    carInst.setColorAt(i, _color);
  }
  if (carInst.instanceColor) carInst.instanceColor.needsUpdate = true;
  root.add(carInst, carLightsInst, carTailInst);
  instancedMeshes.push(carInst, carLightsInst, carTailInst);

  // --- 6b. Animated Walking Sidewalk NPCs (Corniche, West Bay, Souq Waqif, Katara, The Pearl!) ---
  const sidewalkCurves: THREE.CatmullRomCurve3[] = [
    // Corniche Waterfront Promenade
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(LANDMARKS.mia[0] - 55, 0.4, LANDMARKS.mia[1] + 95),
      new THREE.Vector3(LANDMARKS.fanar[0] + 55, 0.4, LANDMARKS.fanar[1] - 102),
      new THREE.Vector3(LANDMARKS.westBayCenter[0] + 158, 0.4, LANDMARKS.westBayCenter[1] + 296),
      new THREE.Vector3(LANDMARKS.sheraton[0] + 48, 0.4, LANDMARKS.sheraton[1] + 12),
    ]),
    // Souq Waqif & Msheireb Pedestrian Alleyways
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(LANDMARKS.souqWaqif[0] - 60, 0.4, LANDMARKS.souqWaqif[1] - 35),
      new THREE.Vector3(LANDMARKS.souqWaqif[0] + 35, 0.4, LANDMARKS.souqWaqif[1] + 15),
      new THREE.Vector3(LANDMARKS.msheireb[0] + 40, 0.4, LANDMARKS.msheireb[1] - 10),
      new THREE.Vector3(LANDMARKS.msheireb[0] - 45, 0.4, LANDMARKS.msheireb[1] + 35),
    ]),
    // Katara Cultural Village Promenade
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(LANDMARKS.kataraVillage[0] + 45, 0.4, LANDMARKS.kataraVillage[1] - 90),
      new THREE.Vector3(LANDMARKS.kataraVillage[0] + 55, 0.4, LANDMARKS.kataraVillage[1]),
      new THREE.Vector3(LANDMARKS.kataraVillage[0] + 45, 0.4, LANDMARKS.kataraVillage[1] + 95),
    ]),
    // The Pearl Marina Boardwalk
    new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(LANDMARKS.thePearl[0] + 115, 0.4, LANDMARKS.thePearl[1]),
        new THREE.Vector3(LANDMARKS.thePearl[0], 0.4, LANDMARKS.thePearl[1] + 115),
        new THREE.Vector3(LANDMARKS.thePearl[0] - 115, 0.4, LANDMARKS.thePearl[1]),
        new THREE.Vector3(LANDMARKS.thePearl[0], 0.4, LANDMARKS.thePearl[1] - 115),
      ],
      true
    ),
  ];

  interface SidewalkNpc {
    curve: THREE.CatmullRomCurve3;
    t: number;
    speed: number;
    sideOffset: number;
    bobPhase: number;
  }
  const npcCount = 260;
  const npcs: SidewalkNpc[] = [];
  const npcBodyGeo = new THREE.CapsuleGeometry(0.28, 0.72, 4, 6);
  const npcHeadGeo = new THREE.SphereGeometry(0.24, 6, 6);
  disposableGeos.push(npcBodyGeo, npcHeadGeo);
  const npcBodyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, metalness: 0.05 });
  const npcHeadMat = new THREE.MeshStandardMaterial({ color: '#c89e7c', roughness: 0.8 });
  const npcBodyInst = new THREE.InstancedMesh(npcBodyGeo, npcBodyMat, npcCount);
  const npcHeadInst = new THREE.InstancedMesh(npcHeadGeo, npcHeadMat, npcCount);
  const npcPalette = ['#f8f7f3', '#f2efe9', '#2b2d34', '#8d1b3d', '#2f6c8a', '#d8a35d', '#4a6b52', '#c75a4c'];
  const nrand = seededRand(90210);
  for (let i = 0; i < npcCount; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    npcs.push({
      curve: sidewalkCurves[i % sidewalkCurves.length],
      t: nrand(),
      speed: (0.0022 + nrand() * 0.0028) * dir,
      sideOffset: (i % 3 - 1) * 1.65 + (nrand() - 0.5) * 1.1,
      bobPhase: nrand() * Math.PI * 2,
    });
    _color.set(npcPalette[i % npcPalette.length]);
    npcBodyInst.setColorAt(i, _color);
  }
  if (npcBodyInst.instanceColor) npcBodyInst.instanceColor.needsUpdate = true;
  root.add(npcBodyInst, npcHeadInst);
  instancedMeshes.push(npcBodyInst, npcHeadInst);

  // Subtle glowing warm streetlamp dots along Corniche & Lusail at night
  const lampGeo = new THREE.SphereGeometry(0.65, 6, 6);
  disposableGeos.push(lampGeo);
  const lampMat = new THREE.MeshBasicMaterial({ color: '#ffd080' });
  runwayGlowMats.push(lampMat);
  const lampPts: THREE.Vector3[] = [];
  for (const curve of roadCurves) {
    for (let t = 0; t <= 1; t += 0.025) {
      const p = curve.getPoint(t);
      const tan = curve.getTangent(t);
      _carRight.set(-tan.z, 0, tan.x).normalize();
      lampPts.push(p.clone().addScaledVector(_carRight, 6.2).setY(4.2));
      lampPts.push(p.clone().addScaledVector(_carRight, -6.2).setY(4.2));
    }
  }
  const lampPoleGeo = new THREE.CylinderGeometry(0.11, 0.15, 4.1, 5);
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: '#3b424c', roughness: 0.55, metalness: 0.7 });
  disposableGeos.push(lampPoleGeo);
  const lampInst = new THREE.InstancedMesh(lampGeo, lampMat, lampPts.length);
  const lampPoleInst = new THREE.InstancedMesh(lampPoleGeo, lampPoleMat, lampPts.length);
  lampPts.forEach((pt, i) => {
    _dummy.position.copy(pt);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.setScalar(1);
    _dummy.updateMatrix();
    lampInst.setMatrixAt(i, _dummy.matrix);

    _dummy.position.set(pt.x, 2.05, pt.z);
    _dummy.updateMatrix();
    lampPoleInst.setMatrixAt(i, _dummy.matrix);
  });
  lampInst.instanceMatrix.needsUpdate = true;
  lampPoleInst.instanceMatrix.needsUpdate = true;
  root.add(lampInst, lampPoleInst);
  instancedMeshes.push(lampInst, lampPoleInst);

  // --- 7. Load & Decode 256 Base z=14 HD Satellite Tiles (batched uploads!) ---
  let loadedTiles = 0;
  const totalTiles = tilesPerAxis * tilesPerAxis;
  const onTileDone = () => {
    loadedTiles++;
    if (loadedTiles % 32 === 0 || loadedTiles === totalTiles) {
      satTexture.needsUpdate = true;
    }
    if (loadedTiles === totalTiles && !disposed) {
      const mc = document.createElement('canvas');
      mc.width = maskRes;
      mc.height = maskRes;
      const mctx = mc.getContext('2d')!;
      mctx.drawImage(satCanvas, 0, 0, maskRes, maskRes);
      const data = mctx.getImageData(0, 0, maskRes, maskRes).data;
      // Tighter water classification calibrated to real Doha Esri tiles so coastal parks/grass/shadows stay solid land
      const rawWater = new Uint8Array(maskRes * maskRes);
      for (let i = 0; i < maskRes * maskRes; i++) {
        const r = data[i * 4];
        const g = data[i * 4 + 1];
        const b = data[i * 4 + 2];
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        const deepBlue = b > r + 6 && b >= g - 4 && lum < 98;
        const deepEmerald = lum < 74 && g > r + 6 && b >= r - 4;
        const veryDarkWater = lum < 16 && g >= r && b >= r;
        const openTeal = b > r + 10 && g > r + 6 && r < 118 && b >= g * 0.85;
        const shallowAqua = g > r + 14 && b > r + 10 && r < 132 && b >= g * 0.82;
        rawWater[i] = deepBlue || deepEmerald || veryDarkWater || openTeal || shallowAqua ? 1 : 0;
      }

      // Connected-component filter: keep the open Gulf + coastal lagoons/marinas (east of inland Doha),
      // while protecting inland parks, golf courses, pools, and shadows from turning into 3D ocean!
      const finalLand = new Uint8Array(maskRes * maskRes);
      finalLand.fill(1);
      const visited = new Uint8Array(maskRes * maskRes);
      const queue = new Int32Array(maskRes * maskRes);
      const comp = new Int32Array(maskRes * maskRes);
      const coastalMinX = Math.floor(maskRes * 0.5);

      for (let start = 0; start < maskRes * maskRes; start++) {
        if (!rawWater[start] || visited[start]) continue;
        let qHead = 0;
        let qTail = 0;
        let cLen = 0;
        let touchesSeaBorder = false;
        let maxX = 0;
        queue[qTail++] = start;
        visited[start] = 1;

        while (qHead < qTail) {
          const idx = queue[qHead++];
          comp[cLen++] = idx;
          const ry = (idx / maskRes) | 0;
          const rx = idx - ry * maskRes;
          if (rx > maxX) maxX = rx;
          if (rx === maskRes - 1 || (ry === 0 && rx > maskRes * 0.45)) {
            touchesSeaBorder = true;
          }
          if (rx > 0 && rawWater[idx - 1] && !visited[idx - 1]) { visited[idx - 1] = 1; queue[qTail++] = idx - 1; }
          if (rx < maskRes - 1 && rawWater[idx + 1] && !visited[idx + 1]) { visited[idx + 1] = 1; queue[qTail++] = idx + 1; }
          if (ry > 0 && rawWater[idx - maskRes] && !visited[idx - maskRes]) { visited[idx - maskRes] = 1; queue[qTail++] = idx - maskRes; }
          if (ry < maskRes - 1 && rawWater[idx + maskRes] && !visited[idx + maskRes]) { visited[idx + maskRes] = 1; queue[qTail++] = idx + maskRes; }
        }
        if (touchesSeaBorder || (cLen >= 24 && maxX >= coastalMinX)) {
          for (let k = 0; k < cLen; k++) finalLand[comp[k]] = 0;
        }
      }

      // 2-pass smooth 3x3 blur creates crisp yet smooth coastlines + shallow surf band for 3D wave damping
      const smoothA = new Float32Array(maskRes * maskRes);
      const smoothB = new Float32Array(maskRes * maskRes);
      for (let i = 0; i < maskRes * maskRes; i++) smoothA[i] = finalLand[i];
      for (let pass = 0; pass < 2; pass++) {
        const src = pass === 0 ? smoothA : smoothB;
        const dst = pass === 0 ? smoothB : smoothA;
        for (let y = 0; y < maskRes; y++) {
          for (let x = 0; x < maskRes; x++) {
            let sum = 0;
            let cnt = 0;
            for (let dy = -1; dy <= 1; dy++) {
              const yy = y + dy;
              if (yy < 0 || yy >= maskRes) continue;
              for (let dx = -1; dx <= 1; dx++) {
                const xx = x + dx;
                if (xx < 0 || xx >= maskRes) continue;
                sum += src[yy * maskRes + xx];
                cnt++;
              }
            }
            dst[y * maskRes + x] = sum / cnt;
          }
        }
      }

      for (let i = 0; i < maskRes * maskRes; i++) {
        const byteVal = Math.max(0, Math.min(255, Math.round(smoothA[i] * 255)));
        const srcRow = (i / maskRes) | 0;
        const col = i - srcRow * maskRes;
        const dstIdx = ((maskRes - 1 - srcRow) * maskRes + col) * 4;
        maskBytes[dstIdx] = byteVal;
        maskBytes[dstIdx + 1] = byteVal;
        maskBytes[dstIdx + 2] = byteVal;
        maskBytes[dstIdx + 3] = 255;
      }
      waterMask = finalLand;
      waterMaskTex.needsUpdate = true;
      buildPalms();
    }
  };

  for (let ty = GEO_CONFIG.tileYStart; ty <= GEO_CONFIG.tileYEnd; ty++) {
    for (let tx = GEO_CONFIG.tileXStart; tx <= GEO_CONFIG.tileXEnd; tx++) {
      const img = new Image();
      const dx = (tx - GEO_CONFIG.tileXStart) * GEO_CONFIG.tileSize;
      const dy = (ty - GEO_CONFIG.tileYStart) * GEO_CONFIG.tileSize;
      img.onload = () => {
        if (disposed) return;
        satCtx.drawImage(img, dx, dy, GEO_CONFIG.tileSize, GEO_CONFIG.tileSize);
        onTileDone();
      };
      img.onerror = () => {
        if (!disposed) onTileDone();
      };
      img.src = `/tiles-14/${tx}_${ty}.jpg`;
    }
  }

  // --- 7a. Live Multi-LOD z=16 (2.16 m/px) & z=17 (1.08 m/px) Ultra-HD Satellite Tile Streamer ---
  // Streams razor-sharp Esri World Imagery right around the camera/aircraft while masking out water
  // so Doha Bay, The Pearl lagoons & Persian Gulf keep live animated 3D waves + Fresnel reflections!
  interface HdTileEntry {
    mesh: THREE.Mesh;
    mat: THREE.ShaderMaterial;
    tex: THREE.Texture;
    lastUsed: number;
    loaded: boolean;
    fade: number;
  }
  const hdTileGroup = new THREE.Group();
  root.add(hdTileGroup);
  const hdUnitGeo = new THREE.PlaneGeometry(1, 1);
  hdUnitGeo.rotateX(-Math.PI / 2);
  disposableGeos.push(hdUnitGeo);

  const hdCache = new Map<string, HdTileEntry>();
  const hdLoading = new Set<string>();
  const hdMaxCache = isMobile ? 48 : 120;
  let hdLastCheck = -10;
  let hdTickCounter = 0;

  const hdVert = `
    varying vec2 vUv;
    varying vec3 vWPos;
    void main() {
      vUv = uv;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `;
  const hdFrag = `
    uniform sampler2D uTileMap;
    uniform sampler2D uWaterMask;
    uniform sampler2D uGlowMap;
    uniform vec3 uTint;
    uniform float uNightGlow;
    uniform vec3 uFogColor;
    uniform float uFogDensity;
    uniform float uOpacity;
    uniform vec2 uWorldSize;
    varying vec2 vUv;
    varying vec3 vWPos;
    void main() {
      vec2 worldUv = vec2(vWPos.x / uWorldSize.x + 0.5, 0.5 - vWPos.z / uWorldSize.y);
      float landMask = texture2D(uWaterMask, worldUv).r;
      float alpha = smoothstep(0.36, 0.62, landMask) * uOpacity;
      if (alpha < 0.02) discard;

      vec3 sat = texture2D(uTileMap, vUv).rgb;
      vec3 glow = texture2D(uGlowMap, worldUv).rgb;
      vec3 col = sat * uTint + glow * vec3(1.0, 0.78, 0.44) * uNightGlow * 1.15;

      float dist = length(cameraPosition - vWPos);
      float fogF = 1.0 - exp(-(uFogDensity * dist) * (uFogDensity * dist));
      col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
      gl_FragColor = vec4(col, alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `;

  const requestHdTile = (z: number, tx: number, ty: number) => {
    const key = `${z}_${tx}_${ty}`;
    const existing = hdCache.get(key);
    if (existing) {
      existing.lastUsed = hdTickCounter;
      existing.mesh.visible = existing.loaded;
      return;
    }
    if (hdLoading.has(key)) return;
    hdLoading.add(key);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      hdLoading.delete(key);
      if (disposed) return;

      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      tex.needsUpdate = true;

      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: z === 17 ? -2 : -1,
        polygonOffsetUnits: z === 17 ? -2 : -1,
        uniforms: {
          uTileMap: { value: tex },
          uWaterMask: { value: waterMaskTex },
          uGlowMap: { value: glowTexture },
          uTint: groundUniforms.uTint,
          uNightGlow: groundUniforms.uNightGlow,
          uFogColor: groundUniforms.uFogColor,
          uFogDensity: groundUniforms.uFogDensity,
          uOpacity: { value: 0.0 },
          uWorldSize: { value: new THREE.Vector2(GEO_CONFIG.worldW, GEO_CONFIG.worldH) },
        },
        vertexShader: hdVert,
        fragmentShader: hdFrag,
      });

      const b = tileToWorldBounds(z, tx, ty);
      const mesh = new THREE.Mesh(hdUnitGeo, mat);
      mesh.position.set(b.centerX, z === 17 ? 0.13 : 0.09, b.centerZ);
      mesh.scale.set(b.width, 1, b.depth);
      mesh.renderOrder = z === 17 ? 2 : 1;
      hdTileGroup.add(mesh);

      hdCache.set(key, { mesh, mat, tex, lastUsed: hdTickCounter, loaded: true, fade: 0 });
    };
    img.onerror = () => {
      hdLoading.delete(key);
    };
    img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
  };

  const updateHdTiles = (elapsed: number, dt: number, camPos: THREE.Vector3) => {
    // Smooth fade-in on newly arrived HD tiles
    hdCache.forEach((entry) => {
      if (entry.loaded && entry.fade < 1) {
        entry.fade = Math.min(1, entry.fade + dt * 3.5);
        entry.mat.uniforms.uOpacity.value = entry.fade;
      }
    });

    if (elapsed - hdLastCheck < 0.35) return;
    hdLastCheck = elapsed;
    hdTickCounter++;

    // Keep cached tiles within bounds
    const maxW = GEO_CONFIG.worldW * 0.5;
    const maxH = GEO_CONFIG.worldH * 0.5;
    const cx = THREE.MathUtils.clamp(camPos.x, -maxW, maxW);
    const cz = THREE.MathUtils.clamp(camPos.z, -maxH, maxH);

    // Hide everything older than 2 ticks unless requested again this cycle
    hdCache.forEach((e) => {
      if (hdTickCounter - e.lastUsed > 1) e.mesh.visible = false;
    });

    // Ring 1: z=16 (2.16 m/px) — 5x5 grid around camera (2.7 km x 2.7 km razor-sharp!)
    const [tx16, ty16] = worldToTile(cx, cz, 16);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        requestHdTile(16, tx16 + dx, ty16 + dy);
      }
    }

    // Ring 2: z=17 (1.08 m/px) — 5x5 ultra-HD ring directly under camera when low (< 320 units)
    if (camPos.y < 320) {
      const [tx17, ty17] = worldToTile(cx, cz, 17);
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          requestHdTile(17, tx17 + dx, ty17 + dy);
        }
      }
    }

    // LRU eviction so GPU memory stays light even after long flights
    if (hdCache.size > hdMaxCache) {
      const entries = Array.from(hdCache.entries()).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
      const dropCount = hdCache.size - hdMaxCache;
      for (let i = 0; i < dropCount; i++) {
        const [k, e] = entries[i];
        hdTileGroup.remove(e.mesh);
        e.tex.dispose();
        e.mat.dispose();
        hdCache.delete(k);
      }
    }
  };

  // --- 7b. Razor-Sharp Real OpenStreetMap 3D Asphalt Road Network (8,484 roads, 1 draw call!) ---
  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.roadAsphalt,
    emissive: new THREE.Color('#ffbe6a'),
    emissiveMap: textures.roadEmissive,
    emissiveIntensity: TIME_PRESETS.dusk.streetEmissive,
    roughness: 0.78,
    metalness: 0.06,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  windowEmissiveMats.push(roadMat);

  fetch('/data/doha-roads.json')
    .then((r) => (r.ok ? r.json() : []))
    .then((roads: [number, number[]][]) => {
      if (disposed || !Array.isArray(roads) || roads.length === 0) return;

      const pos: number[] = [];
      const uvs: number[] = [];
      const nrm: number[] = [];
      const idx: number[] = [];
      let vCount = 0;

      for (let r = 0; r < roads.length; r++) {
        const [kind, coords] = roads[r];
        const numPts = Math.floor(coords.length / 2);
        if (numPts < 2) continue;
        // Real road widths in world units (1 unit = 3m): motorway ~16m, primary ~12m, secondary ~8m
        const halfW = kind === 0 ? 4.4 : kind === 1 ? 3.2 : 2.2;
        const yOff = kind === 0 ? 0.28 : kind === 1 ? 0.24 : 0.20;
        let runLen = 0;

        for (let i = 0; i < numPts; i++) {
          const x = coords[i * 2];
          const z = coords[i * 2 + 1];
          let tx = 0;
          let tz = 0;
          if (i < numPts - 1) {
            const dx = coords[(i + 1) * 2] - x;
            const dz = coords[(i + 1) * 2 + 1] - z;
            tx += dx;
            tz += dz;
          }
          if (i > 0) {
            const dx = x - coords[(i - 1) * 2];
            const dz = z - coords[(i - 1) * 2 + 1];
            tx += dx;
            tz += dz;
            runLen += Math.hypot(dx, dz);
          }
          const tLen = Math.hypot(tx, tz) || 1;
          const nx = -tz / tLen;
          const nz = tx / tLen;

          pos.push(x + nx * halfW, yOff, z + nz * halfW);
          pos.push(x - nx * halfW, yOff, z - nz * halfW);
          uvs.push(0, runLen * 0.045);
          uvs.push(1, runLen * 0.045);
          nrm.push(0, 1, 0, 0, 1, 0);

          if (i < numPts - 1) {
            const b = vCount + i * 2;
            idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
          }
        }
        vCount += numPts * 2;
      }

      if (idx.length === 0) return;
      const roadGeo = new THREE.BufferGeometry();
      roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      roadGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      roadGeo.setIndex(idx);
      disposableGeos.push(roadGeo);

      const roadMesh = new THREE.Mesh(roadGeo, roadMat);
      roadMesh.receiveShadow = false;
      roadMesh.frustumCulled = false;
      root.add(roadMesh);
    })
    .catch(() => {
      // Fail gracefully
    });

  // Track current style & live recolor/rescale hooks for all 22,918 instanced buildings + hero landmarks
  let currentMapStyle: MapStyle = 'realistic';
  let currentTod: TimeOfDay = 'dusk';
  const styleRecolorFns: Array<(cartoon: boolean) => void> = [];
  const cartoonOutlinesGroup = new THREE.Group();
  cartoonOutlinesGroup.visible = false;
  root.add(cartoonOutlinesGroup);

  // Bright Cel-Shaded Cartoon Toon Materials (zero photoreal muddiness!)
  const cartoonFacadeMat = new THREE.MeshToonMaterial({
    color: '#ffffff',
    map: textures.cartoonWindowFacade,
    gradientMap: textures.cartoonGradient,
  });
  const cartoonRoofMat = new THREE.MeshToonMaterial({
    color: '#fffef5',
    map: textures.cartoonRoof,
    gradientMap: textures.cartoonGradient,
  });
  const cartoonTrimMat = new THREE.MeshToonMaterial({
    color: '#fffef2',
    gradientMap: textures.cartoonGradient,
  });
  const cartoonPodiumMat = new THREE.MeshToonMaterial({
    color: '#ffea75',
    gradientMap: textures.cartoonGradient,
  });
  const cartoonHvacMat = new THREE.MeshToonMaterial({
    color: '#75e4ff',
    gradientMap: textures.cartoonGradient,
  });
  const cartoonMetalMat = new THREE.MeshToonMaterial({
    color: '#ffffff',
    gradientMap: textures.cartoonGradient,
  });
  const cartoonRingMat = new THREE.MeshToonMaterial({
    color: '#ffeb3b',
    gradientMap: textures.cartoonGradient,
  });
  const cartoonOutlineMat = new THREE.MeshBasicMaterial({
    color: '#18243c',
    side: THREE.BackSide,
  });

  const cartoonBoxMats: THREE.Material[] = [
    cartoonFacadeMat,
    cartoonFacadeMat,
    cartoonRoofMat,
    cartoonRoofMat,
    cartoonFacadeMat,
    cartoonFacadeMat,
  ];

  // --- 8. Multi-Part 3D Architecture for ALL 22,918 Real OpenStreetMap Doha Buildings! ---
  const osmGroup = new THREE.Group();
  root.add(osmGroup);

  const villaWallMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: textures.villaFacade,
    roughnessMap: textures.villaRoughness,
    emissive: new THREE.Color('#ffcc78'),
    emissiveMap: textures.villaEmissive,
    emissiveIntensity: 0.9,
    roughness: 0.96,
    metalness: 0.04,
  });
  attachArchitecturalShader(villaWallMat, 7.2, 6.0, false, 3.0, 0.24, false, true, 0.65);

  const roofTrimMat = new THREE.MeshStandardMaterial({
    color: '#cfc4b0',
    map: textures.sandstoneAlbedo,
    roughness: 0.9,
    metalness: 0.03,
  });
  const hvacMat = new THREE.MeshStandardMaterial({
    color: '#8f98a2',
    roughness: 0.52,
    metalness: 0.48,
  });
  const midriseWallMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: textures.midriseFacade,
    roughnessMap: textures.midriseRoughness,
    emissive: new THREE.Color('#ffc975'),
    emissiveMap: textures.midriseEmissive,
    emissiveIntensity: 0.95,
    roughness: 0.94,
    metalness: 0.14,
  });
  attachArchitecturalShader(midriseWallMat, 11.0, 10.5, true, 6.0, 0.26, false, true, 0.72);
  windowEmissiveMats.push(villaWallMat, midriseWallMat);

  // Per-face material arrays (BoxGeometry only)
  const boxGeoUnit = new THREE.BoxGeometry(1, 1, 1);

  // Pure-Three.js geometry merger (keeps sharp normals & clean UVs with zero extra imports)
  const mergePartGeos = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
    const nonIdx = parts.map((g) => (g.index ? g.toNonIndexed() : g));
    let totalVerts = 0;
    for (const g of nonIdx) totalVerts += g.attributes.position.count;
    const pos = new Float32Array(totalVerts * 3);
    const nrm = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    let off = 0;
    for (let i = 0; i < nonIdx.length; i++) {
      const g = nonIdx[i];
      if (!g.attributes.normal) g.computeVertexNormals();
      pos.set(g.attributes.position.array as Float32Array, off * 3);
      nrm.set(g.attributes.normal.array as Float32Array, off * 3);
      if (g.attributes.uv) uvs.set(g.attributes.uv.array as Float32Array, off * 2);
      off += g.attributes.position.count;
      if (g !== parts[i]) g.dispose();
      parts[i].dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return merged;
  };

  const makeBoxPart = (w: number, h: number, d: number, x = 0, y = 0, z = 0, rotY = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rotY !== 0) g.rotateY(rotY);
    g.translate(x, y, z);
    return g;
  };

  // --- Sculpted Non-Cube Real Architectural Geometries (all normalized to y in [-0.5, 0.5]) ---
  // 1) Villa archetypes (real L-wing courtyard villa & stepped two-story Gulf villa)
  const villaLShapeGeo = mergePartGeos([
    makeBoxPart(0.96, 0.78, 0.56, 0, -0.11, -0.16),      // Main living wing
    makeBoxPart(0.46, 0.94, 0.54, -0.25, -0.03, 0.21),   // Taller projecting side wing
    makeBoxPart(0.38, 0.52, 0.34, 0.20, -0.24, 0.20),    // Front entrance portico / majlis wing
    makeBoxPart(0.32, 0.08, 0.22, 0.20, 0.02, 0.36),     // Cantilevered entry shade canopy
  ]);
  const villaSteppedGeo = mergePartGeos([
    makeBoxPart(0.98, 0.56, 0.94, 0, -0.22, 0),          // Ground floor base
    makeBoxPart(0.68, 0.44, 0.64, -0.10, 0.28, -0.08),   // Recessed upper story
    makeBoxPart(0.42, 0.06, 0.34, 0.24, 0.08, 0.26),     // Side terrace overhang canopy
  ]);

  // 2) Mid-rise archetypes (L-shaped apartment block, terraced stepped block, balcony-wrap slab)
  const midLShapeGeo = mergePartGeos([
    makeBoxPart(0.98, 0.88, 0.52, 0, -0.06, -0.22),      // Main street facade wing
    makeBoxPart(0.48, 0.98, 0.56, -0.25, -0.01, 0.20),   // Taller corner wing
    makeBoxPart(0.42, 0.66, 0.36, 0.24, -0.17, 0.14),    // Stepped garden-side wing
  ]);
  const midTerracedGeo = mergePartGeos([
    makeBoxPart(0.98, 0.42, 0.92, 0, -0.29, 0),          // Lower wide block
    makeBoxPart(0.80, 0.36, 0.72, 0, 0.10, -0.04),       // Mid setback tier
    makeBoxPart(0.54, 0.22, 0.48, -0.08, 0.39, -0.06),   // Upper recessed penthouse tier
  ]);
  const midBalconySlabGeo = mergePartGeos([
    makeBoxPart(1.06, 0.032, 1.02, 0, -0.28, 0),
    makeBoxPart(1.06, 0.032, 1.02, 0, -0.06, 0),
    makeBoxPart(1.06, 0.032, 1.02, 0, 0.16, 0),
    makeBoxPart(0.88, 0.035, 0.82, 0, 0.38, -0.04),
  ]);

  // 3) 6 Unmistakable Non-Cube Sculpted Skyscraper Archetypes!
  // 3a. Stepped Art-Deco Ziggurat Setback Tower
  const steppedTowerGeo = mergePartGeos([
    makeBoxPart(0.96, 0.36, 0.90, 0, -0.32, 0),
    makeBoxPart(0.76, 0.30, 0.70, 0, 0.01, 0),
    makeBoxPart(0.56, 0.22, 0.50, 0, 0.27, 0),
    makeBoxPart(0.36, 0.12, 0.32, 0, 0.44, 0),
    // Corner buttress fins for crisp non-box relief
    makeBoxPart(0.14, 0.74, 0.14, 0.36, -0.13, 0.33),
    makeBoxPart(0.14, 0.74, 0.14, -0.36, -0.13, -0.33),
  ]);

  // 3b. Helical Twisting Tapered Tower (smooth 48° twist + diagonal sliced crown!)
  const makeTwistedTowerGeo = () => {
    const g = new THREE.CylinderGeometry(0.42, 0.50, 1, 8, 10);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i);
      let y = p.getY(i);
      let z = p.getZ(i);
      const t = y + 0.5;
      // Subtle sculpted waist bulge + chamfered diamond aspect ratio
      const bulge = 1.0 + Math.sin(t * Math.PI) * 0.08;
      x *= 1.08 * bulge;
      z *= 0.84 * bulge;
      const ang = t * 0.84; // ~48 degree twist
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const rx = x * ca - z * sa;
      const rz = x * sa + z * ca;
      if (t > 0.78) {
        y += rx * 0.16 * ((t - 0.78) / 0.22);
      }
      p.setXYZ(i, rx, Math.min(0.5, y), rz);
    }
    g.computeVertexNormals();
    return g;
  };
  const twistedTowerGeo = makeTwistedTowerGeo();

  // 3c. Curved Crescent / Sail Blade Tower (Doha coastal landmark profile!)
  const makeSailTowerGeo = () => {
    const g = new THREE.CylinderGeometry(0.28, 0.52, 1, 16, 10);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i);
      let y = p.getY(i);
      let z = p.getZ(i);
      const t = y + 0.5;
      const sailCurve = Math.sin(t * Math.PI) * 0.14;
      x = x * 1.12 + sailCurve * 0.35;
      z = z * (0.64 + (1.0 - t) * 0.18);
      if (t > 0.65) {
        // Bold sweeping diagonal sail crown
        y -= (x + 0.25) * 0.20 * ((t - 0.65) / 0.35);
      }
      p.setXYZ(i, x, Math.min(0.5, y), z);
    }
    g.computeVertexNormals();
    return g;
  };
  const sailTowerGeo = makeSailTowerGeo();

  // 3d. Waisted Hyperboloid / Hourglass Tower (Tornado-Tower-inspired!)
  const makeHourglassTowerGeo = () => {
    const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 16, 10);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const t = y + 0.5;
      const waist = 0.68 + 0.34 * Math.pow((t - 0.52) / 0.52, 2);
      p.setXYZ(i, x * waist, y, z * waist);
    }
    g.computeVertexNormals();
    return g;
  };
  const hourglassTowerGeo = makeHourglassTowerGeo();

  // 3e. Faceted Diagonal-Crown Crystal Spire
  const makeSlantedCrystalGeo = () => {
    const core = new THREE.CylinderGeometry(0.32, 0.49, 1.0, 6, 4);
    const p = core.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      let y = p.getY(i);
      const z = p.getZ(i);
      if (y > 0.18) {
        y += x * 0.28 * ((y - 0.18) / 0.32);
      }
      p.setXYZ(i, x * 0.96, Math.min(0.5, y), z * 1.04);
    }
    core.computeVertexNormals();
    const shoulder = makeBoxPart(0.46, 0.66, 0.62, 0.22, -0.17, 0);
    return mergePartGeos([core, shoulder]);
  };
  const slantedCrystalGeo = makeSlantedCrystalGeo();

  // 3f. Asymmetric Cantilevered Twin-Slab Terraced Tower
  const terracedTowerGeo = mergePartGeos([
    makeBoxPart(0.52, 1.0, 0.72, -0.16, 0, -0.06),        // Main tall slim glass blade
    makeBoxPart(0.48, 0.70, 0.66, 0.22, -0.15, 0.10),    // Offset lower shoulder tower
    makeBoxPart(0.42, 0.24, 0.44, 0.18, 0.26, -0.12),    // Cantilevered upper sky-lounge box
    makeBoxPart(0.28, 0.42, 0.34, -0.14, 0.29, -0.06),   // Crown vertical fin core
  ]);

  const domeCapGeo = new THREE.SphereGeometry(0.40, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const spireGeo = new THREE.CylinderGeometry(0.02, 0.085, 1, 6);
  const ringCrownGeo = new THREE.TorusGeometry(0.44, 0.036, 8, 22);
  ringCrownGeo.rotateX(Math.PI / 2);
  const beltRingGeo = new THREE.TorusGeometry(0.48, 0.022, 6, 18);
  beltRingGeo.rotateX(Math.PI / 2);

  disposableGeos.push(
    boxGeoUnit,
    villaLShapeGeo,
    villaSteppedGeo,
    midLShapeGeo,
    midTerracedGeo,
    midBalconySlabGeo,
    steppedTowerGeo,
    twistedTowerGeo,
    sailTowerGeo,
    hourglassTowerGeo,
    slantedCrystalGeo,
    terracedTowerGeo,
    domeCapGeo,
    spireGeo,
    ringCrownGeo,
    beltRingGeo
  );

  fetch('/data/doha-buildings.json')
    .then((r) => (r.ok ? r.json() : []))
    .then((rows: OsmBuildingTuple[]) => {
      if (disposed || !Array.isArray(rows) || rows.length === 0) return;

      const villas: OsmBuildingTuple[] = [];
      const mids: OsmBuildingTuple[] = [];
      const highs: OsmBuildingTuple[] = [];

      glowCtx.fillStyle = '#000000';
      glowCtx.fillRect(0, 0, glowSize, glowSize);

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const kind = row[6];
        if (kind === 2) highs.push(row);
        else if (kind === 1) mids.push(row);
        else villas.push(row);

        const gu = ((row[0] + GEO_CONFIG.worldW * 0.5) / GEO_CONFIG.worldW) * glowSize;
        const gv = ((row[1] + GEO_CONFIG.worldH * 0.5) / GEO_CONFIG.worldH) * glowSize;
        if (kind === 2) {
          glowCtx.fillStyle = 'rgba(255, 224, 152, 0.92)';
          glowCtx.fillRect(gu - 3.2, gv - 3.2, 6.4, 6.4);
        } else if (kind === 1) {
          glowCtx.fillStyle = 'rgba(255, 198, 118, 0.56)';
          glowCtx.fillRect(gu - 1.9, gv - 1.9, 3.8, 3.8);
        } else if ((i & 1) === 0) {
          glowCtx.fillStyle = 'rgba(255, 178, 92, 0.28)';
          glowCtx.fillRect(gu - 1.2, gv - 1.2, 2.4, 2.4);
        }
      }
      const hgu = ((LANDMARKS.hamadTerminal[0] + GEO_CONFIG.worldW * 0.5) / GEO_CONFIG.worldW) * glowSize;
      const hgv = ((LANDMARKS.hamadTerminal[1] + GEO_CONFIG.worldH * 0.5) / GEO_CONFIG.worldH) * glowSize;
      const hGrad = glowCtx.createRadialGradient(hgu, hgv, 4, hgu, hgv, 40);
      hGrad.addColorStop(0, 'rgba(255, 232, 175, 0.88)');
      hGrad.addColorStop(1, 'rgba(0,0,0,0)');
      glowCtx.fillStyle = hGrad;
      glowCtx.fillRect(hgu - 42, hgv - 42, 84, 84);
      glowTexture.needsUpdate = true;

      // ---- A. Sculpted Multi-Wing Qatari Villas (L-Wing & Stepped Courtyard Villas!) ----
      if (villas.length > 0) {
        const villaA: OsmBuildingTuple[] = [];
        const villaB: OsmBuildingTuple[] = [];
        for (let i = 0; i < villas.length; i++) {
          if (i % 2 === 0) villaA.push(villas[i]);
          else villaB.push(villas[i]);
        }
        const villaPalette = ['#f2eadc', '#e4caa8', '#d9a482', '#d7dfe5', '#e8d7bc', '#c9b39a', '#f5f1e8', '#c7a48a'];
        const villaTrimPalette = ['#d6c5ad', '#b89476', '#a8b0b8', '#e5dac7', '#9c8570'];
        const villaCartoon = ['#ff6b6b', '#4dd5ff', '#ffe047', '#ff8fd6', '#ffa630', '#9b72ff', '#fff8e1'];

        const buildVillaBatch = (items: OsmBuildingTuple[], geo: THREE.BufferGeometry) => {
          if (items.length === 0) return;
          const vBody = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(geo, villaWallMat, items.length);
          const vParapet = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(boxGeoUnit, roofTrimMat, items.length);
          const vHvac = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(boxGeoUnit, hvacMat, items.length);

          const applyVillas = (cartoon: boolean) => {
            const pal = cartoon ? villaCartoon : villaPalette;
            const hMul = cartoon ? 1.72 : 1.0;
            const wMul = cartoon ? 1.24 : 1.0;
            vBody.material = cartoon ? cartoonFacadeMat : villaWallMat;
            vParapet.material = cartoon ? cartoonTrimMat : roofTrimMat;
            vHvac.material = cartoon ? cartoonHvacMat : hvacMat;

            for (let i = 0; i < items.length; i++) {
              const [wx, wz, rawW, rawD, rawH, rotDeg] = items[i];
              const bw = rawW * wMul;
              const bd = rawD * wMul;
              const bh = Math.max(4.8, rawH * 1.56) * hMul;
              const ry = (-rotDeg * Math.PI) / 180;

              _dummy.position.set(wx, bh * 0.5, wz);
              _dummy.rotation.set(0, ry, 0);
              _dummy.scale.set(bw, bh, bd);
              _dummy.updateMatrix();
              vBody.setMatrixAt(i, _dummy.matrix);
              _color.set(pal[i % pal.length]);
              vBody.setColorAt(i, _color);

              const offX = (i % 2 === 0 ? -0.18 : 0.16) * bw;
              const offZ = (i % 3 === 0 ? -0.12 : 0.10) * bd;
              const ca = Math.cos(-ry);
              const sa = Math.sin(-ry);
              _dummy.position.set(wx + offX * ca - offZ * sa, bh + (cartoon ? 1.6 : 0.72), wz + offX * sa + offZ * ca);
              _dummy.scale.set(bw * 0.36, cartoon ? 2.6 : 1.3, bd * 0.34);
              _dummy.updateMatrix();
              vParapet.setMatrixAt(i, _dummy.matrix);
              _color.set(cartoon ? '#ffffff' : villaTrimPalette[i % villaTrimPalette.length]);
              vParapet.setColorAt(i, _color);

              _dummy.position.set(wx - offX * ca + offZ * sa, bh + (cartoon ? 0.9 : 0.42), wz - offX * sa - offZ * ca);
              _dummy.scale.set(bw * 0.22, cartoon ? 1.4 : 0.65, bd * 0.22);
              _dummy.updateMatrix();
              vHvac.setMatrixAt(i, _dummy.matrix);
            }
            vBody.instanceMatrix.needsUpdate = true;
            if (vBody.instanceColor) vBody.instanceColor.needsUpdate = true;
            vParapet.instanceMatrix.needsUpdate = true;
            if (vParapet.instanceColor) vParapet.instanceColor.needsUpdate = true;
            vHvac.instanceMatrix.needsUpdate = true;
          };

          applyVillas(currentMapStyle === 'cartoon');
          osmGroup.add(vBody, vParapet, vHvac);
          instancedMeshes.push(vBody, vParapet, vHvac);
          styleRecolorFns.push(applyVillas);
        };

        buildVillaBatch(villaA, villaLShapeGeo);
        buildVillaBatch(villaB, villaSteppedGeo);
      }

      // ---- B. Varied Multi-Part Mid-Rise Apartments & Commercial (L-Shape, Terraced & Balcony-Wrap!) ----
      if (mids.length > 0) {
        const midA: OsmBuildingTuple[] = [];
        const midB: OsmBuildingTuple[] = [];
        const midC: OsmBuildingTuple[] = [];
        for (let i = 0; i < mids.length; i++) {
          const p = i % 3;
          if (p === 0) midA.push(mids[i]);
          else if (p === 1) midB.push(mids[i]);
          else midC.push(mids[i]);
        }

        const midPalette = ['#ece4d6', '#c5d3de', '#d8ae8f', '#b4c2cd', '#e2d2b5', '#8fa3b4', '#c9bcb0', '#dde4e8'];
        const midPodPalette = ['#5e666e', '#7e7162', '#4a5562', '#9c8b76', '#69625a'];
        const midTrimPalette = ['#dfd8cc', '#8f98a2', '#b89f82', '#646e78', '#c8c0b4'];
        const midCartoon = ['#ff7043', '#29b6f6', '#ffee58', '#ec407a', '#ab47bc', '#26c6da', '#ffca28'];

        const buildMidBatch = (items: OsmBuildingTuple[], geo: THREE.BufferGeometry, addBalconies: boolean) => {
          if (items.length === 0) return;
          const mPodium = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(boxGeoUnit, podiumMat, items.length);
          const mShaft = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(geo, midriseWallMat, items.length);
          const mCrown = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(boxGeoUnit, roofTrimMat, items.length);
          const mBalcony = addBalconies
            ? new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(midBalconySlabGeo, roofTrimMat, items.length)
            : null;
          const midColliders: Array<{ col: BuildingCollider; baseH: number }> = [];

          for (let i = 0; i < items.length; i++) {
            const [wx, wz, bw, bd, rawH] = items[i];
            const baseH = Math.max(9.2, rawH * 1.32);
            const halfR = Math.max(bw, bd) * 0.44;
            const col: BuildingCollider = {
              name: 'Doha Building',
              minX: wx - halfR,
              maxX: wx + halfR,
              minZ: wz - halfR,
              maxZ: wz + halfR,
              height: baseH + 2.0,
            };
            colliders.push(col);
            midColliders.push({ col, baseH });
          }

          const applyMids = (cartoon: boolean) => {
            const pal = cartoon ? midCartoon : midPalette;
            const hMul = cartoon ? 1.95 : 1.0;
            const wMul = cartoon ? 1.24 : 1.0;
            mPodium.material = cartoon ? cartoonPodiumMat : podiumMat;
            mShaft.material = cartoon ? cartoonFacadeMat : midriseWallMat;
            mCrown.material = cartoon ? cartoonTrimMat : roofTrimMat;
            if (mBalcony) mBalcony.material = cartoon ? cartoonTrimMat : roofTrimMat;

            for (let i = 0; i < items.length; i++) {
              const [wx, wz, rawW, rawD, rawH, rotDeg] = items[i];
              const bw = rawW * wMul;
              const bd = rawD * wMul;
              const bh = Math.max(9.2, rawH * 1.32) * hMul;
              const ry = (-rotDeg * Math.PI) / 180;
              const podH = Math.min(cartoon ? 6.5 : 3.5, bh * 0.22);

              _dummy.rotation.set(0, ry, 0);
              _dummy.position.set(wx, podH * 0.5, wz);
              _dummy.scale.set(bw + (cartoon ? 2.6 : 1.4), podH, bd + (cartoon ? 2.6 : 1.4));
              _dummy.updateMatrix();
              mPodium.setMatrixAt(i, _dummy.matrix);
              _color.set(cartoon ? '#ffea75' : midPodPalette[i % midPodPalette.length]);
              mPodium.setColorAt(i, _color);

              _dummy.position.set(wx, podH + (bh - podH) * 0.5, wz);
              _dummy.scale.set(bw, bh - podH, bd);
              _dummy.updateMatrix();
              mShaft.setMatrixAt(i, _dummy.matrix);
              _color.set(pal[i % pal.length]);
              mShaft.setColorAt(i, _color);

              if (mBalcony) {
                _dummy.position.set(wx, podH + (bh - podH) * 0.5, wz);
                _dummy.scale.set(bw, bh - podH, bd);
                _dummy.updateMatrix();
                mBalcony.setMatrixAt(i, _dummy.matrix);
                _color.set(cartoon ? '#ffffff' : midTrimPalette[i % midTrimPalette.length]);
                mBalcony.setColorAt(i, _color);
              }

              _dummy.position.set(wx, bh + (cartoon ? 2.4 : 1.25), wz);
              _dummy.scale.set(bw * 0.48, cartoon ? 4.8 : 2.5, bd * 0.44);
              _dummy.updateMatrix();
              mCrown.setMatrixAt(i, _dummy.matrix);
              _color.set(cartoon ? '#fffef2' : midTrimPalette[(i + 2) % midTrimPalette.length]);
              mCrown.setColorAt(i, _color);

              midColliders[i].col.height = bh + (cartoon ? 5.5 : 2.0);
            }
            mPodium.instanceMatrix.needsUpdate = true;
            if (mPodium.instanceColor) mPodium.instanceColor.needsUpdate = true;
            mShaft.instanceMatrix.needsUpdate = true;
            if (mShaft.instanceColor) mShaft.instanceColor.needsUpdate = true;
            mCrown.instanceMatrix.needsUpdate = true;
            if (mCrown.instanceColor) mCrown.instanceColor.needsUpdate = true;
            if (mBalcony) {
              mBalcony.instanceMatrix.needsUpdate = true;
              if (mBalcony.instanceColor) mBalcony.instanceColor.needsUpdate = true;
            }
          };

          applyMids(currentMapStyle === 'cartoon');
          osmGroup.add(mPodium, mShaft, mCrown);
          instancedMeshes.push(mPodium, mShaft, mCrown);
          if (mBalcony) {
            osmGroup.add(mBalcony);
            instancedMeshes.push(mBalcony);
          }
          styleRecolorFns.push(applyMids);
        };

        buildMidBatch(midA, midLShapeGeo, false);
        buildMidBatch(midB, midTerracedGeo, false);
        buildMidBatch(midC, boxGeoUnit, true);
      }

      // ---- C. 6 Distinct Sculpted Real Doha Skyscraper Archetypes (NO Plain Cubes!) ----
      if (highs.length > 0) {
        const towerGroups: OsmBuildingTuple[][] = [[], [], [], [], [], []];
        for (let i = 0; i < highs.length; i++) {
          towerGroups[i % 6].push(highs[i]);
        }

        const realRingMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.28, metalness: 0.85 });

        const buildTowerBatch = (
          items: OsmBuildingTuple[],
          geo: THREE.BufferGeometry,
          realMat: THREE.Material,
          capKind: 'dome' | 'ring' | 'none',
          hasBelts: boolean
        ) => {
          if (items.length === 0) return;
          const pod = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(boxGeoUnit, podiumMat, items.length);
          const shaft = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(geo, realMat, items.length);
          const belt = hasBelts
            ? new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(beltRingGeo, realRingMat, items.length * 2)
            : null;
          const crown =
            capKind !== 'none'
              ? new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(
                  capKind === 'dome' ? domeCapGeo : ringCrownGeo,
                  realRingMat,
                  items.length
                )
              : null;
          const spires = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(spireGeo, metalMat, items.length);

          // Rich, DISTINCT Doha West Bay architectural glass colors (never all the same!)
          const palette = [
            '#1d4e89', // Deep cobalt sapphire glass
            '#2c353f', // Smoked obsidian charcoal glass
            '#b8894f', // Warm desert bronze-gold glass
            '#1f6f6d', // Emerald Arabian sea-glass
            '#c9d8e6', // Bright architectural silver-chrome glass
            '#6e4e3a', // Rich copper-tinted curtain wall
            '#3a6ea5', // Steel blue corporate glass
            '#d9cbb2', // Champagne limestone & pearl glass
          ];
          const podPalette = ['#3f4752', '#c8b8a0', '#2b323b', '#8e7d68', '#5e6873', '#b8a993'];
          const trimPalette = ['#c5cfd9', '#b8945e', '#45505e', '#e0e6ec', '#877865'];
          const cartoonPalette = ['#ff4d6d', '#00d4ff', '#ffe033', '#a66cff', '#ff8c24', '#2ce89f'];
          const batchColliders: BuildingCollider[] = [];

          for (let i = 0; i < items.length; i++) {
            const [wx, wz, bw, bd, rawH] = items[i];
            const bh = Math.max(28, rawH * 1.26);
            const spireH = 5 + (i % 4) * 4.0;
            if (bh > 46 && beacons.length < 48) {
              addBeacon(wx, bh + spireH + 3, wz);
            }
            const halfR = Math.max(bw, bd) * 0.44;
            const col: BuildingCollider = {
              name: 'Doha Skyscraper',
              minX: wx - halfR,
              maxX: wx + halfR,
              minZ: wz - halfR,
              maxZ: wz + halfR,
              height: bh + 5,
            };
            colliders.push(col);
            batchColliders.push(col);
          }

          const applyBatch = (cartoon: boolean) => {
            const pal = cartoon ? cartoonPalette : palette;
            const hMul = cartoon ? 2.15 : 1.0;
            const wMul = cartoon ? 1.38 : 1.0;
            pod.material = cartoon ? cartoonPodiumMat : podiumMat;
            shaft.material = cartoon ? cartoonFacadeMat : realMat;
            if (belt) belt.material = cartoon ? cartoonTrimMat : realRingMat;
            if (crown) crown.material = cartoon ? (capKind === 'ring' ? cartoonRingMat : cartoonTrimMat) : realRingMat;
            spires.material = cartoon ? cartoonMetalMat : metalMat;

            for (let i = 0; i < items.length; i++) {
              const [wx, wz, rawW, rawD, rawH, rotDeg] = items[i];
              const bw = rawW * wMul;
              const bd = rawD * wMul;
              const bh = Math.max(28, rawH * 1.26) * hMul;
              const ry = (-rotDeg * Math.PI) / 180;
              const podH = Math.min(cartoon ? 14.0 : 7.5, bh * 0.13);
              const shaftH = bh - podH;
              const dia = Math.min(bw, bd) * 1.02;

              _dummy.rotation.set(0, ry, 0);
              _dummy.position.set(wx, podH * 0.5, wz);
              _dummy.scale.set(bw + (cartoon ? 4.8 : 2.8), podH, bd + (cartoon ? 4.8 : 2.8));
              _dummy.updateMatrix();
              pod.setMatrixAt(i, _dummy.matrix);
              _color.set(cartoon ? '#ffea75' : podPalette[i % podPalette.length]);
              pod.setColorAt(i, _color);

              _dummy.position.set(wx, podH + shaftH * 0.5, wz);
              _dummy.scale.set(bw * 1.02, shaftH, bd * 1.02);
              _dummy.updateMatrix();
              shaft.setMatrixAt(i, _dummy.matrix);
              _color.set(pal[i % pal.length]);
              shaft.setColorAt(i, _color);

              if (belt) {
                const tCol = cartoon ? '#ffffff' : trimPalette[i % trimPalette.length];
                _color.set(tCol);
                _dummy.position.set(wx, podH + shaftH * 0.44, wz);
                _dummy.scale.set(dia * 0.74, cartoon ? 2.4 : 1.1, dia * 0.74);
                _dummy.updateMatrix();
                belt.setMatrixAt(i * 2, _dummy.matrix);
                belt.setColorAt(i * 2, _color);

                _dummy.position.set(wx, podH + shaftH * 0.78, wz);
                _dummy.scale.set(dia * 0.82, cartoon ? 2.6 : 1.2, dia * 0.82);
                _dummy.updateMatrix();
                belt.setMatrixAt(i * 2 + 1, _dummy.matrix);
                belt.setColorAt(i * 2 + 1, _color);
              }

              if (crown) {
                if (capKind === 'dome') {
                  _dummy.position.set(wx, bh - 0.6, wz);
                  _dummy.scale.set(dia * 0.86, dia * 0.42, dia * 0.86);
                } else {
                  _dummy.position.set(wx, bh - 0.9, wz);
                  _dummy.scale.set(dia * 1.12, cartoon ? 3.2 : 1.5, dia * 1.12);
                }
                _dummy.updateMatrix();
                crown.setMatrixAt(i, _dummy.matrix);
                _color.set(cartoon ? '#ffeb3b' : trimPalette[(i + 1) % trimPalette.length]);
                crown.setColorAt(i, _color);
              }

              const spireH = (5 + (i % 4) * 4.0) * (cartoon ? 2.2 : 1.0);
              _dummy.position.set(wx, bh + spireH * 0.45, wz);
              _dummy.scale.set(dia * (cartoon ? 0.18 : 0.11), spireH, dia * (cartoon ? 0.18 : 0.11));
              _dummy.updateMatrix();
              spires.setMatrixAt(i, _dummy.matrix);

              batchColliders[i].height = bh + (cartoon ? 14 : 5);
            }
            pod.instanceMatrix.needsUpdate = true;
            if (pod.instanceColor) pod.instanceColor.needsUpdate = true;
            shaft.instanceMatrix.needsUpdate = true;
            if (shaft.instanceColor) shaft.instanceColor.needsUpdate = true;
            if (belt) {
              belt.instanceMatrix.needsUpdate = true;
              if (belt.instanceColor) belt.instanceColor.needsUpdate = true;
            }
            if (crown) {
              crown.instanceMatrix.needsUpdate = true;
              if (crown.instanceColor) crown.instanceColor.needsUpdate = true;
            }
            spires.instanceMatrix.needsUpdate = true;
          };

          applyBatch(currentMapStyle === 'cartoon');
          osmGroup.add(pod, shaft, spires);
          instancedMeshes.push(pod, shaft, spires);
          if (belt) {
            osmGroup.add(belt);
            instancedMeshes.push(belt);
          }
          if (crown) {
            osmGroup.add(crown);
            instancedMeshes.push(crown);
          }
          styleRecolorFns.push(applyBatch);
        };

        buildTowerBatch(towerGroups[0], steppedTowerGeo, instGlassA, 'none', false);
        buildTowerBatch(towerGroups[1], twistedTowerGeo, instGlassB, 'none', false);
        buildTowerBatch(towerGroups[2], sailTowerGeo, instGlassD, 'none', false);
        buildTowerBatch(towerGroups[3], hourglassTowerGeo, instGlassC, 'ring', true);
        buildTowerBatch(towerGroups[4], slantedCrystalGeo, instGlassA, 'none', false);
        buildTowerBatch(towerGroups[5], terracedTowerGeo, instGlassB, 'none', false);
      }
    })
    .catch(() => {
      // Fail gracefully if offline
    });

  // --- 9. Upgraded Multi-Part Iconic Hand-Crafted 3D Doha Landmarks (with bold Cartoon Toon & Outline switcher!) ---
  const cartoonLandmarkColors = ['#ff4d6d', '#00d4ff', '#ffe033', '#a66cff', '#ff8c24', '#2ce89f', '#ffffff'];
  const registerLandmark = (
    g: THREE.Group,
    cartoonScaleXZ: number,
    cartoonScaleY: number,
    colorHex?: string,
    withOutline = false
  ) => {
    const swaps: Array<{ mesh: THREE.Mesh; real: THREE.Material | THREE.Material[]; toon: THREE.Material }> = [];
    const baseColor = colorHex ?? cartoonLandmarkColors[styleRecolorFns.length % cartoonLandmarkColors.length];
    const toonPrimary = new THREE.MeshToonMaterial({
      color: baseColor,
      map: textures.cartoonWindowFacade,
      gradientMap: textures.cartoonGradient,
    });
    const toonSolid = new THREE.MeshToonMaterial({
      color: baseColor,
      gradientMap: textures.cartoonGradient,
    });
    const toonAccent = new THREE.MeshToonMaterial({
      color: '#ffe033',
      gradientMap: textures.cartoonGradient,
    });
    const toonWhite = new THREE.MeshToonMaterial({
      color: '#fffef5',
      gradientMap: textures.cartoonGradient,
    });
    const toonGrass = new THREE.MeshToonMaterial({
      color: '#34e860',
      gradientMap: textures.cartoonGradient,
    });
    const toonWater = new THREE.MeshToonMaterial({
      color: '#19e6ff',
      gradientMap: textures.cartoonGradient,
    });

    const outlineGroup = withOutline ? new THREE.Group() : null;
    if (outlineGroup) {
      outlineGroup.position.copy(g.position);
      outlineGroup.rotation.copy(g.rotation);
      cartoonOutlinesGroup.add(outlineGroup);
    }

    g.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.material === beaconMat || beacons.includes(obj)) return;
      const mat = obj.material as THREE.Material;
      let toonMat: THREE.Material = toonSolid;
      if (mat === glassA || mat === glassB || mat === glassC || mat === glassD || mat === burjDiagridMat) {
        toonMat = toonPrimary;
      } else if (mat === goldMat) {
        toonMat = toonAccent;
      } else if (mat === whiteStoneMat || mat === sandstoneMat) {
        toonMat = toonWhite;
      } else if (mat instanceof THREE.MeshStandardMaterial) {
        const hsl = { h: 0, s: 0, l: 0 };
        mat.color.getHSL(hsl);
        if (hsl.h > 0.25 && hsl.h < 0.42 && hsl.s > 0.3) toonMat = toonGrass;
        else if (hsl.h > 0.46 && hsl.h < 0.6 && hsl.s > 0.5) toonMat = toonWater;
      }
      swaps.push({ mesh: obj, real: obj.material, toon: toonMat });

      if (outlineGroup && obj.geometry instanceof THREE.BufferGeometry) {
        const om = new THREE.Mesh(obj.geometry, cartoonOutlineMat);
        om.position.copy(obj.position);
        om.rotation.copy(obj.rotation);
        om.scale.copy(obj.scale).multiplyScalar(1.045);
        outlineGroup.add(om);
      }
    });

    styleRecolorFns.push((cartoon) => {
      g.scale.set(cartoon ? cartoonScaleXZ : 1, cartoon ? cartoonScaleY : 1, cartoon ? cartoonScaleXZ : 1);
      if (outlineGroup) outlineGroup.scale.copy(g.scale);
      for (const s of swaps) {
        s.mesh.material = cartoon ? s.toon : s.real;
      }
    });
  };

  // 9a. Burj Doha (Doha Tower) — podium, ribbed diagrid cylinder, arched lattice dome & spire
  {
    const [bx, bz] = LANDMARKS.burjDoha;
    const g = new THREE.Group();
    g.position.set(bx, 0, bz);
    const plaza = new THREE.Mesh(new THREE.CylinderGeometry(16, 18, 2.2, 24), sandstoneMat);
    plaza.position.y = 1.1;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 10.2, 68, 24), burjDiagridMat);
    body.position.y = 36;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(8.2, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.56), burjDiagridMat);
    dome.scale.y = 1.72;
    dome.position.y = 69;
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.95, 16, 8), metalMat);
    spire.position.y = 89;
    for (let r = 0; r < 6; r++) {
      const collar = new THREE.Mesh(new THREE.TorusGeometry(9.9 - r * 0.3, 0.25, 6, 24), whiteStoneMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.y = 12 + r * 11;
      g.add(collar);
    }
    g.add(plaza, body, dome, spire);
    addBeacon(0, 97.5, 0, g);
    root.add(g);
    registerLandmark(g, 1.32, 1.48, '#ff4d6d', true);
    addBoxCollider('Burj Doha', bx, bz, 10.2, 10.2, 92);
  }

  // 9b. Tornado Tower — hyperboloid steel lattice ribs + double glowing crown halo
  {
    const [tx, tz] = LANDMARKS.tornado;
    const g = new THREE.Group();
    g.position.set(tx, 0, tz);
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const r = 6.2 + Math.pow((t - 0.5) * 2, 2) * 4.1;
      pts.push(new THREE.Vector2(r, t * 68));
    }
    const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), glassA);
    // External diagonal steel lattice struts!
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2;
      const curvePts: THREE.Vector3[] = [];
      for (let s = 0; s <= 12; s++) {
        const t = s / 12;
        const r = 6.4 + Math.pow((t - 0.5) * 2, 2) * 4.15;
        const ang = a0 + t * 1.15;
        curvePts.push(new THREE.Vector3(Math.cos(ang) * r, t * 68, Math.sin(ang) * r));
      }
      const strut = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curvePts), 14, 0.24, 5, false), metalMat);
      g.add(strut);
    }
    const crownRingMat = new THREE.MeshBasicMaterial({ color: '#6fd8ff' });
    runwayGlowMats.push(crownRingMat);
    const crown = new THREE.Mesh(new THREE.TorusGeometry(10.2, 0.72, 8, 32), crownRingMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 67;
    const crown2 = new THREE.Mesh(new THREE.TorusGeometry(9.8, 0.35, 8, 32), crownRingMat);
    crown2.rotation.x = Math.PI / 2;
    crown2.position.y = 63;
    const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.65, 13, 8), metalMat);
    needle.position.y = 74;
    g.add(body, crown, crown2, needle);
    addBeacon(0, 81, 0, g);
    root.add(g);
    registerLandmark(g, 1.3, 1.5, '#00d4ff', true);
    addBoxCollider('Tornado Tower', tx, tz, 10, 10, 78);
  }

  // 9c. Palm Towers 1 & 2 — twin hexagonal glass spires with horizontal fins
  for (const [label, pos] of [
    ['Palm Tower 1', LANDMARKS.palm1],
    ['Palm Tower 2', LANDMARKS.palm2],
  ] as const) {
    const [px, pz] = pos;
    const g = new THREE.Group();
    g.position.set(px, 0, pz);
    const podium = new THREE.Mesh(new THREE.CylinderGeometry(11.5, 12.2, 5, 6), podiumMat);
    podium.position.y = 2.5;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 8.8, 78, 6), glassB);
    body.position.y = 44;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 7.2, 7.5, 6), metalMat);
    cap.position.y = 86.5;
    g.add(podium, body, cap);
    addBeacon(0, 91, 0, g);
    root.add(g);
    registerLandmark(g, 1.28, 1.44, label === 'Palm Tower 1' ? '#ffe033' : '#a66cff', true);
    addBoxCollider(label, px, pz, 8.8, 8.8, 88);
  }

  // 9d. Al Bidda Tower — twisting triangular glass prism
  {
    const [ax, az] = LANDMARKS.alBidda;
    const g = new THREE.Group();
    g.position.set(ax, 0, az);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(8.5 - i * 0.25, 8.7 - i * 0.25, 9.8, 3), glassC);
      m.position.y = 4.9 + i * 9.6;
      m.rotation.y = i * 0.14;
      g.add(m);
    }
    addBeacon(0, 82, 0, g);
    root.add(g);
    registerLandmark(g, 1.28, 1.42, '#ff8c24', true);
    addBoxCollider('Al Bidda Tower', ax, az, 8.5, 8.5, 79);
  }

  // 9e. World Trade Center Doha
  {
    const [wx, wz] = LANDMARKS.wtcDoha;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(15, 16, 4.5, 12), whiteStoneMat);
    pod.position.y = 2.25;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(11.5, 82, 17), glassD);
    tower.position.y = 44;
    const sail = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 10.5, 66, 12, 1, false, 0, Math.PI), whiteStoneMat);
    sail.position.set(3.2, 35, 0);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.8, 14, 8), metalMat);
    spire.position.y = 92;
    g.add(pod, tower, sail, spire);
    addBeacon(0, 99, 0, g);
    root.add(g);
    registerLandmark(g, 1.28, 1.45, '#2ce89f', true);
    addBoxCollider('World Trade Center', wx, wz, 9.5, 9.5, 94);
  }

  // 9f. Sheraton Grand Doha — iconic white ziggurat pyramid hotel
  {
    const [sx, sz] = LANDMARKS.sheraton;
    const g = new THREE.Group();
    g.position.set(sx, 0, sz);
    const base = new THREE.Mesh(new THREE.BoxGeometry(38, 5, 38), whiteStoneMat);
    base.position.y = 2.5;
    g.add(base);
    for (let i = 0; i < 6; i++) {
      const szL = 32 - i * 4.4;
      const tier = new THREE.Mesh(new THREE.BoxGeometry(szL, 5.1, szL), i % 2 === 0 ? whiteStoneMat : glassC);
      tier.position.y = 7.4 + i * 4.9;
      g.add(tier);
    }
    const crown = new THREE.Mesh(new THREE.ConeGeometry(8.5, 8, 4), whiteStoneMat);
    crown.rotation.y = Math.PI / 4;
    crown.position.y = 38.5;
    g.add(crown);
    addBeacon(0, 43, 0, g);
    root.add(g);
    registerLandmark(g, 1.25, 1.38, '#ff70a6', true);
    addBoxCollider('Sheraton Grand Doha', sx, sz, 19, 19, 41);
  }

  // 9g. Museum of Islamic Art (MIA) — terraced limestone cubes & colonnade pier
  {
    const [mx, mz] = LANDMARKS.mia;
    const g = new THREE.Group();
    g.position.set(mx, 0, mz);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(38, 3.8, 38), sandstoneMat);
    plinth.position.y = 1.9;
    const block1 = new THREE.Mesh(new THREE.BoxGeometry(26, 9.5, 26), whiteStoneMat);
    block1.position.y = 8.4;
    const block2 = new THREE.Mesh(new THREE.BoxGeometry(19, 8.5, 19), whiteStoneMat);
    block2.position.y = 17.5;
    block2.rotation.y = Math.PI / 4;
    const block3 = new THREE.Mesh(new THREE.BoxGeometry(12, 8.5, 12), sandstoneMat);
    block3.position.y = 25.5;
    const archWin = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 12), glassA);
    archWin.position.set(0, 12.8, -13.1);
    archWin.rotation.y = Math.PI;
    g.add(plinth, block1, block2, block3, archWin);
    root.add(g);
    registerLandmark(g, 1.24, 1.34, '#ffd93d', true);
    addBoxCollider('Museum of Islamic Art', mx, mz, 18, 18, 29);
  }

  // 9h. National Museum of Qatar (Desert Rose)
  {
    const [nx, nz] = LANDMARKS.nmoq;
    const g = new THREE.Group();
    g.position.set(nx, 0, nz);
    const discGeo = new THREE.CylinderGeometry(16, 16, 1.6, 28);
    const angles: [number, number, number, number, number, number][] = [
      [0, 6.5, 0, 0.35, 0, 0.25],
      [9.5, 7.5, 5, -0.42, 0.5, 0.3],
      [-10.5, 6.5, -4, 0.28, -0.4, -0.42],
      [4.5, 10.5, -8.5, -0.55, 0.2, 0.12],
      [-7.5, 11.5, 6.5, 0.45, -0.2, 0.38],
      [15, 5.5, -5, 0.22, 0.6, -0.5],
      [-15.5, 5.5, 2, -0.26, 0.1, 0.52],
    ];
    angles.forEach(([x, y, z, rx, ry, rz], i) => {
      const d = new THREE.Mesh(discGeo, i % 2 === 0 ? sandstoneMat : whiteStoneMat);
      d.position.set(x, y, z);
      d.rotation.set(rx, ry, rz);
      d.scale.setScalar(0.78 + (i % 3) * 0.22);
      g.add(d);
    });
    root.add(g);
    registerLandmark(g, 1.25, 1.35, '#ffab73', false);
    addBoxCollider('National Museum of Qatar', nx, nz, 22, 18, 17);
  }

  // 9i. Fanar Spiral Mosque
  {
    const [fx, fz] = LANDMARKS.fanar;
    const g = new THREE.Group();
    g.position.set(fx, 0, fz);
    for (let i = 0; i < 6; i++) {
      const r = 6.6 - i * 0.85;
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r, 4.0, 18), whiteStoneMat);
      ring.position.y = 2.0 + i * 3.8;
      g.add(ring);
    }
    const goldTop = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 12), goldMat);
    goldTop.position.y = 25.8;
    g.add(goldTop);
    root.add(g);
    registerLandmark(g, 1.26, 1.4, '#4dd5ff', true);
    addBoxCollider('Fanar Mosque', fx, fz, 6.6, 6.6, 26);
  }

  // 9j. The Torch Doha (Aspire Tower) — 300m real icon with glowing vertical ribs
  {
    const [tx, tz] = LANDMARKS.theTorch;
    const g = new THREE.Group();
    g.position.set(tx, 0, tz);
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      const r = 4.4 + Math.sin(t * Math.PI * 0.9) * 3.5 + Math.pow(t, 2) * 0.8;
      pts.push(new THREE.Vector2(r, t * 96));
    }
    const tower = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), metalMat);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(7.6, 5.4, 6.5, 18), glassA);
    collar.position.y = 88;
    const ribMat = new THREE.MeshBasicMaterial({ color: '#ff9640' });
    runwayGlowMats.push(ribMat);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 86, 6), ribMat);
      rib.position.set(Math.cos(a) * 6.8, 45, Math.sin(a) * 6.8);
      g.add(rib);
    }
    const flame = new THREE.Mesh(new THREE.ConeGeometry(4.8, 12, 10), ribMat);
    flame.position.y = 101;
    g.add(tower, collar, flame);
    addBeacon(0, 107.5, 0, g);
    root.add(g);
    registerLandmark(g, 1.35, 1.5, '#ff5722', true);
    addBoxCollider('The Torch Doha', tx, tz, 8, 8, 104);
  }

  // 9k. Khalifa International Stadium
  {
    const [kx, kz] = LANDMARKS.khalifaStadium;
    const g = new THREE.Group();
    g.position.set(kx, 0, kz);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(37, 31, 15, 36, 1, true), whiteStoneMat);
    bowl.position.y = 7.5;
    bowl.material.side = THREE.DoubleSide;
    const pitch = new THREE.Mesh(new THREE.CircleGeometry(24, 24), new THREE.MeshStandardMaterial({ color: '#2b6f36', roughness: 0.9 }));
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.y = 0.8;
    const arch1 = new THREE.Mesh(new THREE.TorusGeometry(33, 1.45, 10, 44, Math.PI), whiteStoneMat);
    arch1.position.y = 9.5;
    arch1.rotation.x = 0.16;
    const arch2 = new THREE.Mesh(new THREE.TorusGeometry(33, 1.45, 10, 44, Math.PI), whiteStoneMat);
    arch2.position.y = 9.5;
    arch2.rotation.x = -0.16;
    g.add(bowl, pitch, arch1, arch2);
    root.add(g);
    registerLandmark(g, 1.22, 1.35, '#4dd5ff', false);
    addBoxCollider('Khalifa Stadium', kx, kz, 35, 35, 19);
  }

  // 9l. Villaggio Mall & Campanile
  {
    const [vx, vz] = LANDMARKS.villaggio;
    const g = new THREE.Group();
    g.position.set(vx, 0, vz);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(92, 7.2, 44), new THREE.MeshStandardMaterial({ color: '#d8ba88', roughness: 0.72 }));
    roof.position.y = 3.6;
    const canal = new THREE.Mesh(new THREE.BoxGeometry(68, 0.6, 7.5), new THREE.MeshStandardMaterial({ color: '#1b9aa8', roughness: 0.18, metalness: 0.45 }));
    canal.position.y = 7.4;
    const campanile = new THREE.Mesh(new THREE.BoxGeometry(5.8, 30, 5.8), new THREE.MeshStandardMaterial({ color: '#c45b42', roughness: 0.75 }));
    campanile.position.set(14, 15, -18);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(4.4, 8.5, 4), whiteStoneMat);
    spire.rotation.y = Math.PI / 4;
    spire.position.set(14, 34, -18);
    g.add(roof, canal, campanile, spire);
    root.add(g);
    registerLandmark(g, 1.18, 1.38, '#ff758f', false);
    addBoxCollider('Villaggio Mall', vx, vz, 46, 22, 10);
  }

  // 9m. Mall of Qatar
  {
    const [qx, qz] = LANDMARKS.mallOfQatar;
    const g = new THREE.Group();
    g.position.set(qx, 0, qz);
    const hall = new THREE.Mesh(new THREE.BoxGeometry(106, 9.2, 60), whiteStoneMat);
    hall.position.y = 4.6;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(22, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), glassA);
    dome.scale.y = 0.62;
    dome.position.y = 9.0;
    g.add(hall, dome);
    root.add(g);
    registerLandmark(g, 1.18, 1.38, '#a66cff', false);
    addBoxCollider('Mall of Qatar', qx, qz, 53, 30, 15);
  }

  // 9n. Doha Festival City
  {
    const [dx, dz] = LANDMARKS.dfc;
    const g = new THREE.Group();
    g.position.set(dx, 0, dz);
    const hall = new THREE.Mesh(new THREE.BoxGeometry(122, 8.5, 66), new THREE.MeshStandardMaterial({ color: '#e6e2da', roughness: 0.65 }));
    hall.position.y = 4.25;
    const skylight = new THREE.Mesh(new THREE.BoxGeometry(86, 2.5, 17), glassB);
    skylight.position.y = 9.2;
    g.add(hall, skylight);
    root.add(g);
    registerLandmark(g, 1.18, 1.35, '#26d0ce', false);
    addBoxCollider('Doha Festival City', dx, dz, 61, 33, 11);
  }

  // 9o. Katara Towers (Lusail twin scimitar blades)
  {
    const [kx, kz] = LANDMARKS.kataraTowers;
    const g = new THREE.Group();
    g.position.set(kx, 0, kz);
    const makeBlade = (dir: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        const x = dir * (30 - Math.sin(t * Math.PI * 0.62) * 17 + t * 8.5);
        pts.push(new THREE.Vector3(x, t * 76, 0));
      }
      const blade = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 5.6, 14, false), glassA);
      blade.scale.set(1, 1, 0.56);
      return blade;
    };
    const podium = new THREE.Mesh(new THREE.BoxGeometry(76, 6.2, 24), whiteStoneMat);
    podium.position.y = 3.1;
    g.add(podium, makeBlade(1), makeBlade(-1));
    addBeacon(19, 77, 0, g);
    addBeacon(-19, 77, 0, g);
    root.add(g);
    registerLandmark(g, 1.32, 1.48, '#ffe033', true);
    addBoxCollider('Katara Towers', kx, kz, 34, 13, 78);
  }

  // 9p. Place Vendôme Mall
  {
    const [px, pz] = LANDMARKS.placeVendome;
    const g = new THREE.Group();
    g.position.set(px, 0, pz);
    const westWing = new THREE.Mesh(new THREE.BoxGeometry(48, 12, 88), new THREE.MeshStandardMaterial({ color: '#ece3d2', roughness: 0.68 }));
    westWing.position.set(-35, 6, 0);
    const eastWing = new THREE.Mesh(new THREE.BoxGeometry(48, 12, 88), new THREE.MeshStandardMaterial({ color: '#ece3d2', roughness: 0.68 }));
    eastWing.position.set(35, 6, 0);
    const northBridge = new THREE.Mesh(new THREE.BoxGeometry(118, 13, 24), whiteStoneMat);
    northBridge.position.set(0, 6.5, -35);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(13, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), goldMat);
    dome.position.set(0, 13, -35);
    const canal = new THREE.Mesh(new THREE.BoxGeometry(21, 0.7, 88), new THREE.MeshStandardMaterial({ color: '#1b99a8', roughness: 0.14, metalness: 0.45 }));
    canal.position.set(0, 0.7, 6);
    g.add(westWing, eastWing, northBridge, dome, canal);
    root.add(g);
    registerLandmark(g, 1.18, 1.36, '#ff9f43', false);
    addBoxCollider('Place Vendôme Mall', px, pz, 58, 43, 15);
  }

  // 9q. Lusail Stadium
  {
    const [lx, lz] = LANDMARKS.lusailStadium;
    const g = new THREE.Group();
    g.position.set(lx, 0, lz);
    const vessel = new THREE.Mesh(
      new THREE.CylinderGeometry(50, 38, 24, 40, 1, true),
      new THREE.MeshStandardMaterial({
        map: textures.lusailStadiumMap,
        roughness: 0.32,
        metalness: 0.8,
        side: THREE.DoubleSide,
      })
    );
    vessel.position.y = 12;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(49.5, 1.6, 10, 44), goldMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 23.8;
    const pitch = new THREE.Mesh(new THREE.CircleGeometry(32, 28), new THREE.MeshStandardMaterial({ color: '#2b6f36', roughness: 0.9 }));
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.y = 1.0;
    g.add(vessel, rim, pitch);
    root.add(g);
    registerLandmark(g, 1.24, 1.36, '#ffca28', false);
    addBoxCollider('Lusail Stadium', lx, lz, 46, 46, 26);
  }

  // 9r. Qetaifan Island North Tower
  {
    const [qx, qz] = LANDMARKS.qetaifanTower;
    const g = new THREE.Group();
    g.position.set(qx, 0, qz);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 5.5, 38, 12), glassD);
    tower.position.y = 19;
    const coil = new THREE.Mesh(new THREE.TorusKnotGeometry(6.8, 0.95, 64, 8, 2, 3), new THREE.MeshStandardMaterial({ color: '#2ca9d4', roughness: 0.35, metalness: 0.3 }));
    coil.position.y = 18;
    g.add(tower, coil);
    addBeacon(0, 40, 0, g);
    root.add(g);
    registerLandmark(g, 1.32, 1.48, '#00e5ff', true);
    addBoxCollider('Qetaifan Tower', qx, qz, 7.5, 7.5, 40);
  }

  // 9s. Stadium 974
  {
    const [sx, sz] = LANDMARKS.stadium974;
    const g = new THREE.Group();
    g.position.set(sx, 0, sz);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(31, 28, 14, 28, 1, true), new THREE.MeshStandardMaterial({ color: '#d45a3c', roughness: 0.65, side: THREE.DoubleSide }));
    ring.position.y = 7;
    const trim = new THREE.Mesh(new THREE.TorusGeometry(30.8, 1.45, 8, 28), new THREE.MeshStandardMaterial({ color: '#2f7db5', roughness: 0.5 }));
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 13.8;
    g.add(ring, trim);
    root.add(g);
    registerLandmark(g, 1.2, 1.34, '#ff595e', false);
    addBoxCollider('Stadium 974', sx, sz, 30, 30, 16);
  }

  // 9t. Al Thumama Stadium (iconic white woven gahfiya bowl)
  {
    const [tx, tz] = LANDMARKS.alThumamaStadium;
    const g = new THREE.Group();
    g.position.set(tx, 0, tz);
    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(36, 28, 17, 32, 1, true),
      new THREE.MeshStandardMaterial({ color: '#f3f1ec', roughness: 0.48, metalness: 0.12, side: THREE.DoubleSide })
    );
    bowl.position.y = 8.5;
    const cap = new THREE.Mesh(
      new THREE.TorusGeometry(35.5, 2.2, 10, 36),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.42 })
    );
    cap.rotation.x = Math.PI / 2;
    cap.position.y = 16.8;
    const pitch = new THREE.Mesh(new THREE.CircleGeometry(22, 24), new THREE.MeshStandardMaterial({ color: '#2b6f36', roughness: 0.9 }));
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.y = 1.0;
    g.add(bowl, cap, pitch);
    root.add(g);
    registerLandmark(g, 1.22, 1.35, '#a66cff', false);
    addBoxCollider('Al Thumama Stadium', tx, tz, 34, 34, 18);
  }

  // 9u. Al Janoub Stadium (billowing white dhow sails by Zaha Hadid)
  {
    const [jx, jz] = LANDMARKS.alJanoubStadium;
    const g = new THREE.Group();
    g.position.set(jx, 0, jz);
    const shellMat = new THREE.MeshStandardMaterial({ color: '#f5f2ec', roughness: 0.36, metalness: 0.18, side: THREE.DoubleSide });
    for (const sx of [-18, 18]) {
      const sail = new THREE.Mesh(new THREE.SphereGeometry(28, 22, 12, 0, Math.PI, 0, Math.PI * 0.55), shellMat);
      sail.scale.set(0.85, 0.72, 1.42);
      sail.position.set(sx, 0.5, 0);
      sail.rotation.z = sx > 0 ? -0.25 : 0.25;
      g.add(sail);
    }
    const pitch = new THREE.Mesh(new THREE.CircleGeometry(20, 24), new THREE.MeshStandardMaterial({ color: '#2b6f36', roughness: 0.9 }));
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.y = 1.0;
    g.add(pitch);
    root.add(g);
    registerLandmark(g, 1.2, 1.36, '#38d9ff', false);
    addBoxCollider('Al Janoub Stadium', jx, jz, 34, 38, 19);
  }

  // 9v. Education City Stadium ("Diamond in the Desert")
  {
    const [ex, ez] = LANDMARKS.educationCityStadium;
    const g = new THREE.Group();
    g.position.set(ex, 0, ez);
    const facade = new THREE.Mesh(
      new THREE.CylinderGeometry(39, 30, 18, 12, 1, true),
      new THREE.MeshStandardMaterial({ color: '#e6ebf0', roughness: 0.25, metalness: 0.65, flatShading: true, side: THREE.DoubleSide })
    );
    facade.position.y = 9;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(38.5, 1.9, 8, 12), glassD);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 18;
    const pitch = new THREE.Mesh(new THREE.CircleGeometry(23, 24), new THREE.MeshStandardMaterial({ color: '#2b6f36', roughness: 0.9 }));
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.y = 1.0;
    g.add(facade, rim, pitch);
    root.add(g);
    registerLandmark(g, 1.22, 1.35, '#2ce89f', false);
    addBoxCollider('Education City Stadium', ex, ez, 36, 36, 20);
  }

  // 9w. Ahmad bin Ali Stadium (glowing patterned desert ring)
  {
    const [ax, az] = LANDMARKS.ahmadBinAliStadium;
    const g = new THREE.Group();
    g.position.set(ax, 0, az);
    const outer = new THREE.Mesh(
      new THREE.CylinderGeometry(38, 34, 15, 28, 1, true),
      new THREE.MeshStandardMaterial({ color: '#c8b498', roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide })
    );
    outer.position.y = 7.5;
    const mediaRing = new THREE.Mesh(
      new THREE.TorusGeometry(37.5, 1.65, 8, 28),
      new THREE.MeshStandardMaterial({ color: '#8d1b3d', emissive: '#8d1b3d', emissiveIntensity: 0.45, roughness: 0.4 })
    );
    mediaRing.rotation.x = Math.PI / 2;
    mediaRing.position.y = 14.8;
    const pitch = new THREE.Mesh(new THREE.CircleGeometry(22, 24), new THREE.MeshStandardMaterial({ color: '#2b6f36', roughness: 0.9 }));
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.y = 1.0;
    g.add(outer, mediaRing, pitch);
    root.add(g);
    registerLandmark(g, 1.22, 1.34, '#ff4d6d', false);
    addBoxCollider('Ahmad bin Ali Stadium', ax, az, 35, 35, 17);
  }

  // --- 10. Hamad International Airport (aligned to REAL satellite runways 34R & 34L) ---
  const buildRunwayLights = (rw: RunwayDef) => {
    const g = new THREE.Group();
    g.position.set(rw.centerX, rw.elevation, rw.centerZ);
    g.rotation.y = rw.headingRad;

    // Razor-sharp runway asphalt, piano keys, skid marks, centerline & 34R/16L/34L/16R markings!
    const rwMat = new THREE.MeshStandardMaterial({
      map: rw.id === '34R' ? textures.runwayAlbedoR : textures.runwayAlbedoL,
      roughness: 0.82,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    const rwGeo = new THREE.PlaneGeometry(rw.width * 1.25, rw.length);
    rwGeo.rotateX(-Math.PI / 2);
    const rwMesh = new THREE.Mesh(rwGeo, rwMat);
    rwMesh.position.y = -0.14;
    g.add(rwMesh);

    const edgeBulbGeo = new THREE.SphereGeometry(0.95, 6, 6);
    const edgeMat = new THREE.MeshBasicMaterial({ color: '#fff3cc' });
    const threshMat = new THREE.MeshBasicMaterial({ color: '#38f075' });
    const endMat = new THREE.MeshBasicMaterial({ color: '#ff3b3b' });
    runwayGlowMats.push(edgeMat, threshMat, endMat);

    const halfL = rw.length * 0.49;
    const halfW = rw.width * 0.65;
    for (let z = -halfL; z <= halfL; z += 58) {
      const l = new THREE.Mesh(edgeBulbGeo, edgeMat);
      l.position.set(-halfW, 0.7, z);
      const r = new THREE.Mesh(edgeBulbGeo, edgeMat);
      r.position.set(halfW, 0.7, z);
      g.add(l, r);
    }
    for (let x = -halfW; x <= halfW; x += 6) {
      const s = new THREE.Mesh(edgeBulbGeo, threshMat);
      s.position.set(x, 0.8, halfL);
      const n = new THREE.Mesh(edgeBulbGeo, endMat);
      n.position.set(x, 0.8, -halfL);
      g.add(s, n);
    }
    for (let i = 1; i <= 9; i++) {
      const strobe = new THREE.Mesh(
        new THREE.SphereGeometry(1.5, 8, 8),
        new THREE.MeshBasicMaterial({ color: '#fffbe6' })
      );
      strobe.position.set(0, 1.5, halfL + i * 38);
      g.add(strobe);
      approachStrobes.push(strobe);
    }
    root.add(g);
  };
  buildRunwayLights(HAMAD_RUNWAY);
  buildRunwayLights(HAMAD_RUNWAY_L);

  // Hamad Main Terminal
  {
    const [hx, hz] = LANDMARKS.hamadTerminal;
    const g = new THREE.Group();
    g.position.set(hx, 0, hz);
    g.rotation.y = HAMAD_RUNWAY.headingRad;
    const main = new THREE.Mesh(new THREE.BoxGeometry(110, 12.5, 48), glassA);
    main.position.y = 6.25;
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(28, 30, 116, 18, 1, false, 0, Math.PI), metalMat);
    roof.rotation.z = Math.PI / 2;
    roof.scale.set(0.32, 1, 0.85);
    roof.position.y = 12;
    const concA = new THREE.Mesh(new THREE.BoxGeometry(17, 9.5, 134), glassB);
    concA.position.set(-48, 4.75, -52);
    const concB = new THREE.Mesh(new THREE.BoxGeometry(17, 9.5, 134), glassB);
    concB.position.set(48, 4.75, -52);
    g.add(main, roof, concA, concB);
    root.add(g);
    registerLandmark(g, 1.06, 1.32, '#4dd5ff', false);
    addBoxCollider('Hamad Terminal', hx, hz, 44, 34, 18);
  }

  // Hamad Control Tower
  {
    const [ax, az] = LANDMARKS.hamadAtc;
    const g = new THREE.Group();
    g.position.set(ax, 0, az);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 6.4, 36, 14), whiteStoneMat);
    shaft.position.y = 18;
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 5.4, 6.8, 16), glassA);
    cab.position.y = 37;
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(9, 7.5, 2.4, 16), metalMat);
    roof.position.y = 41.2;
    radarDish = new THREE.Mesh(new THREE.BoxGeometry(8.4, 1.5, 0.95), whiteStoneMat);
    radarDish.position.y = 44.2;
    g.add(shaft, cab, roof, radarDish);
    addBeacon(0, 46, 0, g);
    root.add(g);
    registerLandmark(g, 1.22, 1.38, '#ff7043', true);
    addBoxCollider('Hamad Control Tower', ax, az, 6.5, 6.5, 44);
  }

  // --- 11. Doha Bay Dhows, Ambient Jets & Drifting Volumetric Clouds ---
  for (let i = 0; i < 10; i++) {
    const dhow = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.2, 9.0), new THREE.MeshStandardMaterial({ color: '#6b4228', roughness: 0.88 }));
    hull.position.y = 0.6;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 8, 6), whiteStoneMat);
    mast.position.set(0, 4.4, 0.5);
    const sail = new THREE.Mesh(new THREE.ConeGeometry(3.4, 6.8, 3), new THREE.MeshStandardMaterial({ color: '#f5efe4', roughness: 0.9 }));
    sail.scale.set(0.16, 1, 1);
    sail.position.set(0, 4.9, -1.2);
    dhow.add(hull, mast, sail);
    root.add(dhow);
    dhows.push({
      mesh: dhow,
      centerX: LANDMARKS.dohaBay[0] + (i - 4.5) * 85,
      centerZ: LANDMARKS.dohaBay[1] + ((i % 3) - 1) * 145,
      radius: 48 + (i % 4) * 32,
      speed: 0.08 + (i % 3) * 0.025,
      phase: i * 1.1,
    });
  }

  // 10 realistic parked airliners & regional jets at Hamad International Airport Concourse A & B aprons!
  {
    const [hx, hz] = LANDMARKS.hamadTerminal;
    const gatePlacements: Array<{ ox: number; oz: number; yawDeg: number; kind: 'airliner' | 'regional'; primary: string; tail: string }> = [
      { ox: -72, oz: -102, yawDeg: -90, kind: 'airliner', primary: '#f4f0e8', tail: '#7c1d3d' },
      { ox: -72, oz: -62, yawDeg: -90, kind: 'airliner', primary: '#f6f3ee', tail: '#1d4c6b' },
      { ox: -72, oz: -22, yawDeg: -90, kind: 'airliner', primary: '#f2eee7', tail: '#7c1d3d' },
      { ox: -22, oz: -84, yawDeg: 90, kind: 'airliner', primary: '#f4f0e8', tail: '#5c0632' },
      { ox: -22, oz: -42, yawDeg: 90, kind: 'regional', primary: '#f5f3ef', tail: '#1d4c6b' },
      { ox: 22, oz: -84, yawDeg: -90, kind: 'airliner', primary: '#f4f0e8', tail: '#6b1936' },
      { ox: 22, oz: -42, yawDeg: -90, kind: 'airliner', primary: '#eae6de', tail: '#b88628' },
      { ox: 72, oz: -102, yawDeg: 90, kind: 'airliner', primary: '#f6f3ee', tail: '#7c1d3d' },
      { ox: 72, oz: -62, yawDeg: 90, kind: 'airliner', primary: '#f4f0e8', tail: '#177e89' },
      { ox: 72, oz: -22, yawDeg: 90, kind: 'regional', primary: '#f5f3ef', tail: '#7c1d3d' },
    ];
    for (const gp of gatePlacements) {
      const ac = buildTrafficAircraft(gp.kind, gp.primary, gp.tail, '#d49a3a', true);
      ac.scale.setScalar(gp.kind === 'airliner' ? 0.62 : 0.72);
      ac.position.set(hx + gp.ox, gp.kind === 'airliner' ? 1.85 : 1.4, hz + gp.oz);
      ac.rotation.y = THREE.MathUtils.degToRad(gp.yawDeg);
      root.add(ac);
    }
  }

  // 8 realistic sculpted airborne traffic aircraft (4 widebody airliners, 2-ship fighter patrol, 2 regional cruisers)
  const trafficConfigs: Array<{
    kind: 'airliner' | 'fighter' | 'regional';
    primary: string;
    tail: string;
    centerX: number;
    centerZ: number;
    radiusX: number;
    radiusZ: number;
    alt: number;
    speed: number;
    phase: number;
    scale: number;
    bankRad: number;
  }> = [
    { kind: 'airliner', primary: '#f4f0e8', tail: '#7c1d3d', centerX: LANDMARKS.dohaBay[0] + 550, centerZ: LANDMARKS.dohaBay[1] + 700, radiusX: 2150, radiusZ: 2450, alt: 380, speed: 0.045, phase: 0.2, scale: 1.0, bankRad: 0.16 },
    { kind: 'airliner', primary: '#f6f3ee', tail: '#1d4c6b', centerX: LANDMARKS.westBayCenter[0] - 450, centerZ: LANDMARKS.westBayCenter[1] + 200, radiusX: 2700, radiusZ: 2200, alt: 465, speed: 0.038, phase: 2.1, scale: 0.95, bankRad: 0.14 },
    { kind: 'airliner', primary: '#f2eee7', tail: '#6b1936', centerX: LANDMARKS.hamadTerminal[0] - 600, centerZ: LANDMARKS.hamadTerminal[1] - 400, radiusX: 1900, radiusZ: 2800, alt: 310, speed: 0.048, phase: 4.1, scale: 0.98, bankRad: 0.18 },
    { kind: 'airliner', primary: '#eae6de', tail: '#d49a3a', centerX: LANDMARKS.placeVendome[0] + 500, centerZ: LANDMARKS.placeVendome[1] + 1000, radiusX: 2350, radiusZ: 1850, alt: 540, speed: 0.036, phase: 5.2, scale: 1.02, bankRad: 0.12 },
    // 2-ship Gulf fighter patrol formation over West Bay & The Pearl
    { kind: 'fighter', primary: '#66707c', tail: '#7c1d3d', centerX: LANDMARKS.westBayCenter[0] + 250, centerZ: LANDMARKS.thePearl[1] + 250, radiusX: 1350, radiusZ: 1550, alt: 295, speed: 0.125, phase: 0.9, scale: 1.15, bankRad: 0.42 },
    { kind: 'fighter', primary: '#3d4652', tail: '#d49a3a', centerX: LANDMARKS.westBayCenter[0] + 295, centerZ: LANDMARKS.thePearl[1] + 290, radiusX: 1350, radiusZ: 1550, alt: 300, speed: 0.125, phase: 0.85, scale: 1.15, bankRad: 0.42 },
    // Regional sightseeing traffic cruising along Corniche & Doha Bay
    { kind: 'regional', primary: '#f5f3ef', tail: '#177e89', centerX: LANDMARKS.dohaBay[0] - 120, centerZ: LANDMARKS.dohaBay[1] + 150, radiusX: 980, radiusZ: 1120, alt: 165, speed: 0.068, phase: 1.6, scale: 0.95, bankRad: 0.22 },
    { kind: 'regional', primary: '#f5f3ef', tail: '#7c1d3d', centerX: LANDMARKS.mia[0] + 620, centerZ: LANDMARKS.mia[1] - 350, radiusX: 1180, radiusZ: 920, alt: 195, speed: 0.062, phase: 4.7, scale: 0.95, bankRad: 0.2 },
  ];

  for (const cfg of trafficConfigs) {
    const jet = buildTrafficAircraft(cfg.kind, cfg.primary, cfg.tail, '#d49a3a', false);
    jet.scale.setScalar(cfg.scale);
    root.add(jet);
    orbitingJets.push({
      mesh: jet,
      kind: cfg.kind,
      radiusX: cfg.radiusX,
      radiusZ: cfg.radiusZ,
      centerX: cfg.centerX,
      centerZ: cfg.centerZ,
      alt: cfg.alt,
      speed: cfg.speed,
      phase: cfg.phase,
      bankRad: cfg.bankRad,
      lastX: cfg.centerX + cfg.radiusX,
      lastZ: cfg.centerZ,
      lastHdg: 0,
    });
  }

  const cloudMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 1.0,
    metalness: 0.0,
    transparent: true,
    opacity: 0.72,
  });
  const puffGeo = new THREE.IcosahedronGeometry(1, 1);
  disposableGeos.push(puffGeo);
  for (let i = 0; i < 24; i++) {
    const cg = new THREE.Group();
    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const m = new THREE.Mesh(puffGeo, cloudMat);
      m.position.set((p - 1) * 58, (p % 2) * 14, (p % 3 - 1) * 26);
      m.scale.set(78 + p * 18, 20 + (p % 2) * 8, 52 + p * 12);
      cg.add(m);
    }
    const ang = (i / 24) * Math.PI * 2;
    const dist = 1600 + (i % 5) * 950;
    cg.position.set(Math.cos(ang) * dist, 820 + (i % 4) * 140, Math.sin(ang) * dist);
    clouds.push(cg);
    root.add(cg);
  }

  // --- Time-of-Day Update ---
  const applyTimeOfDay = (tod: TimeOfDay) => {
    currentTod = tod;
    const preset = TIME_PRESETS[tod];
    const isCartoon = currentMapStyle === 'cartoon';
    skyUniforms.uZenith.value.set(isCartoon && tod !== 'night' ? '#1ea7ff' : preset.skyZenith);
    skyUniforms.uMid.value.set(isCartoon && tod !== 'night' ? '#63caff' : preset.skyMid);
    skyUniforms.uHorizon.value.set(isCartoon && tod !== 'night' ? '#c8f2ff' : preset.skyHorizon);
    skyUniforms.uSunDir.value.set(...preset.sunDir).normalize();
    skyUniforms.uSunColor.value.set(isCartoon && tod !== 'night' ? '#fff480' : preset.sunDiscColor);
    skyUniforms.uStars.value = preset.starIntensity;

    oceanUniforms.uDeepColor.value.set(preset.waterDeep);
    oceanUniforms.uShallowColor.value.set(preset.waterShallow);
    oceanUniforms.uSkyZenith.value.set(isCartoon && tod !== 'night' ? '#1ea7ff' : preset.skyZenith);
    oceanUniforms.uSkyHorizon.value.set(isCartoon && tod !== 'night' ? '#c8f2ff' : preset.skyHorizon);
    oceanUniforms.uSunDir.value.set(...preset.sunDir).normalize();
    oceanUniforms.uSunColor.value.set(preset.sunColor);
    oceanUniforms.uFogColor.value.set(isCartoon && tod !== 'night' ? '#b8ebff' : preset.fogColor);
    oceanUniforms.uFogDensity.value = isCartoon ? preset.fogDensity * 0.55 : preset.fogDensity;
    oceanUniforms.uFoamBright.value = tod === 'night' ? 0.38 : tod === 'dusk' ? 0.72 : 0.96;

    groundUniforms.uTint.value.set(preset.satTint);
    groundUniforms.uNightGlow.value = preset.satNightGlow;
    groundUniforms.uWaterDeep.value.set(preset.waterDeep);
    groundUniforms.uWaterShallow.value.set(preset.waterShallow);
    groundUniforms.uSkyZenith.value.set(isCartoon && tod !== 'night' ? '#1ea7ff' : preset.skyZenith);
    groundUniforms.uSkyHorizon.value.set(isCartoon && tod !== 'night' ? '#c8f2ff' : preset.skyHorizon);
    groundUniforms.uSunDir.value.set(...preset.sunDir).normalize();
    groundUniforms.uSunColor.value.set(preset.sunColor);
    groundUniforms.uFogColor.value.set(isCartoon && tod !== 'night' ? '#b8ebff' : preset.fogColor);
    groundUniforms.uFogDensity.value = isCartoon ? preset.fogDensity * 0.55 : preset.fogDensity;

    glassReflUniforms.uGlassSkyZenith.value.set(preset.skyZenith);
    glassReflUniforms.uGlassSkyHorizon.value.set(preset.skyHorizon);
    glassReflUniforms.uGlassSunDir.value.set(...preset.sunDir).normalize();
    glassReflUniforms.uGlassSunColor.value.set(preset.sunColor);
    glassReflUniforms.uGlassStrength.value =
      tod === 'night' ? 0.38 : tod === 'dusk' ? 1.08 : tod === 'dawn' ? 1.02 : 0.96;

    for (const m of windowEmissiveMats) {
      m.emissiveIntensity = m === roadMat ? preset.streetEmissive : preset.windowEmissive;
    }
    cloudMat.color.set(
      isCartoon && tod !== 'night'
        ? '#ffffff'
        : tod === 'night'
        ? '#364a6d'
        : tod === 'dusk'
        ? '#f5b899'
        : tod === 'dawn'
        ? '#ffe0c8'
        : '#ffffff'
    );
    cloudMat.opacity = isCartoon ? 0.94 : tod === 'night' ? 0.35 : 0.7;
  };

  const applyMapStyle = (style: MapStyle) => {
    currentMapStyle = style;
    const isCartoon = style === 'cartoon';
    oceanUniforms.uCartoon.value = isCartoon ? 1.0 : 0.0;
    groundUniforms.uCartoon.value = isCartoon ? 1.0 : 0.0;
    hdTileGroup.visible = !isCartoon;
    duneMeshes.visible = !isCartoon;
    cartoonHillsGroup.visible = isCartoon;
    palmGroup.visible = !isCartoon;
    cartoonPropsGroup.visible = isCartoon;
    cartoonOutlinesGroup.visible = isCartoon;
    duneMat.color.set(isCartoon ? '#34d85c' : '#c8ae87');
    roofTrimMat.color.set(isCartoon ? '#fffef5' : '#f2ede4');
    buildingRoofMat.color.set(isCartoon ? '#f4f7fb' : '#9c9487');
    roadMat.color.set(isCartoon ? '#4f6d9a' : '#ffffff');
    roadMat.emissive.set(isCartoon ? '#55b8ff' : '#ffbe6a');
    for (const fn of styleRecolorFns) fn(isCartoon);
    applyTimeOfDay(currentTod);
  };

  // --- Per-Frame Animation ---
  const update = (elapsed: number, dt: number, cameraPos: THREE.Vector3) => {
    skyDome.position.copy(cameraPos);
    oceanUniforms.uTime.value = elapsed;
    // Snap 3D Gerstner ocean grid cleanly under camera (world-locked waves, zero swimming!)
    const step = OCEAN_CORE_SIZE / OCEAN_SEGMENTS;
    const snapX = Math.round(cameraPos.x / step) * step;
    const snapZ = Math.round(cameraPos.z / step) * step;
    oceanMesh.position.x = snapX;
    oceanMesh.position.z = snapZ;
    oceanUniforms.uCoreCenter.value.set(snapX, snapZ);
    groundUniforms.uTime.value = elapsed;
    updateHdTiles(elapsed, dt, cameraPos);

    const beaconOn = Math.sin(elapsed * 3.8) > 0.35;
    for (let i = 0; i < beacons.length; i++) beacons[i].visible = beaconOn;

    const activeStrobe = Math.floor(elapsed * 12) % 9;
    for (let i = 0; i < approachStrobes.length; i++) approachStrobes[i].visible = i % 9 === activeStrobe;

    if (radarDish) radarDish.rotation.y += dt * 1.4;

    if (cartoonPropsGroup.visible) {
      for (let i = 0; i < cartoonBalloons.length; i++) {
        const b = cartoonBalloons[i];
        const a = elapsed * 0.14 + b.phase;
        b.mesh.position.set(
          b.baseX + Math.cos(a) * b.radius,
          b.baseY + Math.sin(elapsed * 0.9 + b.phase) * 14,
          b.baseZ + Math.sin(a) * b.radius
        );
        b.mesh.rotation.y = Math.sin(elapsed * 0.35 + b.phase) * 0.4;
      }
    }

    // Animated 3D road traffic along Corniche, Lusail, Airport, Al Sadd & The Pearl
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      c.t = (c.t + c.speed * dt + 1) % 1;
      c.curve.getPoint(c.t, _carPos);
      c.curve.getTangent(c.t, _carTan);
      _carRight.set(-_carTan.z, 0, _carTan.x).normalize();
      _carPos.addScaledVector(_carRight, c.laneOffset);
      const yaw = Math.atan2(_carTan.x * c.dir, _carTan.z * c.dir);

      _dummy.position.set(_carPos.x, 0.55, _carPos.z);
      _dummy.rotation.set(0, yaw, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      carInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(_carPos.x + Math.sin(yaw) * 1.25, 0.52, _carPos.z + Math.cos(yaw) * 1.25);
      _dummy.updateMatrix();
      carLightsInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(_carPos.x - Math.sin(yaw) * 1.25, 0.52, _carPos.z - Math.cos(yaw) * 1.25);
      _dummy.updateMatrix();
      carTailInst.setMatrixAt(i, _dummy.matrix);
    }
    carInst.instanceMatrix.needsUpdate = true;
    carLightsInst.instanceMatrix.needsUpdate = true;
    carTailInst.instanceMatrix.needsUpdate = true;

    // Animated walking sidewalk NPCs along Corniche, Souq Waqif, Katara & The Pearl
    for (let i = 0; i < npcs.length; i++) {
      const p = npcs[i];
      p.t = (p.t + p.speed * dt + 1) % 1;
      p.curve.getPoint(p.t, _carPos);
      p.curve.getTangent(p.t, _carTan);
      _carRight.set(-_carTan.z, 0, _carTan.x).normalize();
      _carPos.addScaledVector(_carRight, p.sideOffset);
      const bob = Math.abs(Math.sin(elapsed * 5.2 + p.bobPhase)) * 0.14;

      _dummy.position.set(_carPos.x, 0.92 + bob, _carPos.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      npcBodyInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(_carPos.x, 1.72 + bob, _carPos.z);
      _dummy.updateMatrix();
      npcHeadInst.setMatrixAt(i, _dummy.matrix);
    }
    npcBodyInst.instanceMatrix.needsUpdate = true;
    npcHeadInst.instanceMatrix.needsUpdate = true;

    for (const d of dhows) {
      const a = elapsed * d.speed + d.phase;
      const dx = d.centerX + Math.cos(a) * d.radius;
      const dz = d.centerZ + Math.sin(a) * d.radius;
      // Match the exact gentle 4-wave 3D Gerstner ocean height so dhows ride naturally on the waves
      const p1 = (0.84 * dx + 0.54 * dz) * 0.018 + elapsed * 1.05;
      const p2 = (-0.58 * dx + 0.81 * dz) * 0.029 + elapsed * 1.32;
      const p3 = (0.31 * dx - 0.95 * dz) * 0.044 + elapsed * 1.65;
      const p4 = (-0.90 * dx - 0.43 * dz) * 0.064 + elapsed * 1.95;
      const wy =
        -0.30 +
        (Math.sin(p1) * 0.36 + Math.sin(p2) * 0.24 + Math.sin(p3) * 0.14 + Math.sin(p4) * 0.08);
      const slopeX =
        Math.cos(p1) * 0.84 * 0.36 * 0.018 +
        Math.cos(p2) * -0.58 * 0.24 * 0.029 +
        Math.cos(p3) * 0.31 * 0.14 * 0.044 +
        Math.cos(p4) * -0.90 * 0.08 * 0.064;
      const slopeZ =
        Math.cos(p1) * 0.54 * 0.36 * 0.018 +
        Math.cos(p2) * 0.81 * 0.24 * 0.029 +
        Math.cos(p3) * -0.95 * 0.14 * 0.044 +
        Math.cos(p4) * -0.43 * 0.08 * 0.064;
      const yaw = -a;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const pitch = (slopeX * sinY + slopeZ * cosY) * 1.6;
      const roll = -(slopeX * cosY - slopeZ * sinY) * 1.6;
      d.mesh.position.set(dx, wy, dz);
      d.mesh.rotation.set(pitch, yaw, roll);
    }

    for (const j of orbitingJets) {
      const a = elapsed * j.speed + j.phase;
      const x = j.centerX + Math.cos(a) * j.radiusX;
      const z = j.centerZ + Math.sin(a) * j.radiusZ;
      const vx = -Math.sin(a) * j.radiusX * j.speed;
      const vz = Math.cos(a) * j.radiusZ * j.speed;
      const yaw = Math.atan2(-vx, -vz);
      j.mesh.position.set(x, j.alt, z);
      j.mesh.rotation.set(0, yaw, -j.bankRad);
      j.lastX = x;
      j.lastZ = z;
      j.lastHdg = ((THREE.MathUtils.radToDeg(-yaw) % 360) + 360) % 360;
    }

    for (let i = 0; i < clouds.length; i++) {
      clouds[i].position.x += dt * (4 + (i % 3) * 2);
      if (clouds[i].position.x > 6500) clouds[i].position.x = -6500;
    }
  };

  const dispose = () => {
    disposed = true;
    satTexture.dispose();
    glowTexture.dispose();
    waterMaskTex.dispose();
    hdCache.forEach((e) => {
      e.tex.dispose();
      e.mat.dispose();
    });
    hdCache.clear();
    disposableGeos.forEach((g) => g.dispose());
    instancedMeshes.forEach((m) => m.dispose());
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  };

  const getTrafficSnapshot = (): TrafficPlaneMarker[] =>
    orbitingJets.map((j) => ({
      x: j.lastX,
      z: j.lastZ,
      headingDeg: j.lastHdg,
      kind: j.kind,
    }));

  return {
    root,
    colliders,
    isOnLand,
    getTrafficSnapshot,
    applyTimeOfDay,
    applyMapStyle,
    update,
    dispose,
  };
}
