import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  AircraftSpec,
  AppScreen,
  CameraMode,
  FlightChallenge,
  MapStyle,
  NearbyLandmarkMarker,
  PhotoSettings,
  RemotePlayerMarker,
  RemotePlayerSnapshot,
  ScreenMarker,
  StartLocationId,
  TelemetrySnapshot,
  TimeOfDay,
} from '../types';
import { getAircraftById } from '../data/aircraft';
import {
  FLIGHT_CHALLENGES,
  getDistrictName,
  HAMAD_APPROACH_START,
  HAMAD_RUNWAY,
  LANDMARK_POIS,
  LANDMARKS,
  START_LOCATIONS,
  TIME_PRESETS,
} from '../data/world';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { createQatarWorld, type QatarWorldHandle } from './qatarWorld';
import { buildAircraftModel, buildTrafficAircraft, type BuiltAircraft } from './aircraftBuilder';
import {
  createInitialFlightState,
  MACH_KTS,
  stepFlightPhysics,
  UNITS_TO_FT,
  UNITS_TO_KTS,
  type FlightInput,
  type FlightState,
} from './flightPhysics';
import { AudioEngine } from '../audio/AudioEngine';

const TRAIL_SEGMENTS = 38;

// Reusable zero-GC math scratch objects
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _quatA = new THREE.Quaternion();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function detectMobileGpu(): boolean {
  if (typeof window === 'undefined') return false;
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || Math.min(window.innerWidth, window.innerHeight) < 680;
}

interface TrailRibbon {
  positions: Float32Array;
  geometry: THREE.BufferGeometry;
  line: THREE.Line;
  head: number;
  count: number;
}

export class SkywardEngine {
  private mount: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private textures: ProceduralTextureSet;
  private world: QatarWorldHandle;
  private audio = new AudioEngine();

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private contactShadow: THREE.Mesh;

  private playerRoot = new THREE.Group();
  private currentAircraft: AircraftSpec;
  private builtAircraft: BuiltAircraft | null = null;
  private flightState: FlightState;

  private trails: [TrailRibbon, TrailRibbon];
  private ringMeshes: THREE.Group[] = [];
  private activeChallenge: FlightChallenge | null = null;
  private challengeRingIndex = 0;
  private challengeElapsedSec = 0;
  private challengeCompleted = false;
  private touchAndGoCount = 0;
  private lastToast: string | null = null;
  private toastKey = 0;
  private toastTimer = 0;

  private screen: AppScreen = 'menu';
  private timeOfDay: TimeOfDay = 'dusk';
  private mapStyle: MapStyle = 'realistic';
  private cameraMode: CameraMode = 'chase';
  private startLocationId: StartLocationId = 'hamad_runway';
  private photoSettings: PhotoSettings = {
    fov: 50,
    rollDeg: 0,
    filter: 'natural',
    hideUi: false,
    exposure: 1.0,
  };

  // Input state
  private keys = new Set<string>();
  private manualThrottleDelta = 0;
  private dragActive = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private orbitYaw = 0.65;
  private orbitPitch = 0.24;
  private orbitDist = 28;
  private camPosSmooth = new THREE.Vector3();
  private camLookSmooth = new THREE.Vector3();
  private flybyAnchor = new THREE.Vector3();
  private flybyTimer = 0;
  private virtualPitch = 0;
  private virtualRoll = 0;
  private virtualYaw = 0;
  private touchSteerActive = false;

  // Hangar showcase pedestal on real Hamad VIP ramp beside terminal
  private hangarAnchor = new THREE.Vector3(
    LANDMARKS.hamadTerminal[0] + 68,
    HAMAD_RUNWAY.elevation + 2.1,
    LANDMARKS.hamadTerminal[1] + 58
  );

  // Crash VFX system
  private crashGroup = new THREE.Group();
  private crashFireOuter: THREE.Mesh;
  private crashFireCore: THREE.Mesh;
  private crashShockwave: THREE.Mesh;
  private crashLight: THREE.PointLight;
  private crashSmoke: { mesh: THREE.Mesh; vel: THREE.Vector3; age: number; maxScale: number }[] = [];
  private crashDebris: { mesh: THREE.Mesh; vel: THREE.Vector3; rotVel: THREE.Vector3 }[] = [];
  private crashTimer = 0;
  private crashIsWater = false;
  private crashPos = new THREE.Vector3();
  private remoteExplosions: Array<{
    group: THREE.Group;
    fire: THREE.Mesh;
    ring: THREE.Mesh;
    age: number;
    isWater: boolean;
  }> = [];

  // Multiplayer remote players
  private remoteMeshes = new Map<
    string,
    {
      group: THREE.Group;
      aircraftId: string;
      snap: RemotePlayerSnapshot;
      curPos: THREE.Vector3;
      curQuat: THREE.Quaternion;
      tgtPos: THREE.Vector3;
      tgtQuat: THREE.Quaternion;
    }
  >();
  private onlineCount = 1;
  private mpConnected = false;
  private lastDistrictName = "Hamad Int'l Airport";

  // Loop & telemetry
  private frameId = 0;
  private disposed = false;
  private elapsedTime = 0;
  private lastFrameMs = 0;
  private telemetryTimer = 0;
  private fpsSamples = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private onTelemetry: (snap: TelemetrySnapshot) => void;
  private onChallengeComplete?: (challengeId: string, timeSec: number) => void;
  private onCrash?: (payload: { x: number; y: number; z: number; reason: 'building' | 'ground' | 'water' }) => void;

  // Bound event listeners
  private handleResizeBound: () => void;
  private handleKeyDownBound: (e: KeyboardEvent) => void;
  private handleKeyUpBound: (e: KeyboardEvent) => void;
  private handlePointerDownBound: (e: PointerEvent) => void;
  private handlePointerMoveBound: (e: PointerEvent) => void;
  private handlePointerUpBound: () => void;
  private handleWheelBound: (e: WheelEvent) => void;
  private handleContextLostBound: (e: Event) => void;
  private handleContextRestoredBound: () => void;

  constructor(
    mount: HTMLElement,
    initialAircraftId: string,
    onTelemetry: (snap: TelemetrySnapshot) => void,
    onChallengeComplete?: (challengeId: string, timeSec: number) => void,
    onCrash?: (payload: { x: number; y: number; z: number; reason: 'building' | 'ground' | 'water' }) => void
  ) {
    this.mount = mount;
    this.onTelemetry = onTelemetry;
    this.onChallengeComplete = onChallengeComplete;
    this.onCrash = onCrash;
    this.isSoftwareGl = detectSoftwareGl();
    const isMobile = detectMobileGpu();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && !isMobile,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(mount.clientWidth || window.innerWidth, mount.clientHeight || window.innerHeight);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    mount.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#6f4c58', 0.000165);

    this.camera = new THREE.PerspectiveCamera(
      58,
      (mount.clientWidth || window.innerWidth) / Math.max(1, mount.clientHeight || window.innerHeight),
      1.8,
      18000
    );

    // Zero-dependency procedural studio environment reflections for metallic towers & glass canopies
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Balanced warm/cool outdoor lighting rig (1 shadow-casting sun key light)
    this.hemiLight = new THREE.HemisphereLight('#6e6494', '#593b37', 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#ff8a42', 2.35);
    this.sunLight.position.set(-800, 320, -400);
    if (!this.isSoftwareGl) {
      this.sunLight.castShadow = true;
      const smSize = isMobile ? 1024 : 2048;
      this.sunLight.shadow.mapSize.width = smSize;
      this.sunLight.shadow.mapSize.height = smSize;
      this.sunLight.shadow.camera.left = -240;
      this.sunLight.shadow.camera.right = 240;
      this.sunLight.shadow.camera.top = 240;
      this.sunLight.shadow.camera.bottom = -240;
      this.sunLight.shadow.camera.near = 20;
      this.sunLight.shadow.camera.far = 1600;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.02;
    }
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight('#8bb8ff', 0.65);
    this.rimLight.position.set(420, 260, 480);
    this.scene.add(this.rimLight);

    // Procedural textures & full Qatar digital twin world
    this.textures = createProceduralTextures(this.renderer);
    this.world = createQatarWorld(this.textures, isMobile);
    this.scene.add(this.world.root);

    // Contact shadow plane directly beneath aircraft when near ground / in hangar
    const shadowGeo = new THREE.PlaneGeometry(18, 18);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.52,
    });
    this.contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.scene.add(this.contactShadow);

