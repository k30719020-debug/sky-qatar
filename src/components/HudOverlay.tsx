import { Camera, Compass, Eye, EyeOff, Gamepad2, Map as MapIcon, Pause, Plane, Users, Volume2, VolumeX } from 'lucide-react';
import type { AircraftSpec, TelemetrySnapshot } from '../types';

interface HudOverlayProps {
  telemetry: TelemetrySnapshot;
  aircraft: AircraftSpec;
  muted: boolean;
  dockHidden: boolean;
  touchEnabled: boolean;
  onOpenPhoto: () => void;
  onOpenHangar: () => void;
  onOpenMap: () => void;
  onOpenOnline: () => void;
  onToggleTouch: () => void;
  onPause: () => void;
  onToggleMute: () => void;
  onToggleDock: () => void;
}

const COMPASS_LABELS: Record<number, string> = {
  0: 'N',
  45: 'NE',
  90: 'E',
  135: 'SE',
  180: 'S',
  225: 'SW',
  270: 'W',
  315: 'NW',
};

function cardinalLabel(hdg: number): string {
  const nearest = (Math.round(hdg / 45) * 45) % 360;
  return COMPASS_LABELS[nearest] ?? '';
}

export function HudOverlay({
  telemetry,
  aircraft,
  muted,
  dockHidden,
  touchEnabled,
  onOpenPhoto,
  onOpenHangar,
  onOpenMap,
  onOpenOnline,
  onToggleTouch,
  onPause,
  onToggleMute,
  onToggleDock,
}: HudOverlayProps) {
  const isCockpit = telemetry.cameraMode === 'cockpit';
  const pitchOffset = Math.max(-44, Math.min(44, telemetry.pitchDeg * 1.6));

  return (
    <div className="pointer-events-none fixed inset-0 z-10">
      {/* Floating nearby tower, stadium & landmark labels */}
      {!dockHidden &&
        telemetry.nearbyLandmarks.map((lm) => {
          const accent =
            lm.category === 'stadium'
              ? 'border-[#ffbf47]/65 text-[#ffdf8a]'
              : lm.category === 'tower'
              ? 'border-[#e5a94c]/55 text-[#f5f0e8]'
              : lm.category === 'island' || lm.category === 'airport'
              ? 'border-[#4de2f0]/55 text-[#bdf4fa]'
              : 'border-white/25 text-[#f5f0e8]/90';
          return (
            <div
              key={lm.id}
              className="pointer-events-none fixed -translate-x-1/2 -translate-y-full"
              style={{
                left: `${lm.x * 100}%`,
                top: `${lm.y * 100}%`,
              }}
            >
              <div className="flex flex-col items-center">
                <div className={`whitespace-nowrap rounded border bg-[#090e1a]/82 px-1.5 py-0.5 text-[10px] font-medium ${accent}`}>
                  {lm.name} <span className="font-mono text-[9px] opacity-65">{lm.distanceM}m</span>
                </div>
                <div className="h-2.5 w-px bg-white/35" />
              </div>
            </div>
          );
        })}

      {/* Floating online multiplayer player callsign tags */}
      {telemetry.remotePlayers
        .filter((rp) => rp.screenVisible)
        .map((rp) => (
          <div
            key={rp.id}
            className="pointer-events-none fixed -translate-x-1/2 -translate-y-full"
            style={{
              left: `${rp.screenX * 100}%`,
              top: `${rp.screenY * 100}%`,
            }}
          >
            <div className="flex flex-col items-center">
              <div className="whitespace-nowrap rounded border border-[#30d158]/70 bg-[#091a10]/88 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#6cf28f]">
                {rp.callsign} <span className="text-[9px] text-white/65">{rp.distanceM}m</span>
              </div>
              <div className="h-2 w-2 rotate-45 border-r border-b border-[#30d158]/70 bg-[#091a10]/88 -mt-1" />
            </div>
          </div>
        ))}

      {/* Screen-space active checkpoint marker */}
      {telemetry.nextRingMarker && telemetry.nextRingMarker.visible && (
        <div
          className="pointer-events-none fixed -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${telemetry.nextRingMarker.x * 100}%`,
            top: `${telemetry.nextRingMarker.y * 100}%`,
          }}
        >
          <div className="flex flex-col items-center gap-1">
            <div className="h-5 w-5 rotate-45 border-2 border-[#f5b041] bg-[#f5b041]/10" />
            <div className="whitespace-nowrap rounded bg-[#090e1a]/82 px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[#f5b041]">
              {telemetry.nextRingMarker.label} · {telemetry.nextRingMarker.distanceM}m
            </div>
          </div>
        </div>
      )}

      {/* Top Left: Quiet District & Heading Readout */}
      <div
        className="fixed left-3 top-3 sm:left-5 sm:top-5 flex flex-col gap-1.5 max-w-[48vw] sm:max-w-none"
        style={{ marginTop: 'env(safe-area-inset-top)', marginLeft: 'env(safe-area-inset-left)' }}
      >
        <div className="flex items-center gap-1.5 sm:gap-2.5 rounded-md border border-white/14 bg-[#090e1a]/80 px-2.5 py-1.5 sm:px-3.5 sm:py-2">
          <Compass className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 text-[#e5a94c]" />
          <div className="flex items-baseline gap-1 sm:gap-2 shrink-0">
            <span className="font-mono text-xs sm:text-sm font-semibold tabular-nums text-[#f5f0e8]">
              {String(telemetry.headingDeg).padStart(3, '0')}°
            </span>
            <span className="text-[10px] sm:text-xs font-medium text-[#e5a94c]">{cardinalLabel(telemetry.headingDeg)}</span>
          </div>
          <span aria-hidden="true" className="hidden sm:inline text-white/25">·</span>
          <span className="hidden sm:inline truncate text-xs font-medium text-[#f5f0e8]/90">{telemetry.districtName}</span>
        </div>

        {/* Active challenge progress readout */}
        {telemetry.activeChallengeId && (
          <div className="flex items-center gap-2 rounded-md border border-[#e5a94c]/35 bg-[#090e1a]/82 px-2.5 py-1 font-mono text-[10px] sm:text-xs tabular-nums text-[#f5f0e8]">
            <span className="text-[#e5a94c]">
              {telemetry.challengeCompleted
                ? 'DONE'
                : `${telemetry.challengeRingIndex + 1}/${telemetry.challengeTotalRings}`}
            </span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span>{telemetry.challengeElapsedSec.toFixed(1)}s</span>
          </div>
        )}
      </div>

      {/* Top Right: Clean Action Buttons (compact icon grid on phones!) */}
      <div
        className="pointer-events-auto fixed right-3 top-3 sm:right-5 sm:top-5 flex items-center gap-1 sm:gap-2"
        style={{ marginTop: 'env(safe-area-inset-top)', marginRight: 'env(safe-area-inset-right)' }}
      >
        <button
          type="button"
          onClick={onOpenOnline}
          title="Multiplayer Room & Callouts"
          className={`flex h-8 sm:h-9 items-center gap-1 rounded-md border px-2 sm:px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            telemetry.mpConnected
              ? 'border-[#30d158]/45 bg-[#091a10]/82 text-[#7ef79e] hover:border-[#30d158]'
              : 'border-white/15 bg-[#090e1a]/82 text-[#f5f0e8]/80 hover:border-white/40'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          <span className="font-mono text-[11px]">{telemetry.onlineCount}</span>
        </button>
        <button
          type="button"
          onClick={onToggleTouch}
          title={touchEnabled ? 'Hide Touch Controls' : 'Show Touch Controls'}
          className={`flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-md border transition-colors cursor-pointer ${
            touchEnabled
              ? 'border-[#e5a94c]/70 bg-[#e5a94c]/24 text-[#e5a94c]'
              : 'border-white/15 bg-[#090e1a]/82 text-[#f5f0e8]/85 hover:border-white/40'
          }`}
        >
          <Gamepad2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onOpenMap}
          title="Open Doha Map (M)"
          className="flex h-8 sm:h-9 items-center gap-1.5 rounded-md border border-white/15 bg-[#090e1a]/82 px-2 sm:px-3 text-xs font-medium text-[#f5f0e8]/90 transition-colors hover:border-[#e5a94c]/70 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <MapIcon className="h-3.5 w-3.5 text-[#e5a94c]" />
          <span className="hidden sm:inline">Map</span>
        </button>
        <button
          type="button"
          onClick={onOpenPhoto}
          title="Photo Mode"
          className="hidden sm:flex h-9 items-center gap-1.5 rounded-md border border-white/15 bg-[#090e1a]/82 px-3 text-xs font-medium text-[#f5f0e8]/90 transition-colors hover:border-[#e5a94c]/70 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Camera className="h-3.5 w-3.5" />
          <span>Photo</span>
        </button>
        <button
          type="button"
          onClick={onOpenHangar}
          title="Switch Aircraft"
          className="flex h-8 sm:h-9 items-center gap-1.5 rounded-md border border-white/15 bg-[#090e1a]/82 px-2 sm:px-3 text-xs font-medium text-[#f5f0e8]/90 transition-colors hover:border-[#e5a94c]/70 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plane className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Hangar</span>
        </button>
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          className="hidden sm:flex h-9 w-9 items-center justify-center rounded-md border border-white/15 bg-[#090e1a]/82 text-[#f5f0e8]/85 transition-colors hover:border-white/40 cursor-pointer"
        >
          {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={onToggleDock}
          title={dockHidden ? 'Show Controls (H)' : 'Hide Controls (H)'}
          aria-label={dockHidden ? 'Show Controls' : 'Hide Controls'}
          className="hidden sm:flex h-9 w-9 items-center justify-center rounded-md border border-white/15 bg-[#090e1a]/82 text-[#f5f0e8]/85 transition-colors hover:border-white/40 cursor-pointer"
        >
          {dockHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={onPause}
          aria-label="Pause"
          className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-md border border-white/15 bg-[#090e1a]/82 text-[#f5f0e8]/85 transition-colors hover:border-[#e5a94c]/70 cursor-pointer"
        >
          <Pause className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Minimal Center Horizon / Flight Path Reference (ultra-lightweight, never blocks view) */}
      {!dockHidden && (
        <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-60">
          <div
            className="relative h-28 w-44"
            style={{
              transform: `rotate(${-telemetry.rollDeg}deg)`,
              transition: 'transform 60ms linear',
            }}
          >
            <div
              className="absolute left-0 right-0 flex items-center justify-between"
              style={{ top: `calc(50% + ${pitchOffset}px)` }}
            >
              <div className="h-px w-10 bg-white/45" />
              <div className="h-px w-10 bg-white/45" />
            </div>
          </div>
          {/* Fixed aircraft reticle */}
          <div className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2">
            <div className={`h-0.5 w-4 ${isCockpit ? 'bg-[#34e8c4]' : 'bg-[#e5a94c]'}`} />
            <div className={`h-1.5 w-1.5 rounded-full border ${isCockpit ? 'border-[#34e8c4]' : 'border-[#e5a94c]'}`} />
            <div className={`h-0.5 w-4 ${isCockpit ? 'bg-[#34e8c4]' : 'bg-[#e5a94c]'}`} />
          </div>
        </div>
      )}

      {/* Left Airspeed Tape (tucked near top on mobile so thumbs stay clear!) */}
      {!dockHidden && (
        <div
          className={`fixed left-3 top-14 rounded-md border border-white/14 bg-[#090e1a]/72 px-2.5 py-1.5 text-left ${
            touchEnabled ? '' : 'sm:left-5 sm:top-[54%] sm:-translate-y-1/2 sm:px-3 sm:py-2.5'
          }`}
          style={{ marginTop: 'env(safe-area-inset-top)', marginLeft: 'env(safe-area-inset-left)' }}
        >
          <div className="text-[9px] sm:text-[10px] font-medium tracking-wider text-[#f5f0e8]/55">SPD · KTS</div>
          <div className="font-mono text-lg sm:text-2xl font-semibold leading-tight tabular-nums text-[#f5f0e8]">
            {telemetry.speedKts}
          </div>
          <div className="hidden sm:flex mt-0.5 items-center gap-2 font-mono text-[11px] tabular-nums text-[#e5a94c]">
            <span>M {telemetry.mach.toFixed(2)}</span>
            {telemetry.gForce > 1.4 && (
              <span className="text-[#f5f0e8]/75">{telemetry.gForce.toFixed(1)}G</span>
            )}
          </div>
        </div>
      )}

      {/* Right Altitude Tape (tucked near top on mobile so thumbs stay clear!) */}
      {!dockHidden && (
        <div
          className={`fixed right-3 top-14 rounded-md border border-white/14 bg-[#090e1a]/72 px-2.5 py-1.5 text-right ${
            touchEnabled ? '' : 'sm:right-5 sm:top-1/2 sm:-translate-y-1/2 sm:px-3 sm:py-2.5'
          }`}
          style={{ marginTop: 'env(safe-area-inset-top)', marginRight: 'env(safe-area-inset-right)' }}
        >
          <div className="text-[9px] sm:text-[10px] font-medium tracking-wider text-[#f5f0e8]/55">ALT · FT</div>
          <div className="font-mono text-lg sm:text-2xl font-semibold leading-tight tabular-nums text-[#f5f0e8]">
            {telemetry.altitudeFt}
          </div>
          <div className="hidden sm:block mt-0.5 font-mono text-[11px] tabular-nums text-[#f5f0e8]/70">
            {telemetry.verticalSpeedFpm >= 0 ? '+' : ''}
            {telemetry.verticalSpeedFpm} fpm
          </div>
        </div>
      )}

      {/* Stall / Sonic Boom / Event Notices (top center, never clutters cockpit) */}
      <div className="fixed top-20 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5">
        {telemetry.stalling && (
          <div className="rounded border border-[#ff5a4f] bg-[#451414]/88 px-3.5 py-1 font-mono text-xs font-semibold tracking-wider text-[#ffd6d3]">
            STALL · PITCH DOWN &amp; ADD THROTTLE
          </div>
        )}
        {telemetry.sonicBoomTimer > 0 && (
          <div className="rounded border border-[#6bd6ff]/70 bg-[#0d2738]/85 px-3.5 py-1 font-mono text-xs font-semibold tracking-wider text-[#b9ebff]">
            MACH {telemetry.mach.toFixed(2)} · SUPERSONIC
          </div>
        )}
        {telemetry.lastToast && !telemetry.stalling && (
          <div
            key={telemetry.toastKey}
            className="rounded border border-white/15 bg-[#090e1a]/82 px-3.5 py-1 text-xs font-medium text-[#f5f0e8]"
          >
            {telemetry.lastToast}
          </div>
        )}
      </div>

      {/* Subtle Aircraft Name & Key Hint when Dock is Hidden */}
      {dockHidden && (
        <div className="fixed bottom-4 left-5 text-xs text-[#f5f0e8]/55">
          {aircraft.name} · Press H for controls
        </div>
      )}
    </div>
  );
}
