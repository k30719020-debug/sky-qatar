import { ArrowLeft, Camera, Eye, EyeOff } from 'lucide-react';
import type { PhotoFilter, PhotoSettings, TimeOfDay } from '../types';
import { TIME_OPTIONS, TIME_PRESETS } from '../data/world';

interface PhotoModeOverlayProps {
  settings: PhotoSettings;
  timeOfDay: TimeOfDay;
  onChange: (next: PhotoSettings) => void;
  onSelectTime: (tod: TimeOfDay) => void;
  onCapture: () => void;
  onClose: () => void;
}

const FILTER_OPTIONS: { id: PhotoFilter; label: string }[] = [
  { id: 'natural', label: 'Natural' },
  { id: 'golden', label: 'Golden' },
  { id: 'crisp', label: 'Crisp' },
  { id: 'mono', label: 'Mono' },
];

export function PhotoModeOverlay({
  settings,
  timeOfDay,
  onChange,
  onSelectTime,
  onCapture,
  onClose,
}: PhotoModeOverlayProps) {
  if (settings.hideUi) {
    return (
      <div className="pointer-events-auto fixed right-5 bottom-5 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={onCapture}
          className="flex h-10 items-center gap-2 rounded-md bg-[#e5a94c] px-4 text-xs font-semibold text-[#090e1a] cursor-pointer"
        >
          <Camera className="h-3.5 w-3.5" />
          Capture PNG
        </button>
        <button
          type="button"
          onClick={() => onChange({ ...settings, hideUi: false })}
          className="flex h-10 w-10 items-center justify-center rounded-md border border-white/20 bg-[#090e1a]/82 text-white cursor-pointer"
          aria-label="Show photo controls"
        >
          <Eye className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-5">
      {/* Subtle rule-of-thirds photography grid */}
      <div className="pointer-events-none fixed inset-0 grid grid-cols-3 grid-rows-3 opacity-20">
        <div className="border-r border-b border-white/60" />
        <div className="border-r border-b border-white/60" />
        <div className="border-b border-white/60" />
        <div className="border-r border-b border-white/60" />
        <div className="border-r border-b border-white/60" />
        <div className="border-b border-white/60" />
        <div className="border-r border-white/60" />
        <div className="border-r border-white/60" />
        <div />
      </div>

      {/* Top bar */}
      <header className="pointer-events-auto flex items-center justify-between">
        <button
          type="button"
          onClick={onClose}
          className="flex h-9 items-center gap-2 rounded-md border border-white/15 bg-[#090e1a]/82 px-3.5 text-xs font-medium text-[#f5f0e8] hover:border-[#e5a94c]/70 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Resume Flight
        </button>

        <span className="text-xs font-medium text-[#f5f0e8]/80">
          Photo Mode · Drag to orbit · Scroll to zoom
        </span>

        <button
          type="button"
          onClick={() => onChange({ ...settings, hideUi: true })}
          className="flex h-9 items-center gap-1.5 rounded-md border border-white/15 bg-[#090e1a]/82 px-3 text-xs font-medium text-[#f5f0e8]/85 hover:text-white cursor-pointer"
        >
          <EyeOff className="h-3.5 w-3.5" />
          Clean Frame
        </button>
      </header>

      {/* Bottom Camera Controls */}
      <div className="pointer-events-auto mx-auto flex w-[min(920px,95vw)] flex-wrap items-center justify-between gap-4 rounded-lg border border-white/15 bg-[#090e1a]/88 px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-5">
          <div className="flex flex-col gap-1">
            <div className="flex justify-between gap-3 text-[10px] text-[#f5f0e8]/65">
              <span>LENS FOV</span>
              <span className="font-mono tabular-nums text-[#f5f0e8]">{settings.fov}°</span>
            </div>
            <input
              type="range"
              min={24}
              max={95}
              step={1}
              value={settings.fov}
              onChange={(e) => onChange({ ...settings, fov: Number(e.target.value) })}
              className="aviation-slider w-24"
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex justify-between gap-3 text-[10px] text-[#f5f0e8]/65">
              <span>TILT</span>
              <span className="font-mono tabular-nums text-[#f5f0e8]">{settings.rollDeg}°</span>
            </div>
            <input
              type="range"
              min={-25}
              max={25}
              step={1}
              value={settings.rollDeg}
              onChange={(e) => onChange({ ...settings, rollDeg: Number(e.target.value) })}
              className="aviation-slider w-24"
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex justify-between gap-3 text-[10px] text-[#f5f0e8]/65">
              <span>EXPOSURE</span>
              <span className="font-mono tabular-nums text-[#f5f0e8]">{settings.exposure.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.7}
              max={1.45}
              step={0.05}
              value={settings.exposure}
              onChange={(e) => onChange({ ...settings, exposure: Number(e.target.value) })}
              className="aviation-slider w-24"
            />
          </div>
        </div>

        {/* Time & Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 rounded bg-white/5 p-0.5">
            {TIME_OPTIONS.map((tod) => (
              <button
                key={tod}
                type="button"
                onClick={() => onSelectTime(tod)}
                className={`h-7 rounded px-2 text-[11px] font-medium cursor-pointer ${
                  tod === timeOfDay ? 'bg-white/20 text-white' : 'text-[#f5f0e8]/65 hover:text-white'
                }`}
              >
                {TIME_PRESETS[tod].label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 rounded bg-white/5 p-0.5">
            {FILTER_OPTIONS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onChange({ ...settings, filter: f.id })}
                className={`h-7 rounded px-2 text-[11px] font-medium cursor-pointer ${
                  settings.filter === f.id ? 'bg-[#e5a94c] text-[#090e1a]' : 'text-[#f5f0e8]/65 hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onCapture}
            className="flex h-9 items-center gap-2 rounded-md bg-[#e5a94c] px-4 text-xs font-semibold text-[#090e1a] transition-colors hover:bg-[#f2be6b] whitespace-nowrap cursor-pointer"
          >
            <Camera className="h-3.5 w-3.5" />
            Capture PNG
          </button>
        </div>
      </div>
    </div>
  );
}
