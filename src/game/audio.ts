import type { WeaponId } from './types';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted = false;

  public unlock() {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.12;

      this.master = this.ctx.createGain();
      this.master.gain.value = 0.92;

      this.compressor.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    // Silent warm-up buffer for strict mobile Safari/Chrome unlock
    if (this.ctx.state === 'running' && this.master) {
      try {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        g.gain.value = 0.0001;
        osc.connect(g);
        g.connect(this.master);
        osc.start();
        osc.stop(this.ctx.currentTime + 0.01);
      } catch {
        // Ignore unlock errors
      }
    }
  }

  private createNoiseBuffer() {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 1.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private ready(): AudioContext | null {
    if (this.muted || !this.ctx || !this.compressor || this.ctx.state !== 'running') {
      return null;
    }
    return this.ctx;
  }

  private playNoise(
    duration: number,
    volume: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd?: number,
    delay = 0
  ) {
    const ctx = this.ready();
    if (!ctx || !this.noiseBuffer || !this.compressor) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    const t0 = ctx.currentTime + delay;
    filter.frequency.setValueAtTime(Math.max(30, freqStart), t0);
    if (freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(30, freqEnd),
        t0 + duration
      );
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  private playTone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    volume: number,
    delay = 0
  ) {
    const ctx = this.ready();
    if (!ctx || !this.compressor) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    const t0 = ctx.currentTime + delay;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.007);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);

    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  public shoot(weapon: WeaponId) {
    const ctx = this.ready();
    if (!ctx) return;
    switch (weapon) {
      case 'pistol':
        // Crisp crack + body punch + tail
        this.playNoise(0.11, 0.42, 'bandpass', 2100, 380);
        this.playNoise(0.16, 0.16, 'lowpass', 650, 120, 0.015);
        this.playTone('triangle', 360, 78, 0.09, 0.32);
        this.shellClink(0.18 + Math.random() * 0.08);
        break;
      case 'shotgun':
        // Huge thunderous boom
        this.playNoise(0.32, 0.62, 'lowpass', 1800, 110);
        this.playNoise(0.09, 0.38, 'highpass', 1800, 600);
        this.playTone('sawtooth', 190, 38, 0.24, 0.46);
        this.playTone('sine', 120, 30, 0.28, 0.38);
        this.playTone('square', 380, 210, 0.05, 0.12, 0.19); // pump rack
        break;
      case 'smg':
        this.playNoise(0.075, 0.34, 'bandpass', 2600, 680);
        this.playTone('square', 320, 95, 0.055, 0.18);
        this.playTone('triangle', 190, 70, 0.05, 0.18);
        if (Math.random() < 0.4) this.shellClink(0.14);
        break;
      case 'ak47':
        // Heavy rifle bark
        this.playNoise(0.15, 0.48, 'lowpass', 2400, 220);
        this.playNoise(0.06, 0.28, 'highpass', 2200, 900);
        this.playTone('sawtooth', 240, 56, 0.12, 0.3);
        this.playTone('sine', 150, 44, 0.11, 0.28);
        if (Math.random() < 0.5) this.shellClink(0.17);
        break;
      case 'plasma':
        this.playTone('sawtooth', 1050 + Math.random() * 180, 210, 0.1, 0.24);
        this.playTone('sine', 1920, 420, 0.08, 0.18);
        this.playNoise(0.06, 0.14, 'highpass', 3200, 1200);
        break;
      case 'rpg':
        // Heavy launch thump + whoosh
        this.playNoise(0.42, 0.5, 'lowpass', 1050, 95);
        this.playNoise(0.48, 0.26, 'bandpass', 900, 260, 0.04);
        this.playTone('sawtooth', 145, 34, 0.34, 0.42);
        this.playTone('sine', 110, 26, 0.38, 0.38);
        break;
    }
  }

  public dryFire() {
    this.playTone('square', 920, 420, 0.03, 0.14);
    this.playNoise(0.025, 0.12, 'highpass', 2800);
  }

  public shellClink(delay = 0.15) {
    const f = 3200 + Math.random() * 900;
    this.playTone('sine', f, f * 0.92, 0.032, 0.045, delay);
  }

  public footstep(dash = false) {
    const vol = dash ? 0.16 : 0.085;
    this.playNoise(dash ? 0.09 : 0.055, vol, 'lowpass', dash ? 650 : 420, 90);
    this.playTone('sine', dash ? 120 : 88, 42, 0.05, vol * 0.7);
  }

  public hitZombie(crit = false) {
    if (crit) {
      this.playTone('triangle', 1040, 1620, 0.08, 0.24);
      this.playNoise(0.05, 0.18, 'highpass', 2800);
      this.playTone('sine', 240, 90, 0.06, 0.14);
    } else {
      this.playNoise(0.05, 0.19, 'lowpass', 980, 220);
      this.playTone('triangle', 180 + Math.random() * 40, 75, 0.045, 0.12);
    }
  }

  public killZombie() {
    this.playTone('sawtooth', 210 + Math.random() * 45, 48, 0.17, 0.2);
    this.playNoise(0.11, 0.24, 'lowpass', 780, 160);
  }

  public zombieGroan(boss = false) {
    if (boss) {
      this.playTone('sawtooth', 105 + Math.random() * 20, 52, 0.62, 0.22);
      this.playTone('triangle', 76, 40, 0.58, 0.18, 0.04);
      this.playNoise(0.42, 0.14, 'bandpass', 320, 140);
    } else {
      const f = 92 + Math.random() * 52;
      this.playTone('sawtooth', f, f * 0.66, 0.28 + Math.random() * 0.14, 0.1);
      this.playNoise(0.24, 0.065, 'bandpass', 420, 180);
    }
  }

  public crateSmash() {
    this.playNoise(0.16, 0.34, 'bandpass', 1100, 260);
    this.playTone('square', 220, 72, 0.09, 0.18);
    this.playNoise(0.12, 0.22, 'highpass', 1400, 480, 0.04);
  }

  public coin(combo = 1) {
    const pitch = Math.min(1850, 820 + combo * 44);
    this.playTone('sine', pitch, pitch * 1.32, 0.11, 0.18);
    this.playTone('triangle', pitch * 1.5, pitch * 1.88, 0.11, 0.12, 0.04);
  }

  public pickup(kind: 'medkit' | 'shield' | 'grenade') {
    if (kind === 'medkit') {
      this.playTone('sine', 520, 780, 0.13, 0.22);
      this.playTone('sine', 780, 1080, 0.16, 0.22, 0.08);
    } else if (kind === 'shield') {
      this.playTone('triangle', 580, 1220, 0.19, 0.22);
      this.playTone('sine', 880, 1480, 0.14, 0.12, 0.06);
    } else {
      this.playTone('square', 380, 240, 0.08, 0.18);
      this.playTone('square', 540, 720, 0.1, 0.16, 0.06);
    }
  }

  public shieldBreak() {
    this.playNoise(0.24, 0.34, 'highpass', 1800, 420);
    this.playTone('sawtooth', 920, 190, 0.22, 0.2);
  }

  public explosion(big = true) {
    const dur = big ? 0.68 : 0.44;
    this.playNoise(dur, big ? 0.72 : 0.5, 'lowpass', big ? 1100 : 1350, 55);
    this.playNoise(0.14, big ? 0.48 : 0.32, 'highpass', 1400, 320);
    this.playTone('sine', big ? 128 : 160, 26, dur * 0.9, big ? 0.58 : 0.38);
    this.playTone('sawtooth', 88, 22, dur * 0.65, 0.26);
  }

  public beep(high = false) {
    this.playTone('square', high ? 1320 : 900, high ? 1320 : 900, 0.065, 0.15);
  }

  public reload(done = false) {
    if (!done) {
      this.playTone('square', 460, 260, 0.05, 0.15);
      this.playNoise(0.06, 0.16, 'highpass', 2200);
    } else {
      this.playTone('triangle', 580, 860, 0.065, 0.2);
      this.playTone('square', 820, 620, 0.05, 0.14, 0.055);
    }
  }

  public dash() {
    this.playNoise(0.2, 0.32, 'bandpass', 1200, 260);
    this.playTone('sine', 300, 92, 0.16, 0.18);
  }

  public throwGrenade() {
    this.playNoise(0.14, 0.22, 'bandpass', 900, 2200);
    this.playTone('triangle', 260, 480, 0.11, 0.12);
  }

  public playerHurt() {
    this.playTone('sawtooth', 180, 54, 0.2, 0.38);
    this.playNoise(0.16, 0.32, 'lowpass', 680, 110);
  }

  public heartbeat() {
    this.playTone('sine', 64, 38, 0.13, 0.26);
    this.playTone('sine', 56, 34, 0.12, 0.2, 0.16);
  }

  public acidSplash() {
    this.playNoise(0.22, 0.28, 'bandpass', 1500, 280);
    this.playTone('sine', 360, 105, 0.16, 0.16);
  }

  public comboStinger(tier: number) {
    const base = 440 + tier * 110;
    this.playTone('sawtooth', base, base * 1.25, 0.14, 0.14);
    this.playTone('triangle', base * 1.5, base * 2, 0.22, 0.16, 0.05);
  }

  public waveHorn(boss = false) {
    if (boss) {
      this.playTone('sawtooth', 98, 68, 0.85, 0.34);
      this.playTone('sawtooth', 146, 102, 0.85, 0.26, 0.05);
      this.playNoise(0.6, 0.22, 'lowpass', 460, 90);
    } else {
      this.playTone('sawtooth', 175, 160, 0.42, 0.24);
      this.playTone('triangle', 232, 218, 0.48, 0.2, 0.08);
    }
  }

  public uiClick() {
    this.playTone('triangle', 620, 420, 0.04, 0.12);
  }

  public buy() {
    this.playTone('triangle', 523, 659, 0.1, 0.2);
    this.playTone('triangle', 659, 784, 0.1, 0.2, 0.075);
    this.playTone('triangle', 1046, 1046, 0.18, 0.22, 0.15);
  }

  public stageClear() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, i) => {
      this.playTone('triangle', n, n * 1.01, 0.25, 0.24, i * 0.095);
    });
  }

  public gameOver() {
    const notes = [294, 261, 220, 165];
    notes.forEach((n, i) => {
      this.playTone('sawtooth', n, n * 0.94, 0.28, 0.24, i * 0.15);
    });
  }

  public slam() {
    this.playNoise(0.45, 0.56, 'lowpass', 620, 55);
    this.playTone('sine', 102, 26, 0.48, 0.48);
  }

  public droneShot() {
    this.playTone('sine', 1280 + Math.random() * 140, 540, 0.055, 0.08);
    this.playTone('triangle', 840, 320, 0.045, 0.05);
  }

  public turretDeploy() {
    this.playNoise(0.14, 0.28, 'bandpass', 780, 260);
    this.playTone('square', 320, 140, 0.09, 0.2);
    this.playTone('triangle', 540, 880, 0.12, 0.18, 0.08);
  }

  public turretShot() {
    this.playNoise(0.06, 0.22, 'bandpass', 1900, 480);
    this.playTone('sawtooth', 260, 80, 0.05, 0.12);
  }

  public shieldClang() {
    const f = 980 + Math.random() * 420;
    this.playTone('square', f, f * 0.72, 0.065, 0.16);
    this.playTone('triangle', f * 1.45, f * 1.1, 0.09, 0.12);
  }

  public leaperJump() {
    this.playTone('sawtooth', 760, 210, 0.18, 0.2);
    this.playNoise(0.16, 0.24, 'bandpass', 1400, 420);
  }

  public powerup(kind: 'overdrive' | 'cryo' | 'doublecash') {
    if (kind === 'overdrive') {
      this.playTone('sawtooth', 440, 880, 0.16, 0.2);
      this.playTone('triangle', 660, 1320, 0.22, 0.2, 0.07);
    } else if (kind === 'cryo') {
      this.playTone('sine', 1480, 740, 0.32, 0.22);
      this.playTone('triangle', 1120, 560, 0.36, 0.18, 0.06);
      this.playNoise(0.28, 0.18, 'highpass', 2400, 1200);
    } else {
      const notes = [587, 784, 988, 1175];
      notes.forEach((n, i) => {
        this.playTone('triangle', n, n * 1.04, 0.14, 0.18, i * 0.055);
      });
    }
  }
}

export const sound = new SoundEngine();
