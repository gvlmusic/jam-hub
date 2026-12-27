// Audio graph. Both channels are delayed to the same moment, so the two machines line up.
const db = (v) => 10 ** (v / 20);
const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
export const RATE = 48000;

export class Engine {
  constructor(net) { this.net = net; this.delay = 0; this.late = []; this.base = null; this.maps = []; this.loss = 0; this.inLat = 0; this.raise = 0; }
  async init() {
    const c = this.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: RATE });
    await c.audioWorklet.addModule('worklets.js');
    await c.resume();
    const node = (n, o) => new AudioWorkletNode(c, n, { outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', ...o });
    this.input = new GainNode(c, { channelCount: 2, channelCountMode: 'explicit' });
    this.capture = node('jam-capture', { numberOfOutputs: 0, outputChannelCount: undefined });
    this.input.connect(this.capture);
    this.own = new DelayNode(c, { maxDelayTime: 2, delayTime: 0 });
    this.input.connect(this.own);
    this.player = node('jam-player', { numberOfInputs: 0 });
    this.player.port.onmessage = ({ data }) => { this.loss = this.loss * 0.7 + data.loss * 0.3; };
    this.master = new GainNode(c);
    this.strips = [this.strip(this.own), this.strip(this.player)];
    this.mix = this.tap(this.master);
    this.master.connect(c.destination);
    this.rec = node('jam-recorder', { numberOfOutputs: 0, outputChannelCount: undefined });
    this.rec.port.onmessage = ({ data }) => this.take(data);
    this.master.connect(this.rec);
    this.sampleClock();
  }
  tap(src) {
    const c = this.ctx, split = new ChannelSplitterNode(c, { numberOfOutputs: 2 });
    src.connect(split);
    const lr = [0, 1].map((i) => { const a = new AnalyserNode(c, { fftSize: 2048 }); split.connect(a, i); return a; });
    const spec = new AnalyserNode(c, { fftSize: 4096, smoothingTimeConstant: 0.75, minDecibels: -90, maxDecibels: -15 });
    src.connect(spec);
    return { lr, spec };
  }
  strip(src) {
    const c = this.ctx, F = (type, frequency, Q) => new BiquadFilterNode(c, { type, frequency, Q, gain: 0 });
    const s = { raw: this.tap(src), gain: new GainNode(c), low: F('lowshelf', 120, 1), mid: F('peaking', 1000, 0.7), high: F('highshelf', 6000, 1), fader: new GainNode(c), mute: new GainNode(c) };
    const chain = [src, s.gain, s.low, s.mid, s.high, s.fader, s.mute, this.master];
    chain.slice(1).forEach((n, i) => chain[i].connect(n));
    s.out = this.tap(s.mute);
    return s;
  }
  glide(p, v) { p.setTargetAtTime(v, this.ctx.currentTime, 0.015); }
  setStrip(i, v) {
    const s = this.strips[i];
    this.glide(s.gain.gain, db(v.gain));
    for (const k of ['low', 'mid', 'high']) this.glide(s[k].gain, v[k]);
    this.glide(s.fader.gain, v.fader <= -40 ? 0 : db(v.fader));
    this.glide(s.mute.gain, v.mute ? 0 : 1);
  }
  setMaster(v) { this.glide(this.master.gain, v <= -40 ? 0 : db(v)); }

  async setInput(id) {
    this.source?.disconnect(); this.source = null;
    this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.inLat = 0;
    if (!id) return;
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: id }, channelCount: { ideal: 2 }, sampleRate: { ideal: RATE }, latency: { ideal: 0 }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const track = this.stream.getAudioTracks()[0];
    this.inLat = Math.min(60, (track.getSettings().latency ?? 0.01) * 1000);
    this.source = new MediaStreamAudioSourceNode(this.ctx, { mediaStream: this.stream });
    this.source.connect(this.input);
    return track;
  }
  // Built-in drum machine for checking a room without hardware.
  beat(perf, kind) {
    const c = this.ctx, t = (perf - this.capK) / 1000;
    if (t < c.currentTime) return;
    const g = new GainNode(c, { gain: 0 }); g.connect(this.input);
    const notes = kind ? [220, 261.6, 329.6] : [55];
    notes.forEach((f) => {
      const o = new OscillatorNode(c, { type: kind ? 'triangle' : 'sine', frequency: f });
      if (!kind) { o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.08); }
      o.connect(g); o.start(t); o.stop(t + 0.4);
    });
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(kind ? 0.09 : 0.28, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
  }

  // perf time = ctx time * 1000 + k, for the moment a sample is heard (outK) or was played in (capK).
  sampleClock() {
    const c = this.ctx, o = c.getOutputTimestamp();
    this.outLat = Math.max(c.outputLatency || 0, c.baseLatency || 0) * 1000;
    const k = o.performanceTime > 0 && o.contextTime > 0 ? o.performanceTime - o.contextTime * 1000 : performance.now() - c.currentTime * 1000 + this.outLat;
    this.maps.push(k); if (this.maps.length > 25) this.maps.shift();
    this.outK = mid(this.maps);
    this.capK = this.outK - this.outLat - this.inLat;
  }
  // Sound travels worklet -> link worker -> network and back, never through the page thread.
  async startLink(sim) {
    const stats = ({ late, base }) => { this.late.push(...late); if (this.late.length > 1800) this.late.splice(0, this.late.length - 1800); this.base = base; };
    const a = new MessageChannel(), b = new MessageChannel();
    this.capture.port.postMessage({ port: a.port1 }, [a.port1]); this.player.port.postMessage({ port: b.port1 }, [b.port1]);
    let probe = null;
    try { probe = new RTCPeerConnection(); const ch = probe.createDataChannel('x'); structuredClone(ch, { transfer: [ch] }); this.threaded = true; } catch { this.threaded = false; }
    probe?.close();
    if (this.threaded) {
      const w = new Worker('link-worker.js', { type: 'module' });
      w.onmessage = (e) => stats(e.data);
      w.postMessage({ ports: [a.port2, b.port2] }, [a.port2, b.port2]);
      this.link = { attach: (ch) => w.postMessage({ ch }, [ch]), set: (p) => w.postMessage(p) };
      this.link.set({ mainOrigin: performance.timeOrigin, sim });
    } else {
      const { Link } = await import('./link.js');
      this.link = new Link(stats); this.link.ports(a.port2, b.port2); this.link.set({ origin: 0, sim });
    }
  }
  reset() { this.late = []; this.base = null; this.link.set({ reset: true }); this.delay = 0; this.loss = 0; this.raise = 0; this.player.port.postMessage({ reset: true }); }
  retune() { this.settle = true; }
  align() {
    this.sampleClock(); this.link.set({ on: this.net.open && this.net.synced, k: this.capK, offset: this.net.offset });
    const c = this.ctx, floor = this.outLat + this.inLat;
    if (!this.net.open || this.late.length < 180 || this.base === null) { this.glideOwn(0); return; }
    const sorted = [...this.late].sort((a, b) => a - b);
    const need = Math.max(floor, sorted[Math.floor(sorted.length * 0.997)] + this.outLat + 8);
    this.raise = need > this.delay + 2 ? this.raise + 1 : 0;
    if (!this.delay || this.raise > 2 || (this.settle && need < this.delay - 14)) { this.delay = Math.ceil(need + 4); this.raise = 0; }
    this.settle = false;
    const snap = this.delay !== this.lastDelay; this.lastDelay = this.delay;
    this.glideOwn(Math.max(0, this.delay - floor));
    const at = Math.round(c.currentTime * RATE), heard = at * 1000 / RATE + this.outK + this.net.offset;
    this.player.port.postMessage({ at, pos: (heard - this.delay - this.base) * RATE / 1000, snap });
  }
  glideOwn(ms) { if (ms !== this.ownMs) { this.ownMs = ms; this.own.delayTime.setTargetAtTime(ms / 1000, this.ctx.currentTime, 0.01); } }

  startRec() { this.parts = []; this.frames = 0; this.recording = true; this.rec.port.postMessage('start'); }
  stopRec() { this.recording = false; return new Promise((r) => { this.done = r; this.rec.port.postMessage('stop'); }); }
  take({ pcm, end }) {
    const out = new Uint8Array(pcm.length * 3);
    for (let i = 0; i < pcm.length; i++) {
      const v = Math.max(-8388608, Math.min(8388607, Math.round(pcm[i] * 8388607)));
      out[i * 3] = v; out[i * 3 + 1] = v >> 8; out[i * 3 + 2] = v >> 16;
    }
    this.parts.push(out); this.frames += pcm.length / 2;
    // Fold small pieces into blobs so long jams do not sit in memory.
    if (this.parts.length >= 128) this.parts = [new Blob(this.parts)];
    if (end) this.done(this.wav());
  }
  wav() {
    const n = this.frames * 6, h = new DataView(new ArrayBuffer(44));
    const s = (o, t) => [...t].forEach((ch, i) => h.setUint8(o + i, ch.charCodeAt(0)));
    s(0, 'RIFF'); h.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 2, true);
    h.setUint32(24, RATE, true); h.setUint32(28, RATE * 6, true); h.setUint16(32, 6, true); h.setUint16(34, 24, true); s(36, 'data'); h.setUint32(40, n, true);
    return new Blob([h, ...this.parts], { type: 'audio/wav' });
  }
}
