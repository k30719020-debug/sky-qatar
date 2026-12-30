import * as THREE from 'three';
import type { AircraftSpec, CrashReason, StartLocation } from '../types';
import { HAMAD_RUNWAY, HAMAD_RUNWAY_L, type RunwayDef } from '../data/world';
import type { BuildingCollider } from './qatarWorld';

export interface FlightInput {
  pitch: number; // -1 (nose down) .. +1 (nose up)
  roll: number; // -1 (bank left) .. +1 (bank right)
  yaw: number; // -1 (rudder left) .. +1 (rudder right)
  throttleDelta: number; // -1..+1 continuous change
  afterburner: boolean;
  airbrake: boolean;
}

export interface FlightState {
  position: THREE.Vector3;
  yaw: number; // radians, 0 = North (-Z), positive = counter-clockwise (Left)
  pitch: number; // radians, positive = nose up
  roll: number; // radians, positive = bank left (right-hand rule around forward -Z)
  speedUnits: number; // world units/sec (1 knot ≈ 0.24 world units/sec for thrilling scale)
  throttle: number; // 0..1
  gearDown: boolean;
  onGround: boolean;
  stalling: boolean;
  crashed: boolean;
  crashReason: CrashReason | null;
  crashTargetName: string | null;
  crashSpeedKts: number;
  lastCrashEvent: boolean;
  afterburner: boolean;
  airbrake: boolean;
  gForce: number;
  verticalSpeedFpm: number;
  wasSupersonic: boolean;
  sonicBoomTimer: number;
  lastTouchdownEvent: boolean;
  lastSonicBoomEvent: boolean;
  // Smoothed angular velocities for aircraft inertia
  pitchVel: number;
  rollVel: number;
  yawVel: number;
  quaternion: THREE.Quaternion;
  shudderPhase: number;
}

export const KTS_TO_UNITS = 0.22; // 500 kts = 110 world units/s (feels crisp over ~8km Doha corridor)
export const UNITS_TO_KTS = 1 / KTS_TO_UNITS;
export const UNITS_TO_FT = 6.2; // 150 units altitude ≈ 930 ft skyline pass
export const MACH_KTS = 661;

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _forward = new THREE.Vector3();

export function createInitialFlightState(start: StartLocation, aircraft: AircraftSpec): FlightState {
  // Convert compass heading (0=N, 90=E) to Three.js yaw around +Y where forward is -Z
  const yawRad = -THREE.MathUtils.degToRad(start.headingDeg);
  const speedUnits = start.initialSpeedKts * KTS_TO_UNITS;
  const throttle = start.onGround
    ? 0
    : THREE.MathUtils.clamp(start.initialSpeedKts / aircraft.physics.maxSpeedKts, 0.35, 0.72);
  const groundY = HAMAD_RUNWAY.elevation + aircraft.physics.gearHeight;

  const state: FlightState = {
    position: new THREE.Vector3(
      start.position[0],
      start.onGround ? groundY : start.position[1],
      start.position[2]
    ),
    yaw: yawRad,
    pitch: 0,
    roll: 0,
    speedUnits,
    throttle,
    gearDown: start.onGround,
    onGround: start.onGround,
    stalling: false,
    crashed: false,
    crashReason: null,
    crashTargetName: null,
    crashSpeedKts: 0,
    lastCrashEvent: false,
    afterburner: false,
    airbrake: false,
    gForce: 1.0,
    verticalSpeedFpm: 0,
    wasSupersonic: false,
    sonicBoomTimer: 0,
    lastTouchdownEvent: false,
    lastSonicBoomEvent: false,
    pitchVel: 0,
    rollVel: 0,
    yawVel: 0,
    quaternion: new THREE.Quaternion(),
    shudderPhase: 0,
  };

  _euler.set(state.pitch, state.yaw, state.roll, 'YXZ');
  state.quaternion.setFromEuler(_euler);
  return state;
}

function isOnSpecificRunway(x: number, z: number, rw: RunwayDef): boolean {
  const dx = x - rw.centerX;
  const dz = z - rw.centerZ;
  const cos = Math.cos(rw.headingRad);
  const sin = Math.sin(rw.headingRad);
  // Invert Three.js rotation.y = headingRad into runway local space
  const localX = dx * cos - dz * sin;
  const localZ = dx * sin + dz * cos;
  return Math.abs(localX) < rw.width * 2.2 && Math.abs(localZ) < rw.length * 0.54;
}

