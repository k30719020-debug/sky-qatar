import { ChevronDown, ChevronUp, Flame, Flag, MapPin, Video } from 'lucide-react';
import { useState } from 'react';
import type {
  AircraftSpec,
  CameraMode,
  StartLocationId,
  TelemetrySnapshot,
  TimeOfDay,
} from '../types';
import { FLIGHT_CHALLENGES, START_LOCATIONS, TIME_OPTIONS, TIME_PRESETS } from '../data/world';

interface BottomDockProps {
  telemetry: TelemetrySnapshot;
  aircraft: AircraftSpec;
  timeOfDay: TimeOfDay;
  hidden: boolean;
  onToggleHidden: () => void;
  onThrottleChange: (val: number) => void;
  onToggleGear: () => void;
  onSelectCamera: (mode: CameraMode) => void;
  onSelectTime: (tod: TimeOfDay) => void;
  onTeleport: (id: StartLocationId) => void;
  onStartChallenge: (id: string | null) => void;
  onAfterburnerHold: (active: boolean) => void;
  compactTouch?: boolean;
}

const CAMERA_LABELS: { id: CameraMode; label: string }[] = [
  { id: 'chase', label: 'Chase' },
  { id: 'cockpit', label: 'Cockpit' },
  { id: 'flyby', label: 'Flyby' },
  { id: 'orbit', label: 'Orbit' },
];

