import type { WeaponId } from './types';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private drive: WaveShaperNode | null = null;
  private reverb: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private whiteNoise: AudioBuffer | null = null;
  private pinkNoise: AudioBuffer | null = null;
  private brownNoise: AudioBuffer | null = null;
  private lastShotSoundAt = 0;
  private lastExplosionAt = 0;
  private lastBounceAt = 0;
  private warmedUp = false;
  public muted = false;

  public unlock() {
    try {
      if (this.ctx && this.ctx.state === 'closed') {
        this.ctx = null;
        this.master = null;
        this.compressor = null;
        this.drive = null;
        this.reverb = null;
        this.reverbSend = null;
        this.warmedUp = false;
      }

      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();

        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -12;
        this.compressor.knee.value = 16;
        this.compressor.ratio.value = 6.5;
        this.compressor.attack.value = 0.0025;
        this.compressor.release.value = 0.14;

        this.drive = this.ctx.createWaveShaper();
        this.drive.curve = this.makeSoftClipCurve(2.2);
        this.drive.oversample = '2x';

        this.master = this.ctx.createGain();
        this.master.gain.value = 0.94;

        // Subtle urban tail reverb for gunshots & explosions
        this.reverb = this.ctx.createConvolver();
        this.reverb.buffer = this.createImpulseResponse(1.15, 3.2);
        this.reverbSend = this.ctx.createGain();
        this.reverbSend.gain.value = 0.28;
        this.reverbSend.connect(this.reverb);
        this.reverb.connect(this.compressor);

        this.drive.connect(this.compressor);
        this.compressor.connect(this.master);
        this.master.connect(this.ctx.destination);

        this.createNoiseBuffers();
      }

      const state = this.ctx.state as string;
      if (state === 'suspended' || state === 'interrupted') {
        this.ctx.resume().catch(() => {});
      }

      // Play silent warm-up oscillator only once per unlocked context (prevents GC churn on every touch)
      if (!this.warmedUp && this.ctx.state === 'running' && this.master) {
        this.warmedUp = true;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        g.gain.value = 0.0001;
        osc.connect(g);
        g.connect(this.master);
        osc.onended = () => {
          try {
            osc.disconnect();
            g.disconnect();
          } catch {
            // Ignore disconnect errors
          }
        };
        osc.start();
        osc.stop(this.ctx.currentTime + 0.01);
      }
    } catch {
      // Ignore Web Audio initialization errors on restricted WebViews
    }
  }

  private makeSoftClipCurve(amount: number): Float32Array<ArrayBuffer> {
    const samples = 256;
    const buffer = new ArrayBuffer(samples * 4);
    const curve = new Float32Array(buffer);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
    }
    return curve;
  }

  private createImpulseResponse(duration: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * duration);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        const w = Math.random() * 2 - 1;
        // Darken tail slightly for realistic outdoor/concrete slapback
        lp = lp * 0.55 + w * 0.45;
        data[i] = lp * env;
      }
    }
    return buf;
  }

  private createNoiseBuffers() {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * 2.0);

    // White
    const wBuf = this.ctx.createBuffer(1, len, sr);
    const wData = wBuf.getChannelData(0);
    for (let i = 0; i < len; i++) wData[i] = Math.random() * 2 - 1;
    this.whiteNoise = wBuf;

    // Pink (Voss-McCartney approximation)
    const pBuf = this.ctx.createBuffer(1, len, sr);
    const pData = pBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = wData[i];
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
    this.pinkNoise = pBuf;

    // Brown (heavy low-end rumble for explosions / chopper / brutes)
    const brBuf = this.ctx.createBuffer(1, len, sr);
    const brData = brBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = wData[i];
      last = (last + 0.028 * w) / 1.028;
      brData[i] = Math.max(-1, Math.min(1, last * 3.8));
    }
    this.brownNoise = brBuf;
  }

  private ready(): AudioContext | null {
    if (this.muted || !this.ctx || !this.compressor || this.ctx.state !== 'running') {
      return null;
    }
    return this.ctx;
  }

  private route(node: AudioNode, useDrive = false, sendReverb = 0): GainNode | null {
    if (!this.compressor) return null;
    if (useDrive && this.drive) {
      node.connect(this.drive);
    } else {
      node.connect(this.compressor);
    }
    if (sendReverb > 0 && this.reverbSend && this.ctx) {
      const s = this.ctx.createGain();
      s.gain.value = Math.max(0, Math.min(1, sendReverb));
      node.connect(s);
      s.connect(this.reverbSend);
      return s;
    }
    return null;
  }

  private cleanupNodes(nodes: Array<AudioNode | null | undefined>) {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n) continue;
      try {
        n.disconnect();
      } catch {
        // Ignore already-disconnected nodes
      }
    }
  }

  private safeFreq(val: number, min = 20): number {
    return Number.isFinite(val) ? Math.max(min, val) : min;
  }

  private playNoise(
    buffer: 'white' | 'pink' | 'brown',
    duration: number,
    volume: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd?: number,
    delay = 0,
    q = 0.85,
    attack = 0.003,
    useDrive = false,
    sendReverb = 0
  ) {
    const ctx = this.ready();
    if (!ctx) return;
    const buf =
      buffer === 'brown'
        ? this.brownNoise
        : buffer === 'pink'
          ? this.pinkNoise
          : this.whiteNoise;
    if (!buf) return;

    const dur = Math.max(0.02, duration);
    const vol = Math.max(0.001, Math.min(1, volume));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // Start at random offset so repeated bursts sound organic
    const maxOffset = Math.max(0, buf.duration - dur - 0.05);
    const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = Math.max(0.1, q);
    const t0 = ctx.currentTime + Math.max(0, delay);
    filter.frequency.setValueAtTime(this.safeFreq(freqStart, 25), t0);
    if (freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(this.safeFreq(freqEnd, 25), t0 + dur);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(dur * 0.5, Math.max(0.001, attack)));
    gain.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);

    src.connect(filter);
    filter.connect(gain);
    const sendGain = this.route(gain, useDrive, sendReverb);
    src.onended = () => this.cleanupNodes([src, filter, gain, sendGain]);
    try {
      src.start(t0, offset, dur + 0.04);
    } catch {
      this.cleanupNodes([src, filter, gain, sendGain]);
    }
  }

  private playTone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    volume: number,
    delay = 0,
    attack = 0.004,
    useDrive = false,
    sendReverb = 0
  ) {
    const ctx = this.ready();
    if (!ctx) return;
    const dur = Math.max(0.02, duration);
    const vol = Math.max(0.001, Math.min(1, volume));
    const f0 = this.safeFreq(freqStart, 20);
    const f1 = this.safeFreq(freqEnd, 20);
    const osc = ctx.createOscillator();
    osc.type = type;
    const t0 = ctx.currentTime + Math.max(0, delay);
    osc.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(dur * 0.5, Math.max(0.001, attack)));
    gain.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);

    osc.connect(gain);
    const sendGain = this.route(gain, useDrive, sendReverb);
    osc.onended = () => this.cleanupNodes([osc, gain, sendGain]);
    try {
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch {
      this.cleanupNodes([osc, gain, sendGain]);
    }
  }

  // Formant-filtered vocal growl for realistic zombie sounds
  private playFormantVoice(
    baseFreqStart: number,
    baseFreqEnd: number,
    formant1: number,
    formant2: number,
    duration: number,
    volume: number,
    raspy = 0.25,
    delay = 0,
    sendReverb = 0.22
  ) {
    const ctx = this.ready();
    if (!ctx) return;
    const dur = Math.max(0.05, duration);
    const vol = Math.max(0.001, Math.min(1, volume));
    const t0 = ctx.currentTime + Math.max(0, delay);

    const f0 = this.safeFreq(baseFreqStart, 30);
    const f1 = this.safeFreq(baseFreqEnd, 28);
    const fm1 = this.safeFreq(formant1, 120);
    const fm2 = this.safeFreq(formant2, 220);

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0, t0);
    osc.frequency.exponentialRampToValueAtTime(f1, t0 + dur);

    // Subtle vocal vibrato / guttural tremor
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 16 + Math.random() * 14;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = f0 * raspy * 0.14;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    const bp1 = ctx.createBiquadFilter();
    bp1.type = 'bandpass';
    bp1.frequency.setValueAtTime(fm1, t0);
    bp1.frequency.exponentialRampToValueAtTime(this.safeFreq(fm1 * 0.68, 120), t0 + dur);
    bp1.Q.value = 4.2;

    const bp2 = ctx.createBiquadFilter();
    bp2.type = 'bandpass';
    bp2.frequency.setValueAtTime(fm2, t0);
    bp2.frequency.exponentialRampToValueAtTime(this.safeFreq(fm2 * 0.72, 220), t0 + dur);
    bp2.Q.value = 5.0;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.06, dur * 0.22));
    env.gain.setValueAtTime(vol * 0.85, t0 + dur * 0.45);
    env.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);

    osc.connect(bp1);
    osc.connect(bp2);
    bp1.connect(env);
    bp2.connect(env);
    const sendGain = this.route(env, true, sendReverb);

    osc.onended = () => this.cleanupNodes([lfo, lfoGain, osc, bp1, bp2, env, sendGain]);
    try {
      lfo.start(t0);
      osc.start(t0);
      lfo.stop(t0 + dur + 0.04);
      osc.stop(t0 + dur + 0.04);
    } catch {
      this.cleanupNodes([lfo, lfoGain, osc, bp1, bp2, env, sendGain]);
    }
  }

  public shoot(weapon: WeaponId) {
    const ctx = this.ready();
    if (!ctx) return;
    // Prevent audio clipping on extreme overdrive fire rates
    const now = performance.now();
    if (now - this.lastShotSoundAt < 28 && (weapon === 'smg' || weapon === 'plasma')) return;
    this.lastShotSoundAt = now;
    const jit = 0.94 + Math.random() * 0.12;

    switch (weapon) {
      case 'pistol':
        // Crisp 9mm supersonic snap + breech clack + chamber punch + short echo
        this.playNoise('white', 0.048, 0.52, 'highpass', 1800 * jit, 620, 0, 0.7, 0.001, true, 0.22);
        this.playNoise('pink', 0.14, 0.44, 'bandpass', 1250 * jit, 240, 0.002, 0.9, 0.002, true, 0.3);
        this.playTone('triangle', 290 * jit, 62, 0.09, 0.36, 0, 0.001, true);
        // Slide click
        this.playNoise('white', 0.024, 0.18, 'bandpass', 3800, 2100, 0.045, 2.2);
        this.shellClink(0.18 + Math.random() * 0.12);
        break;

      case 'shotgun':
        // Massive 12-gauge chest boom + crack + debris air + pump rack!
        this.playNoise('white', 0.075, 0.65, 'highpass', 1400 * jit, 360, 0, 0.6, 0.001, true, 0.35);
        this.playNoise('brown', 0.42, 0.78, 'lowpass', 950 * jit, 85, 0, 0.8, 0.002, true, 0.48);
        this.playNoise('pink', 0.28, 0.54, 'bandpass', 880, 160, 0.01, 0.7, 0.004, true, 0.4);
        this.playTone('sine', 145 * jit, 28, 0.3, 0.62, 0, 0.002, true);
        this.playTone('sawtooth', 110 * jit, 32, 0.2, 0.28, 0, 0.002, true);
        // Realistic metallic pump-action rack (chk-chk)
        this.playNoise('white', 0.055, 0.2, 'bandpass', 2400, 1100, 0.22, 2.4);
        this.playTone('square', 310, 180, 0.045, 0.1, 0.22);
        this.playNoise('white', 0.055, 0.24, 'bandpass', 1800, 2900, 0.31, 2.4);
        this.playTone('square', 220, 420, 0.045, 0.12, 0.31);
        this.shellClink(0.36);
        break;

      case 'smg':
        // Punchy tight MP5 rapid bark + mechanical bolt cycle
        this.playNoise('white', 0.042, 0.42, 'highpass', 2200 * jit, 820, 0, 0.8, 0.001, true, 0.16);
        this.playNoise('pink', 0.09, 0.34, 'bandpass', 1550 * jit, 360, 0.001, 1.1, 0.001, true, 0.2);
        this.playTone('triangle', 260 * jit, 78, 0.055, 0.25, 0, 0.001, true);
        if (Math.random() < 0.45) this.shellClink(0.14 + Math.random() * 0.08);
        break;

      case 'ak47':
        // Heavy 7.62mm assault rifle bark + metallic bolt slam + outdoor crack
        this.playNoise('white', 0.068, 0.58, 'highpass', 1650 * jit, 520, 0, 0.7, 0.001, true, 0.32);
        this.playNoise('pink', 0.2, 0.54, 'lowpass', 2100 * jit, 180, 0.002, 0.8, 0.002, true, 0.38);
        this.playNoise('brown', 0.22, 0.42, 'lowpass', 580, 90, 0, 0.7, 0.002, true);
        this.playTone('sawtooth', 195 * jit, 46, 0.13, 0.36, 0, 0.001, true);
        this.playTone('sine', 130 * jit, 38, 0.15, 0.38, 0, 0.001, true);
        // Bolt carrier clack
        this.playNoise('white', 0.025, 0.14, 'bandpass', 3200, 1600, 0.04, 2.2);
        if (Math.random() < 0.55) this.shellClink(0.16 + Math.random() * 0.08);
        break;

      case 'plasma':
        // Magnetic rail/plasma pulse + ionized air crackle
        this.playTone('sawtooth', 980 * jit, 165, 0.11, 0.26, 0, 0.002, true, 0.18);
        this.playTone('sine', 1950 * jit, 310, 0.09, 0.18, 0, 0.002, false, 0.22);
        this.playNoise('white', 0.065, 0.2, 'bandpass', 4200, 1100, 0, 1.8, 0.001, true, 0.2);
        break;

      case 'rpg':
        // Deep hollow tube launch + roaring rocket ignition hiss
        this.playNoise('brown', 0.58, 0.62, 'lowpass', 720, 80, 0, 0.8, 0.004, true, 0.42);
        this.playNoise('pink', 0.68, 0.36, 'bandpass', 1400, 320, 0.03, 0.75, 0.02, true, 0.45);
        this.playTone('sine', 120, 26, 0.4, 0.54, 0, 0.003, true);
        this.playTone('sawtooth', 92, 34, 0.32, 0.3, 0, 0.003, true);
        break;
    }
  }

  public dryFire() {
    this.playTone('square', 980, 420, 0.026, 0.14);
    this.playNoise('white', 0.022, 0.14, 'highpass', 3200);
  }

  public shellClink(delay = 0.16) {
    const f = 3500 + Math.random() * 1400;
    this.playTone('sine', f, f * 0.94, 0.03, 0.045, delay);
    this.playTone('sine', f * 1.12, f * 1.03, 0.024, 0.025, delay + 0.055);
  }

  public grenadeBounce() {
    const now = performance.now();
    if (now - this.lastBounceAt < 65) return;
    this.lastBounceAt = now;
    const f = 780 + Math.random() * 240;
    this.playTone('triangle', f, f * 0.58, 0.06, 0.18);
    this.playNoise('white', 0.035, 0.14, 'bandpass', 2200, 900, 0, 2.0);
  }

  public footstep(dash = false) {
    const vol = dash ? 0.18 : 0.09;
    this.playNoise('brown', dash ? 0.1 : 0.058, vol, 'lowpass', dash ? 620 : 380, 75, 0, 0.9);
    this.playNoise('pink', 0.04, vol * 0.55, 'bandpass', 900, 320);
  }

  public hitZombie(crit = false) {
    if (crit) {
      // Crisp headshot bone crack + rewarding ping
      this.playNoise('white', 0.055, 0.34, 'bandpass', 2600, 900, 0, 1.4, 0.001, true);
      this.playTone('triangle', 1080, 1680, 0.075, 0.2, 0, 0.002);
      this.playTone('sine', 190, 68, 0.075, 0.22);
    } else {
      // Meaty wet impact thud
      this.playNoise('pink', 0.065, 0.26, 'lowpass', 880, 190, 0, 0.9, 0.002);
      this.playTone('triangle', 145 + Math.random() * 40, 58, 0.055, 0.16);
    }
  }

  public killZombie() {
    // Collapsing wet gurgle + low thud
    const f = 140 + Math.random() * 55;
    this.playFormantVoice(f, f * 0.42, 420, 920, 0.26, 0.2, 0.45, 0, 0.15);
    this.playNoise('pink', 0.15, 0.22, 'lowpass', 620, 140, 0.02);
  }

  public zombieGroan(boss = false, variant: 'groan' | 'snarl' | 'screech' = 'groan') {
    if (boss) {
      // Huge guttural titan roar!
      this.playFormantVoice(92 + Math.random() * 14, 44, 280, 680, 0.92, 0.38, 0.55, 0, 0.45);
      this.playFormantVoice(66, 32, 190, 480, 0.86, 0.32, 0.4, 0.06, 0.4);
      this.playNoise('brown', 0.78, 0.28, 'bandpass', 260, 110, 0.02, 1.2, 0.06, true, 0.38);
      return;
    }

    if (variant === 'screech') {
      // Runner / leaper predatory shriek
      const f = 260 + Math.random() * 80;
      this.playFormantVoice(f, f * 0.62, 1100, 2150, 0.36, 0.16, 0.65, 0, 0.24);
      this.playNoise('pink', 0.28, 0.12, 'bandpass', 1900, 820, 0, 2.2);
    } else if (variant === 'snarl') {
      // Aggressive approaching snarl
      const f = 115 + Math.random() * 35;
      this.playFormantVoice(f, f * 0.78, 520, 1180, 0.34, 0.18, 0.72, 0, 0.22);
      this.playNoise('pink', 0.24, 0.14, 'bandpass', 680, 320, 0, 1.8);
    } else {
      // Classic eerie undead groan
      const f = 78 + Math.random() * 44;
      this.playFormantVoice(f, f * 0.62, 340, 840, 0.45 + Math.random() * 0.2, 0.16, 0.35, 0, 0.26);
      this.playNoise('brown', 0.38, 0.11, 'bandpass', 340, 160, 0.03, 1.6);
    }
  }

  public heliRotorTick(intensity = 1) {
    // Low rhythmic helicopter blade thump-whoosh
    const v = 0.22 * intensity;
    this.playNoise('brown', 0.088, v, 'lowpass', 180, 52, 0, 0.9, 0.008);
    this.playNoise('pink', 0.065, v * 0.32, 'bandpass', 520, 180, 0.012, 1.2, 0.006);
    this.playTone('sine', 58, 30, 0.075, v * 0.55, 0, 0.006);
  }

  public crateSmash() {
    this.playNoise('pink', 0.22, 0.38, 'bandpass', 980, 220, 0, 0.9, 0.002, true, 0.18);
    this.playTone('square', 210, 62, 0.1, 0.18);
    this.playNoise('white', 0.14, 0.22, 'highpass', 1500, 480, 0.045);
  }

  public coin(combo = 1) {
    const pitch = Math.min(1850, 820 + combo * 44);
    this.playTone('sine', pitch, pitch * 1.32, 0.11, 0.17);
    this.playTone('triangle', pitch * 1.5, pitch * 1.88, 0.11, 0.11, 0.04);
  }

  public pickup(kind: 'medkit' | 'shield' | 'grenade') {
    if (kind === 'medkit') {
      this.playTone('sine', 520, 780, 0.13, 0.2);
      this.playTone('sine', 780, 1080, 0.16, 0.2, 0.08);
    } else if (kind === 'shield') {
      this.playTone('triangle', 580, 1220, 0.19, 0.2);
      this.playTone('sine', 880, 1480, 0.14, 0.11, 0.06);
    } else {
      this.playTone('square', 380, 240, 0.08, 0.16);
      this.playTone('square', 540, 720, 0.1, 0.14, 0.06);
    }
  }

  public shieldBreak() {
    this.playNoise('white', 0.28, 0.34, 'highpass', 1900, 420, 0, 0.8, 0.002, true, 0.22);
    this.playTone('sawtooth', 940, 175, 0.24, 0.22, 0, 0.002);
  }

  public explosion(big = true) {
    const now = performance.now();
    if (now - this.lastExplosionAt < 65) return;
    this.lastExplosionAt = now;
    const dur = big ? 1.35 : 0.88;
    // 1. Instant supersonic blast crack
    this.playNoise('white', 0.11, big ? 0.85 : 0.62, 'highpass', 1600, 260, 0, 0.6, 0.001, true, 0.45);
    // 2. Massive sub-bass pressure drop
    this.playTone('sine', big ? 132 : 165, 20, big ? 0.82 : 0.56, big ? 0.82 : 0.58, 0, 0.002, true, 0.35);
    this.playTone('triangle', big ? 86 : 112, 18, big ? 0.72 : 0.48, big ? 0.52 : 0.34, 0.01, 0.004, true);
    // 3. Roaring mid fireball body
    this.playNoise('brown', dur, big ? 0.92 : 0.68, 'lowpass', big ? 980 : 1220, 42, 0, 0.7, 0.004, true, 0.62);
    this.playNoise('pink', dur * 0.78, big ? 0.56 : 0.4, 'bandpass', 560, 95, 0.02, 0.75, 0.008, true, 0.55);
    // 4. Secondary delayed deep rumble & falling shrapnel ticks
    this.playNoise('brown', big ? 1.15 : 0.72, big ? 0.44 : 0.28, 'lowpass', 260, 36, 0.18, 0.8, 0.04, false, 0.5);
    const debrisCount = big ? 5 : 3;
    for (let i = 0; i < debrisCount; i++) {
      const d = 0.16 + Math.random() * 0.55;
      this.playNoise('white', 0.04 + Math.random() * 0.04, 0.12 + Math.random() * 0.09, 'bandpass', 1800 + Math.random() * 1400, 700, d, 2.2);
    }
  }

  public beep(high = false) {
    this.playTone('square', high ? 1420 : 940, high ? 1380 : 900, 0.06, 0.15);
  }

  public reload(done = false) {
    if (!done) {
      // Mag release click & slide out
      this.playNoise('white', 0.04, 0.18, 'bandpass', 2600, 1200, 0, 2.6);
      this.playTone('square', 460, 260, 0.045, 0.14);
      this.playNoise('white', 0.055, 0.14, 'bandpass', 1400, 820, 0.09, 2.0);
    } else {
      // Mag lock & bolt rack
      this.playTone('triangle', 580, 920, 0.06, 0.2);
      this.playNoise('white', 0.05, 0.22, 'bandpass', 2100, 3400, 0.03, 2.2);
      this.playTone('square', 780, 560, 0.04, 0.14, 0.095);
    }
  }

  public dash() {
    this.playNoise('pink', 0.22, 0.34, 'bandpass', 1350, 260, 0, 0.9, 0.008);
    this.playTone('sine', 280, 85, 0.17, 0.18);
  }

  public throwGrenade() {
    // Pin pull metallic flick + whoosh throw
    this.playTone('sine', 1680, 2400, 0.04, 0.1);
    this.playNoise('pink', 0.18, 0.26, 'bandpass', 620, 2200, 0.02, 1.1, 0.02);
    this.playTone('triangle', 240, 480, 0.11, 0.12, 0.02);
  }

  public playerHurt() {
    this.playTone('sawtooth', 165, 48, 0.22, 0.36, 0, 0.003, true);
    this.playNoise('brown', 0.18, 0.38, 'lowpass', 540, 95);
  }

  public heartbeat() {
    this.playTone('sine', 64, 36, 0.14, 0.28);
    this.playTone('sine', 54, 32, 0.12, 0.22, 0.17);
  }

  public acidSplash() {
    this.playNoise('pink', 0.25, 0.28, 'bandpass', 1600, 280, 0, 1.1);
    this.playTone('sine', 340, 96, 0.16, 0.16);
  }

  public comboStinger(tier: number) {
    const base = 440 + tier * 110;
    this.playTone('sawtooth', base, base * 1.25, 0.14, 0.13);
    this.playTone('triangle', base * 1.5, base * 2, 0.22, 0.15, 0.05);
  }

  public waveHorn(boss = false) {
    if (boss) {
      this.playTone('sawtooth', 92, 62, 0.95, 0.32, 0, 0.04, true, 0.42);
      this.playTone('sawtooth', 138, 94, 0.95, 0.24, 0.06, 0.04, true, 0.38);
      this.playNoise('brown', 0.75, 0.26, 'lowpass', 420, 75, 0, 0.9, 0.05, false, 0.35);
    } else {
      this.playTone('sawtooth', 170, 154, 0.46, 0.22, 0, 0.03, false, 0.3);
      this.playTone('triangle', 226, 212, 0.52, 0.18, 0.08, 0.03, false, 0.26);
    }
  }

  public heliEvacHorn() {
    // Urgent evacuation siren + horn
    this.playTone('sawtooth', 260, 390, 0.32, 0.2, 0, 0.02, false, 0.35);
    this.playTone('sawtooth', 390, 260, 0.38, 0.2, 0.32, 0.02, false, 0.35);
    this.playTone('sawtooth', 260, 440, 0.36, 0.22, 0.68, 0.02, false, 0.38);
  }

  public uiClick() {
    this.playTone('triangle', 640, 420, 0.036, 0.12);
  }

  public buy() {
    this.playTone('triangle', 523, 659, 0.1, 0.2);
    this.playTone('triangle', 659, 784, 0.1, 0.2, 0.075);
    this.playTone('triangle', 1046, 1046, 0.18, 0.22, 0.15);
  }

  public stageClear() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, i) => {
      this.playTone('triangle', n, n * 1.01, 0.26, 0.22, i * 0.095, 0.01, false, 0.28);
    });
  }

  public gameOver() {
    const notes = [294, 261, 220, 165];
    notes.forEach((n, i) => {
      this.playTone('sawtooth', n, n * 0.94, 0.3, 0.22, i * 0.15, 0.01, false, 0.28);
    });
  }

  public slam() {
    this.playNoise('brown', 0.56, 0.68, 'lowpass', 580, 44, 0, 0.8, 0.004, true, 0.38);
    this.playTone('sine', 104, 22, 0.52, 0.58, 0, 0.002, true);
  }

  public droneShot() {
    this.playTone('sine', 1280 + Math.random() * 140, 520, 0.055, 0.08);
    this.playTone('triangle', 840, 320, 0.045, 0.05);
  }

  public turretDeploy() {
    this.playNoise('pink', 0.15, 0.28, 'bandpass', 780, 260);
    this.playTone('square', 320, 140, 0.09, 0.18);
    this.playTone('triangle', 540, 880, 0.12, 0.16, 0.08);
  }

  public turretShot() {
    this.playNoise('white', 0.055, 0.24, 'bandpass', 2100, 480, 0, 1.0, 0.001, true);
    this.playTone('sawtooth', 260, 76, 0.048, 0.12);
  }

  public shieldClang() {
    const f = 980 + Math.random() * 420;
    this.playTone('square', f, f * 0.72, 0.065, 0.15);
    this.playTone('triangle', f * 1.45, f * 1.1, 0.09, 0.11);
  }

  public leaperJump() {
    this.playFormantVoice(280, 140, 980, 1880, 0.22, 0.18, 0.6, 0, 0.18);
    this.playNoise('pink', 0.16, 0.24, 'bandpass', 1400, 420);
  }

  public powerup(kind: 'overdrive' | 'cryo' | 'doublecash') {
    if (kind === 'overdrive') {
      this.playTone('sawtooth', 440, 880, 0.16, 0.2);
      this.playTone('triangle', 660, 1320, 0.22, 0.2, 0.07);
    } else if (kind === 'cryo') {
      this.playTone('sine', 1480, 740, 0.32, 0.22);
      this.playTone('triangle', 1120, 560, 0.36, 0.18, 0.06);
      this.playNoise('white', 0.28, 0.18, 'highpass', 2400, 1200);
    } else {
      const notes = [587, 784, 988, 1175];
      notes.forEach((n, i) => {
        this.playTone('triangle', n, n * 1.04, 0.14, 0.18, i * 0.055);
      });
    }
  }
}

export const sound = new SoundEngine();
