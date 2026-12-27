// Shared timeline in room time plus the local MIDI clock generated from it.
const STOPPED = { playing: false, bpm: 124, t0: 0, b0: 0 };
const segBeat = (s, t) => (s.playing ? s.b0 + (t - s.t0) * s.bpm / 60000 : null);

export class Transport {
  constructor(room) {
    this.room = room; this.cur = { ...STOPPED }; this.prev = { ...STOPPED }; this.rev = 0;
    this.next = null; this.out = null; this.offset = 0; this.onTick = null;
    const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),20)'])));
    w.onmessage = () => this.pump();
  }
  beat(t = this.room()) { return segBeat(t >= this.cur.t0 ? this.cur : this.prev, t); }
  timeOf(b) {
    const s = this.cur.playing && b >= this.cur.b0 ? this.cur : this.prev.playing ? this.prev : this.cur;
    return s.t0 + (b - s.b0) * 60000 / s.bpm;
  }
  change(p, lead) {
    const E = this.room() + lead, was = this.beat(E);
    const cur = { ...this.cur, ...p, t0: E };
    cur.b0 = cur.playing && was !== null ? was : 0;
    this.apply({ cur, prev: this.cur, rev: this.rev + 1 });
    return this.dump();
  }
  dump() { return { t: 'transport', cur: this.cur, prev: this.prev, rev: this.rev }; }
  apply(m) {
    const wasRunning = this.next !== null;
    this.cur = m.cur; this.prev = m.prev; this.rev = m.rev;
    if (this.cur.playing && !wasRunning) this.arm();
  }
  // Late join or a new MIDI port: start the machine on the next 4-bar line.
  arm() {
    if (!this.cur.playing) { this.next = null; return; }
    const b = this.beat(this.room() + 200);
    const at = b === null || this.room() < this.cur.t0 ? this.cur.b0 : b;
    this.next = Math.ceil(at / 16 - 1e-6) * 16 * 24; this.first = true;
  }
  send(bytes, room) { try { this.out?.send(bytes, Math.max(performance.now(), room - this.room() + performance.now() + this.offset)); } catch { /* port unplugged */ } }
  pump() {
    if (this.next === null) return;
    const end = this.room() + 130;
    for (let guard = 0; guard < 200; guard++) {
      const t = this.timeOf(this.next / 24);
      if (!this.cur.playing && (t >= this.cur.t0 || end >= this.cur.t0)) {
        if (this.cur.t0 > end) return;
        if (t >= this.cur.t0) { this.send([0xFC], this.cur.t0); this.next = null; return; }
      }
      if (t > end) return;
      if (this.first) { this.send([0xFA], t - 1); this.first = false; }
      if (t > this.room() - 40) { this.send([0xF8], t); this.onTick?.(this.next, t); }
      this.next++;
    }
  }
}
