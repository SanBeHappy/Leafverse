import { clamp, lerp, smoothstep } from '../engine/math';

/**
 * Procedural Web Audio API soundscape driven continuously by zoomExp ∈ [0, 6]:
 * - Macro (L0-L1): deep warm sub-harmonic drone + soft morning air filter
 * - Micro/Nano (L2-L5): ethereal crystalline high-frequency harmonic resonance
 * Starts OFF by default; lazy-initializes AudioContext strictly on user action.
 */
export class MicroAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneOsc1: OscillatorNode | null = null;
  private droneOsc2: OscillatorNode | null = null;
  private shimmerGain: GainNode | null = null;
  private shimmerOscs: OscillatorNode[] = [];
  private noiseFilter: BiquadFilterNode | null = null;
  private noiseGain: GainNode | null = null;

  private enabled = false;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public toggle(zoomExp: number, lightIntensity: number): boolean {
    if (!this.enabled) {
      this.enable(zoomExp, lightIntensity);
    } else {
      this.disable();
    }
    return this.enabled;
  }

  private initNodes(): void {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);
    this.masterGain = master;

    // 1) Deep warm sub-harmonic macro drone (55Hz A1 + 110.3Hz A2 detuned)
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 180;
    droneFilter.Q.value = 1.2;

    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.22;
    droneFilter.connect(droneGain);
    droneGain.connect(master);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.value = 55;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 110.35;

    // Subtle slow breathing LFO on drone filter cutoff
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 0.14;
    lfoGain.gain.value = 32;
    lfo.connect(lfoGain);
    lfoGain.connect(droneFilter.frequency);

    osc1.connect(droneFilter);
    osc2.connect(droneFilter);
    osc1.start();
    osc2.start();
    lfo.start();

    this.droneFilter = droneFilter;
    this.droneGain = droneGain;
    this.droneOsc1 = osc1;
    this.droneOsc2 = osc2;

    // 2) Ethereal crystalline high-frequency harmonic resonance (emerges in L2 -> L5!)
    const shimmerFilter = ctx.createBiquadFilter();
    shimmerFilter.type = 'bandpass';
    shimmerFilter.frequency.value = 1150;
    shimmerFilter.Q.value = 0.8;

    const shimmerGain = ctx.createGain();
    shimmerGain.gain.value = 0.001;
    shimmerFilter.connect(shimmerGain);
    shimmerGain.connect(master);

    // Pentatonic crystalline harmonic triad + high overtone (E4, B4, F#5, B5)
    const baseFreqs = [329.63, 493.88, 739.99, 987.77];
    this.shimmerOscs = baseFreqs.map((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = idx < 2 ? 0.22 : 0.12;
      osc.connect(g);
      g.connect(shimmerFilter);
      osc.start();
      return osc;
    });
    this.shimmerGain = shimmerGain;

    // 3) Soft filtered air / quantum texture noise bed
    const bufLen = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 2.2;
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = buffer;
    noiseSrc.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 360;
    noiseFilter.Q.value = 2.4;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.04;

    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(master);
    noiseSrc.start();

    this.noiseFilter = noiseFilter;
    this.noiseGain = noiseGain;
  }

  public enable(zoomExp: number, lightIntensity: number): void {
    this.initNodes();
    if (!this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.enabled = true;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(0.28, now, 0.35);
    this.update(zoomExp, lightIntensity);
  }

  public disable(): void {
    this.enabled = false;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(0.0001, now, 0.2);
  }

  /** Smoothly modulate harmonic landscape with zoomExp ∈ [0, 6] and lightIntensity ∈ [0, 100] */
  public update(zoomExp: number, lightIntensity: number): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const zNorm = clamp(zoomExp / 6, 0, 1);
    const light01 = clamp(lightIntensity / 100, 0, 1);

    // Drone softens slightly and rises subtly in pitch as we enter the microscopic realm
    if (this.droneGain && this.droneFilter && this.droneOsc1 && this.droneOsc2) {
      const droneLevel = lerp(0.24, 0.075, smoothstep(0.15, 0.9, zNorm));
      this.droneGain.gain.setTargetAtTime(droneLevel, now, 0.12);
      this.droneFilter.frequency.setTargetAtTime(lerp(160, 420, zNorm * 0.7 + light01 * 0.3), now, 0.14);
      this.droneOsc1.frequency.setTargetAtTime(lerp(55, 65.41, zNorm), now, 0.18);
      this.droneOsc2.frequency.setTargetAtTime(lerp(110.35, 131.2, zNorm), now, 0.18);
    }

    // Ethereal high-frequency resonance blossoms between L2 (exp=2) and L5 (exp=6)!
    if (this.shimmerGain && this.shimmerOscs.length === 4) {
      const shimmerLevel = smoothstep(1.2, 5.2, zoomExp) * lerp(0.09, 0.19, light01);
      this.shimmerGain.gain.setTargetAtTime(shimmerLevel, now, 0.14);
      const ratio = Math.pow(2, zNorm * 0.5); // smooth half-octave ethereal lift toward nanoscale
      const baseFreqs = [329.63, 493.88, 739.99, 987.77];
      for (let i = 0; i < 4; i++) {
        this.shimmerOscs[i].frequency.setTargetAtTime(baseFreqs[i] * ratio, now, 0.16);
      }
    }

    // Texture noise sweeps smoothly from soft foliage breeze -> nanoscale shimmering crystal hum
    if (this.noiseFilter && this.noiseGain) {
      this.noiseFilter.frequency.setTargetAtTime(lerp(280, 2600, zNorm * zNorm), now, 0.15);
      this.noiseGain.gain.setTargetAtTime(lerp(0.045, 0.025, zNorm), now, 0.15);
    }
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
