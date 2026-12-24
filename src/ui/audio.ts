// Every sound is synthesized. Off until the player turns it on.
export class RoomAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private fan!: BiquadFilterNode;
  private lastAlarm = -99;
  enabled = false;

  /** call from a click or key handler */
  enable() {
    if (!this.ctx) this.build();
    this.ctx!.resume();
    this.enabled = true;
    this.master.gain.setTargetAtTime(0.8, this.ctx!.currentTime, 0.1);
  }
  disable() { this.enabled = false; if (this.ctx) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); }

  private build() {
    const ctx = this.ctx = new AudioContext();
    this.master = ctx.createGain(); this.master.gain.value = 0; this.master.connect(ctx.destination);
    // equipment room: rack fans (filtered noise) over a mains hum
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const air = ctx.createBufferSource(); air.buffer = buf; air.loop = true;
    this.fan = ctx.createBiquadFilter(); this.fan.type = 'lowpass'; this.fan.frequency.value = 380;
    const ag = ctx.createGain(); ag.gain.value = 0.05;
    air.connect(this.fan).connect(ag).connect(this.master); air.start();
    for (const [f, v] of [[60, 0.02], [120, 0.012], [180, 0.004]]) { const o = ctx.createOscillator(); o.frequency.value = f; const g = ctx.createGain(); g.gain.value = v; o.connect(g).connect(this.master); o.start(); }
  }
  private tone(freq: number, at: number, dur: number, vol: number, type: OscillatorType = 'sine') {
    const ctx = this.ctx!, t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.setValueAtTime(vol, t + dur * 0.7); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  /** the fans work a little harder when the network does */
  load(u: number) { if (this.ctx && this.enabled) this.fan.frequency.setTargetAtTime(320 + 420 * Math.min(1, u), this.ctx.currentTime, 1.5); }
  click() { if (!this.enabled) return; this.tone(1900, 0, 0.012, 0.1, 'square'); this.tone(240, 0.012, 0.03, 0.14, 'triangle'); }
  alarm() {
    if (!this.enabled || this.ctx!.currentTime - this.lastAlarm < 3) return;
    this.lastAlarm = this.ctx!.currentTime;
    for (let i = 0; i < 6; i++) this.tone(i % 2 ? 660 : 880, i * 0.2, 0.17, 0.07, 'triangle');
  }
  ring() {
    if (!this.enabled) return;
    for (let r = 0; r < 2; r++) for (let i = 0; i < 12; i++) this.tone(i % 2 ? 1180 : 940, r * 1.0 + i * 0.04, 0.04, 0.05, 'triangle');
  }
  good() { if (!this.enabled) return; this.tone(620, 0, 0.09, 0.07); this.tone(930, 0.1, 0.14, 0.07); }
}
