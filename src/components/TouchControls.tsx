import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Flame,
  Minus,
  Octagon,
  Plus,
  Wrench,
} from 'lucide-react';

interface TouchControlsProps {
  visible: boolean;
  throttle: number;
  gearDown: boolean;
  onStickChange: (pitch: number, roll: number, active: boolean) => void;
  onThrottleChange: (val: number) => void;
  onAfterburnerHold: (active: boolean) => void;
  onAirbrakeHold: (active: boolean) => void;
  onToggleGear: () => void;
  onCycleCamera: () => void;
}

type SteerMode = 'stick' | 'buttons';
type DirKey = 'up' | 'down' | 'left' | 'right';

const STICK_RADIUS = 46;

export function TouchControls({
  visible,
  throttle,
  gearDown,
  onStickChange,
  onThrottleChange,
  onAfterburnerHold,
  onAirbrakeHold,
  onToggleGear,
  onCycleCamera,
}: TouchControlsProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const stickPointerIdRef = useRef<number | null>(null);
  const thrTrackRef = useRef<HTMLDivElement | null>(null);
  const thrPointerIdRef = useRef<number | null>(null);
  const boostPointerIdRef = useRef<number | null>(null);
  const brakePointerIdRef = useRef<number | null>(null);
  const activeDirsRef = useRef<Map<number, DirKey>>(new Map());

  const [steerMode, setSteerMode] = useState<SteerMode>('buttons');
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false });
  const [pressedDirs, setPressedDirs] = useState<Record<DirKey, boolean>>({
    up: false,
    down: false,
    left: false,
    right: false,
  });
  const [thrActive, setThrActive] = useState(false);
  const [boostActive, setBoostActive] = useState(false);
  const [brakeActive, setBrakeActive] = useState(false);

  const emitDirs = () => {
    let pitch = 0;
    let roll = 0;
    const states: Record<DirKey, boolean> = { up: false, down: false, left: false, right: false };
    for (const dir of activeDirsRef.current.values()) {
      states[dir] = true;
      if (dir === 'up') pitch += 1;
      if (dir === 'down') pitch -= 1;
      if (dir === 'left') roll -= 1;
      if (dir === 'right') roll += 1;
    }
    setPressedDirs(states);
    onStickChange(
      Math.max(-1, Math.min(1, pitch)),
      Math.max(-1, Math.min(1, roll)),
      activeDirsRef.current.size > 0
    );
  };

  const resetAllInputs = () => {
    stickPointerIdRef.current = null;
    thrPointerIdRef.current = null;
    boostPointerIdRef.current = null;
    brakePointerIdRef.current = null;
    activeDirsRef.current.clear();
    setKnob({ x: 0, y: 0, active: false });
    setPressedDirs({ up: false, down: false, left: false, right: false });
    setThrActive(false);
    setBoostActive(false);
    setBrakeActive(false);
    onStickChange(0, 0, false);
    onAfterburnerHold(false);
    onAirbrakeHold(false);
  };

  // Ensure nothing stays stuck held down when controls hide (map open, pause, unmount)
  useEffect(() => {
    if (!visible) {
      resetAllInputs();
    }
    return () => {
      onStickChange(0, 0, false);
      onAfterburnerHold(false);
      onAirbrakeHold(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  if (!visible) return null;

  const updateStick = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > STICK_RADIUS) {
      dx = (dx / dist) * STICK_RADIUS;
      dy = (dy / dist) * STICK_RADIUS;
    }
    setKnob({ x: dx, y: dy, active: true });
    onStickChange(-dy / STICK_RADIUS, dx / STICK_RADIUS, true);
  };

  const resetStick = () => {
    stickPointerIdRef.current = null;
    setKnob({ x: 0, y: 0, active: false });
    onStickChange(0, 0, false);
  };

  const updateThrottle = (clientY: number) => {
    const track = thrTrackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const norm = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    onThrottleChange(norm);
  };

  const handleDirDown = (dir: DirKey) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if browser refuses capture
    }
    activeDirsRef.current.set(e.pointerId, dir);
    emitDirs();
  };

  const handleDirUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!activeDirsRef.current.has(e.pointerId)) return;
    activeDirsRef.current.delete(e.pointerId);
    emitDirs();
  };

  const pct = Math.round(throttle * 100);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between px-3 sm:px-6"
      style={{
        paddingBottom: 'max(14px, env(safe-area-inset-bottom))',
        paddingLeft: 'max(14px, env(safe-area-inset-left))',
        paddingRight: 'max(14px, env(safe-area-inset-right))',
      }}
    >
      {/* Left Flight Steering: Instant Buttons or Analog Virtual Stick */}
      <div className="pointer-events-auto flex touch-none select-none flex-col items-center gap-1.5">
        <div className="inline-flex rounded-md border border-white/20 bg-[#090e1a]/82 p-0.5 text-[9px] font-semibold tracking-wider">
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              resetStick();
              setSteerMode('buttons');
            }}
            className={`rounded px-2 py-0.5 cursor-pointer ${
              steerMode === 'buttons' ? 'bg-[#e5a94c] text-[#090e1a]' : 'text-white/65'
            }`}
          >
            BTNS
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              activeDirsRef.current.clear();
              emitDirs();
              setSteerMode('stick');
            }}
            className={`rounded px-2 py-0.5 cursor-pointer ${
              steerMode === 'stick' ? 'bg-[#e5a94c] text-[#090e1a]' : 'text-white/65'
            }`}
          >
            STICK
          </button>
        </div>

        {steerMode === 'buttons' ? (
          <div className="grid grid-cols-3 grid-rows-2 gap-1.5">
            <div />
            <button
              type="button"
              aria-label="Pitch Up"
              onPointerDown={handleDirDown('up')}
              onPointerUp={handleDirUp}
              onPointerCancel={handleDirUp}
              onLostPointerCapture={handleDirUp}
              className={`flex h-13 w-13 sm:h-14 sm:w-14 flex-col items-center justify-center rounded-xl border text-[#f5f0e8] shadow-lg touch-none cursor-pointer ${
                pressedDirs.up
                  ? 'border-[#e5a94c] bg-[#e5a94c]/48 scale-95'
                  : 'border-white/28 bg-[#090e1a]/80'
              }`}
            >
              <ArrowUp className="h-5 w-5" />
            </button>
            <div />

            <button
              type="button"
              aria-label="Bank Left"
              onPointerDown={handleDirDown('left')}
              onPointerUp={handleDirUp}
              onPointerCancel={handleDirUp}
              onLostPointerCapture={handleDirUp}
              className={`flex h-13 w-13 sm:h-14 sm:w-14 flex-col items-center justify-center rounded-xl border text-[#f5f0e8] shadow-lg touch-none cursor-pointer ${
                pressedDirs.left
                  ? 'border-[#e5a94c] bg-[#e5a94c]/48 scale-95'
                  : 'border-white/28 bg-[#090e1a]/80'
              }`}
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label="Pitch Down"
              onPointerDown={handleDirDown('down')}
              onPointerUp={handleDirUp}
              onPointerCancel={handleDirUp}
              onLostPointerCapture={handleDirUp}
              className={`flex h-13 w-13 sm:h-14 sm:w-14 flex-col items-center justify-center rounded-xl border text-[#f5f0e8] shadow-lg touch-none cursor-pointer ${
                pressedDirs.down
                  ? 'border-[#e5a94c] bg-[#e5a94c]/48 scale-95'
                  : 'border-white/28 bg-[#090e1a]/80'
              }`}
            >
              <ArrowDown className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label="Bank Right"
              onPointerDown={handleDirDown('right')}
              onPointerUp={handleDirUp}
              onPointerCancel={handleDirUp}
              onLostPointerCapture={handleDirUp}
              className={`flex h-13 w-13 sm:h-14 sm:w-14 flex-col items-center justify-center rounded-xl border text-[#f5f0e8] shadow-lg touch-none cursor-pointer ${
                pressedDirs.right
                  ? 'border-[#e5a94c] bg-[#e5a94c]/48 scale-95'
                  : 'border-white/28 bg-[#090e1a]/80'
              }`}
            >
              <ArrowRight className="h-5 w-5" />
            </button>
          </div>
        ) : (
          <div
            ref={baseRef}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              stickPointerIdRef.current = e.pointerId;
              updateStick(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (stickPointerIdRef.current !== e.pointerId) return;
              e.preventDefault();
              updateStick(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              if (stickPointerIdRef.current !== e.pointerId) return;
              resetStick();
            }}
            onPointerCancel={resetStick}
            onLostPointerCapture={resetStick}
            className="relative flex h-28 w-28 sm:h-32 sm:w-32 touch-none select-none items-center justify-center rounded-full border-2 border-white/28 bg-[#090e1a]/78 shadow-xl"
          >
            <div className="h-18 w-18 sm:h-20 sm:w-20 rounded-full border border-dashed border-white/22" />
            <div className="pointer-events-none absolute top-1.5 text-[8px] font-semibold tracking-wider text-white/60">
              UP
            </div>
            <div className="pointer-events-none absolute bottom-1.5 text-[8px] font-semibold tracking-wider text-white/60">
              DN
            </div>
            <div className="pointer-events-none absolute left-2 text-[8px] font-semibold text-white/60">L</div>
            <div className="pointer-events-none absolute right-2 text-[8px] font-semibold text-white/60">R</div>
            <div
              className={`pointer-events-none absolute h-12 w-12 rounded-full border-2 transition-colors ${
                knob.active
                  ? 'border-[#e5a94c] bg-[#e5a94c]/48 shadow-lg shadow-[#e5a94c]/30'
                  : 'border-white/55 bg-white/24'
              }`}
              style={{
                transform: `translate(${knob.x}px, ${knob.y}px)`,
              }}
            />
          </div>
        )}
      </div>

      {/* Right Touch Throttle Lever + Step Buttons + Action Buttons */}
      <div className="pointer-events-auto flex touch-none select-none items-end gap-2 sm:gap-2.5">
        <div className="flex flex-col items-center gap-1 rounded-xl border border-white/24 bg-[#090e1a]/82 px-1.5 py-1.5 shadow-lg">
          <button
            type="button"
            aria-label="Increase throttle"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onThrottleChange(Math.min(1, throttle + 0.12));
            }}
            className="flex h-6 w-8 items-center justify-center rounded bg-white/10 text-[#e5a94c] active:bg-[#e5a94c]/35 cursor-pointer touch-none"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <span className="font-mono text-[10px] font-semibold tabular-nums text-[#e5a94c]">
            {pct}%
          </span>
          <div
            ref={thrTrackRef}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              thrPointerIdRef.current = e.pointerId;
              setThrActive(true);
              updateThrottle(e.clientY);
            }}
            onPointerMove={(e) => {
              if (thrPointerIdRef.current !== e.pointerId) return;
              e.preventDefault();
              updateThrottle(e.clientY);
            }}
            onPointerUp={(e) => {
              if (thrPointerIdRef.current !== e.pointerId) return;
              thrPointerIdRef.current = null;
              setThrActive(false);
            }}
            onPointerCancel={() => {
              thrPointerIdRef.current = null;
              setThrActive(false);
            }}
            onLostPointerCapture={() => {
              thrPointerIdRef.current = null;
              setThrActive(false);
            }}
            role="slider"
            aria-label="Touch throttle"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            className="relative flex h-20 w-8 touch-none cursor-pointer justify-center rounded-md bg-white/10"
          >
            <div
              className="absolute bottom-0 left-0 right-0 rounded-md bg-[#e5a94c]/48 transition-none"
              style={{ height: `${pct}%` }}
            />
            <div
              className={`pointer-events-none absolute left-0.5 right-0.5 h-3.5 rounded-sm border ${
                thrActive
                  ? 'border-[#fff5df] bg-[#e5a94c]'
                  : 'border-white/75 bg-[#f5f0e8]'
              }`}
              style={{
                bottom: `calc(${pct}% - 7px)`,
              }}
            />
          </div>
          <button
            type="button"
            aria-label="Decrease throttle"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onThrottleChange(Math.max(0, throttle - 0.12));
            }}
            className="flex h-6 w-8 items-center justify-center rounded bg-white/10 text-white/80 active:bg-white/25 cursor-pointer touch-none"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Pointer-captured multi-touch action buttons */}
        <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
          <button
            type="button"
            aria-label="Afterburner Boost"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              boostPointerIdRef.current = e.pointerId;
              setBoostActive(true);
              onAfterburnerHold(true);
            }}
            onPointerUp={(e) => {
              if (boostPointerIdRef.current !== e.pointerId) return;
              boostPointerIdRef.current = null;
              setBoostActive(false);
              onAfterburnerHold(false);
            }}
            onPointerCancel={() => {
              boostPointerIdRef.current = null;
              setBoostActive(false);
              onAfterburnerHold(false);
            }}
            onLostPointerCapture={() => {
              boostPointerIdRef.current = null;
              setBoostActive(false);
              onAfterburnerHold(false);
            }}
            className={`flex h-13 w-14 sm:h-14 sm:w-16 flex-col items-center justify-center gap-0.5 rounded-xl border text-[#f5f0e8] cursor-pointer touch-none ${
              boostActive
                ? 'border-[#ffbd59] bg-[#e5a94c]/55 scale-95'
                : 'border-[#e5a94c]/68 bg-[#e5a94c]/26'
            }`}
          >
            <Flame className="h-4 w-4 text-[#e5a94c]" />
            <span className="text-[9px] font-semibold tracking-wide">BOOST</span>
          </button>
          <button
            type="button"
            aria-label="Airbrake"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              brakePointerIdRef.current = e.pointerId;
              setBrakeActive(true);
              onAirbrakeHold(true);
            }}
            onPointerUp={(e) => {
              if (brakePointerIdRef.current !== e.pointerId) return;
              brakePointerIdRef.current = null;
              setBrakeActive(false);
              onAirbrakeHold(false);
            }}
            onPointerCancel={() => {
              brakePointerIdRef.current = null;
              setBrakeActive(false);
              onAirbrakeHold(false);
            }}
            onLostPointerCapture={() => {
              brakePointerIdRef.current = null;
              setBrakeActive(false);
              onAirbrakeHold(false);
            }}
            className={`flex h-13 w-14 sm:h-14 sm:w-16 flex-col items-center justify-center gap-0.5 rounded-xl border text-[#f5f0e8] cursor-pointer touch-none ${
              brakeActive
                ? 'border-[#ff6b5f] bg-[#ff6b5f]/42 scale-95'
                : 'border-white/28 bg-[#090e1a]/82'
            }`}
          >
            <Octagon className="h-4 w-4 text-[#ff6b5f]" />
            <span className="text-[9px] font-semibold tracking-wide">BRAKE</span>
          </button>
          <button
            type="button"
            aria-label="Toggle Landing Gear"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onToggleGear();
            }}
            className={`flex h-13 w-14 sm:h-14 sm:w-16 flex-col items-center justify-center gap-0.5 rounded-xl border text-[#f5f0e8] cursor-pointer touch-none active:scale-95 ${
              gearDown
                ? 'border-[#30d158]/70 bg-[#30d158]/24'
                : 'border-white/28 bg-[#090e1a]/82'
            }`}
          >
            <Wrench className="h-4 w-4" />
            <span className="text-[9px] font-semibold tracking-wide">{gearDown ? 'GEAR DN' : 'GEAR UP'}</span>
          </button>
          <button
            type="button"
            aria-label="Switch Camera"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onCycleCamera();
            }}
            className="flex h-13 w-14 sm:h-14 sm:w-16 flex-col items-center justify-center gap-0.5 rounded-xl border border-white/28 bg-[#090e1a]/82 text-[#f5f0e8] active:bg-white/25 active:scale-95 cursor-pointer touch-none"
          >
            <Camera className="h-4 w-4 text-[#58a6ff]" />
            <span className="text-[9px] font-semibold tracking-wide">CAM</span>
          </button>
        </div>
      </div>
    </div>
  );
}
