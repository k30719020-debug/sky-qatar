import { Plane, Play, LogOut, Sunrise, Sun, Sunset, Moon, Volume2, VolumeX, Sparkles, Building2 } from 'lucide-react';
import type { AircraftSpec, MapStyle, TimeOfDay } from '../types';
import { TIME_OPTIONS, TIME_PRESETS } from '../data/world';

interface MainMenuProps {
  selectedAircraft: AircraftSpec;
  timeOfDay: TimeOfDay;
  mapStyle: MapStyle;
  muted: boolean;
  onPlay: () => void;
  onOpenHangar: () => void;
  onSelectTime: (tod: TimeOfDay) => void;
  onSelectMapStyle: (style: MapStyle) => void;
  onToggleMute: () => void;
  onExit: () => void;
}

const TIME_ICONS: Record<TimeOfDay, typeof Sun> = {
  dawn: Sunrise,
  noon: Sun,
  dusk: Sunset,
  night: Moon,
};

export function MainMenu({
  selectedAircraft,
  timeOfDay,
  mapStyle,
  muted,
  onPlay,
  onOpenHangar,
  onSelectTime,
  onSelectMapStyle,
  onToggleMute,
  onExit,
}: MainMenuProps) {
  return (
    <div
      className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between overflow-y-auto p-4 sm:p-6 md:p-10"
      style={{
        paddingTop: 'max(16px, env(safe-area-inset-top))',
        paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
        paddingLeft: 'max(16px, env(safe-area-inset-left))',
        paddingRight: 'max(16px, env(safe-area-inset-right))',
      }}
    >
      {/* Subtle top-bottom luminance scrims for crisp readability without blocking skyline */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            mapStyle === 'cartoon'
              ? 'linear-gradient(180deg, rgba(16,42,74,0.42) 0%, rgba(16,42,74,0.0) 38%, rgba(16,42,74,0.0) 56%, rgba(14,34,62,0.78) 100%)'
              : 'linear-gradient(180deg, rgba(9,14,26,0.52) 0%, rgba(9,14,26,0.08) 38%, rgba(9,14,26,0.08) 58%, rgba(9,14,26,0.84) 100%)',
        }}
      />

      {/* Minimal Top Bar */}
      <header className="pointer-events-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div
            className={`h-2.5 w-2.5 rotate-45 ${mapStyle === 'cartoon' ? 'bg-[#38d6ff]' : 'bg-[#e5a94c]'}`}
            aria-hidden="true"
          />
          <span className="font-display text-base sm:text-lg font-semibold tracking-wider text-[#f5f0e8] uppercase whitespace-nowrap shrink-0">
            Skyward Qatar
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-4">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-md border border-white/15 bg-[#090e1a]/80 text-[#f5f0e8]/85 transition-colors hover:border-[#e5a94c]/60 hover:text-white cursor-pointer"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onExit}
            className="flex h-9 sm:h-10 items-center gap-1.5 sm:gap-2 rounded-md border border-white/15 bg-[#090e1a]/80 px-3 sm:px-4 text-xs font-medium text-[#f5f0e8]/85 transition-colors hover:border-white/40 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Exit
          </button>
        </div>
      </header>

      {/* Bottom anchored title & primary controls — compact on phones so Play is always visible! */}
      <div className="pointer-events-auto mt-auto flex flex-col gap-4 sm:gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-xl">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-medium tracking-wide text-[#e5a94c]">
            <span>{mapStyle === 'cartoon' ? 'Cartoon Doha World' : 'Doha 3D Digital Twin'}</span>
            <span aria-hidden="true" className="text-white/35">·</span>
            <span className="text-[#f5f0e8]/85">{selectedAircraft.name}</span>
          </div>

          <h1
            className="font-display text-4xl font-bold leading-[0.98] tracking-tight text-[#f5f0e8] sm:text-6xl md:text-7xl"
            style={{ textWrap: 'balance' }}
          >
            Skyward Qatar
          </h1>
          <p className="mt-2 max-w-md text-xs leading-relaxed text-[#f5f0e8]/82 sm:mt-3 sm:text-sm md:text-[15px]">
            {mapStyle === 'cartoon'
              ? 'Bright, colorful cartoon Doha packed with toy skyscrapers, turquoise waves, stadiums, and sky challenges.'
              : 'Fly across full 3D West Bay, Lusail, The Pearl, and Hamad International Airport under shifting Arabian light.'}
          </p>

          {/* World Style Chooser: Realistic 3D vs Cartoon World */}
          <div className="mt-3 sm:mt-5 inline-flex items-center gap-1 rounded-lg border border-white/20 bg-[#090e1a]/88 p-1">
            <button
              type="button"
              onClick={() => onSelectMapStyle('realistic')}
              className={`flex h-9 items-center gap-1.5 sm:gap-2 rounded-md px-3 sm:px-4 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                mapStyle === 'realistic'
                  ? 'bg-[#e5a94c] text-[#090e1a]'
                  : 'text-[#f5f0e8]/80 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              Realistic 3D
            </button>
            <button
              type="button"
              onClick={() => onSelectMapStyle('cartoon')}
              className={`flex h-9 items-center gap-1.5 sm:gap-2 rounded-md px-3 sm:px-4 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                mapStyle === 'cartoon'
                  ? 'bg-[#38d6ff] text-[#072033]'
                  : 'text-[#f5f0e8]/80 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Cartoon World
            </button>
          </div>

          <div className="mt-3 sm:mt-4 flex flex-wrap items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={onPlay}
              className={`flex h-11 sm:h-12 items-center gap-2 rounded-md px-5 sm:px-7 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mapStyle === 'cartoon'
                  ? 'bg-[#38d6ff] text-[#072033] hover:bg-[#6be2ff]'
                  : 'bg-[#e5a94c] text-[#090e1a] hover:bg-[#f2be6b]'
              }`}
            >
              <Play className="h-4 w-4 fill-current" />
              {mapStyle === 'cartoon' ? 'Play Cartoon Map' : 'Play Realistic Map'}
            </button>
            <button
              type="button"
              onClick={onOpenHangar}
              className="flex h-11 sm:h-12 items-center gap-2 rounded-md border border-white/22 bg-[#090e1a]/86 px-4 sm:px-6 text-sm font-medium text-[#f5f0e8] transition-colors hover:border-[#e5a94c]/70 hover:bg-[#101829]/90 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plane className="h-4 w-4" />
              Hangar
            </button>
          </div>
        </div>

        {/* Clean segmented Time-of-Day control */}
        <div className="flex flex-col items-start gap-1.5 sm:gap-2 lg:items-end">
          <span className="hidden sm:inline text-xs font-medium text-[#f5f0e8]/75">
            Lighting · {TIME_PRESETS[timeOfDay].description}
          </span>
          <div className="flex flex-wrap items-center gap-1 rounded-md border border-white/15 bg-[#090e1a]/86 p-1">
            {TIME_OPTIONS.map((tod) => {
              const Icon = TIME_ICONS[tod];
              const active = tod === timeOfDay;
              return (
                <button
                  key={tod}
                  type="button"
                  onClick={() => onSelectTime(tod)}
                  className={`flex h-8 sm:h-9 items-center gap-1.5 rounded px-2.5 sm:px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#e5a94c] text-[#090e1a]'
                      : 'text-[#f5f0e8]/80 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {TIME_PRESETS[tod].label}
                </button>
              );
            })}
          </div>
          <span className="hidden sm:inline text-[10px] text-[#f5f0e8]/45">
            Imagery: Esri World Imagery · Buildings: © OpenStreetMap contributors
          </span>
        </div>
      </div>
    </div>
  );
}
