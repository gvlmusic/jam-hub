// Audio-thread processors: capture (to network), player (from network), recorder (mix).
const BATCH = 256;

class Capture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(BATCH * 2); this.n = 0; this.start = 0; this.port.onmessage = ({ data }) => { this.to = data.port; }; }
  process(inputs) {
    const L = inputs[0][0], R = inputs[0][1] || L;
    const q = (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
    for (let i = 0; i < 128; i++) {
      if (this.n === 0) this.start = currentFrame + i;
      this.buf[this.n * 2] = L ? q(L[i]) : 0;
      this.buf[this.n * 2 + 1] = L ? q(R[i]) : 0;
      if (++this.n === BATCH) {
        this.to?.postMessage({ frame: this.start, pcm: this.buf }, [this.buf.buffer]);
        this.buf = new Int16Array(BATCH * 2); this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('jam-capture', Capture);

// Ring buffer addressed by the sender's frame number. The main thread says which
// sender frame must sound at which local frame; small errors are fixed by a tiny
// speed change, big ones by a faded jump.
const SIZE = 1 << 17, MASK = SIZE - 1;
class Player extends AudioWorkletProcessor {
  constructor() {
    super();
    this.L = new Float32Array(SIZE); this.R = new Float32Array(SIZE); this.ok = new Uint8Array(SIZE);
    this.read = null; this.sync = null; this.fade = 0; this.jump = false;
    this.last = [0, 0]; this.miss = 0; this.total = 0; this.late = 0;
    this.port.onmessage = ({ data }) => {
      if (data.port) data.port.onmessage = (e) => this.write(e.data.frame, e.data.pcm);
      else if (data.reset) { this.read = null; this.sync = null; this.fade = 0; this.ok.fill(0); }
      else { this.sync = data; if (data.snap) this.jump = true; }
    };
  }
  write(frame, pcm) {
    if (this.read !== null && (frame + pcm.length / 2 < this.read || frame > this.read + SIZE / 2)) { this.late++; return; }
    for (let i = 0; i < pcm.length / 2; i++) {
      const k = (frame + i) & MASK;
      this.L[k] = pcm[i * 2] / 32767; this.R[k] = pcm[i * 2 + 1] / 32767; this.ok[k] = 1;
    }
  }
  tap(b, i, f) {
    const a = b[(i - 1) & MASK], c = b[i & MASK], d = b[(i + 1) & MASK], e = b[(i + 2) & MASK];
    return c + 0.5 * f * (d - a + f * (2 * a - 5 * c + 4 * d - e + f * (3 * (c - d) + e - a)));
  }
  process(_, outputs) {
    const [L, R] = outputs[0];
    if (!this.sync) return true;
    const target = this.sync.pos + (currentFrame - this.sync.at);
    if (this.read === null) this.read = target;
    const err = target - this.read;
    if (Math.abs(err) > 480) this.jump = true;
    const rate = 1 + Math.max(-0.002, Math.min(0.002, err * 0.00002));
    for (let i = 0; i < L.length; i++) {
      if (this.jump) {
        this.fade -= 1 / 128;
        if (this.fade <= 0) { this.fade = 0; this.jump = false; this.read = target + i; }
      } else if (this.fade < 1) this.fade = Math.min(1, this.fade + 1 / 128);
      const p = Math.floor(this.read), f = this.read - p;
      this.total++;
      if (this.ok[p & MASK] && this.ok[(p + 2) & MASK]) {
        this.last[0] = this.tap(this.L, p, f); this.last[1] = this.tap(this.R, p, f);
      } else { this.miss++; this.last[0] *= 0.97; this.last[1] *= 0.97; }
      L[i] = this.last[0] * this.fade; R[i] = this.last[1] * this.fade;
      this.read += rate;
      const old = (Math.floor(this.read) - 4096) & MASK; this.ok[old] = 0; this.ok[(old - 1) & MASK] = 0;
    }
    if (this.total >= 24000) {
      this.port.postMessage({ loss: this.miss / this.total, err });
      this.miss = this.total = 0;
    }
    return true;
  }
}
registerProcessor('jam-player', Player);

class Recorder extends AudioWorkletProcessor {
  constructor() {
    super(); this.on = false; this.buf = new Float32Array(8192); this.n = 0;
    this.port.onmessage = ({ data }) => {
      if (data === 'start') { this.on = true; this.n = 0; }
      if (data === 'stop' && this.on) { this.on = false; this.port.postMessage({ pcm: this.buf.slice(0, this.n), end: true }); }
    };
  }
  process(inputs) {
    if (!this.on) return true;
    const L = inputs[0][0], R = inputs[0][1] || L;
    for (let i = 0; i < 128; i++) {
      this.buf[this.n++] = L ? L[i] : 0; this.buf[this.n++] = L ? R[i] : 0;
      if (this.n === this.buf.length) { this.port.postMessage({ pcm: this.buf }, [this.buf.buffer]); this.buf = new Float32Array(8192); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('jam-recorder', Recorder);
