export type AppScreen = 'menu' | 'hangar' | 'flying' | 'photo' | 'paused' | 'exited';

export type TimeOfDay = 'dawn' | 'noon' | 'dusk' | 'night';

export type MapStyle = 'realistic' | 'cartoon';

export type AircraftClass = 'military' | 'commercial' | 'special';

export type CameraMode = 'chase' | 'cockpit' | 'flyby' | 'orbit';

export type PhotoFilter = 'natural' | 'golden' | 'crisp' | 'mono';

export type StartLocationId =
  | 'hamad_runway'
  | 'west_bay'
  | 'lusail'
  | 'place_vendome'
  | 'the_pearl'
  | 'corniche'
  | 'villaggio'
  | 'mall_of_qatar';

export interface AircraftPhysicsConfig {
  /** Base forward acceleration (world units/s^2) at 100% throttle */
  thrust: number;
  /** Multiplier applied when afterburner/boost is active */
  afterburnerMult: number;
  /** Minimum stall speed in knots (below this airborne lift drops sharply) */
  stallSpeedKts: number;
  /** Cruise speed in knots */
  cruiseSpeedKts: number;
  /** Maximum speed in knots (without boost) */
  maxSpeedKts: number;
  /** Maximum speed with afterburner/boost */
  boostMaxSpeedKts: number;
  /** Quadratic drag factor */
  dragCoeff: number;
  /** Lift responsiveness */
  liftCoeff: number;
  /** Maximum pitch rate in rad/s */
  pitchRate: number;
  /** Maximum roll rate in rad/s */
  rollRate: number;
  /** Maximum yaw rate in rad/s */
  yawRate: number;
  /** Angular damping / inertia (lower = heavier airliner feel) */
  controlResponsiveness: number;
  /** Auto-leveling strength when roll input is neutral */
  autoLevelRate: number;
  /** How strongly banking automatically turns heading */
  bankTurnFactor: number;
  /** Altitude ceiling in world units */
  ceilingUnits: number;
  /** Vertical offset from aircraft origin to landing gear contact point */
  gearHeight: number;
  /** Minimum speed for safe takeoff rotation */
  takeoffSpeedKts: number;
  /** Whether aircraft supports supersonic boom effects */
  supersonicCapable: boolean;
  /** Whether aircraft has spinning front propellers */
  hasPropellers: boolean;
  /** Whether aircraft has dramatic afterburner flames */
  hasAfterburner: boolean;
  /** Camera chase offset behind aircraft */
  chaseDist: number;
  chaseHeight: number;
  /** Cockpit camera eye position in local aircraft coords */
  cockpitOffset: [number, number, number];
  /** Scale multiplier when viewed in Hangar */
  hangarScale: number;
  /** Wingtip vortex X offset */
  wingtipX: number;
  wingtipY: number;
  wingtipZ: number;
}

export interface AircraftSpec {
  id: string;
  name: string;
  manufacturer: string;
  aircraftClass: AircraftClass;
  classLabel: string;
  tagline: string;
  role: string;
  modelType:
    | 'typhoon'
    | 'falcon'
    | 'eagle'
    | 'lightning'
    | 'su57'
    | 'a350'
    | 'a380'
    | 'dreamliner'
    | 'b777'
    | 'commuter'
    | 'vip_jet'
    | 'oryx'
    | 'seaplane'
    | 'concorde'
    | 'stunt'
    | 'mustang';
  livery: {
    primary: string;
    secondary: string;
    accent: string;
    canopy: string;
    afterburner: string;
  };
  stats: {
    speed: number; // 0-100 display bar
    climb: number;
    agility: number;
    range: number;
  };
  specs: {
    topSpeed: string;
    ceiling: string;
    climbRate: string;
    wingspan: string;
  };
  physics: AircraftPhysicsConfig;
}

export interface StartLocation {
  id: StartLocationId;
  name: string;
  subtitle: string;
  position: [number, number, number];
  headingDeg: number; // 0 = North (-Z), 90 = East (+X)
  initialSpeedKts: number;
  onGround: boolean;
}

export interface WaypointRing {
  id: string;
  label: string;
  position: [number, number, number];
  radius: number;
  headingDeg: number;
}

export interface FlightChallenge {
  id: string;
  title: string;
  subtitle: string;
  type: 'flyover' | 'touch_and_go' | 'canyon';
  rings: WaypointRing[];
  recommendedClass?: AircraftClass;
}

export interface ScreenMarker {
  x: number; // 0..1 viewport X
  y: number; // 0..1 viewport Y
  visible: boolean;
  onScreen: boolean;
  distanceM: number;
  label: string;
}

export type CrashReason = 'building' | 'ground' | 'water';

export interface TelemetrySnapshot {
  speedKts: number;
  mach: number;
  altitudeFt: number;
  aglFt: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  verticalSpeedFpm: number;
  throttle: number; // 0..1
  afterburner: boolean;
  gearDown: boolean;
  airbrake: boolean;
  onGround: boolean;
  stalling: boolean;
  crashed: boolean;
  crashReason: CrashReason | null;
  crashTargetName: string | null;
  crashSpeedKts: number;
  sonicBoomTimer: number;
  districtName: string;
  gForce: number;
  activeChallengeId: string | null;
  challengeRingIndex: number;
  challengeTotalRings: number;
  challengeElapsedSec: number;
  challengeCompleted: boolean;
  touchAndGoCount: number;
  nextRingMarker: ScreenMarker | null;
  lastToast: string | null;
  toastKey: number;
  photoFilter: PhotoFilter;
  cameraMode: CameraMode;
  fps: number;
  worldX: number;
  worldZ: number;
  trafficPlanes: TrafficPlaneMarker[];
  nearbyLandmarks: NearbyLandmarkMarker[];
  remotePlayers: RemotePlayerMarker[];
  onlineCount: number;
  mpConnected: boolean;
}

export interface NearbyLandmarkMarker {
  id: string;
  name: string;
  category: 'stadium' | 'tower' | 'landmark' | 'mall' | 'airport' | 'island' | 'city';
  x: number; // 0..1 viewport X
  y: number; // 0..1 viewport Y
  distanceM: number;
}

export interface RemotePlayerSnapshot {
  id: string;
  callsign: string;
  aircraftId: string;
  room: string;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  speedKts: number;
  headingDeg: number;
  afterburner: boolean;
  gearDown: boolean;
  crashed: boolean;
  updatedAt: number;
}

export interface RemotePlayerMarker {
  id: string;
  callsign: string;
  aircraftId: string;
  x: number;
  z: number;
  headingDeg: number;
  speedKts: number;
  screenX: number;
  screenY: number;
  screenVisible: boolean;
  distanceM: number;
}

export interface TrafficPlaneMarker {
  x: number;
  z: number;
  headingDeg: number;
  kind: 'airliner' | 'fighter' | 'regional';
}

export interface PhotoSettings {
  fov: number; // 24..100
  rollDeg: number; // -25..25
  filter: PhotoFilter;
  hideUi: boolean;
  exposure: number; // 0.7..1.5
}

export interface BestRecord {
  challengeId: string;
  bestTimeSec: number;
}
