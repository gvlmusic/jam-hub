// Room over PeerJS: whoever takes the room id first is the host, the other one joins.
// Control messages go over PeerJS; audio and clock pings use two fast unreliable channels.
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

export class Net {
  constructor(code, on) {
    this.code = code; this.on = on; this.offset = 0; this.pings = []; this.rtt = 0;
    this.status = 'CONNECTING'; this.open = false; this.host = false;
    const s = new URLSearchParams(location.search).get('signal');
    this.opts = s ? { host: s.split(':')[0], port: Number(s.split(':')[1]), path: '/', secure: false } : {};
    setInterval(() => this.ping(), 250);
  }
  room() { return performance.now() + this.offset; }
  set(status) { this.status = status; }
  fresh(id) {
    clearTimeout(this.retry);
    const old = this.peer; this.peer = null; if (old) old.destroy();
    const p = id ? new Peer(id, this.opts) : new Peer(this.opts);
    this.peer = p;
    p.on('disconnected', () => { if (this.peer === p && !p.destroyed) setTimeout(() => { if (this.peer === p && !p.destroyed && p.disconnected) p.reconnect(); }, 1500); });
    return p;
  }
  again(ms) { clearTimeout(this.retry); this.retry = setTimeout(() => this.claim(), ms); }
  claim() {
    const p = this.fresh('jamhub-' + this.code);
    p.on('open', () => { if (this.peer === p && !this.open) { this.host = true; this.set('WAITING'); } });
    p.on('connection', (c) => {
      if (this.open) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 500); }); return; }
      this.wire(c);
    });
    p.on('error', (e) => {
      if (this.peer !== p) return;
      if (e.type === 'unavailable-id') this.join();
      else if (!this.open) { this.set('NO SERVER'); this.again(3000); }
    });
  }
  join() {
    this.host = false;
    const p = this.fresh();
    p.on('open', () => { if (this.peer === p && !this.open) this.wire(p.connect('jamhub-' + this.code, { reliable: true, serialization: 'json' })); });
    p.on('error', (e) => {
      if (this.peer !== p || this.open) return;
      if (e.type !== 'peer-unavailable') this.set('NO SERVER');
      this.again(2000);
    });
    // Broker answered but the direct connection never opened: start over.
    this.retry = setTimeout(() => { if (!this.open && this.status !== 'ROOM FULL') { this.set('NO ROUTE'); this.claim(); } }, 15000);
  }
  wire(c) {
    c.on('open', () => {
      if (this.open) return;
      clearTimeout(this.retry);
      const pc = c.peerConnection, fast = { negotiated: true, ordered: false, maxRetransmits: 0 };
      this.conn = c; this.pings = []; this.seen = performance.now();
      this.on.channel(pc.createDataChannel('audio', { ...fast, id: 100 }));
      this.sync = pc.createDataChannel('sync', { ...fast, id: 101 });
      this.sync.binaryType = 'arraybuffer';
      this.sync.onmessage = (e) => this.pong(new Float64Array(e.data));
      this.open = true; this.synced = this.host; this.set('ONLINE'); this.on.open();
    });
    c.on('data', (m) => {
      if (m.t === 'full') { this.set('ROOM FULL'); clearTimeout(this.retry); this.full = true; return; }
      if (this.conn === c) this.on.message(m);
    });
    c.on('close', () => this.lost(c));
    c.on('error', () => this.lost(c));
  }
  lost(c) {
    if (this.full || this.conn !== c) return;
    this.conn = null; this.open = false; this.on.close();
    if (this.host) { this.set('WAITING'); if (this.peer?.disconnected) this.again(500); }
    else { this.set('RECONNECTING'); this.again(700); }
  }
  send(m) { if (this.open) this.conn.send(m); }
  ping() {
    if (!this.open) return;
    if (performance.now() - this.seen > 7000) { const c = this.conn; c.close(); this.lost(c); return; }
    this.fast([0, performance.now(), 0]);
  }
  fast(a) {
    const go = () => { if (this.open && this.sync.readyState === 'open') this.sync.send(new Float64Array(a).buffer); };
    this.sim ? setTimeout(go, this.sim[0] + Math.random() ** 3 * this.sim[1]) : go();
  }
  pong([kind, t0, t1]) {
    const now = performance.now(); this.seen = now;
    if (kind === 0) { this.fast([1, t0, this.room()]); return; }
    this.pings.push({ rtt: now - t0, off: t1 - (t0 + now) / 2 });
    if (this.pings.length > 40) this.pings.shift();
    const best = [...this.pings].sort((a, b) => a.rtt - b.rtt).slice(0, 5);
    this.rtt = best[0].rtt;
    if (this.host || this.pings.length < 5) return;
    const goal = median(best.map((p) => p.off)), diff = goal - this.offset;
    // First lock jumps, later corrections glide so MIDI clock never hiccups.
    if (!this.synced || Math.abs(diff) > 30) { this.offset = goal; this.synced = true; this.on.synced(); }
    else this.offset += Math.max(-0.1, Math.min(0.1, diff * 0.1));
  }
}
