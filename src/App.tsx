import { useEffect, useRef, useState } from 'react';
import { Play, Plane, Radio, RotateCcw, Home, Users, X } from 'lucide-react';
import type {
  AppScreen,
  CameraMode,
  MapStyle,
  PhotoFilter,
  PhotoSettings,
  StartLocationId,
  TelemetrySnapshot,
  TimeOfDay,
} from './types';
import { DEFAULT_AIRCRAFT_ID, getAircraftById } from './data/aircraft';
import { SkywardEngine } from './scene/SkywardEngine';
import { MultiplayerClient } from './net/multiplayer';
import { MainMenu } from './components/MainMenu';
import { HangarView } from './components/HangarView';
import { HudOverlay } from './components/HudOverlay';
import { BottomDock } from './components/BottomDock';
import { DohaMap } from './components/DohaMap';
import { PhotoModeOverlay } from './components/PhotoModeOverlay';
import { TouchControls } from './components/TouchControls';

const DEFAULT_TELEMETRY: TelemetrySnapshot = {
  speedKts: 0,
  mach: 0,
  altitudeFt: 0,
  aglFt: 0,
  headingDeg: 353,
  pitchDeg: 0,
  rollDeg: 0,
  verticalSpeedFpm: 0,
  throttle: 0,
  afterburner: false,
  gearDown: true,
  airbrake: false,
  onGround: true,
  stalling: false,
  crashed: false,
  crashReason: null,
  crashTargetName: null,
  crashSpeedKts: 0,
  sonicBoomTimer: 0,
  districtName: "Hamad Int'l Airport",
  gForce: 1,
  activeChallengeId: null,
  challengeRingIndex: 0,
  challengeTotalRings: 0,
  challengeElapsedSec: 0,
  challengeCompleted: false,
  touchAndGoCount: 0,
  nextRingMarker: null,
  lastToast: null,
  toastKey: 0,
  photoFilter: 'natural',
  cameraMode: 'chase',
  fps: 60,
  worldX: 0,
  worldZ: 0,
  trafficPlanes: [],
  nearbyLandmarks: [],
  remotePlayers: [],
  onlineCount: 1,
  mpConnected: false,
};

const FILTER_CSS: Record<PhotoFilter, string> = {
  natural: 'none',
  golden: 'sepia(0.28) saturate(1.22) contrast(1.06)',
  crisp: 'contrast(1.14) saturate(1.08) brightness(1.03)',
  mono: 'grayscale(1) contrast(1.16)',
};

const STORAGE_KEY_AIRCRAFT = 'skyward_qatar_aircraft';
const STORAGE_KEY_TIME = 'skyward_qatar_time';
const STORAGE_KEY_RECORDS = 'skyward_qatar_records';
const STORAGE_KEY_CALLSIGN = 'skyward_qatar_callsign';
const STORAGE_KEY_MAP_STYLE = 'skyward_qatar_map_style';

const ONLINE_ROOMS = [
  { id: 'doha-main', label: 'Doha Main' },
  { id: 'lusail-race', label: 'Lusail Air Race' },
  { id: 'hamad-atc', label: 'Hamad Approach' },
];

