/**
 * 100% procedural Web Audio API sound engine for Skyward Qatar.
 * Synthesizes cabin rumble, turbine spool/whine, afterburner roar, wind shear,
 * supersonic boom, subtle radio chatter blips, stall warning, and checkpoint chimes.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private turbineOsc: OscillatorNode | null = null;
  private turbineGain: GainNode | null = null;
  private turbineFilter: BiquadFilterNode | null = null;
  private rumbleOsc: OscillatorNode | null = null;
  private rumbleGain: GainNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private burnerFilter: BiquadFilterNode | null = null;
  private burnerGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private initialized = false;
  private radioTimer = 6;
  private stallCooldown = 0;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.42;
      master.connect(ctx.destination);
      this.masterGain = master;

      // White noise buffer (2 seconds looped)
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = noiseBuf;

      // Turbine high-pitched whine
      const tOsc = ctx.createOscillator();
      tOsc.type = 'sawtooth';
      tOsc.frequency.value = 110;
      const tFilter = ctx.createBiquadFilter();
      tFilter.type = 'bandpass';
      tFilter.frequency.value = 420;
      tFilter.Q.value = 2.5;
      const tGain = ctx.createGain();
      tGain.gain.value = 0;
      tOsc.connect(tFilter);
      tFilter.connect(tGain);
      tGain.connect(master);
      tOsc.start();
      this.turbineOsc = tOsc;
      this.turbineFilter = tFilter;
      this.turbineGain = tGain;

      // Low cabin / jet rumble
      const rOsc = ctx.createOscillator();
      rOsc.type = 'triangle';
      rOsc.frequency.value = 52;
      const rGain = ctx.createGain();
      rGain.gain.value = 0;
      rOsc.connect(rGain);
      rGain.connect(master);
      rOsc.start();
      this.rumbleOsc = rOsc;
      this.rumbleGain = rGain;

      // Wind shear noise
      const wSrc = ctx.createBufferSource();
      wSrc.buffer = noiseBuf;
      wSrc.loop = true;
      const wFilter = ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.value = 600;
      wFilter.Q.value = 0.7;
      const wGain = ctx.createGain();
      wGain.gain.value = 0;
      wSrc.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(master);
      wSrc.start();
      this.noiseSource = wSrc;
      this.windFilter = wFilter;
      this.windGain = wGain;

      // Afterburner roar (separate filtered noise branch)
      const bSrc = ctx.createBufferSource();
      bSrc.buffer = noiseBuf;
      bSrc.loop = true;
      const bFilter = ctx.createBiquadFilter();
      bFilter.type = 'lowpass';
      bFilter.frequency.value = 260;
      const bGain = ctx.createGain();
      bGain.gain.value = 0;
      bSrc.connect(bFilter);
      bFilter.connect(bGain);
      bGain.connect(master);
      bSrc.start();
      this.burnerFilter = bFilter;
      this.burnerGain = bGain;

      this.initialized = true;
    } catch {
      // Web Audio blocked or unavailable
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.08);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateFlight(params: {
    active: boolean;
    throttle: number;
    speedKts: number;
    afterburner: boolean;
    stalling: boolean;
    isProp: boolean;
    isJet: boolean;
    dt: number;
  }): void {
    if (!this.initialized || !this.ctx) return;
    const t = this.ctx.currentTime;

    if (!params.active) {
      // Quiet ambient state on menus / photo mode
      this.turbineGain?.gain.setTargetAtTime(0.0, t, 0.25);
      this.rumbleGain?.gain.setTargetAtTime(0.015, t, 0.25);
      this.windGain?.gain.setTargetAtTime(0.025, t, 0.25);
      this.windFilter?.frequency.setTargetAtTime(280, t, 0.25);
      this.burnerGain?.gain.setTargetAtTime(0.0, t, 0.2);
      return;
    }

    const speedNorm = Math.min(params.speedKts / 900, 1.4);
    const thr = Math.max(0.05, params.throttle);

    // Turbine / Prop pitch
    if (this.turbineOsc && this.turbineFilter && this.turbineGain) {
      const baseFreq = params.isProp ? 68 + thr * 92 : params.isJet ? 150 + thr * 280 : 105 + thr * 155;
      this.turbineOsc.frequency.setTargetAtTime(baseFreq, t, 0.1);
      this.turbineFilter.frequency.setTargetAtTime(
        params.isProp ? 260 + thr * 220 : 480 + thr * 950,
        t,
        0.1
      );
      this.turbineGain.gain.setTargetAtTime(
        (params.isProp ? 0.075 : 0.048) * (0.4 + thr * 0.7),
        t,
        0.12
      );
    }

    // Cabin rumble
    if (this.rumbleOsc && this.rumbleGain) {
      this.rumbleOsc.frequency.setTargetAtTime(42 + thr * 34 + speedNorm * 16, t, 0.12);
      this.rumbleGain.gain.setTargetAtTime(0.055 + thr * 0.08 + speedNorm * 0.04, t, 0.12);
    }

    // Wind shear
    if (this.windFilter && this.windGain) {
      this.windFilter.frequency.setTargetAtTime(240 + speedNorm * 1450, t, 0.12);
      this.windGain.gain.setTargetAtTime(Math.min(0.24, 0.015 + speedNorm * 0.16), t, 0.12);
    }

    // Afterburner roar
    if (this.burnerGain && this.burnerFilter) {
      const bLevel = params.afterburner ? 0.34 : thr * 0.08;
      this.burnerGain.gain.setTargetAtTime(bLevel, t, 0.12);
      this.burnerFilter.frequency.setTargetAtTime(params.afterburner ? 420 : 190, t, 0.12);
    }

    // Stall warning chime
    this.stallCooldown = Math.max(0, this.stallCooldown - params.dt);
    if (params.stalling && this.stallCooldown <= 0) {
      this.playTone(940, 0.11, 0.09, 'triangle');
      this.stallCooldown = 0.42;
    }

    // Subtle occasional radio chatter blip
    this.radioTimer -= params.dt;
    if (this.radioTimer <= 0) {
      this.radioTimer = 14 + Math.random() * 18;
      if (Math.random() < 0.55) {
        this.playRadioChatter();
      }
    }
  }

  public playSonicBoom(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;

    // Deep sub-bass thump
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, t);
    osc.frequency.exponentialRampToValueAtTime(26, t + 0.55);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(0.65, t);
    oGain.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
    osc.connect(oGain);
    oGain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.7);

    // Filtered crack
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800, t);
    filter.frequency.exponentialRampToValueAtTime(180, t + 0.45);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.55, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.6);
  }

  public playCheckpointChime(final = false): void {
    if (!this.initialized || !this.ctx || this.muted) return;
    if (final) {
      this.playTone(587.3, 0.16, 0.12, 'sine', 0);
      this.playTone(784.0, 0.18, 0.12, 'sine', 0.1);
      this.playTone(1046.5, 0.42, 0.14, 'sine', 0.22);
    } else {
      this.playTone(659.25, 0.14, 0.1, 'sine', 0);
      this.playTone(987.77, 0.24, 0.11, 'sine', 0.08);
    }
  }

  public playTouchdown(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400, t);
    filter.Q.value = 3.2;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.24);
  }

  public playCrashExplosion(isWater: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;

    // Deep sub-bass impact shockwave
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(isWater ? 92 : 128, t);
    sub.frequency.exponentialRampToValueAtTime(20, t + 1.15);
    const sGain = this.ctx.createGain();
    sGain.gain.setValueAtTime(0.9, t);
    sGain.gain.exponentialRampToValueAtTime(0.001, t + 1.25);
    sub.connect(sGain);
    sGain.connect(this.masterGain);
    sub.start(t);
    sub.stop(t + 1.3);

    // Wide roaring explosion / water splash burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = isWater ? 'bandpass' : 'lowpass';
    filter.frequency.setValueAtTime(isWater ? 950 : 2200, t);
    filter.frequency.exponentialRampToValueAtTime(isWater ? 240 : 140, t + 1.5);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.85, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 1.65);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(t);
    src.stop(t + 1.75);

    // Metallic crunch / debris scatter burst
    if (!isWater) {
      const crunch = this.ctx.createBufferSource();
      crunch.buffer = this.noiseBuffer;
      const cFilter = this.ctx.createBiquadFilter();
      cFilter.type = 'highpass';
      cFilter.frequency.setValueAtTime(1400, t);
      const cGain = this.ctx.createGain();
      cGain.gain.setValueAtTime(0.32, t);
      cGain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      crunch.connect(cFilter);
      cFilter.connect(cGain);
      cGain.connect(this.masterGain);
      crunch.start(t);
      crunch.stop(t + 0.38);
    }
  }

  public playUiClick(): void {
    if (!this.initialized || !this.ctx || this.muted) return;
    this.playTone(520, 0.045, 0.035, 'triangle');
  }

  public playCameraShutter(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 2200;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.16, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.08);
  }

  private playRadioChatter(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1350;
    filter.Q.value = 3.5;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.022, t + 0.04);
    gain.gain.setValueAtTime(0.018, t + 0.22);
    gain.gain.linearRampToValueAtTime(0.028, t + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.55);
  }

  private playTone(
    freq: number,
    duration: number,
    volume: number,
    type: OscillatorType,
    delay = 0
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  public dispose(): void {
    try {
      this.noiseSource?.stop();
      this.turbineOsc?.stop();
      this.rumbleOsc?.stop();
      this.ctx?.close();
    } catch {
      // ignore close errors
    }
    this.initialized = false;
  }
}
