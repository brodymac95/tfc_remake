export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  muted = false;
  private mini: { osc: OscillatorNode; gain: GainNode; noise: AudioBufferSourceNode } | null = null;

  unlock(): void {
    if (!this.ctx) {
      const ctx = new AudioContext();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.22;
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
      this.noise = this.makeNoise(ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.22;
    if (muted) this.stopMinigun();
  }

  shot(kind: string): void {
    if (kind === 'rocket') this.boom(180, 0.16, 0.5);
    else if (kind === 'minigun' || kind === 'sentry') this.tick(420, 0.03, 0.18);
    else if (kind === 'rifle') this.crack();
    else if (kind === 'nailgun' || kind === 'supernails' || kind === 'smg') this.tick(760, 0.035, 0.16);
    else if (kind === 'crowbar') this.boom(140, 0.08, 0.25);
    else if (kind === 'medkit') this.tone(520, 0.05, 0.08);
    else this.boom(90, 0.12, 0.55);
  }

  explosion(): void {
    this.noiseBurst(0.38, 0.7, 180);
    this.boom(55, 0.4, 0.7);
  }

  hit(head: boolean): void {
    this.tone(head ? 980 : 720, 0.045, 0.16);
  }

  hurt(): void {
    this.boom(70, 0.12, 0.35);
  }

  flag(kind: string): void {
    if (kind === 'captured') {
      this.tone(392, 0.12, 0.2);
      setTimeout(() => this.tone(523, 0.12, 0.2), 110);
      setTimeout(() => this.tone(659, 0.2, 0.22), 220);
    } else if (kind === 'taken') {
      this.tone(330, 0.1, 0.18);
      setTimeout(() => this.tone(494, 0.16, 0.18), 90);
    } else if (kind === 'returned') {
      this.tone(440, 0.08, 0.16);
      setTimeout(() => this.tone(349, 0.12, 0.16), 80);
    } else {
      this.tone(220, 0.14, 0.16);
    }
  }

  resupply(): void {
    this.tone(300, 0.08, 0.12);
    setTimeout(() => this.tone(450, 0.1, 0.12), 70);
  }

  ui(): void {
    this.tone(640, 0.04, 0.08);
  }

  startMinigun(): void {
    if (!this.ctx || !this.master || !this.noise || this.mini || this.muted) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 70;
    gain.gain.value = 0.05;
    osc.connect(gain);
    gain.connect(this.master);
    osc.start();
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noise;
    noise.loop = true;
    const ng = this.ctx.createGain();
    ng.gain.value = 0.04;
    noise.connect(ng);
    ng.connect(this.master);
    noise.start();
    this.mini = { osc, gain, noise };
  }

  stopMinigun(): void {
    if (!this.mini) return;
    try {
      this.mini.osc.stop();
      this.mini.noise.stop();
    } catch {
      /* already stopped */
    }
    this.mini = null;
  }

  private tone(freq: number, dur: number, gain: number): void {
    if (!this.ctx || !this.master) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.frequency.value = freq;
    osc.type = 'square';
    g.gain.value = gain;
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start();
    osc.stop(this.ctx.currentTime + dur);
  }

  private tick(freq: number, dur: number, gain: number): void {
    this.tone(freq, dur, gain);
  }

  private crack(): void {
    this.noiseBurst(0.08, 0.45, 1200);
    this.tone(180, 0.08, 0.2);
  }

  private boom(freq: number, dur: number, gain: number): void {
    if (!this.ctx || !this.master) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * 0.4), this.ctx.currentTime + dur);
    g.gain.value = gain;
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start();
    osc.stop(this.ctx.currentTime + dur);
    this.noiseBurst(dur, gain * 0.6, 400);
  }

  private noiseBurst(dur: number, gain: number, cutoff: number): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start();
    src.stop(this.ctx.currentTime + dur);
  }

  private makeNoise(ctx: AudioContext): AudioBuffer {
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }
}
