// Audio over the network. Runs in its own worker so that drawing never delays sound.
// Every packet is sent twice, the copy one packet later, so a single loss is not heard.
const RATE = 48000;
export class Link {
  constructor(stats) {
    this.stats = stats; this.on = false; this.offset = 0; this.k = 0; this.sim = null; this.clear();
    setInterval(() => { this.stats({ late: this.late, base: this.base }); this.late = []; }, 100);
  }
  clear() { this.late = []; this.bases = []; this.base = null; this.seen = new Set(); this.copy = null; }
  ports(cap, play) { this.play = play; cap.onmessage = ({ data }) => this.pack(data); }
  attach(ch) {
    this.clear(); this.ch = ch; ch.binaryType = 'arraybuffer';
    ch.onmessage = (e) => this.receive(e.data);
  }
  set(p) { if (p.reset) this.clear(); Object.assign(this, p); }
  put(b) {
    const go = () => { if (this.ch?.readyState === 'open' && this.ch.bufferedAmount < 48000) this.ch.send(b); };
    if (!this.sim) return go();
    const [lat, jit, drop] = this.sim;
    if (Math.random() >= drop) setTimeout(go, lat + Math.random() ** 3 * jit);
  }
  pack({ frame, pcm }) {
    if (!this.on || !this.ch) return;
    const b = new ArrayBuffer(16 + pcm.byteLength), h = new Float64Array(b, 0, 2);
    h[0] = frame; h[1] = frame * 1000 / RATE + this.k + this.offset;
    new Int16Array(b, 16).set(pcm);
    this.put(b); if (this.copy) this.put(this.copy); this.copy = b;
  }
  receive(b) {
    if (!this.on || b.byteLength < 20) return;
    const [frame, room] = new Float64Array(b, 0, 2);
    if (this.seen.has(frame)) return;
    this.seen.add(frame); if (this.seen.size > 400) this.seen.delete(this.seen.values().next().value);
    const pcm = new Int16Array(b.slice(16));
    this.bases.push(room - frame * 1000 / RATE); if (this.bases.length > 200) this.bases.shift();
    if (this.bases.length % 20 === 0) this.base = [...this.bases].sort((x, y) => x - y)[this.bases.length >> 1];
    this.late.push(performance.now() + this.origin + this.offset - room);
    this.play.postMessage({ frame, pcm }, [pcm.buffer]);
  }
}