    // Wingtip vortex trail ribbons
    this.trails = [this.createTrailRibbon('#ffffff'), this.createTrailRibbon('#ffffff')];
    this.scene.add(this.trails[0].line, this.trails[1].line);

    this.scene.add(this.playerRoot);

    // Pre-build reusable 3D crash explosion, smoke plume & debris group (zero frame-hitch on impact)
    this.crashFireOuter = new THREE.Mesh(
      new THREE.SphereGeometry(1, 18, 14),
      new THREE.MeshBasicMaterial({
        color: '#ff6a18',
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.crashFireCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.6, 16, 12),
      new THREE.MeshBasicMaterial({
        color: '#fff2be',
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const shockGeo = new THREE.RingGeometry(0.72, 1.0, 40);
    shockGeo.rotateX(-Math.PI / 2);
    this.crashShockwave = new THREE.Mesh(
      shockGeo,
      new THREE.MeshBasicMaterial({
        color: '#ffcf8a',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.crashLight = new THREE.PointLight('#ff8833', 0, 260, 1.4);
    this.crashGroup.add(this.crashFireOuter, this.crashFireCore, this.crashShockwave, this.crashLight);

    const smokeGeo = new THREE.IcosahedronGeometry(1, 1);
    for (let i = 0; i < 28; i++) {
      const sMesh = new THREE.Mesh(
        smokeGeo,
        new THREE.MeshStandardMaterial({
          color: '#222429',
          roughness: 0.96,
          metalness: 0.0,
          transparent: true,
          opacity: 0.82,
          depthWrite: false,
        })
      );
      this.crashGroup.add(sMesh);
      this.crashSmoke.push({
        mesh: sMesh,
        vel: new THREE.Vector3(),
        age: 0,
        maxScale: 9 + (i % 6) * 3.0,
      });
    }

    const debrisGeo = new THREE.BoxGeometry(1.25, 0.28, 1.85);
    const debrisMat = new THREE.MeshStandardMaterial({ color: '#3b3e45', roughness: 0.45, metalness: 0.72 });
    for (let i = 0; i < 36; i++) {
      const dMesh = new THREE.Mesh(debrisGeo, debrisMat);
      this.crashGroup.add(dMesh);
      this.crashDebris.push({
        mesh: dMesh,
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
      });
    }
    this.crashGroup.visible = false;
    this.scene.add(this.crashGroup);

    this.currentAircraft = getAircraftById(initialAircraftId);
    const defaultStart = START_LOCATIONS[0];
    this.flightState = createInitialFlightState(defaultStart, this.currentAircraft);
    this.rebuildAircraftMesh(this.currentAircraft);
    this.applyTimeOfDay(this.timeOfDay);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind events
    this.handleResizeBound = this.handleResize.bind(this);
    this.handleKeyDownBound = this.handleKeyDown.bind(this);
    this.handleKeyUpBound = this.handleKeyUp.bind(this);
    this.handlePointerDownBound = this.handlePointerDown.bind(this);
    this.handlePointerMoveBound = this.handlePointerMove.bind(this);
    this.handlePointerUpBound = this.handlePointerUp.bind(this);
    this.handleWheelBound = this.handleWheel.bind(this);
    this.handleContextLostBound = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
    };
    this.handleContextRestoredBound = () => {
      if (!this.disposed) this.scheduleNextTick();
    };

    window.addEventListener('resize', this.handleResizeBound);
    window.addEventListener('keydown', this.handleKeyDownBound);
    window.addEventListener('keyup', this.handleKeyUpBound);
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDownBound);
    window.addEventListener('pointermove', this.handlePointerMoveBound);
    window.addEventListener('pointerup', this.handlePointerUpBound);
    window.addEventListener('pointercancel', this.handlePointerUpBound);
    dom.addEventListener('wheel', this.handleWheelBound, { passive: true });
    dom.addEventListener('webglcontextlost', this.handleContextLostBound);
    dom.addEventListener('webglcontextrestored', this.handleContextRestoredBound);

    this.lastFrameMs = performance.now();
    this.camPosSmooth.set(LANDMARKS.dohaBay[0] + 220, 132, LANDMARKS.dohaBay[1] + 180);
    this.camLookSmooth.set(LANDMARKS.westBayCenter[0], 46, LANDMARKS.westBayCenter[1]);
    this.tick();
  }

  private createTrailRibbon(color: string): TrailRibbon {
    const positions = new Float32Array(TRAIL_SEGMENTS * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setDrawRange(0, 0);
    const mat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const line = new THREE.Line(geometry, mat);
    line.frustumCulled = false;
    return { positions, geometry, line, head: 0, count: 0 };
  }

  private resetTrails(): void {
    for (const tr of this.trails) {
      tr.count = 0;
      tr.head = 0;
      tr.geometry.setDrawRange(0, 0);
    }
  }

  private pushTrailPoint(tr: TrailRibbon, pt: THREE.Vector3): void {
    // Shift left for clean contiguous Line draw
    if (tr.count < TRAIL_SEGMENTS) {
      const i = tr.count * 3;
      tr.positions[i] = pt.x;
      tr.positions[i + 1] = pt.y;
      tr.positions[i + 2] = pt.z;
      tr.count++;
    } else {
      tr.positions.copyWithin(0, 3);
      const last = (TRAIL_SEGMENTS - 1) * 3;
      tr.positions[last] = pt.x;
      tr.positions[last + 1] = pt.y;
      tr.positions[last + 2] = pt.z;
    }
    tr.geometry.attributes.position.needsUpdate = true;
    tr.geometry.setDrawRange(0, tr.count);
  }

  private rebuildAircraftMesh(spec: AircraftSpec): void {
    if (this.builtAircraft) {
      this.playerRoot.remove(this.builtAircraft.group);
      this.builtAircraft.dispose();
    }
    this.builtAircraft = buildAircraftModel(spec, this.textures.aircraftPanelBump);
    this.playerRoot.add(this.builtAircraft.group);
    const trailColor =
      spec.modelType === 'oryx'
        ? '#38e8ff'
        : spec.modelType === 'seaplane'
        ? '#6be3ef'
        : spec.aircraftClass === 'military' || spec.modelType === 'concorde'
        ? '#ffffff'
        : '#f0ece4';
    this.trails.forEach((t) => {
      (t.line.material as THREE.LineBasicMaterial).color.set(trailColor);
    });
    this.resetTrails();
  }

  private getHangarOrbitDist(spec: AircraftSpec): number {
    if (spec.modelType === 'a380') return 38;
    if (spec.modelType === 'b777') return 33;
    if (spec.modelType === 'a350') return 32;
    if (spec.modelType === 'dreamliner') return 29;
    if (spec.modelType === 'concorde') return 28;
    if (spec.modelType === 'su57') return 21;
    if (spec.modelType === 'mustang') return 17;
    if (spec.modelType === 'stunt') return 15;
    if (spec.modelType === 'seaplane') return 16;
    if (spec.aircraftClass === 'commercial' || spec.modelType === 'vip_jet') return 24;
    if (spec.modelType === 'eagle') return 21;
    return 19;
  }

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public playUiClick(): void {
    this.audio.unlock();
    this.audio.playUiClick();
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  public setScreen(screen: AppScreen): void {
    this.screen = screen;
    if (screen === 'hangar') {
      this.orbitYaw = 0.72;
      this.orbitPitch = 0.22;
      this.orbitDist = this.getHangarOrbitDist(this.currentAircraft);
      this.camera.near = 1.8;
      this.camera.updateProjectionMatrix();
      this.resetCrashFx();
      if (this.builtAircraft) {
        this.builtAircraft.cockpitFrame.visible = false;
        this.builtAircraft.gearGroup.visible = true;
      }
      this.resetTrails();
    } else if (screen === 'menu') {
      this.camera.near = 1.8;
      this.camera.updateProjectionMatrix();
      this.resetCrashFx();
    } else if (screen === 'photo') {
      this.orbitYaw = Math.atan2(
        this.camera.position.x - this.flightState.position.x,
        this.camera.position.z - this.flightState.position.z
      );
      this.orbitPitch = 0.18;
      this.orbitDist = Math.max(16, this.currentAircraft.physics.chaseDist * 0.95);
    } else if (screen === 'flying') {
      this.audio.unlock();
      if (this.builtAircraft) {
        this.builtAircraft.cockpitFrame.visible = this.cameraMode === 'cockpit';
      }
    }
  }

  public setTimeOfDay(tod: TimeOfDay): void {
    this.timeOfDay = tod;
    this.applyTimeOfDay(tod);
  }

  public setMapStyle(style: MapStyle): void {
    this.mapStyle = style;
    this.world.applyMapStyle(style);
    this.applyTimeOfDay(this.timeOfDay);
  }

  private applyTimeOfDay(tod: TimeOfDay): void {
    const preset = TIME_PRESETS[tod];
    const isCartoon = this.mapStyle === 'cartoon';
    this.world.applyTimeOfDay(tod);
    const fogCol = isCartoon && tod !== 'night' ? '#b8ebff' : preset.fogColor;
    const fogDen = isCartoon ? preset.fogDensity * 0.55 : preset.fogDensity;
    this.scene.fog = new THREE.FogExp2(fogCol, fogDen);
    this.scene.background = new THREE.Color(fogCol);

    this.sunLight.color.set(isCartoon && tod !== 'night' ? '#fff7d6' : preset.sunColor);
    this.sunLight.intensity = isCartoon ? Math.max(2.25, preset.sunIntensity) : preset.sunIntensity;
    this.hemiLight.color.set(isCartoon && tod !== 'night' ? '#8ce0ff' : preset.hemiSky);
    this.hemiLight.groundColor.set(isCartoon && tod !== 'night' ? '#58e37a' : preset.hemiGround);
    this.hemiLight.intensity = isCartoon ? 1.22 : preset.hemiIntensity;
    this.rimLight.intensity = tod === 'night' ? 0.9 : isCartoon ? 0.75 : 0.45;
    this.renderer.toneMappingExposure =
      (isCartoon ? 1.16 : preset.exposure) * (this.screen === 'photo' ? this.photoSettings.exposure : 1);
  }

  public setAircraft(id: string): void {
    this.currentAircraft = getAircraftById(id);
    this.rebuildAircraftMesh(this.currentAircraft);
    if (this.screen === 'hangar') {
      this.orbitDist = this.getHangarOrbitDist(this.currentAircraft);
    } else {
      const start = START_LOCATIONS.find((s) => s.id === this.startLocationId) ?? START_LOCATIONS[0];
      this.flightState = createInitialFlightState(start, this.currentAircraft);
    }
  }

  public setStartLocation(id: StartLocationId): void {
    this.startLocationId = id;
  }

  public launchFlight(startId?: StartLocationId): void {
    this.audio.unlock();
    if (startId) this.startLocationId = startId;
    const start = START_LOCATIONS.find((s) => s.id === this.startLocationId) ?? START_LOCATIONS[0];
    this.flightState = createInitialFlightState(start, this.currentAircraft);
    this.resetCrashFx();
    this.resetTrails();
    this.cameraMode = 'chase';
    this.camera.near = 1.8;
    this.camera.updateProjectionMatrix();
    this.screen = 'flying';
    if (this.builtAircraft) {
      this.builtAircraft.cockpitFrame.visible = false;
      this.builtAircraft.gearGroup.visible = this.flightState.gearDown;
    }
    this.playerRoot.visible = true;
    this.snapChaseCamera();
    this.showToast(`${start.name} · ${this.currentAircraft.name}`);
  }

  public teleportTo(startId: StartLocationId): void {
    this.startLocationId = startId;
    const start = START_LOCATIONS.find((s) => s.id === startId) ?? START_LOCATIONS[0];
    this.flightState = createInitialFlightState(start, this.currentAircraft);
    this.resetCrashFx();
    this.resetTrails();
    this.playerRoot.visible = true;
    this.snapChaseCamera();
    this.showToast(`Relocated to ${start.name}`);
  }

  public teleportToCoords(x: number, z: number, headingDeg = 0, label?: string): void {
    const safeAlt = Math.max(210, this.flightState.position.y);
    const customStart = {
      id: this.startLocationId,
      name: label || getDistrictName(x, z),
      subtitle: '',
      position: [x, safeAlt, z] as [number, number, number],
      headingDeg,
      initialSpeedKts: this.currentAircraft.physics.cruiseSpeedKts,
      onGround: false,
    };
    this.flightState = createInitialFlightState(customStart, this.currentAircraft);
    this.resetCrashFx();
    this.resetTrails();
    this.playerRoot.visible = true;
    if (this.builtAircraft) {
      this.builtAircraft.gearGroup.visible = false;
    }
    this.snapChaseCamera();
    this.showToast(`Warped to ${customStart.name}`);
  }

  private resetCrashFx(): void {
    this.crashGroup.visible = false;
    this.crashTimer = 0;
    this.crashLight.intensity = 0;
    this.crashShockwave.visible = false;
  }

  public triggerRemoteExplosion(x: number, y: number, z: number, isWater: boolean): void {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const fire = new THREE.Mesh(
      new THREE.SphereGeometry(1, 14, 10),
      new THREE.MeshBasicMaterial({
        color: isWater ? '#b8e8ff' : '#ff6b1a',
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const ringGeo = new THREE.RingGeometry(0.7, 1.0, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: isWater ? '#e6f7ff' : '#ffcf8a',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    group.add(fire, ring);
    this.scene.add(group);
    this.remoteExplosions.push({ group, fire, ring, age: 0, isWater });
    if (this.flightState.position.distanceTo(group.position) < 950) {
      this.audio.playCrashExplosion(isWater);
    }
  }

  private triggerCrashFx(pos: THREE.Vector3, isWater: boolean): void {
    this.crashPos.copy(pos);
    this.crashIsWater = isWater;
    this.crashTimer = 0.001;
    this.crashGroup.position.copy(pos);
    this.crashGroup.visible = true;

    const fireMat = this.crashFireOuter.material as THREE.MeshBasicMaterial;
    const coreMat = this.crashFireCore.material as THREE.MeshBasicMaterial;
    const shockMat = this.crashShockwave.material as THREE.MeshBasicMaterial;
    fireMat.color.set(isWater ? '#b8e8ff' : '#ff5e12');
    fireMat.opacity = isWater ? 0.78 : 0.96;
    coreMat.color.set(isWater ? '#ffffff' : '#fff5ca');
    coreMat.opacity = isWater ? 0.9 : 1.0;
    shockMat.color.set(isWater ? '#e2f5ff' : '#ffd28e');
    shockMat.opacity = 0.92;
    this.crashShockwave.visible = true;
    this.crashShockwave.scale.setScalar(2);
    this.crashLight.intensity = isWater ? 0 : 22;

    for (let i = 0; i < this.crashSmoke.length; i++) {
      const s = this.crashSmoke[i];
      const mat = s.mesh.material as THREE.MeshStandardMaterial;
      mat.color.set(isWater ? '#dceef7' : i % 3 === 0 ? '#4d2212' : '#181a1f');
      mat.opacity = 0.86;
      s.mesh.position.set((Math.random() - 0.5) * 8, 1 + Math.random() * 5, (Math.random() - 0.5) * 8);
      s.vel.set((Math.random() - 0.5) * 18, 10 + Math.random() * 24, (Math.random() - 0.5) * 18);
      s.age = -i * 0.045;
    }

    for (let i = 0; i < this.crashDebris.length; i++) {
      const d = this.crashDebris[i];
      d.mesh.position.set((Math.random() - 0.5) * 4, 1.5, (Math.random() - 0.5) * 4);
      const ang = Math.random() * Math.PI * 2;
      const spd = 20 + Math.random() * 48;
      d.vel.set(Math.cos(ang) * spd, 18 + Math.random() * 34, Math.sin(ang) * spd);
      d.rotVel.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16);
      d.mesh.scale.setScalar(0.65 + Math.random() * 1.35);
    }

    this.audio.playCrashExplosion(isWater);
  }

  private updateCrashFx(dt: number): void {
    if (!this.crashGroup.visible) return;
    this.crashTimer += dt;
    const t = this.crashTimer;

    // Expanding shockwave blast ring + multi-stage fireball flash
    if (t < 2.2) {
      const p = t / 2.2;
      const radius = this.crashIsWater ? 8 + p * 34 : 6 + Math.sin(p * Math.PI * 0.6) * 32;
      this.crashFireOuter.visible = true;
      this.crashFireCore.visible = true;
      this.crashFireOuter.scale.setScalar(radius);
      this.crashFireCore.scale.setScalar(radius * 0.56);
      (this.crashFireOuter.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - p) * (this.crashIsWater ? 0.68 : 0.94));
      (this.crashFireCore.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - p * 1.45);
      this.crashLight.intensity = this.crashIsWater ? 0 : Math.max(0, (1 - p) * 24);

      this.crashShockwave.visible = true;
      this.crashShockwave.scale.setScalar(6 + p * 74);
      (this.crashShockwave.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - p * 1.35) * 0.85);
    } else {
      this.crashFireOuter.visible = false;
      this.crashFireCore.visible = false;
      this.crashShockwave.visible = false;
      this.crashLight.intensity = 0;
    }

    // Billowing rising smoke plume / ocean spray
    for (let i = 0; i < this.crashSmoke.length; i++) {
      const s = this.crashSmoke[i];
      s.age += dt;
      if (s.age < 0) {
        s.mesh.visible = false;
        continue;
      }
      s.mesh.visible = true;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.vel.x *= 1 - dt * 0.42;
      s.vel.z *= 1 - dt * 0.42;
      const sc = Math.min(s.maxScale, 2.5 + s.age * 5.2);
      s.mesh.scale.setScalar(sc);
      const fade = Math.max(0.08, 0.82 - s.age * 0.08);
      (s.mesh.material as THREE.MeshStandardMaterial).opacity = this.crashIsWater ? Math.max(0, 0.58 - s.age * 0.14) : fade;
      if (s.mesh.position.y > 110 && !this.crashIsWater) {
        s.mesh.position.set((Math.random() - 0.5) * 6, 1.5, (Math.random() - 0.5) * 6);
        s.age = 0;
      }
    }

    // Tumbling ballistic debris shards with ground bounce
    for (let i = 0; i < this.crashDebris.length; i++) {
      const d = this.crashDebris[i];
      d.vel.y -= 34 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rotVel.x * dt;
      d.mesh.rotation.y += d.rotVel.y * dt;
      d.mesh.rotation.z += d.rotVel.z * dt;
      if (this.crashPos.y + d.mesh.position.y < 1.2) {
        d.mesh.position.y = 1.2 - this.crashPos.y;
        d.vel.y *= -0.34;
        d.vel.x *= 0.65;
        d.vel.z *= 0.65;
      }
    }

    // Intense decaying impact camera shake + slow cinematic orbit around wreckage
    const shake = Math.max(0, 1 - t * 1.15) * 5.2;
    const orbitA = 0.65 + t * 0.24;
    const dist = 46 + Math.min(38, t * 10);
    const camX = this.crashPos.x + Math.cos(orbitA) * dist + (Math.random() - 0.5) * shake;
    const camY = Math.max(8, this.crashPos.y + 18 + Math.min(20, t * 4)) + (Math.random() - 0.5) * shake;
    const camZ = this.crashPos.z + Math.sin(orbitA) * dist + (Math.random() - 0.5) * shake;
    this.camera.position.lerp(_vecA.set(camX, camY, camZ), 1 - Math.exp(-5.0 * dt));
    this.camera.lookAt(this.crashPos.x, Math.max(3, this.crashPos.y + 5), this.crashPos.z);
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.camera.near = mode === 'cockpit' ? 0.35 : 1.8;
    this.camera.updateProjectionMatrix();
    if (this.builtAircraft) {
      this.builtAircraft.cockpitFrame.visible = this.screen === 'flying' && mode === 'cockpit';
    }
    if (mode === 'flyby') {
      this.flybyTimer = 0;
      this.placeFlybyAnchor();
    } else if (mode === 'orbit') {
      this.orbitDist = this.currentAircraft.physics.chaseDist * 1.15;
    }
    this.showToast(
      mode === 'chase'
        ? 'Chase Camera'
        : mode === 'cockpit'
        ? 'Cockpit View'
        : mode === 'flyby'
        ? 'Flyby Camera'
        : 'Orbit Camera'
    );
  }

  public cycleCameraMode(): void {
    const order: CameraMode[] = ['chase', 'cockpit', 'flyby', 'orbit'];
    const idx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.setCameraMode(order[idx]);
  }

  public setThrottle(val: number): void {
    this.flightState.throttle = THREE.MathUtils.clamp(val, 0, 1);
  }

  public toggleGear(): void {
    if (this.flightState.onGround) {
      this.showToast('Gear locked on ground');
      return;
    }
    this.flightState.gearDown = !this.flightState.gearDown;
    if (this.builtAircraft) this.builtAircraft.gearGroup.visible = this.flightState.gearDown;
    this.showToast(this.flightState.gearDown ? 'Landing Gear Down' : 'Landing Gear Retracted');
  }

  public setAfterburnerHold(active: boolean): void {
    if (active) this.keys.add('Space');
    else this.keys.delete('Space');
  }

  public setAirbrakeHold(active: boolean): void {
    if (active) this.keys.add('KeyB');
    else this.keys.delete('KeyB');
  }

  public setVirtualSteer(pitch: number, roll: number, active: boolean): void {
    this.virtualPitch = pitch;
    this.virtualRoll = roll;
    this.touchSteerActive = active;
  }

  public setVirtualControls(opts: {
    pitch: number;
    roll: number;
    yaw?: number;
    active: boolean;
    afterburner?: boolean;
    airbrake?: boolean;
  }): void {
    this.virtualPitch = opts.pitch;
    this.virtualRoll = opts.roll;
    this.virtualYaw = opts.yaw ?? 0;
    this.touchSteerActive = opts.active;
    if (opts.afterburner !== undefined) this.setAfterburnerHold(opts.afterburner);
    if (opts.airbrake !== undefined) this.setAirbrakeHold(opts.airbrake);
  }

  public setMultiplayerMeta(onlineCount: number, connected: boolean): void {
    this.onlineCount = onlineCount;
    this.mpConnected = connected;
  }

  public getLocalNetworkState() {
    const rawHdg = THREE.MathUtils.radToDeg(-this.flightState.yaw);
    return {
      x: this.flightState.position.x,
      y: this.flightState.position.y,
      z: this.flightState.position.z,
      qx: this.flightState.quaternion.x,
      qy: this.flightState.quaternion.y,
      qz: this.flightState.quaternion.z,
      qw: this.flightState.quaternion.w,
      speedKts: Math.round(this.flightState.speedUnits * UNITS_TO_KTS),
      headingDeg: ((Math.round(rawHdg) % 360) + 360) % 360,
      afterburner: this.flightState.afterburner,
      gearDown: this.flightState.gearDown,
      crashed: this.flightState.crashed,
    };
  }

  public syncRemotePlayers(players: RemotePlayerSnapshot[]): void {
    const activeIds = new Set<string>();
    for (const p of players) {
      activeIds.add(p.id);
      const existing = this.remoteMeshes.get(p.id);
      if (!existing || existing.aircraftId !== p.aircraftId) {
        if (existing) {
          this.scene.remove(existing.group);
          existing.group.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.geometry.dispose();
              if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
              else obj.material.dispose();
            }
          });
        }
        const spec = getAircraftById(p.aircraftId);
        const kind =
          spec.aircraftClass === 'military' || spec.modelType === 'oryx'
            ? 'fighter'
            : spec.modelType === 'commuter' || spec.modelType === 'seaplane' || spec.modelType === 'stunt' || spec.modelType === 'mustang'
            ? 'regional'
            : 'airliner';
        const mesh = buildTrafficAircraft(kind, spec.livery.primary, spec.livery.secondary, spec.livery.accent, false);
        mesh.position.set(p.x, p.y, p.z);
        mesh.quaternion.set(p.qx, p.qy, p.qz, p.qw);
        this.scene.add(mesh);
        this.remoteMeshes.set(p.id, {
          group: mesh,
          aircraftId: p.aircraftId,
          snap: p,
          curPos: new THREE.Vector3(p.x, p.y, p.z),
          curQuat: new THREE.Quaternion(p.qx, p.qy, p.qz, p.qw),
          tgtPos: new THREE.Vector3(p.x, p.y, p.z),
          tgtQuat: new THREE.Quaternion(p.qx, p.qy, p.qz, p.qw),
        });
      } else {
        existing.snap = p;
        existing.tgtPos.set(p.x, p.y, p.z);
        existing.tgtQuat.set(p.qx, p.qy, p.qz, p.qw);
        existing.group.visible = !p.crashed;
      }
    }
    for (const [id, entry] of this.remoteMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.group);
        entry.group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
            else obj.material.dispose();
          }
        });
        this.remoteMeshes.delete(id);
      }
    }
  }

  public setPhotoSettings(settings: PhotoSettings): void {
    this.photoSettings = { ...settings };
    if (this.screen === 'photo') {
      this.camera.fov = settings.fov;
      this.camera.updateProjectionMatrix();
      this.renderer.toneMappingExposure = TIME_PRESETS[this.timeOfDay].exposure * settings.exposure;
    }
  }

  public captureScreenshot(): void {
    this.audio.unlock();
    this.audio.playCameraShutter();
    // Render synchronously immediately before toDataURL so drawing buffer is guaranteed fresh
    this.renderer.render(this.scene, this.camera);
    const dataUrl = this.renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `skyward-qatar-${this.currentAircraft.id}-${this.timeOfDay}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    this.showToast('Aerial photograph saved');
  }

  public startChallenge(challengeId: string | null): void {
    this.clearChallengeRings();
    if (!challengeId) {
      this.activeChallenge = null;
      this.challengeRingIndex = 0;
      this.challengeElapsedSec = 0;
      this.challengeCompleted = false;
      this.showToast('Free Flight Mode');
      return;
    }
    const ch = FLIGHT_CHALLENGES.find((c) => c.id === challengeId) ?? null;
    if (!ch) return;
    this.activeChallenge = ch;
    this.challengeRingIndex = 0;
    this.challengeElapsedSec = 0;
    this.challengeCompleted = false;
    this.buildChallengeRings(ch);

    // Position aircraft smartly near the approach of the challenge
    if (ch.id === 'hamad_approach') {
      this.flightState = createInitialFlightState(
        {
          id: 'hamad_runway',
          name: 'Hamad Approach',
          subtitle: '',
          position: HAMAD_APPROACH_START,
          headingDeg: Math.round(HAMAD_RUNWAY.headingDeg),
          initialSpeedKts: 175,
          onGround: false,
        },
        this.currentAircraft
      );
      this.flightState.gearDown = true;
    } else if (ch.id === 'doha_skyline_tour') {
      this.teleportTo('corniche');
    } else if (ch.id === 'lusail_sprint') {
      this.teleportTo('west_bay');
    } else if (ch.id === 'world_cup_stadiums') {
      this.teleportToCoords(LANDMARKS.stadium974[0] + 240, LANDMARKS.stadium974[1] + 90, 260, 'Stadium 974');
    } else if (ch.id === 'west_bay_slalom') {
      this.teleportTo('corniche');
    }
    if (this.builtAircraft) this.builtAircraft.gearGroup.visible = this.flightState.gearDown;
    this.snapChaseCamera();
    this.showToast(`${ch.title} started`);
  }

  private clearChallengeRings(): void {
    for (const rg of this.ringMeshes) {
      this.scene.remove(rg);
      rg.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
    this.ringMeshes = [];
  }

  private buildChallengeRings(ch: FlightChallenge): void {
    ch.rings.forEach((r, idx) => {
      const rg = new THREE.Group();
      rg.position.set(...r.position);
      rg.rotation.y = -THREE.MathUtils.degToRad(r.headingDeg);

      const mainTorus = new THREE.Mesh(
        new THREE.TorusGeometry(r.radius, 1.85, 12, 48),
        new THREE.MeshBasicMaterial({
          color: idx === 0 ? '#f5b041' : '#58a6ff',
          transparent: true,
          opacity: idx === 0 ? 0.92 : 0.32,
        })
      );
      const innerTorus = new THREE.Mesh(
        new THREE.TorusGeometry(r.radius - 4.5, 0.55, 8, 48),
        new THREE.MeshBasicMaterial({
          color: '#fff4d6',
          transparent: true,
          opacity: idx === 0 ? 0.72 : 0.14,
        })
      );
      rg.add(mainTorus, innerTorus);
      this.ringMeshes.push(rg);
      this.scene.add(rg);
    });
  }

  private showToast(msg: string): void {
    this.lastToast = msg;
    this.toastKey++;
    this.toastTimer = 2.8;
  }

  private snapChaseCamera(): void {
    const p = this.currentAircraft.physics;
    _forward.set(0, 0, -1).applyQuaternion(this.flightState.quaternion);
    _up.set(0, 1, 0);
    this.camPosSmooth
      .copy(this.flightState.position)
      .addScaledVector(_forward, -p.chaseDist)
      .addScaledVector(_up, p.chaseHeight);
    this.camLookSmooth.copy(this.flightState.position).addScaledVector(_forward, 26);
    this.camera.position.copy(this.camPosSmooth);
    this.camera.lookAt(this.camLookSmooth);
  }

  private placeFlybyAnchor(): void {
    _forward.set(0, 0, -1).applyQuaternion(this.flightState.quaternion);
    _right.set(1, 0, 0).applyQuaternion(this.flightState.quaternion);
    this.flybyAnchor
      .copy(this.flightState.position)
      .addScaledVector(_forward, Math.max(120, this.flightState.speedUnits * 2.2))
      .addScaledVector(_right, this.currentAircraft.physics.chaseDist * 1.4);
    this.flybyAnchor.y = Math.max(18, this.flightState.position.y + 8);
  }

  private readInput(): FlightInput {
    let pitch = this.virtualPitch;
    let roll = this.virtualRoll;
    let yaw = this.virtualYaw;
    let throttleDelta = this.manualThrottleDelta;

    if (!this.touchSteerActive) {
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) pitch += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) pitch -= 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) roll -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) roll += 1;
    }
    if (this.keys.has('KeyQ')) yaw += 1;
    if (this.keys.has('KeyE')) yaw -= 1;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyR')) throttleDelta += 1;
    if (this.keys.has('ControlLeft') || this.keys.has('ControlRight') || this.keys.has('KeyF')) throttleDelta -= 1;

    return {
      pitch: THREE.MathUtils.clamp(pitch, -1, 1),
      roll: THREE.MathUtils.clamp(roll, -1, 1),
      yaw: THREE.MathUtils.clamp(yaw, -1, 1),
      throttleDelta: THREE.MathUtils.clamp(throttleDelta, -1, 1),
      afterburner: this.keys.has('Space'),
      airbrake: this.keys.has('KeyB'),
    };
  }

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(() => this.tick(), 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min((now - this.lastFrameMs) / 1000, 0.05);
    this.lastFrameMs = now;
    this.elapsedTime += dt;

    // Track FPS smoothly
    this.fpsAccum += dt;
    this.fpsSamples++;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsSamples / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsSamples = 0;
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.lastToast = null;
    }

    if (this.screen === 'menu' || this.screen === 'exited') {
      this.updateMenuCamera(dt);
      this.playerRoot.visible = false;
      this.contactShadow.visible = false;
      this.trails[0].line.visible = false;
      this.trails[1].line.visible = false;
    } else if (this.screen === 'hangar') {
      this.updateHangarShowcase(dt);
      this.playerRoot.visible = true;
      this.contactShadow.visible = true;
      this.trails[0].line.visible = false;
      this.trails[1].line.visible = false;
    } else if (this.screen === 'flying') {
      this.playerRoot.visible = true;
      this.trails[0].line.visible = true;
      this.trails[1].line.visible = true;
      this.updateFlight(dt);
    } else if (this.screen === 'photo') {
      this.playerRoot.visible = true;
      this.updatePhotoCamera(dt);
    } else if (this.screen === 'paused') {
      this.playerRoot.visible = true;
    }

    // Update Qatar dynamic world (water waves, sky stars, clouds, traffic, radar, strobes)
    this.world.update(this.elapsedTime, this.screen === 'paused' ? 0 : dt, this.camera.position);

    // Move directional key light shadow frustum with focus target
    const targetPos =
      this.screen === 'menu' || this.screen === 'exited'
        ? _vecA.set(LANDMARKS.westBayCenter[0], 38, LANDMARKS.westBayCenter[1])
        : this.playerRoot.position;
    const sunDir = TIME_PRESETS[this.timeOfDay].sunDir;
    this.sunLight.target.position.copy(targetPos);
    this.sunLight.position.set(
      targetPos.x + sunDir[0] * 600,
      targetPos.y + sunDir[1] * 600,
      targetPos.z + sunDir[2] * 600
    );

    // Audio engine update (quiet after crash)
    this.audio.updateFlight({
      active: this.screen === 'flying' && !this.flightState.crashed,
      throttle: this.flightState.throttle,
      speedKts: this.flightState.speedUnits * UNITS_TO_KTS,
      afterburner: this.flightState.afterburner,
      stalling: this.flightState.stalling,
      isProp: this.currentAircraft.physics.hasPropellers,
      isJet: this.currentAircraft.aircraftClass === 'military',
      dt,
    });

    this.renderer.render(this.scene, this.camera);

    // Push throttled telemetry snapshot (~18 Hz) to React UI
    this.telemetryTimer += dt;
    if (this.telemetryTimer >= 0.055) {
      this.telemetryTimer = 0;
      this.emitTelemetry();
    }

    this.scheduleNextTick();
  }

  private updateMenuCamera(dt: number): void {
    // Iconic postcard sweep across real Doha Bay facing Burj Doha, Tornado, Palm Towers & Sheraton
    const angle = 0.72 + Math.sin(this.elapsedTime * 0.085) * 0.36;
    const radius = 560 + Math.sin(this.elapsedTime * 0.14) * 55;
    const tx = LANDMARKS.westBayCenter[0] + Math.cos(angle) * radius;
    const tz = LANDMARKS.westBayCenter[1] + Math.sin(angle) * radius;
    const ty = 128 + Math.sin(this.elapsedTime * 0.18) * 18;

    this.camPosSmooth.x = THREE.MathUtils.damp(this.camPosSmooth.x, tx, 2.2, dt);
    this.camPosSmooth.y = THREE.MathUtils.damp(this.camPosSmooth.y, ty, 2.2, dt);
    this.camPosSmooth.z = THREE.MathUtils.damp(this.camPosSmooth.z, tz, 2.2, dt);

    this.camera.position.copy(this.camPosSmooth);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 50, 3, dt);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(LANDMARKS.westBayCenter[0], 42, LANDMARKS.westBayCenter[1]);
  }

  private updateHangarShowcase(dt: number): void {
    const p = this.currentAircraft.physics;
    this.playerRoot.position.set(this.hangarAnchor.x, HAMAD_RUNWAY.elevation + p.gearHeight * p.hangarScale, this.hangarAnchor.z);
    this.playerRoot.scale.setScalar(p.hangarScale);
    this.playerRoot.rotation.set(0, this.elapsedTime * 0.16, 0);

    this.contactShadow.position.set(this.hangarAnchor.x, HAMAD_RUNWAY.elevation + 0.18, this.hangarAnchor.z);
    const s = this.currentAircraft.aircraftClass === 'commercial' ? 1.55 : 1.05;
    this.contactShadow.scale.set(s, s, 1);

    if (this.builtAircraft) {
      this.builtAircraft.gearGroup.visible = true;
      this.builtAircraft.afterburners.forEach((ab) => (ab.visible = false));
      this.builtAircraft.propellers.forEach((prop) => (prop.rotation.z += dt * 4));
      (this.builtAircraft.vaporCone.material as THREE.MeshBasicMaterial).opacity = 0;
    }

    if (!this.dragActive) {
      this.orbitYaw += dt * 0.08;
    }
    const cx = this.hangarAnchor.x + Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
    const cy = this.hangarAnchor.y + Math.sin(this.orbitPitch) * this.orbitDist + 3.2;
    const cz = this.hangarAnchor.z + Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;

    this.camera.position.set(cx, Math.max(4, cy), cz);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 44, 4, dt);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.hangarAnchor.x, this.hangarAnchor.y + 1.8, this.hangarAnchor.z);
  }

  private updateFlight(dt: number): void {
    if (this.flightState.crashed) {
      this.playerRoot.visible = false;
      this.contactShadow.visible = false;
      this.updateCrashFx(dt);
      return;
    }

    const input = this.readInput();
    stepFlightPhysics(
      this.flightState,
      input,
      this.currentAircraft,
      dt,
      this.world.colliders,
      this.world.isOnLand
    );

    if (this.flightState.lastCrashEvent) {
      this.playerRoot.visible = false;
      this.contactShadow.visible = false;
      const reason = this.flightState.crashReason ?? 'ground';
      this.triggerCrashFx(this.flightState.position, reason === 'water');
      this.onCrash?.({
        x: this.flightState.position.x,
        y: this.flightState.position.y,
        z: this.flightState.position.z,
        reason,
      });
      this.emitTelemetry();
      return;
    }

    if (this.flightState.lastSonicBoomEvent) {
      this.audio.playSonicBoom();
      this.showToast('Mach 1.0 · Sonic Boom');
    }
    if (this.flightState.lastTouchdownEvent) {
      this.audio.playTouchdown();
      this.touchAndGoCount++;
      if (this.flightState.onGround) {
        this.showToast('Touchdown on Hamad 34R');
      }
    }

    this.playerRoot.scale.setScalar(1);
    this.playerRoot.position.copy(this.flightState.position);
    this.playerRoot.quaternion.copy(this.flightState.quaternion);

    // Subtle stall shudder
    if (this.flightState.stalling) {
      this.playerRoot.position.y += Math.sin(this.flightState.shudderPhase) * 0.25;
    }

    // Contact shadow tracks beneath aircraft when close to ground/runway
    const agl = this.flightState.position.y - this.currentAircraft.physics.gearHeight;
    if (agl < 45) {
      this.contactShadow.visible = true;
      this.contactShadow.position.set(this.flightState.position.x, HAMAD_RUNWAY.elevation + 0.15, this.flightState.position.z);
      const scale = (this.currentAircraft.aircraftClass === 'commercial' ? 2.2 : 1.1) * (1 + agl * 0.04);
      this.contactShadow.scale.set(scale, scale, 1);
      (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(0.55 - agl * 0.012, 0, 0.55);
    } else {
      this.contactShadow.visible = false;
    }

    // Animate propellers, afterburners, strobes & supersonic vapor cone
    if (this.builtAircraft) {
      const p = this.currentAircraft.physics;
      this.builtAircraft.gearGroup.visible = this.flightState.gearDown;
      if (this.builtAircraft.propellers.length > 0) {
        const spinRate = (p.hasPropellers ? 10 : 14) + this.flightState.throttle * (p.hasPropellers ? 42 : 52);
        this.builtAircraft.propellers.forEach((prop) => (prop.rotation.z += dt * spinRate));
      }
      if (p.hasAfterburner) {
        const abOn = this.flightState.afterburner || this.flightState.throttle > 0.88;
        this.builtAircraft.afterburners.forEach((ab) => {
          ab.visible = abOn;
          if (abOn) {
            const flicker = 0.86 + Math.sin(this.elapsedTime * 55) * 0.18;
            const lenScale = (this.flightState.afterburner ? 1.45 : 0.72) * flicker;
            ab.scale.set(1, 1, lenScale);
          }
        });
      }
      // Aviation strobe flash
      const strobeOn = Math.sin(this.elapsedTime * 9.5) > 0.82;
      this.builtAircraft.strobeLights.forEach((s) => (s.visible = strobeOn));

      // Supersonic Prandtl-Glauert vapor cone pulse!
      const vMat = this.builtAircraft.vaporCone.material as THREE.MeshBasicMaterial;
      vMat.opacity = this.flightState.sonicBoomTimer > 0
        ? Math.sin((this.flightState.sonicBoomTimer / 1.65) * Math.PI) * 0.52
        : 0;
    }

    // Wingtip vortex trails (visible during fast flight or tight banking turns)
    const speedKts = this.flightState.speedUnits * UNITS_TO_KTS;
    const p = this.currentAircraft.physics;
    if (speedKts > 150 && (Math.abs(this.flightState.roll) > 0.25 || this.flightState.afterburner || speedKts > 340)) {
      _vecA.set(-p.wingtipX, p.wingtipY, p.wingtipZ).applyQuaternion(this.flightState.quaternion).add(this.flightState.position);
      _vecB.set(p.wingtipX, p.wingtipY, p.wingtipZ).applyQuaternion(this.flightState.quaternion).add(this.flightState.position);
      this.pushTrailPoint(this.trails[0], _vecA);
      this.pushTrailPoint(this.trails[1], _vecB);
    }

    // Challenge ring checks
    if (this.activeChallenge && !this.challengeCompleted) {
      this.challengeElapsedSec += dt;
      const ring = this.activeChallenge.rings[this.challengeRingIndex];
      if (ring) {
        _vecC.set(...ring.position);
        const dist = this.flightState.position.distanceTo(_vecC);
        if (dist < ring.radius + 14) {
          this.challengeRingIndex++;
          const finished = this.challengeRingIndex >= this.activeChallenge.rings.length;
          this.audio.playCheckpointChime(finished);
          if (finished) {
            this.challengeCompleted = true;
            this.showToast(`${this.activeChallenge.title} Complete · ${this.challengeElapsedSec.toFixed(1)}s`);
            this.onChallengeComplete?.(this.activeChallenge.id, this.challengeElapsedSec);
          } else {
            this.showToast(`Gate ${this.challengeRingIndex}/${this.activeChallenge.rings.length} · ${ring.label}`);
          }
          // Update ring visuals
          this.ringMeshes.forEach((rg, idx) => {
            const outer = rg.children[0] as THREE.Mesh;
            const inner = rg.children[1] as THREE.Mesh;
            const oMat = outer.material as THREE.MeshBasicMaterial;
            const iMat = inner.material as THREE.MeshBasicMaterial;
            if (idx < this.challengeRingIndex) {
              oMat.color.set('#30d158');
              oMat.opacity = 0.25;
              iMat.opacity = 0.1;
            } else if (idx === this.challengeRingIndex) {
              oMat.color.set('#f5b041');
              oMat.opacity = 0.94;
              iMat.opacity = 0.72;
            } else {
              oMat.color.set('#58a6ff');
              oMat.opacity = 0.32;
              iMat.opacity = 0.14;
            }
          });
        }
      }
    }

    // Update remote multiplayer players & remote crash explosions
    const interpAlpha = 1 - Math.exp(-10 * dt);
    this.remoteMeshes.forEach((rm) => {
      rm.curPos.lerp(rm.tgtPos, interpAlpha);
      rm.curQuat.slerp(rm.tgtQuat, interpAlpha);
      rm.group.position.copy(rm.curPos);
      rm.group.quaternion.copy(rm.curQuat);
    });
    for (let i = this.remoteExplosions.length - 1; i >= 0; i--) {
      const ex = this.remoteExplosions[i];
      ex.age += dt;
      const p = ex.age / 2.2;
      if (p >= 1) {
        this.scene.remove(ex.group);
        ex.fire.geometry.dispose();
        (ex.fire.material as THREE.Material).dispose();
        ex.ring.geometry.dispose();
        (ex.ring.material as THREE.Material).dispose();
        this.remoteExplosions.splice(i, 1);
        continue;
      }
      ex.fire.scale.setScalar(6 + Math.sin(p * Math.PI * 0.6) * 28);
      (ex.fire.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - p);
      ex.ring.scale.setScalar(6 + p * 68);
      (ex.ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - p * 1.3);
    }

    // Notify on entering a new Qatar city/district area
    const curDistrict = getDistrictName(this.flightState.position.x, this.flightState.position.z);
    if (curDistrict !== this.lastDistrictName) {
      this.lastDistrictName = curDistrict;
      this.showToast(`Entered ${curDistrict}`);
    }

    // Update flight camera
    this.updateFlightCamera(dt, speedKts);
  }

  private updateFlightCamera(dt: number, speedKts: number): void {
    const p = this.currentAircraft.physics;
    const speedRatio = THREE.MathUtils.clamp(speedKts / p.maxSpeedKts, 0, 1.3);
    const targetFov =
      this.cameraMode === 'cockpit'
        ? 68 + speedRatio * 10
        : 58 + speedRatio * 16 + (this.flightState.afterburner ? 6 : 0);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 4.5, dt);
    this.camera.updateProjectionMatrix();

    if (this.cameraMode === 'chase') {
      _forward.set(0, 0, -1).applyQuaternion(this.flightState.quaternion);
      _up.set(0, 1, 0).applyQuaternion(this.flightState.quaternion);
      // GTA-style grounded horizon bias with heroic tail-chase perspective
      _up.lerp(THREE.Object3D.DEFAULT_UP, 0.58).normalize();

      const boostPull = this.flightState.afterburner ? 5.0 : speedRatio * 2.4;
      const pullBack = p.chaseDist + boostPull;
      _vecA
        .copy(this.flightState.position)
        .addScaledVector(_forward, -pullBack)
        .addScaledVector(_up, p.chaseHeight);

      this.camPosSmooth.lerp(_vecA, 1 - Math.exp(-10.5 * dt));
      _vecB.copy(this.flightState.position).addScaledVector(_forward, 34);
      this.camLookSmooth.lerp(_vecB, 1 - Math.exp(-13.5 * dt));

      this.camera.position.copy(this.camPosSmooth);
      // Subtle supersonic airframe vibration when punching past Mach or on boost
      if (this.flightState.afterburner && speedKts > 420) {
        this.camera.position.x += Math.sin(this.elapsedTime * 47) * 0.06;
        this.camera.position.y += Math.cos(this.elapsedTime * 53) * 0.06;
      }
      this.camera.position.y = Math.max(2.6, this.camera.position.y);
      this.camera.lookAt(this.camLookSmooth);

      // Crisp camera bank follow for dynamic turns
      const bankTilt = this.flightState.roll * 0.18;
      _quatA.setFromAxisAngle(_vecC.set(0, 0, 1), bankTilt);
      this.camera.quaternion.multiply(_quatA);
    } else if (this.cameraMode === 'cockpit') {
      _vecA.set(...p.cockpitOffset).applyQuaternion(this.flightState.quaternion).add(this.flightState.position);
      this.camera.position.copy(_vecA);
      this.camera.quaternion.copy(this.flightState.quaternion);
    } else if (this.cameraMode === 'flyby') {
      this.flybyTimer += dt;
      if (this.flybyTimer > 5.5 || this.camera.position.distanceTo(this.flightState.position) > 420) {
        this.flybyTimer = 0;
        this.placeFlybyAnchor();
      }
      this.camera.position.copy(this.flybyAnchor);
      this.camera.lookAt(this.flightState.position);
    } else if (this.cameraMode === 'orbit') {
      const cx = this.flightState.position.x + Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
      const cy = this.flightState.position.y + Math.sin(this.orbitPitch) * this.orbitDist;
      const cz = this.flightState.position.z + Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
      this.camera.position.set(cx, Math.max(3, cy), cz);
      this.camera.lookAt(this.flightState.position);
    }
  }

  private updatePhotoCamera(dt: number): void {
    const cx = this.flightState.position.x + Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
    const cy = this.flightState.position.y + Math.sin(this.orbitPitch) * this.orbitDist;
    const cz = this.flightState.position.z + Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, cx, 8, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, Math.max(3, cy), 8, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, cz, 8, dt);
    this.camera.lookAt(this.flightState.position);
    if (this.photoSettings.rollDeg !== 0) {
      _quatA.setFromAxisAngle(_vecC.set(0, 0, 1), THREE.MathUtils.degToRad(this.photoSettings.rollDeg));
      this.camera.quaternion.multiply(_quatA);
    }
  }

  private computeNextRingMarker(): ScreenMarker | null {
    if (!this.activeChallenge || this.challengeCompleted) return null;
    const ring = this.activeChallenge.rings[this.challengeRingIndex];
    if (!ring) return null;

    _proj.set(...ring.position);
    const distUnits = this.flightState.position.distanceTo(_proj);
    _proj.project(this.camera);

    const onScreen = _proj.z < 1 && _proj.x >= -0.96 && _proj.x <= 0.96 && _proj.y >= -0.94 && _proj.y <= 0.94;
    let x = (_proj.x + 1) * 0.5;
    let y = (-_proj.y + 1) * 0.5;

    if (_proj.z > 1) {
      x = 1 - x;
      y = 0.92;
    }
    x = THREE.MathUtils.clamp(x, 0.05, 0.95);
    y = THREE.MathUtils.clamp(y, 0.08, 0.92);

    return {
      x,
      y,
      visible: true,
      onScreen,
      distanceM: Math.round(distUnits * 2),
      label: ring.label,
    };
  }

  private computeNearbyLandmarks(): NearbyLandmarkMarker[] {
    if (this.screen !== 'flying') return [];
    const candidates: NearbyLandmarkMarker[] = [];
    for (const poi of LANDMARK_POIS) {
      _proj.set(poi.x, poi.y, poi.z);
      const distUnits = this.flightState.position.distanceTo(_proj);
      if (distUnits > 980 || distUnits < 18) continue;
      _proj.project(this.camera);
      if (_proj.z >= 1 || _proj.x < -0.92 || _proj.x > 0.92 || _proj.y < -0.85 || _proj.y > 0.85) continue;
      candidates.push({
        id: poi.id,
        name: poi.name,
        category: poi.category,
        x: (_proj.x + 1) * 0.5,
        y: (-_proj.y + 1) * 0.5,
        distanceM: Math.round(distUnits * 3),
      });
    }
    candidates.sort((a, b) => a.distanceM - b.distanceM);
    return candidates.slice(0, 5);
  }

  private computeRemotePlayerMarkers(): RemotePlayerMarker[] {
    const out: RemotePlayerMarker[] = [];
    this.remoteMeshes.forEach((rm) => {
      const distUnits = this.flightState.position.distanceTo(rm.curPos);
      _proj.set(rm.curPos.x, rm.curPos.y + 6, rm.curPos.z);
      _proj.project(this.camera);
      const visible =
        !rm.snap.crashed &&
        _proj.z < 1 &&
        _proj.x >= -0.95 &&
        _proj.x <= 0.95 &&
        _proj.y >= -0.92 &&
        _proj.y <= 0.92;
      out.push({
        id: rm.snap.id,
        callsign: rm.snap.callsign,
        aircraftId: rm.snap.aircraftId,
        x: rm.curPos.x,
        z: rm.curPos.z,
        headingDeg: rm.snap.headingDeg,
        speedKts: rm.snap.speedKts,
        screenX: (_proj.x + 1) * 0.5,
        screenY: (-_proj.y + 1) * 0.5,
        screenVisible: visible,
        distanceM: Math.round(distUnits * 3),
      });
    });
    return out;
  }

  private emitTelemetry(): void {
    const speedKts = Math.round(this.flightState.speedUnits * UNITS_TO_KTS);
    const mach = (this.flightState.speedUnits * UNITS_TO_KTS) / MACH_KTS;
    const altFt = Math.max(0, Math.round(this.flightState.position.y * UNITS_TO_FT));
    const aglFt = Math.max(
      0,
      Math.round((this.flightState.position.y - this.currentAircraft.physics.gearHeight - HAMAD_RUNWAY.elevation) * UNITS_TO_FT)
    );
    // Convert Three.js yaw back to compass heading (0=N, 90=E, 180=S, 270=W)
    const rawHdg = THREE.MathUtils.radToDeg(-this.flightState.yaw);
    const headingDeg = ((Math.round(rawHdg) % 360) + 360) % 360;

    this.onTelemetry({
      speedKts,
      mach,
      altitudeFt: altFt,
      aglFt,
      headingDeg,
      pitchDeg: Math.round(THREE.MathUtils.radToDeg(this.flightState.pitch)),
      rollDeg: Math.round(THREE.MathUtils.radToDeg(this.flightState.roll)),
      verticalSpeedFpm: Math.round(this.flightState.verticalSpeedFpm),
      throttle: this.flightState.throttle,
      afterburner: this.flightState.afterburner,
      gearDown: this.flightState.gearDown,
      airbrake: this.flightState.airbrake,
      onGround: this.flightState.onGround,
      stalling: this.flightState.stalling,
      crashed: this.flightState.crashed,
      crashReason: this.flightState.crashReason,
      crashTargetName: this.flightState.crashTargetName,
      crashSpeedKts: this.flightState.crashSpeedKts,
      sonicBoomTimer: this.flightState.sonicBoomTimer,
      districtName: getDistrictName(this.flightState.position.x, this.flightState.position.z),
      gForce: Number(this.flightState.gForce.toFixed(1)),
      activeChallengeId: this.activeChallenge?.id ?? null,
      challengeRingIndex: this.challengeRingIndex,
      challengeTotalRings: this.activeChallenge?.rings.length ?? 0,
      challengeElapsedSec: this.challengeElapsedSec,
      challengeCompleted: this.challengeCompleted,
      touchAndGoCount: this.touchAndGoCount,
      nextRingMarker: this.computeNextRingMarker(),
      lastToast: this.lastToast,
      toastKey: this.toastKey,
      photoFilter: this.photoSettings.filter,
      cameraMode: this.cameraMode,
      fps: this.currentFps,
      worldX: this.flightState.position.x,
      worldZ: this.flightState.position.z,
      trafficPlanes: this.world.getTrafficSnapshot(),
      nearbyLandmarks: this.computeNearbyLandmarks(),
      remotePlayers: this.computeRemotePlayerMarkers(),
      onlineCount: this.onlineCount,
      mpConnected: this.mpConnected,
    });
  }

  private handleResize(): void {
    const w = this.mount.clientWidth || window.innerWidth;
    const h = Math.max(1, this.mount.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);
    if (this.screen === 'flying' && !this.flightState.crashed) {
      if (e.code === 'KeyG' && !e.repeat) this.toggleGear();
      if (e.code === 'KeyC' && !e.repeat) this.cycleCameraMode();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private handlePointerDown(e: PointerEvent): void {
    if (this.screen === 'hangar' || this.screen === 'photo' || (this.screen === 'flying' && this.cameraMode === 'orbit')) {
      this.dragActive = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.dragActive) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.orbitYaw -= dx * 0.0065;
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.005, -0.35, 1.25);
  }

  private handlePointerUp(): void {
    this.dragActive = false;
  }

  private handleWheel(e: WheelEvent): void {
    if (this.screen === 'hangar' || this.screen === 'photo' || (this.screen === 'flying' && this.cameraMode === 'orbit')) {
      this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + e.deltaY * 0.03, 12, 95);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResizeBound);
    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDownBound);
    window.removeEventListener('pointermove', this.handlePointerMoveBound);
    window.removeEventListener('pointerup', this.handlePointerUpBound);
    window.removeEventListener('pointercancel', this.handlePointerUpBound);
    dom.removeEventListener('wheel', this.handleWheelBound);
    dom.removeEventListener('webglcontextlost', this.handleContextLostBound);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestoredBound);

    this.clearChallengeRings();
    this.builtAircraft?.dispose();
    this.crashGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    this.world.dispose();
    this.textures.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.mount) {
      this.mount.removeChild(dom);
    }
  }
}