function isOverRunway(x: number, z: number): boolean {
  return isOnSpecificRunway(x, z, HAMAD_RUNWAY) || isOnSpecificRunway(x, z, HAMAD_RUNWAY_L);
}

/**
 * Shared tunable flight-physics update step with real crash collisions
 * (skyscrapers, malls, villas, terrain, and Persian Gulf ocean).
 */
export function stepFlightPhysics(
  state: FlightState,
  input: FlightInput,
  aircraft: AircraftSpec,
  dtRaw: number,
  colliders?: BuildingCollider[],
  isOnLand?: (x: number, z: number) => boolean
): void {
  const dt = Math.min(dtRaw, 0.05);
  const p = aircraft.physics;
  state.lastTouchdownEvent = false;
  state.lastSonicBoomEvent = false;
  state.lastCrashEvent = false;

  if (state.crashed) {
    state.speedUnits = 0;
    state.afterburner = false;
    state.stalling = false;
    return;
  }

  if (state.sonicBoomTimer > 0) {
    state.sonicBoomTimer = Math.max(0, state.sonicBoomTimer - dt);
  }

  // Throttle update
  if (input.throttleDelta !== 0) {
    state.throttle = THREE.MathUtils.clamp(state.throttle + input.throttleDelta * dt * 0.58, 0, 1);
  }
  state.airbrake = input.airbrake;
  state.afterburner = input.afterburner && p.hasAfterburner && state.throttle > 0.35;
  if (input.afterburner && !p.hasAfterburner && state.throttle < 1) {
    state.throttle = THREE.MathUtils.clamp(state.throttle + dt * 0.45, 0, 1);
  }

  const speedKts = state.speedUnits * UNITS_TO_KTS;
  const onRunway = isOverRunway(state.position.x, state.position.z);
  const overLand = onRunway || (isOnLand ? isOnLand(state.position.x, state.position.z) : true);
  const surfaceY = onRunway ? HAMAD_RUNWAY.elevation : overLand ? 0.25 : 0.0;
  const groundClearance = p.gearHeight + surfaceY;

  // Control authority scales smoothly with airflow speed (and stays gently controllable on ground)
  const airAuthority = state.onGround
    ? THREE.MathUtils.clamp(speedKts / p.takeoffSpeedKts, 0.15, 1.0)
    : THREE.MathUtils.clamp(0.42 + speedKts / (p.cruiseSpeedKts * 0.9), 0.42, 1.15);

  const prevPitch = state.pitch;
  const prevYaw = state.yaw;

  if (state.onGround) {
    // Ground steering & takeoff roll
    const targetYawVel = (input.yaw * p.yawRate + input.roll * p.yawRate * 0.6) * (speedKts > 8 ? 0.85 : 0.25);
    state.yawVel = THREE.MathUtils.damp(state.yawVel, targetYawVel, 5.5, dt);
    state.yaw += state.yawVel * dt;

    // Gentle nose rotation only near takeoff speed
    if (speedKts > p.takeoffSpeedKts * 0.72 && input.pitch > 0) {
      const targetPitch = input.pitch * THREE.MathUtils.degToRad(14);
      state.pitch = THREE.MathUtils.damp(state.pitch, targetPitch, 4.0, dt);
    } else {
      state.pitch = THREE.MathUtils.damp(state.pitch, 0, 6.0, dt);
    }
    state.roll = THREE.MathUtils.damp(state.roll, 0, 8.0, dt);
    state.rollVel = 0;
    state.pitchVel = 0;
    state.stalling = false;
  } else {
    // Airborne rotational inertia
    const targetRollVel = -input.roll * p.rollRate * airAuthority;
    const targetPitchVel = input.pitch * p.pitchRate * airAuthority;
    const targetYawVel = input.yaw * p.yawRate * airAuthority;

    state.rollVel = THREE.MathUtils.damp(state.rollVel, targetRollVel, p.controlResponsiveness, dt);
    state.pitchVel = THREE.MathUtils.damp(state.pitchVel, targetPitchVel, p.controlResponsiveness, dt);
    state.yawVel = THREE.MathUtils.damp(state.yawVel, targetYawVel, p.controlResponsiveness, dt);

    state.roll += state.rollVel * dt;
    state.pitch += state.pitchVel * dt;
    state.yaw += state.yawVel * dt;

    // Soft bank auto-level when roll input is neutral (keeps sightseeing smooth)
    if (Math.abs(input.roll) < 0.05 && Math.abs(state.roll) < THREE.MathUtils.degToRad(88)) {
      state.roll = THREE.MathUtils.damp(state.roll, 0, p.autoLevelRate, dt);
    }

    // Clamp extreme bank/pitch nicely (military & experimental allow full loops!)
    if (aircraft.aircraftClass === 'commercial') {
      state.roll = THREE.MathUtils.clamp(state.roll, -THREE.MathUtils.degToRad(58), THREE.MathUtils.degToRad(58));
      state.pitch = THREE.MathUtils.clamp(state.pitch, -THREE.MathUtils.degToRad(34), THREE.MathUtils.degToRad(34));
    } else {
      state.pitch = THREE.MathUtils.clamp(state.pitch, -THREE.MathUtils.degToRad(82), THREE.MathUtils.degToRad(82));
      if (state.roll > Math.PI) state.roll -= Math.PI * 2;
      if (state.roll < -Math.PI) state.roll += Math.PI * 2;
    }

    // Bank-to-turn aerodynamic coupling (banking smoothly turns the aircraft!)
    const bankSin = Math.sin(state.roll);
    state.yaw += bankSin * p.bankTurnFactor * (0.62 + 0.38 * Math.min(1.4, p.cruiseSpeedKts / Math.max(speedKts, 80))) * dt;
  }

  // Stall behavior when airborne and too slow
  if (!state.onGround && speedKts < p.stallSpeedKts && state.position.y > groundClearance + 8) {
    state.stalling = true;
    state.shudderPhase += dt * 28;
    state.pitch = THREE.MathUtils.damp(state.pitch, -0.35, 1.3, dt);
  } else {
    state.stalling = false;
  }

  // Acceleration: thrust - gravity component - aerodynamic drag
  const boostMult = state.afterburner
    ? p.afterburnerMult
    : input.afterburner
    ? 1.15
    : 1.0;
  const effectiveMaxUnits = (state.afterburner ? p.boostMaxSpeedKts : p.maxSpeedKts) * KTS_TO_UNITS;

  const thrustAcc = state.throttle * p.thrust * boostMult;
  const gravityPitchAcc = -Math.sin(state.pitch) * (state.onGround ? 0 : 18.5);
  const brakeMult = state.airbrake ? 3.2 : state.gearDown && !state.onGround ? 1.45 : state.onGround && state.throttle < 0.08 ? 2.4 : 1.0;
  const dragAcc = p.dragCoeff * state.speedUnits * state.speedUnits * brakeMult;
  const baseRollResist = state.onGround ? 1.8 : 0;

  let acc = thrustAcc + gravityPitchAcc - dragAcc - baseRollResist;
  if (state.speedUnits > effectiveMaxUnits) {
    acc -= (state.speedUnits - effectiveMaxUnits) * 1.4;
  }

  state.speedUnits = Math.max(0, state.speedUnits + acc * dt);

  // Supersonic transition boom!
  const newSpeedKts = state.speedUnits * UNITS_TO_KTS;
  const isSupersonic = p.supersonicCapable && newSpeedKts >= MACH_KTS;
  if (isSupersonic && !state.wasSupersonic) {
    state.sonicBoomTimer = 1.65;
    state.lastSonicBoomEvent = true;
  }
  state.wasSupersonic = isSupersonic;

  // Build world orientation & forward direction
  _euler.set(state.pitch, state.yaw, state.roll, 'YXZ');
  state.quaternion.setFromEuler(_euler);
  _forward.set(0, 0, -1).applyQuaternion(state.quaternion).normalize();

  // Translate position
  const prevY = state.position.y;
  state.position.addScaledVector(_forward, state.speedUnits * dt);

  // Gentle sink during stall
  if (state.stalling) {
    const deficit = THREE.MathUtils.clamp((p.stallSpeedKts - newSpeedKts) / p.stallSpeedKts, 0, 1);
    state.position.y -= (10 + deficit * 26) * dt;
  }

  // Soft ceiling
  if (state.position.y > p.ceilingUnits) {
    state.position.y = p.ceilingUnits;
    if (state.pitch > 0) state.pitch *= 0.92;
  }

  // Helper to trigger an immediate crash
  const triggerCrash = (reason: CrashReason, targetName: string | null) => {
    state.crashed = true;
    state.crashReason = reason;
    state.crashTargetName = targetName;
    state.crashSpeedKts = Math.round(newSpeedKts);
    state.lastCrashEvent = true;
    state.onGround = false;
    state.afterburner = false;
    state.stalling = false;
    state.speedUnits = 0;
  };

  // Building / skyscraper / mall / house collision check
  if (colliders && colliders.length > 0 && state.position.y < 320 && newSpeedKts > 22) {
    const hitPad = aircraft.aircraftClass === 'commercial' ? 4.8 : 2.3;
    const px = state.position.x;
    const py = state.position.y;
    const pz = state.position.z;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (
        py - hitPad * 0.4 <= c.height &&
        px + hitPad >= c.minX &&
        px - hitPad <= c.maxX &&
        pz + hitPad >= c.minZ &&
        pz - hitPad <= c.maxZ
      ) {
        triggerCrash('building', c.name);
        return;
      }
    }
  }

  // Vertical speed update before ground check
  const vy = (state.position.y - prevY) / Math.max(dt, 0.001);
  const currentVsiFpm = vy * UNITS_TO_FT * 60;
  state.verticalSpeedFpm = THREE.MathUtils.damp(state.verticalSpeedFpm, currentVsiFpm, 6, dt);

  // Ground / Runway / Sea interaction
  if (state.onGround) {
    if (!overLand) {
      // Drove off the runway peninsula into the Persian Gulf!
      triggerCrash('water', 'Persian Gulf');
      return;
    }
    if (newSpeedKts >= p.takeoffSpeedKts && state.pitch > THREE.MathUtils.degToRad(3.8)) {
      state.onGround = false;
      state.position.y = Math.max(state.position.y, groundClearance + 0.6);
    } else {
      state.position.y = groundClearance;
    }
  } else if (state.position.y <= groundClearance) {
    if (!overLand) {
      // Water ditching crash in the Persian Gulf
      state.position.y = 0.6;
      triggerCrash('water', 'Persian Gulf');
      return;
    }

    const gentleSink = Math.abs(currentVsiFpm) < 1350 && Math.abs(state.pitch) < THREE.MathUtils.degToRad(15);
    const wingsLevel = Math.abs(state.roll) < THREE.MathUtils.degToRad(26);
    if (onRunway && state.gearDown && gentleSink && wingsLevel) {
      // Clean rewarding touchdown on Hamad Runway 34R / 34L!
      state.position.y = groundClearance;
      state.onGround = true;
      state.pitch = 0;
      state.roll = 0;
      state.lastTouchdownEvent = true;
    } else if (onRunway && !state.gearDown && gentleSink && wingsLevel && newSpeedKts < 20) {
      state.position.y = groundClearance;
    } else {
      // Hard ground / belly / nose-dive impact!
      state.position.y = Math.max(surfaceY + 1.2, state.position.y);
      triggerCrash('ground', onRunway ? 'Hamad Runway' : 'Doha Ground');
      return;
    }
  }

  // Keep player smoothly inside the real satellite Doha map bounds
  const maxRadius = 5600;
  const distSq = state.position.x * state.position.x + state.position.z * state.position.z;
  if (distSq > maxRadius * maxRadius) {
    const angleToOrigin = Math.atan2(-state.position.x, -state.position.z);
    const targetYaw = angleToOrigin + Math.PI;
    const diff = Math.atan2(Math.sin(targetYaw - state.yaw), Math.cos(targetYaw - state.yaw));
    state.yaw += diff * dt * 0.45;
  }

  // G-force readout
  const pitchRateActual = (state.pitch - prevPitch) / Math.max(dt, 0.001);
  const yawRateActual = (state.yaw - prevYaw) / Math.max(dt, 0.001);
  const rawG = state.onGround ? 1.0 : 1.0 + Math.abs(pitchRateActual) * 2.1 + Math.abs(yawRateActual) * 1.15;
  state.gForce = THREE.MathUtils.damp(state.gForce, THREE.MathUtils.clamp(rawG, 0.4, 9.2), 6, dt);
}