export function BottomDock({
  telemetry,
  aircraft,
  timeOfDay,
  hidden,
  onToggleHidden,
  onThrottleChange,
  onToggleGear,
  onSelectCamera,
  onSelectTime,
  onTeleport,
  onStartChallenge,
  onAfterburnerHold,
  compactTouch = false,
}: BottomDockProps) {
  const [openDrawer, setOpenDrawer] = useState<'none' | 'locations' | 'challenges'>('none');

  if (hidden) {
    return (
      <div className="pointer-events-auto fixed bottom-4 left-1/2 z-20 -translate-x-1/2">
        <button
          type="button"
          onClick={onToggleHidden}
          className="flex h-8 items-center gap-1.5 rounded-md border border-white/15 bg-[#090e1a]/78 px-3.5 text-xs font-medium text-[#f5f0e8]/85 hover:border-[#e5a94c]/70 cursor-pointer"
        >
          <ChevronUp className="h-3.5 w-3.5" />
          Show Controls
        </button>
      </div>
    );
  }

  return (
    <div
      className={`pointer-events-auto fixed left-1/2 z-20 flex -translate-x-1/2 flex-col items-center ${
        compactTouch
          ? 'bottom-3 w-auto max-w-[92vw]'
          : 'bottom-4 w-[min(960px,95vw)]'
      }`}
    >
      {/* Compact drawer above dock when user clicks Locations or Challenges */}
      {openDrawer === 'locations' && (
        <div className="mb-2 flex w-full max-w-[680px] flex-wrap items-center justify-center gap-1.5 rounded-md border border-white/15 bg-[#090e1a]/92 p-2">
          {START_LOCATIONS.map((loc) => (
            <button
              key={loc.id}
              type="button"
              onClick={() => {
                onTeleport(loc.id);
                setOpenDrawer('none');
              }}
              className="rounded border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#f5f0e8]/85 transition-colors hover:border-[#e5a94c]/70 hover:text-white whitespace-nowrap cursor-pointer"
            >
              {loc.name}
            </button>
          ))}
        </div>
      )}

      {openDrawer === 'challenges' && (
        <div className="mb-2 flex w-full max-w-[740px] flex-wrap items-center justify-center gap-1.5 rounded-md border border-white/15 bg-[#090e1a]/92 p-2">
          <button
            type="button"
            onClick={() => {
              onStartChallenge(null);
              setOpenDrawer('none');
            }}
            className={`rounded border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              !telemetry.activeChallengeId
                ? 'border-[#e5a94c] bg-[#e5a94c]/20 text-white'
                : 'border-white/12 bg-white/5 text-[#f5f0e8]/80 hover:text-white'
            }`}
          >
            Free Flight
          </button>
          {FLIGHT_CHALLENGES.map((ch) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => {
                onStartChallenge(ch.id);
                setOpenDrawer('none');
              }}
              className={`rounded border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                telemetry.activeChallengeId === ch.id
                  ? 'border-[#e5a94c] bg-[#e5a94c]/20 text-white'
                  : 'border-white/12 bg-white/5 text-[#f5f0e8]/80 hover:text-white'
              }`}
            >
              {ch.title} · {ch.rings.length} gates
            </button>
          ))}
        </div>
      )}

      {/* On mobile/touch devices (portrait & landscape!), replace the tall desktop dock with a compact Sites/Routes chip */}
      {compactTouch && (
        <div
          className="flex items-center gap-1.5"
          style={{ marginBottom: 'max(4px, env(safe-area-inset-bottom))' }}
        >
          <button
            type="button"
            onClick={() => setOpenDrawer(openDrawer === 'locations' ? 'none' : 'locations')}
            className="flex h-8 items-center gap-1 rounded border border-white/20 bg-[#090e1a]/82 px-2.5 text-[11px] font-medium text-[#f5f0e8]/90 cursor-pointer"
          >
            <MapPin className="h-3 w-3 text-[#e5a94c]" />
            Sites
          </button>
          <button
            type="button"
            onClick={() => setOpenDrawer(openDrawer === 'challenges' ? 'none' : 'challenges')}
            className="flex h-8 items-center gap-1 rounded border border-white/20 bg-[#090e1a]/82 px-2.5 text-[11px] font-medium text-[#f5f0e8]/90 cursor-pointer"
          >
            <Flag className="h-3 w-3 text-[#e5a94c]" />
            Routes
          </button>
        </div>
      )}

      {/* Collapse tab (desktop keyboard mode only) */}
      <button
        type="button"
        onClick={onToggleHidden}
        className={`${compactTouch ? 'hidden' : 'flex'} h-6 items-center gap-1 rounded-t-md border border-b-0 border-white/15 bg-[#090e1a]/82 px-3 text-[11px] font-medium text-[#f5f0e8]/65 hover:text-white cursor-pointer`}
      >
        <ChevronDown className="h-3 w-3" />
        Hide Controls
      </button>

      {/* Main Horizontal Control Dock (desktop keyboard mode only) */}
      <div className={`${compactTouch ? 'hidden' : 'flex'} w-full flex-wrap items-center justify-between gap-3 rounded-lg border border-white/15 bg-[#090e1a]/86 px-4 py-2.5`}>
        {/* Throttle Slider + Boost + Gear */}
        <div className="flex items-center gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2 text-[10px] font-medium text-[#f5f0e8]/60">
              <span>THROTTLE</span>
              <span className="font-mono tabular-nums text-[#f5f0e8]">
                {Math.round(telemetry.throttle * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={telemetry.throttle}
              onChange={(e) => onThrottleChange(Number(e.target.value))}
              aria-label="Throttle"
              className="aviation-slider w-28 sm:w-32"
            />
          </div>

          {aircraft.physics.hasAfterburner && (
            <button
              type="button"
              onPointerDown={() => onAfterburnerHold(true)}
              onPointerUp={() => onAfterburnerHold(false)}
              onPointerLeave={() => onAfterburnerHold(false)}
              className={`flex h-8 items-center gap-1.5 rounded border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                telemetry.afterburner
                  ? 'border-[#ff9d42] bg-[#ff7a18]/30 text-[#ffe4c4]'
                  : 'border-white/15 bg-white/5 text-[#f5f0e8]/80 hover:border-[#ff9d42]/60'
              }`}
              title="Hold Space or press for Afterburner"
            >
              <Flame className="h-3.5 w-3.5" />
              Boost
            </button>
          )}

          <button
            type="button"
            onClick={onToggleGear}
            className={`h-8 rounded border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              telemetry.gearDown
                ? 'border-[#e5a94c]/70 bg-[#e5a94c]/20 text-[#f5f0e8]'
                : 'border-white/15 bg-white/5 text-[#f5f0e8]/75 hover:text-white'
            }`}
            title="Toggle Landing Gear (G)"
          >
            Gear {telemetry.gearDown ? 'DN' : 'UP'}
          </button>
        </div>

        {/* Camera Modes */}
        <div className="flex items-center gap-1 rounded-md bg-white/5 p-0.5">
          <Video className="mx-1.5 h-3.5 w-3.5 text-[#f5f0e8]/45" aria-hidden="true" />
          {CAMERA_LABELS.map((cm) => (
            <button
              key={cm.id}
              type="button"
              onClick={() => onSelectCamera(cm.id)}
              className={`h-7 rounded px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                telemetry.cameraMode === cm.id
                  ? 'bg-[#e5a94c] text-[#090e1a]'
                  : 'text-[#f5f0e8]/75 hover:text-white'
              }`}
            >
              {cm.label}
            </button>
          ))}
        </div>

        {/* Time of Day + Jump + Challenges */}
        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-0.5 rounded-md bg-white/5 p-0.5 md:flex">
            {TIME_OPTIONS.map((tod) => (
              <button
                key={tod}
                type="button"
                onClick={() => onSelectTime(tod)}
                className={`h-7 rounded px-2 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tod === timeOfDay ? 'bg-white/20 text-white' : 'text-[#f5f0e8]/65 hover:text-white'
                }`}
              >
                {TIME_PRESETS[tod].label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setOpenDrawer(openDrawer === 'locations' ? 'none' : 'locations')}
            className={`flex h-8 items-center gap-1 rounded border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              openDrawer === 'locations'
                ? 'border-[#e5a94c] bg-[#e5a94c]/20 text-white'
                : 'border-white/15 bg-white/5 text-[#f5f0e8]/80 hover:text-white'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            Sites
          </button>

          <button
            type="button"
            onClick={() => setOpenDrawer(openDrawer === 'challenges' ? 'none' : 'challenges')}
            className={`flex h-8 items-center gap-1 rounded border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              openDrawer === 'challenges'
                ? 'border-[#e5a94c] bg-[#e5a94c]/20 text-white'
                : 'border-white/15 bg-white/5 text-[#f5f0e8]/80 hover:text-white'
            }`}
          >
            <Flag className="h-3.5 w-3.5" />
            Routes
          </button>
        </div>
      </div>

      {/* Subtle Keycap Hint Strip (desktop keyboard mode only) */}
      <div className={`${compactTouch ? 'hidden' : 'hidden sm:flex'} mt-1.5 items-center gap-3 text-[10px] text-[#f5f0e8]/55`}>
        <span>W/S Pitch</span>
        <span aria-hidden="true">·</span>
        <span>A/D Bank</span>
        <span aria-hidden="true">·</span>
        <span>Q/E Rudder</span>
        <span aria-hidden="true">·</span>
        <span>Shift/Ctrl Throttle</span>
        <span aria-hidden="true">·</span>
        <span>Space Boost</span>
        <span aria-hidden="true">·</span>
        <span>B Airbrake</span>
        <span aria-hidden="true">·</span>
        <span>C Camera</span>
      </div>
    </div>
  );
}