const RADIO_CALLOUTS = ['Follow me!', 'Over West Bay!', 'Stadium Run!', 'Hamad 34R!'];

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SkywardEngine | null>(null);
  const mpRef = useRef<MultiplayerClient | null>(null);
  const screenRef = useRef<AppScreen>('menu');

  const [screen, setScreen] = useState<AppScreen>('menu');
  const [aircraftId, setAircraftId] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_AIRCRAFT) || DEFAULT_AIRCRAFT_ID;
    } catch {
      return DEFAULT_AIRCRAFT_ID;
    }
  });
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_TIME) as TimeOfDay | null;
      return saved && ['dawn', 'noon', 'dusk', 'night'].includes(saved) ? saved : 'dusk';
    } catch {
      return 'dusk';
    }
  });
  const [mapStyle, setMapStyle] = useState<MapStyle>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_MAP_STYLE);
      return saved === 'cartoon' ? 'cartoon' : 'realistic';
    } catch {
      return 'realistic';
    }
  });
  const [startLocationId, setStartLocationId] = useState<StartLocationId>('hamad_runway');
  const [muted, setMuted] = useState(false);
  const [dockHidden, setDockHidden] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [onlineOpen, setOnlineOpen] = useState(false);
  const [radioFeed, setRadioFeed] = useState<string | null>(null);
  const [callsign, setCallsign] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_CALLSIGN);
      if (saved) return saved;
    } catch {
      // ignore
    }
    return `QTR-${Math.floor(100 + Math.random() * 899)}`;
  });
  const [room, setRoom] = useState('doha-main');
  const detectMobileDevice = (): boolean => {
    if (typeof window === 'undefined') return false;
    const hasTouch =
      'ontouchstart' in window ||
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
    const isCoarse =
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(pointer: coarse)').matches ||
        window.matchMedia('(hover: none)').matches);
    const isMobileUa =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|Mobile|Tablet|IEMobile|Opera Mini|Silk|Kindle|BlackBerry/i.test(
        navigator.userAgent
      );
    const isNarrowNoFine =
      window.innerWidth <= 920 &&
      !(typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches);
    return hasTouch || isCoarse || isMobileUa || isNarrowNoFine;
  };
  const userOverrodeTouchRef = useRef(false);
  const [touchEnabled, setTouchEnabled] = useState<boolean>(() => detectMobileDevice());
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(DEFAULT_TELEMETRY);
  const [photoSettings, setPhotoSettings] = useState<PhotoSettings>({
    fov: 50,
    rollDeg: 0,
    filter: 'natural',
    hideUi: false,
    exposure: 1.0,
  });

  const crashedRef = useRef(false);
  const mapOpenRef = useRef(false);
  const onlineOpenRef = useRef(false);
  const radioTimerRef = useRef<number | null>(null);

  useEffect(() => {
    onlineOpenRef.current = onlineOpen;
  }, [onlineOpen]);

  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);

  useEffect(() => {
    mapOpenRef.current = mapOpen;
  }, [mapOpen]);

  useEffect(() => {
    crashedRef.current = telemetry.crashed;
  }, [telemetry.crashed]);

  // Automatically switch to mobile touch controls on first touch or coarse-pointer/mobile viewport change
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const autoEnable = () => {
      if (!userOverrodeTouchRef.current) setTouchEnabled(true);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') autoEnable();
    };
    const onResizeOrMedia = () => {
      if (!userOverrodeTouchRef.current && detectMobileDevice()) {
        setTouchEnabled(true);
      }
    };
    const coarseMq =
      typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
    window.addEventListener('touchstart', autoEnable, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('resize', onResizeOrMedia);
    coarseMq?.addEventListener?.('change', onResizeOrMedia);
    return () => {
      window.removeEventListener('touchstart', autoEnable);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onResizeOrMedia);
      coarseMq?.removeEventListener?.('change', onResizeOrMedia);
    };
  }, []);

  // Mount WebGL engine once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const mp = new MultiplayerClient({
      onStatus: (connected, _selfId, onlineCount) => {
        engineRef.current?.setMultiplayerMeta(Math.max(1, onlineCount), connected);
      },
      onSyncPlayers: (players) => {
        engineRef.current?.syncRemotePlayers(players);
      },
      onPlayerCrash: (_id, x, y, z, isWater) => {
        engineRef.current?.triggerRemoteExplosion(x, y, z, isWater);
      },
      onCallout: (sender, msg) => {
        setRadioFeed(`${sender}: ${msg}`);
        if (radioTimerRef.current !== null) window.clearTimeout(radioTimerRef.current);
        radioTimerRef.current = window.setTimeout(() => setRadioFeed(null), 4000);
      },
    });
    mpRef.current = mp;

    const engine = new SkywardEngine(
      mount,
      aircraftId,
      (snap) => {
        setTelemetry(snap);
        if (screenRef.current === 'flying' && engineRef.current) {
          mp.sendState(engineRef.current.getLocalNetworkState());
        }
      },
      (challengeId, timeSec) => {
        try {
          const raw = localStorage.getItem(STORAGE_KEY_RECORDS);
          const records: Record<string, number> = raw ? JSON.parse(raw) : {};
          if (!records[challengeId] || timeSec < records[challengeId]) {
            records[challengeId] = timeSec;
            localStorage.setItem(STORAGE_KEY_RECORDS, JSON.stringify(records));
          }
        } catch {
          // ignore storage quota errors
        }
      },
      (crash) => {
        mp.sendCrash(crash.x, crash.y, crash.z, crash.reason === 'water');
      }
    );
    engine.setTimeOfDay(timeOfDay);
    engine.setMapStyle(mapStyle);
    engineRef.current = engine;
    mp.connect(callsign, aircraftId, room);

    return () => {
      if (radioTimerRef.current !== null) window.clearTimeout(radioTimerRef.current);
      mp.dispose();
      mpRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep multiplayer profile synced when player changes callsign, aircraft, or room
  useEffect(() => {
    mpRef.current?.setProfile(callsign.trim() || 'QTR-001', aircraftId, room);
  }, [callsign, aircraftId, room]);

  // Global keyboard shortcuts (Esc, H, P, M)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      const current = screenRef.current;
      if (e.repeat) return;

      if (e.code === 'Escape') {
        if (current === 'flying' && onlineOpenRef.current) {
          setOnlineOpen(false);
        } else if (current === 'flying' && mapOpenRef.current) {
          setMapOpen(false);
        } else if (current === 'flying') {
          engineRef.current?.setScreen('paused');
          setScreen('paused');
        } else if (current === 'paused') {
          engineRef.current?.setScreen('flying');
          setScreen('flying');
        } else if (current === 'photo') {
          engineRef.current?.setScreen('flying');
          setScreen('flying');
        } else if (current === 'hangar') {
          engineRef.current?.setScreen('menu');
          setScreen('menu');
        }
      } else if (e.code === 'KeyH' && current === 'flying') {
        setDockHidden((prev) => !prev);
      } else if (e.code === 'KeyP' && current === 'flying') {
        setMapOpen(false);
        engineRef.current?.playUiClick();
        engineRef.current?.setScreen('photo');
        setScreen('photo');
      } else if (e.code === 'KeyM' && current === 'flying' && !crashedRef.current) {
        engineRef.current?.playUiClick();
        setMapOpen((prev) => !prev);
      } else if (e.code === 'KeyN' || (e.code === 'KeyM' && current !== 'flying')) {
        setMuted((prev) => {
          const next = !prev;
          engineRef.current?.setMuted(next);
          return next;
        });
      } else if ((e.code === 'Enter' || e.code === 'KeyR') && current === 'flying' && crashedRef.current) {
        engineRef.current?.playUiClick();
        engineRef.current?.launchFlight(startLocationId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [startLocationId]);

  const selectedAircraft = getAircraftById(aircraftId);

  const handleSelectTime = (tod: TimeOfDay) => {
    engineRef.current?.playUiClick();
    setTimeOfDay(tod);
    engineRef.current?.setTimeOfDay(tod);
    try {
      localStorage.setItem(STORAGE_KEY_TIME, tod);
    } catch {
      // ignore
    }
  };

  const handleSelectMapStyle = (style: MapStyle) => {
    engineRef.current?.playUiClick();
    setMapStyle(style);
    engineRef.current?.setMapStyle(style);
    try {
      localStorage.setItem(STORAGE_KEY_MAP_STYLE, style);
    } catch {
      // ignore
    }
  };

  const handleSelectAircraft = (id: string) => {
    engineRef.current?.playUiClick();
    setAircraftId(id);
    engineRef.current?.setAircraft(id);
    try {
      localStorage.setItem(STORAGE_KEY_AIRCRAFT, id);
    } catch {
      // ignore
    }
  };

  const handleSelectStart = (id: StartLocationId) => {
    engineRef.current?.playUiClick();
    setStartLocationId(id);
    engineRef.current?.setStartLocation(id);
  };

  const handlePlay = () => {
    engineRef.current?.playUiClick();
    if (!userOverrodeTouchRef.current && detectMobileDevice()) {
      setTouchEnabled(true);
    }
    engineRef.current?.launchFlight(startLocationId);
    setDockHidden(false);
    setMapOpen(false);
    setScreen('flying');
  };

  const handleOpenHangar = () => {
    engineRef.current?.playUiClick();
    setMapOpen(false);
    engineRef.current?.setScreen('hangar');
    setScreen('hangar');
  };

  const handleBackToMenu = () => {
    engineRef.current?.playUiClick();
    engineRef.current?.setScreen('menu');
    setScreen('menu');
  };

  const handleExit = () => {
    engineRef.current?.playUiClick();
    engineRef.current?.setScreen('exited');
    setScreen('exited');
  };

  const handleToggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      engineRef.current?.setMuted(next);
      return next;
    });
  };

  const handlePhotoChange = (next: PhotoSettings) => {
    setPhotoSettings(next);
    engineRef.current?.setPhotoSettings(next);
  };

  const handleOpenPhoto = () => {
    engineRef.current?.playUiClick();
    const fresh: PhotoSettings = { ...photoSettings, hideUi: false };
    setPhotoSettings(fresh);
    engineRef.current?.setScreen('photo');
    engineRef.current?.setPhotoSettings(fresh);
    setScreen('photo');
  };

  const handleClosePhoto = () => {
    engineRef.current?.playUiClick();
    engineRef.current?.setScreen('flying');
    setScreen('flying');
  };

  const handleSelectCamera = (mode: CameraMode) => {
    engineRef.current?.playUiClick();
    engineRef.current?.setCameraMode(mode);
  };

  const handleStartChallenge = (id: string | null) => {
    engineRef.current?.playUiClick();
    engineRef.current?.startChallenge(id);
  };

  const handleTeleport = (id: StartLocationId) => {
    engineRef.current?.playUiClick();
    setStartLocationId(id);
    engineRef.current?.teleportTo(id);
  };

  const canvasFilter = screen === 'photo' ? FILTER_CSS[photoSettings.filter] : 'none';

  return (
    <div className="relative h-[100dvh] w-screen overflow-hidden bg-[#090e1a]">
      {/* Isolated WebGL Canvas Mount — React overlays never tear this down */}
      <div
        ref={canvasMountRef}
        className="fixed inset-0 h-full w-full"
        style={{ filter: canvasFilter }}
      />

      {screen === 'menu' && (
        <MainMenu
          selectedAircraft={selectedAircraft}
          timeOfDay={timeOfDay}
          mapStyle={mapStyle}
          muted={muted}
          onPlay={handlePlay}
          onOpenHangar={handleOpenHangar}
          onSelectTime={handleSelectTime}
          onSelectMapStyle={handleSelectMapStyle}
          onToggleMute={handleToggleMute}
          onExit={handleExit}
        />
      )}

      {screen === 'hangar' && (
        <HangarView
          selectedAircraft={selectedAircraft}
          startLocationId={startLocationId}
          timeOfDay={timeOfDay}
          onSelectAircraft={handleSelectAircraft}
          onSelectStart={handleSelectStart}
          onSelectTime={handleSelectTime}
          onLaunch={handlePlay}
          onBack={handleBackToMenu}
        />
      )}

      {screen === 'flying' && (
        <>
          {!telemetry.crashed && (
            <>
              <HudOverlay
                telemetry={telemetry}
                aircraft={selectedAircraft}
                muted={muted}
                dockHidden={dockHidden}
                touchEnabled={touchEnabled}
                onOpenPhoto={handleOpenPhoto}
                onOpenHangar={handleOpenHangar}
                onOpenMap={() => {
                  engineRef.current?.playUiClick();
                  setOnlineOpen(false);
                  setMapOpen(true);
                }}
                onOpenOnline={() => {
                  engineRef.current?.playUiClick();
                  setMapOpen(false);
                  setOnlineOpen((p) => !p);
                }}
                onToggleTouch={() => {
                  engineRef.current?.playUiClick();
                  userOverrodeTouchRef.current = true;
                  setTouchEnabled((p) => !p);
                }}
                onPause={() => {
                  engineRef.current?.playUiClick();
                  setMapOpen(false);
                  setOnlineOpen(false);
                  engineRef.current?.setScreen('paused');
                  setScreen('paused');
                }}
                onToggleMute={handleToggleMute}
                onToggleDock={() => setDockHidden((p) => !p)}
              />

              {/* Incoming multiplayer radio callout chip */}
              {radioFeed && (
                <div className="pointer-events-none fixed top-32 left-1/2 z-20 -translate-x-1/2 rounded-md border border-[#30d158]/50 bg-[#091a10]/86 px-3.5 py-1.5 font-mono text-xs font-medium text-[#7ef79e] shadow-lg">
                  <Radio className="mr-1.5 inline h-3 w-3" />
                  {radioFeed}
                </div>
              )}

              {/* Compact Multiplayer Room & Radio Popover */}
              {onlineOpen && (
                <div className="pointer-events-auto fixed top-16 right-3 sm:right-5 z-30 w-72 rounded-lg border border-white/18 bg-[#090e1a]/96 p-4 shadow-2xl">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#f5f0e8]">
                      <Users className="h-3.5 w-3.5 text-[#30d158]" />
                      Online Skies · {telemetry.onlineCount} pilot{telemetry.onlineCount === 1 ? '' : 's'}
                    </div>
                    <button
                      type="button"
                      onClick={() => setOnlineOpen(false)}
                      className="rounded p-1 text-white/60 hover:bg-white/10 hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-3">
                    <label className="text-[10px] font-medium tracking-wider text-white/55">CALLSIGN</label>
                    <input
                      type="text"
                      maxLength={14}
                      value={callsign}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setCallsign(val);
                        try {
                          localStorage.setItem(STORAGE_KEY_CALLSIGN, val);
                        } catch {
                          // ignore
                        }
                      }}
                      className="mt-1 h-8 w-full rounded border border-white/15 bg-white/8 px-2.5 font-mono text-xs text-[#f5f0e8] outline-none focus:border-[#e5a94c]"
                    />
                  </div>

                  <div className="mt-3">
                    <div className="text-[10px] font-medium tracking-wider text-white/55">AIRSPACE ROOM</div>
                    <div className="mt-1 grid grid-cols-3 gap-1">
                      {ONLINE_ROOMS.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => setRoom(r.id)}
                          className={`rounded border px-1.5 py-1 text-[10px] font-medium cursor-pointer ${
                            room === r.id
                              ? 'border-[#30d158] bg-[#30d158]/20 text-[#7ef79e]'
                              : 'border-white/12 bg-white/5 text-white/70 hover:text-white'
                          }`}
                        >
                          {r.label.split(' ')[0]}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mt-3">
                    <div className="text-[10px] font-medium tracking-wider text-white/55">RADIO CALLOUT</div>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {RADIO_CALLOUTS.map((msg) => (
                        <button
                          key={msg}
                          type="button"
                          onClick={() => {
                            mpRef.current?.sendCallout(msg);
                            setRadioFeed(`${callsign || 'YOU'}: ${msg}`);
                            if (radioTimerRef.current !== null) window.clearTimeout(radioTimerRef.current);
                            radioTimerRef.current = window.setTimeout(() => setRadioFeed(null), 3500);
                          }}
                          className="rounded border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-white/85 hover:border-[#e5a94c]/70 hover:text-white cursor-pointer"
                        >
                          {msg}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mt-3 border-t border-white/10 pt-2 font-mono text-[10px] text-white/55">
                    {telemetry.mpConnected ? 'Connected · Share URL to fly together' : 'Reconnecting to airspace…'}
                  </div>
                </div>
              )}

              <DohaMap
                telemetry={telemetry}
                mapStyle={mapStyle}
                expanded={mapOpen}
                hidden={dockHidden || touchEnabled}
                onToggleExpanded={(open) => setMapOpen(open)}
                onTeleportCoords={(x, z, hdg, label) => {
                  engineRef.current?.playUiClick();
                  engineRef.current?.teleportToCoords(x, z, hdg, label);
                }}
                onTeleportLocation={handleTeleport}
              />

              <TouchControls
                visible={touchEnabled && !dockHidden && !mapOpen && !onlineOpen}
                throttle={telemetry.throttle}
                gearDown={telemetry.gearDown}
                onStickChange={(pitch, roll, active) =>
                  engineRef.current?.setVirtualControls({ pitch, roll, active })
                }
                onThrottleChange={(val) => engineRef.current?.setThrottle(val)}
                onAfterburnerHold={(active) => engineRef.current?.setAfterburnerHold(active)}
                onAirbrakeHold={(active) => engineRef.current?.setAirbrakeHold(active)}
                onToggleGear={() => engineRef.current?.toggleGear()}
                onCycleCamera={() => engineRef.current?.cycleCameraMode()}
              />

              <BottomDock
                telemetry={telemetry}
                aircraft={selectedAircraft}
                timeOfDay={timeOfDay}
                hidden={dockHidden}
                compactTouch={touchEnabled}
                onToggleHidden={() => setDockHidden((p) => !p)}
                onThrottleChange={(val) => engineRef.current?.setThrottle(val)}
                onToggleGear={() => engineRef.current?.toggleGear()}
                onSelectCamera={handleSelectCamera}
                onSelectTime={handleSelectTime}
                onTeleport={handleTeleport}
                onStartChallenge={handleStartChallenge}
                onAfterburnerHold={(active) => engineRef.current?.setAfterburnerHold(active)}
              />
            </>
          )}

          {telemetry.crashed && (
            <div className="fixed inset-0 z-30 flex items-end justify-center p-8">
              <div className="w-full max-w-md rounded-lg border border-[#ff5a4f]/50 bg-[#140a0c]/88 p-6 text-center">
                <div className="font-mono text-xs font-semibold tracking-widest text-[#ff6b5f]">
                  {telemetry.crashReason === 'building'
                    ? 'STRUCTURE IMPACT'
                    : telemetry.crashReason === 'water'
                    ? 'WATER DITCHING'
                    : 'HARD IMPACT'}
                </div>
                <h2 className="mt-1 font-display text-4xl font-bold text-[#f5f0e8]">
                  Aircraft Lost
                </h2>
                <p className="mt-1.5 font-mono text-xs tabular-nums text-[#f5f0e8]/75">
                  {telemetry.crashTargetName || telemetry.districtName} · {telemetry.crashSpeedKts} kts
                </p>
                <div className="mt-5 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handlePlay}
                    className="flex h-11 items-center gap-2 rounded-md bg-[#e5a94c] px-6 text-sm font-semibold text-[#090e1a] hover:bg-[#f2be6b] cursor-pointer"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Respawn
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenHangar}
                    className="flex h-11 items-center gap-2 rounded-md border border-white/20 bg-white/5 px-5 text-sm font-medium text-[#f5f0e8] hover:border-white/40 cursor-pointer"
                  >
                    <Plane className="h-4 w-4" />
                    Hangar
                  </button>
                </div>
                <div className="mt-3 text-[11px] text-[#f5f0e8]/50">
                  Press Enter or R to respawn immediately
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {screen === 'photo' && (
        <PhotoModeOverlay
          settings={photoSettings}
          timeOfDay={timeOfDay}
          onChange={handlePhotoChange}
          onSelectTime={handleSelectTime}
          onCapture={() => engineRef.current?.captureScreenshot()}
          onClose={handleClosePhoto}
        />
      )}

      {screen === 'paused' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090e1a]/62 p-6">
          <div className="w-full max-w-sm rounded-lg border border-white/15 bg-[#090e1a]/94 p-6">
            <div className="text-xs font-medium text-[#e5a94c]">
              Flight Paused · {telemetry.districtName}
            </div>
            <h2 className="mt-1 font-display text-3xl font-bold text-[#f5f0e8]">
              {selectedAircraft.name}
            </h2>
            <p className="mt-1 font-mono text-xs tabular-nums text-[#f5f0e8]/65">
              {telemetry.speedKts} kts · {telemetry.altitudeFt} ft · HDG{' '}
              {String(telemetry.headingDeg).padStart(3, '0')}°
            </p>

            <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-md border border-white/12 bg-white/5 p-1">
              <button
                type="button"
                onClick={() => handleSelectMapStyle('realistic')}
                className={`h-8 rounded text-[11px] font-semibold cursor-pointer ${
                  mapStyle === 'realistic' ? 'bg-[#e5a94c] text-[#090e1a]' : 'text-white/75 hover:text-white'
                }`}
              >
                Realistic 3D
              </button>
              <button
                type="button"
                onClick={() => handleSelectMapStyle('cartoon')}
                className={`h-8 rounded text-[11px] font-semibold cursor-pointer ${
                  mapStyle === 'cartoon' ? 'bg-[#38d6ff] text-[#072033]' : 'text-white/75 hover:text-white'
                }`}
              >
                Cartoon World
              </button>
            </div>

            <div className="mt-4 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  engineRef.current?.playUiClick();
                  engineRef.current?.setScreen('flying');
                  setScreen('flying');
                }}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[#e5a94c] text-sm font-semibold text-[#090e1a] hover:bg-[#f2be6b] cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                Resume Flight
              </button>
              <button
                type="button"
                onClick={handlePlay}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-md border border-white/15 bg-white/5 text-xs font-medium text-[#f5f0e8] hover:border-white/35 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restart Departure
              </button>
              <button
                type="button"
                onClick={handleOpenHangar}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-md border border-white/15 bg-white/5 text-xs font-medium text-[#f5f0e8] hover:border-white/35 cursor-pointer"
              >
                <Plane className="h-3.5 w-3.5" />
                Switch Aircraft
              </button>
              <button
                type="button"
                onClick={handleBackToMenu}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-md border border-white/10 text-xs font-medium text-[#f5f0e8]/70 hover:text-white cursor-pointer"
              >
                <Home className="h-3.5 w-3.5" />
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {screen === 'exited' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090e1a]/76 p-6">
          <div className="w-full max-w-md rounded-lg border border-white/15 bg-[#090e1a]/95 p-8 text-center">
            <div className="mx-auto mb-3 h-2.5 w-2.5 rotate-45 bg-[#e5a94c]" aria-hidden="true" />
            <h2 className="font-display text-4xl font-bold text-[#f5f0e8]">Session Concluded</h2>
            <p className="mt-2 text-sm text-[#f5f0e8]/75">
              Thank you for flying over Doha, Lusail, The Pearl, and Hamad International Airport.
            </p>
            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleBackToMenu}
                className="flex h-11 items-center gap-2 rounded-md bg-[#e5a94c] px-6 text-sm font-semibold text-[#090e1a] hover:bg-[#f2be6b] cursor-pointer"
              >
                Return to Menu
              </button>
              <button
                type="button"
                onClick={handlePlay}
                className="flex h-11 items-center gap-2 rounded-md border border-white/20 px-5 text-sm font-medium text-[#f5f0e8] hover:border-white/40 cursor-pointer"
              >
                Fly Again
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
