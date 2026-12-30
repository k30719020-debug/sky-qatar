import { useState } from 'react';
import { ArrowLeft, MapPin, Play } from 'lucide-react';
import type { AircraftClass, AircraftSpec, StartLocationId, TimeOfDay } from '../types';
import { AIRCRAFT_FLEET } from '../data/aircraft';
import { START_LOCATIONS, TIME_OPTIONS, TIME_PRESETS } from '../data/world';

interface HangarViewProps {
  selectedAircraft: AircraftSpec;
  startLocationId: StartLocationId;
  timeOfDay: TimeOfDay;
  onSelectAircraft: (id: string) => void;
  onSelectStart: (id: StartLocationId) => void;
  onSelectTime: (tod: TimeOfDay) => void;
  onLaunch: () => void;
  onBack: () => void;
}

const CLASS_TABS: { id: AircraftClass; label: string }[] = [
  { id: 'military', label: 'Military Jets' },
  { id: 'commercial', label: 'Commercial' },
  { id: 'special', label: 'Special Aircraft' },
];

export function HangarView({
  selectedAircraft,
  startLocationId,
  timeOfDay,
  onSelectAircraft,
  onSelectStart,
  onSelectTime,
  onLaunch,
  onBack,
}: HangarViewProps) {
  const [activeClass, setActiveClass] = useState<AircraftClass>(selectedAircraft.aircraftClass);
  const filtered = AIRCRAFT_FLEET.filter((a) => a.aircraftClass === activeClass);

  const handleClassChange = (cls: AircraftClass) => {
    setActiveClass(cls);
    const first = AIRCRAFT_FLEET.find((a) => a.aircraftClass === cls);
    if (first) onSelectAircraft(first.id);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-5 md:p-8">
      {/* Subtle bottom scrim */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'linear-gradient(180deg, rgba(9,14,26,0.58) 0%, rgba(9,14,26,0.0) 28%, rgba(9,14,26,0.0) 58%, rgba(9,14,26,0.86) 100%)',
        }}
      />

      {/* Top Row: Back + Class Selector + Time Quick Switch */}
      <header className="pointer-events-auto flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-10 items-center gap-2 rounded-md border border-white/15 bg-[#090e1a]/82 px-4 text-xs font-medium text-[#f5f0e8] transition-colors hover:border-[#e5a94c]/60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Menu
          </button>
          <span className="font-display text-xl font-semibold tracking-wide text-[#f5f0e8] whitespace-nowrap shrink-0">
            Aircraft Hangar
          </span>
        </div>

        {/* 3-Class Segmented Filter */}
        <div className="flex items-center gap-1 rounded-md border border-white/15 bg-[#090e1a]/82 p-1">
          {CLASS_TABS.map((tab) => {
            const active = tab.id === activeClass;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleClassChange(tab.id)}
                className={`h-8 rounded px-4 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#e5a94c] text-[#090e1a]'
                    : 'text-[#f5f0e8]/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="hidden items-center gap-1 rounded-md border border-white/15 bg-[#090e1a]/82 p-1 sm:flex">
          {TIME_OPTIONS.map((tod) => (
            <button
              key={tod}
              type="button"
              onClick={() => onSelectTime(tod)}
              className={`h-8 rounded px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tod === timeOfDay ? 'bg-white/20 text-white' : 'text-[#f5f0e8]/65 hover:text-white'
              }`}
            >
              {TIME_PRESETS[tod].label}
            </button>
          ))}
        </div>
      </header>

      {/* Center stays 100% open so the player can orbit the 3D aircraft */}
      <div className="pointer-events-none text-center text-xs text-[#f5f0e8]/50">
        Drag to orbit · Scroll to zoom
      </div>

      {/* Bottom Docked Selection & Specs Console */}
      <div className="pointer-events-auto mx-auto w-full max-w-[1160px] rounded-lg border border-white/15 bg-[#090e1a]/86 p-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          {/* Selected Aircraft Identity + Specs */}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#e5a94c]">
              <span>{selectedAircraft.classLabel}</span>
              <span aria-hidden="true" className="text-white/30">·</span>
              <span className="text-[#f5f0e8]/75">{selectedAircraft.manufacturer}</span>
              <span aria-hidden="true" className="text-white/30">·</span>
              <span className="text-[#f5f0e8]/75">{selectedAircraft.role}</span>
            </div>
            <h2 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#f5f0e8]">
              {selectedAircraft.name}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#f5f0e8]/75">
              {selectedAircraft.tagline}
            </p>

            {/* Fleet Cards inside Active Class (2-3 columns for 5-6 aircraft) */}
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {filtered.map((ac) => {
                const active = ac.id === selectedAircraft.id;
                return (
                  <button
                    key={ac.id}
                    type="button"
                    onClick={() => onSelectAircraft(ac.id)}
                    className={`min-w-0 rounded-md border px-3 py-2 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[#e5a94c] bg-[#e5a94c]/18 text-[#f5f0e8]'
                        : 'border-white/12 bg-white/5 text-[#f5f0e8]/75 hover:border-white/30 hover:text-white'
                    }`}
                  >
                    <div className="truncate text-xs font-semibold">{ac.name}</div>
                    <div className="truncate font-mono text-[10px] tabular-nums text-[#f5f0e8]/60">
                      {ac.specs.topSpeed} · {ac.specs.ceiling}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Performance Bars */}
          <div className="grid w-full grid-cols-2 gap-x-6 gap-y-2.5 lg:w-[270px] lg:grid-cols-1">
            {[
              { label: 'Top Speed', val: selectedAircraft.stats.speed, raw: selectedAircraft.specs.topSpeed },
              { label: 'Climb Rate', val: selectedAircraft.stats.climb, raw: selectedAircraft.specs.climbRate },
              { label: 'Agility', val: selectedAircraft.stats.agility, raw: `${selectedAircraft.stats.agility}%` },
              { label: 'Wingspan', val: selectedAircraft.stats.range, raw: selectedAircraft.specs.wingspan },
            ].map((stat) => (
              <div key={stat.label}>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="text-[#f5f0e8]/65">{stat.label}</span>
                  <span className="font-mono tabular-nums text-[#f5f0e8]">{stat.raw}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-sm bg-white/12">
                  <div
                    className="h-full bg-[#e5a94c] transition-all duration-200"
                    style={{ width: `${stat.val}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Start Location & Launch Action */}
          <div className="flex flex-col gap-3 lg:w-[260px]">
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[#f5f0e8]/65">
                <MapPin className="h-3 w-3 text-[#e5a94c]" />
                Departure Location
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {START_LOCATIONS.slice(0, 4).map((loc) => {
                  const active = loc.id === startLocationId;
                  return (
                    <button
                      key={loc.id}
                      type="button"
                      onClick={() => onSelectStart(loc.id)}
                      className={`truncate rounded border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-[#e5a94c]/80 bg-[#e5a94c]/20 text-[#f5f0e8]'
                          : 'border-white/12 bg-white/5 text-[#f5f0e8]/70 hover:text-white'
                      }`}
                    >
                      {loc.name.replace(' Run', '').replace('Hamad Runway 34R', 'Hamad 34R')}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={onLaunch}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[#e5a94c] px-5 text-sm font-semibold text-[#090e1a] transition-colors hover:bg-[#f2be6b] whitespace-nowrap cursor-pointer"
            >
              <Play className="h-4 w-4 fill-current" />
              Launch Flight
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
