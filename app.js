import { Net } from './net.js';
import { Transport } from './transport.js';
import { Engine, RATE } from './engine.js';

const NONE = '', TEST = 'test', FLOOR = -99;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sign = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
const range = (n) => Array.from({ length: n }, (_, i) => i);
const polar = (c, a, r) => (c + r * Math.sin(a)).toFixed(1) + ' ' + (c - r * Math.cos(a)).toFixed(1);
const ray = (c, a, r1, r2) => 'M' + polar(c, a, r1) + 'L' + polar(c, a, r2);
const toDb = (v) => (v > 1e-5 ? 20 * Math.log10(v) : FLOOR);
const two = (v) => String(Math.floor(v)).padStart(2, '0');
const store = { get: (k) => { try { return localStorage.getItem('jam-' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('jam-' + k, v); } catch { /* private mode */ } } };
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';');

// ---------- static drawing ----------
const seg = (i) => 425 - i * 9;
const bars = (n, x) => range(n).map((i) => `M${x} ${seg(i)}h22`).join('');
const hbars = (n, y) => range(n).map((i) => `M${(22 + i * 6.15).toFixed(1)} ${y}v9`).join('');
const KNOB = range(11).map((i) => ray(44, (i - 5) * 0.47, 32, i % 5 ? 36 : 41)).join('');
const FADER = range(24).map((i) => `M0 ${(15 + i * 17.4).toFixed(1)}H${i % 4 === 3 ? 18 : 10}`).join('');
const D16 = range(16).map((i) => i * Math.PI / 8);
const LAMP = '<svg class="lamp" width="18" height="18" viewBox="0 0 18 18" style="flex:none" aria-hidden="true"><circle cx="9" cy="9" r="8"/><circle class="dot" cx="9" cy="9" r="0" fill="#fff" stroke="none"/></svg>';
const KNOBS = [['gain', 'GAIN'], ['high', 'HIGH'], ['mid', 'MID'], ['low', 'LOW']];

const channelHtml = (i) => {
  const who = i ? 'Partner' : 'Your', port = (cls, label, aria) => `<div class="row ${cls}">${LAMP}<span class="lab">${label}</span>${i ? '<span class="dev">Not connected</span>' : `<select aria-label="${aria}"></select>`}<span class="st num">NONE</span></div>`;
  return `<section class="ch ${i ? 'b' : 'a'}" aria-label="${i ? 'Partner' : 'You'}">
<div class="head"><h2>${i ? '2 PARTNER' : '1 YOU'}</h2><span><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle class="here" cx="7" cy="7" r="6"/></svg><em style="font-style:normal"></em></span></div>
<div class="box">${port('audio', 'AUDIO IN', 'Audio input')}${port('midi', 'MIDI', 'MIDI port')}</div>
<div class="body"><div class="tone">
<svg class="eq box" viewBox="0 0 280 150" preserveAspectRatio="none" role="img" aria-label="Equalizer curve and spectrum"><path d="M0 75H280" stroke="#666" stroke-dasharray="2 5"/><path class="spectrum" stroke="#8a8a8a" stroke-width="2"/><path class="curve" stroke-width="2"/></svg>
<div class="knobs">${KNOBS.map(([k, l]) => `<div class="knob" data-k="${k}"><div><input type="range" min="-12" max="12" step="0.5" value="0" aria-label="${who} ${l}"><svg width="88" height="78" viewBox="0 0 88 82" aria-hidden="true"><path d="${KNOB}" stroke-width="1.2"/><circle cx="44" cy="44" r="27"/><circle cx="44" cy="44" r="18" ${k === 'gain' ? 'fill="#fff"' : ''}/><path class="hand" stroke-width="3"/></svg></div><div class="val">${l}<span>0</span></div></div>`).join('')}</div>
<button class="mute" type="button" aria-pressed="false">MUTE</button></div>
<div class="lev"><div><div class="fader"><input type="range" min="-40" max="6" step="0.5" value="0" aria-label="${who} volume"><svg width="52" height="430" viewBox="0 0 52 430" aria-hidden="true"><path d="${FADER}" stroke-width="1"/><rect x="23" y="1" width="6" height="428" rx="3" fill="#000"/><g class="cap"><rect x="7" y="0" width="38" height="28" rx="4" fill="#000"/><path d="M12 14H40" stroke-width="3"/></g></svg></div>
<svg class="meter" width="104" height="430" viewBox="0 0 104 430" role="img" aria-label="Level meter"><path d="${bars(48, 34) + bars(48, 60)}" stroke="#3d3d3d" stroke-width="5"/><path class="lit" stroke-width="5"/><path class="hold" stroke-width="2"/><path d="M88 80h7v81h-7"/><g text-anchor="end"><text x="26" y="11">0</text><text x="26" y="84">-9</text><text x="26" y="165">-18</text><text x="26" y="273">-30</text><text x="26" y="428">-48</text></g></svg></div>
<div class="read box"><b>— dB</b><span>NO INPUT</span></div></div></div></section>`;
};
const syncRow = (who) => `<div class="row"><span class="who">${who}</span><svg class="phase" viewBox="0 0 120 24" aria-hidden="true"><path d="M2 12H118M60 3V21M31 8V16M89 8V16" stroke-width="1"/><circle cx="60" cy="12" r="0" fill="#fff" stroke="none"/></svg><span class="lock num">NO MIDI</span></div>`;

const app = document.getElementById('app');
app.innerHTML = `<header><div class="logo"><svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="16"/><circle cx="17" cy="17" r="8"/><path d="M17 1V17"/></svg><h1>JAM HUB</h1></div>
<div class="link"><span>YOU</span><svg viewBox="0 0 400 24" aria-hidden="true"><circle cx="6" cy="12" r="5" fill="#fff"/><path class="wire" d="M12 12H388"/><circle class="far" cx="394" cy="12" r="5"/><circle class="pa" cy="12" r="0" fill="#fff" stroke="none"/><circle class="pb" cy="12" r="0" fill="#000"/></svg><span>PARTNER</span><span class="num" role="status"></span></div>
<div class="roomid"><span></span><button type="button">COPY LINK</button></div></header>
<main>${channelHtml(0)}${channelHtml(1)}<section class="sync" aria-label="Sync and transport">
<div class="dial"><svg viewBox="0 0 350 350" role="img" aria-label="Sync dial. One turn is one bar" style="width:100%"><path d="${D16.map((a) => ray(175, a, 157, 165)).join('')}" stroke-width="1.2"/><path d="${[0, 4, 8, 12].map((i) => ray(175, D16[i], 157, 171)).join('')}" stroke-width="4"/><circle class="ra" cx="175" cy="175" r="150"/><circle cx="175" cy="175" r="126"/><circle class="rb" cx="175" cy="175" r="102"/><path class="ha" stroke-width="7"/><path class="hb" stroke-width="7"/></svg><div><span>BPM</span><b>124</b><div class="pair"><button type="button" aria-label="Tempo down">−</button><button type="button" aria-label="Tempo up">+</button></div></div></div>
<div class="stack"><h2>MIDI SYNC</h2><div class="box">${syncRow('YOU')}${syncRow('PARTNER')}<div class="row" style="padding-right:3px;justify-content:space-between"><span>CLOCK OFFSET</span><div class="pair off" style="gap:0"><button class="step" type="button" aria-label="Clock earlier">−</button><span style="width:56px;text-align:center"></span><button class="step" type="button" aria-label="Clock later">+</button></div></div></div></div>
<div class="beats" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
<div class="stack mix"><div class="mixhead"><h2>MIX</h2><select aria-label="Audio output"></select><span class="num"></span></div><div class="box"><svg class="spec" viewBox="0 0 280 150" preserveAspectRatio="none" role="img" aria-label="Mix spectrum"><path stroke-width="3"/></svg><svg class="level" viewBox="0 0 340 46" role="img" aria-label="Mix level, left and right"><path d="${hbars(48, 7) + hbars(48, 19)}" stroke="#3d3d3d" stroke-width="4"/><path class="lit" stroke-width="4"/><path class="hold" stroke-width="2"/><g text-anchor="middle"><text x="22" y="42">-48</text><text x="133" y="42">-30</text><text x="206" y="42">-18</text><text x="262" y="42">-9</text><text x="317" y="42">0</text></g></svg><div class="row"><span>MASTER</span><div class="hf"><input type="range" min="-40" max="6" step="0.5" value="0" aria-label="Master volume"><div><div class="slot"></div><div class="cap"></div></div></div><span class="num mv" style="width:58px">0 dB</span></div></div></div>
<div class="go"><button class="play" type="button"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path/></svg><span>PLAY</span></button><button class="rec" type="button" aria-pressed="false"><span class="pair"><svg width="12" height="12" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8"/></svg>REC MIX</span><b>00:00:00</b></button></div>
</section></main>`;

const $ = (q, r = app) => r.querySelector(q);
const cache = new WeakMap();
const attr = (el, k, v) => { const c = cache.get(el) || cache.set(el, {}).get(el); if (c[k] !== v) { c[k] = v; el.setAttribute(k, v); } };
const text = (el, v) => { const c = cache.get(el) || cache.set(el, {}).get(el); if (c.text !== v) { c.text = v; el.textContent = v; } };

// ---------- room ----------
let code = location.hash.slice(1).toUpperCase().replace(/[^A-Z0-9]/g, '');
if (code.length < 6) {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code = [...crypto.getRandomValues(new Uint8Array(8))].map((v) => abc[v % abc.length]).join('');
  history.replaceState(null, '', '#' + code);
}
addEventListener('hashchange', () => location.reload());
text($('.roomid span'), 'ROOM ' + code.slice(0, 4) + '-' + code.slice(4));

const S = {
  strips: range(2).map(() => ({ gain: 0, low: 0, mid: 0, high: 0, fader: 0, mute: false })), master: 0,
  audio: { id: NONE, name: '' }, midi: { id: NONE, name: '' }, far: null, offset: Number(store.get('offset')) || 0,
  meters: range(3).map(() => ({ l: FLOOR, r: FLOOR, peak: FLOOR, at: 0 })), midiIn: 0, errs: []
};
let net, tr, en, midiAccess, lastFrame = 0;

const gate = document.getElementById('gate'), gateText = document.getElementById('gate-text'), enter = document.getElementById('enter');
if (!window.isSecureContext || !window.AudioWorkletNode || !navigator.requestMIDIAccess) {
  gateText.textContent = 'JAM HUB needs Chrome on a computer, opened over https or localhost.'; enter.hidden = true;
}
enter.onclick = async () => {
  enter.disabled = true;
  try {
    net = new Net(code, { channel: (ch) => en.link.attach(ch), message: onMessage, open: onOpen, close: onClose, synced: () => { en?.reset(); tr.arm(); } });
    tr = new Transport(() => net.room());
    tr.offset = S.offset;
    tr.onTick = (n, room) => { if (S.audio.id === TEST && n % 24 === (net.host ? 0 : 12)) en.beat(room - net.offset, net.host ? 0 : 1); };
    en = new Engine(net); await en.init();
    const sim = new URLSearchParams(location.search).get('sim')?.split(',').map(Number) ?? null; // ?sim=14,6,0.002 imitates a distant partner
    net.sim = sim; await en.startLink(sim); setInterval(() => en.align(), 100);
    net.claim();
    window.jam = { net, tr, en, S };
    // One permission prompt up front, so device names become readable.
    await navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => s.getTracks().forEach((t) => t.stop()), () => {});
    midiAccess = await navigator.requestMIDIAccess().catch(() => null);
    await listAudio(true); listMidi(true);
    navigator.mediaDevices.addEventListener('devicechange', () => listAudio());
    if (midiAccess) midiAccess.onstatechange = () => listMidi();
    gate.hidden = true; requestAnimationFrame(draw); setInterval(tell, 400);
  } catch (e) { console.error(e); gateText.textContent = 'Could not start audio: ' + e.message; enter.disabled = false; }
};

// ---------- devices ----------
const fill = (sel, items, value) => { sel.innerHTML = items.map(([v, n]) => `<option value="${esc(v)}">${esc(n)}</option>`).join(''); sel.value = items.some(([v]) => v === value) ? value : items[0][0]; };
const audioSel = $('.a .audio select'), midiSel = $('.a .midi select'), outSel = $('.mixhead select');
const clean = (n) => n.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '');
async function listAudio(first) {
  const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.deviceId && !['default', 'communications'].includes(d.deviceId));
  const ins = all.filter((d) => d.kind === 'audioinput' && d.label), outs = all.filter((d) => d.kind === 'audiooutput' && d.label);
  let want = S.audio.id;
  if (first) {
    // Never pick a laptop microphone by itself: with speakers on it would howl.
    const saved = store.get('audio');
    want = saved === TEST ? NONE : ins.find((d) => d.label === saved)?.deviceId ?? ins.find((d) => /digitakt|digitone|syntakt|octatrack|analog|elektron/i.test(d.label))?.deviceId ?? NONE;
  } else if (want && want !== TEST && !ins.some((d) => d.deviceId === want)) want = NONE;
  fill(audioSel, [[NONE, 'Not connected'], ...ins.map((d) => [d.deviceId, clean(d.label)]), [TEST, 'Test beat']], want);
  if (first || want !== S.audio.id) await pickAudio(want);
  const out = outs.find((d) => d.label === store.get('out'))?.deviceId ?? NONE;
  fill(outSel, [[NONE, 'System output'], ...outs.map((d) => [d.deviceId, clean(d.label)])], out);
  if (first && out) pickOut();
}
async function pickAudio(id) {
  const name = id ? audioSel.selectedOptions[0].textContent : '';
  S.audio = { id, name };
  try {
    const track = await en.setInput(id === TEST ? NONE : id);
    if (track) track.onended = () => { if (S.audio.id === id) { audioSel.value = NONE; pickAudio(NONE); } };
  } catch (e) { console.error(e); S.audio = { id: NONE, name: '' }; audioSel.value = NONE; }
  tell();
}
audioSel.onchange = () => { store.set('audio', audioSel.value === TEST ? TEST : audioSel.selectedOptions[0].textContent); pickAudio(audioSel.value); };
async function pickOut() { try { await en.ctx.setSinkId(outSel.value); en.maps = []; } catch (e) { console.error(e); outSel.value = NONE; } }
outSel.onchange = () => { store.set('out', outSel.selectedOptions[0].textContent); pickOut(); };

function listMidi(first) {
  const outs = midiAccess ? [...midiAccess.outputs.values()].filter((p) => p.state === 'connected') : [];
  let want = S.midi.id;
  if (first) { const saved = store.get('midi'); want = (outs.find((p) => p.name === saved) ?? (saved === null ? outs.find((p) => !/iac|virtual|bus/i.test(p.name)) : null))?.id ?? NONE; }
  else if (!outs.some((p) => p.id === want)) want = NONE;
  fill(midiSel, [[NONE, midiAccess ? 'Not connected' : 'MIDI blocked'], ...outs.map((p) => [p.id, p.name])], want);
  if (first || want !== S.midi.id) pickMidi(want);
}
function pickMidi(id) {
  if (S.inPort) S.inPort.onmidimessage = null;
  const out = id ? midiAccess.outputs.get(id) : null;
  S.midi = { id, name: out ? out.name : '' }; S.errs = [];
  S.inPort = out ? [...midiAccess.inputs.values()].find((p) => p.name === out.name) : null;
  if (S.inPort) S.inPort.onmidimessage = onMidi;
  if (tr.out && tr.next !== null) tr.out.send([0xFC]);
  tr.out = out; tr.arm(); tell();
}
midiSel.onchange = () => { store.set('midi', midiSel.value ? midiSel.selectedOptions[0].textContent : ''); pickMidi(midiSel.value); };
function onMidi(e) {
  if (e.data[0] === 0xFE) return; // active sensing says nothing about playing
  S.midiIn = performance.now();
  if (e.data[0] !== 0xF8) return;
  const b = tr.beat(e.timeStamp + net.offset - S.offset);
  if (b === null) return;
  const x = b * 24, err = (x - Math.round(x)) * 60000 / tr.cur.bpm / 24;
  S.errs.push({ err, at: performance.now() }); if (S.errs.length > 48) S.errs.shift();
}
// What we really know about the machine: LOCK only when its own clock comes back steady.
function midiState() {
  const now = performance.now(), playing = tr.beat() !== null;
  if (!S.midi.id) return { s: 'NO MIDI', port: 'NONE', err: 0 };
  const port = now - S.midiIn < 600 ? 'SIGNAL' : playing ? 'SENDING' : 'READY';
  if (!playing) return { s: 'READY', port, err: 0 };
  const e = S.errs.filter((v) => now - v.at < 1000).map((v) => v.err);
  if (e.length < 12) return { s: 'SENDING', port, err: 0 };
  const m = e.reduce((a, v) => a + v, 0) / e.length, sd = Math.sqrt(e.reduce((a, v) => a + (v - m) ** 2, 0) / e.length);
  return { s: sd < 3 ? 'LOCK' : 'DRIFT', port, err: m };
}

// ---------- partner ----------
function onOpen() { en?.reset(); S.far = null; if (net.host) net.send(tr.dump()); tell(); }
function onClose() { en?.reset(); S.far = null; en?.strips && (S.meters[1] = { l: FLOOR, r: FLOOR, peak: FLOOR, at: 0 }); }
function onMessage(m) {
  if (m.t === 'state') S.far = m;
  if (m.t === 'transport' && (m.rev > tr.rev || (m.rev === tr.rev && !net.host) || tr.rev === 0)) { if (m.cur.playing) en.retune(); tr.apply(m); }
}
function tell() {
  if (!net?.open || !en?.ctx) return;
  net.send({ t: 'state', audio: S.audio.name, midi: S.midi.name, sound: S.sound, clock: midiState() });
}
function transport(p, lead) { if (!net) return; const m = tr.change(p, lead); net.send(m); }

// ---------- controls ----------
const strips = [$('.a'), $('.b')].map((root, i) => {
  const v = S.strips[i], r = { root };
  const apply = () => { en?.setStrip(i, v); r.dirty = true; };
  root.querySelectorAll('.knob').forEach((k) => {
    const key = k.dataset.k, input = $('input', k), hand = $('.hand', k), val = $('.val span', k);
    const set = (x) => { v[key] = x; input.value = x; attr(hand, 'd', ray(44, x / 12 * 2.35, key === 'gain' ? 18 : 6, 27)); text(val, sign(x)); apply(); };
    input.oninput = () => set(Number(input.value));
    input.ondblclick = () => set(0);
    input.onmousedown = (e) => e.preventDefault();
    input.onpointerdown = (e) => {
      e.preventDefault(); input.focus({ focusVisible: false }); input.setPointerCapture(e.pointerId);
      const y = e.clientY, x0 = v[key];
      input.onpointermove = (m) => set(clamp(Math.round((x0 + (y - m.clientY) / 6) * 2) / 2, -12, 12));
      input.onpointerup = input.onpointercancel = () => { input.onpointermove = null; };
    };
    set(0);
  });
  const f = $('.fader input', root), cap = $('.fader .cap', root);
  const fade = (x) => { v.fader = x; f.value = x; attr(cap, 'transform', `translate(0 ${1 + (1 - (x + 40) / 46) * 400})`); apply(); };
  f.oninput = () => fade(Number(f.value)); f.ondblclick = () => fade(0); fade(0);
  const m = $('.mute', root);
  m.onclick = () => { v.mute = !v.mute; m.classList.toggle('on', v.mute); m.setAttribute('aria-pressed', v.mute); apply(); };
  return r;
});
const mf = $('.hf input'), mcap = $('.hf .cap');
const setMaster = (x) => { S.master = x; mf.value = x; mcap.style.left = `calc((100% - 28px) * ${(x + 40) / 46})`; text($('.mv'), sign(x) + ' dB'); en?.setMaster(x); };
mf.oninput = () => setMaster(Number(mf.value)); mf.ondblclick = () => setMaster(0); setMaster(0);

const hold = (b, fn) => { let t; const stop = () => { clearTimeout(t); clearInterval(t); }; b.onclick = fn; b.onpointerdown = () => { t = setTimeout(() => { t = setInterval(fn, 90); }, 450); }; b.onpointerup = b.onpointerleave = b.onpointercancel = stop; };
const [down, up] = app.querySelectorAll('.dial button');
const tempo = (d) => () => transport({ bpm: clamp(tr.cur.bpm + d, 60, 200) }, 250);
hold(down, tempo(-1)); hold(up, tempo(1));
const [sooner, later] = app.querySelectorAll('.off button'), offText = $('.off span');
const shift = (d) => { S.offset = clamp(S.offset + d, -50, 50); if (tr) tr.offset = S.offset; S.errs = []; store.set('offset', S.offset); text(offText, sign(S.offset) + ' ms'); };
hold(sooner, () => shift(-1)); hold(later, () => shift(1)); shift(0);
const play = $('.play'), rec = $('.rec'), copy = $('.roomid button');
play.onclick = () => { if (!tr.cur.playing) en.retune(); transport({ playing: !tr.cur.playing }, tr.cur.playing ? 200 : 500); };
rec.onclick = async () => {
  if (!en.recording) { en.startRec(); }
  else {
    const d = new Date(), wav = await en.stopRec(), a = document.createElement('a');
    a.href = URL.createObjectURL(wav);
    a.download = `JAM-HUB_${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}-${two(d.getMinutes())}_${tr.cur.bpm}bpm.wav`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  rec.classList.toggle('on', en.recording); rec.setAttribute('aria-pressed', en.recording);
};
addEventListener('beforeunload', (e) => { if (en?.recording) e.preventDefault(); });
let copyT;
copy.onclick = async () => { await navigator.clipboard.writeText(location.href).catch(() => {}); text(copy, 'COPIED'); clearTimeout(copyT); copyT = setTimeout(() => text(copy, 'COPY LINK'), 1600); };

// ---------- drawing ----------
const wave = new Float32Array(2048), bins = new Uint8Array(2048);
const peakOf = (a) => { a.getFloatTimeDomainData(wave); let p = 0; for (const v of wave) { const x = Math.abs(v); if (x > p) p = x; } return toDb(p); };
const hz = (x) => 30 * (18000 / 30) ** (x / 280);
const FREQ = Float32Array.from(range(57), (n) => hz(n * 5)), mag = new Float32Array(57), ph = new Float32Array(57);
const spectrum = (a) => { a.getByteFrequencyData(bins); return range(46).map((n) => { const x = 5 + n * 6, i0 = Math.floor(hz(x - 3) / RATE * 4096), i1 = Math.max(i0 + 1, Math.ceil(hz(x + 3) / RATE * 4096)); let p = 0; for (let i = i0; i < i1; i++) p = Math.max(p, bins[i]); return `M${x} 150V${(149 - p / 255 * 142).toFixed(0)}`; }).join(''); };
const curve = (s) => { const sum = new Float32Array(57); for (const k of ['low', 'mid', 'high']) { s[k].getFrequencyResponse(FREQ, mag, ph); mag.forEach((m, i) => { sum[i] += 20 * Math.log10(m); }); } return [...sum].map((d, i) => `${i ? 'L' : 'M'}${i * 5} ${(75 - d * 4.6).toFixed(1)}`).join(''); };
const cells = (d) => clamp(Math.round(d + 48), 0, 48);
function meter(m, tap, now, dt) {
  const l = peakOf(tap.lr[0]), r = peakOf(tap.lr[1]), top = Math.max(l, r);
  m.l = Math.max(l, m.l - 26 * dt); m.r = Math.max(r, m.r - 26 * dt);
  if (top >= m.peak) { m.peak = top; m.at = now; } else if (now - m.at > 2000) m.peak = Math.max(top, m.peak - 20 * dt);
}
const verdict = (p, hot, ok) => (p <= -60 ? ok : p >= -0.1 ? 'CLIPPING' : p > hot ? 'TOO LOUD' : p < -18 ? 'TOO QUIET' : 'LEVEL OK');
const lamp = (row, on, full, st) => { attr($('.dot', row), 'r', !on ? 0 : full ? 5.5 : 2.5); text($('.st', row), st); };
const ports = strips.map((s) => ['audio', 'midi'].map((k) => $('.' + k, s.root)));
const syncRows = [...app.querySelectorAll('.sync .stack .row')].slice(0, 2);
const linkText = $('.link .num'), beatEls = [...app.querySelectorAll('.beats i')];

function draw(now) {
  requestAnimationFrame(draw);
  if (now - lastFrame < 32) return; // 30 fps is enough and leaves time for audio packets
  const dt = Math.min(0.2, (now - lastFrame) / 1000); lastFrame = now;
  const online = net.open, beat = tr.beat(), mine = midiState(), far = online ? S.far : null, blink = beat !== null && beat % 0.5 < 0.25;
  S.sound = Math.max(peakOf(en.strips[0].raw.lr[0]), peakOf(en.strips[0].raw.lr[1])) > -60;

  strips.forEach((r, i) => {
    const s = en.strips[i], v = S.strips[i], m = S.meters[i], has = i ? !!far?.audio : !!S.audio.id;
    meter(m, s.out, now, dt);
    const a = cells(m.l), b = cells(m.r), h = cells(m.peak);
    attr($('.lit', r.root), 'd', a || b ? bars(a, 34) + bars(b, 60) : 'M0 0');
    attr($('.hold', r.root), 'd', h ? `M34 ${seg(h) + 4}h48` : 'M0 0');
    attr($('.spectrum', r.root), 'd', spectrum(s.out.spec));
    if (r.dirty) { attr($('.curve', r.root), 'd', curve({ ...s })); r.dirty = now - (r.t0 ??= now) < 300; if (!r.dirty) r.t0 = undefined; }
    const box = $('.read', r.root), word = !has ? 'NO INPUT' : v.mute ? 'MUTED' : verdict(m.peak, -9, 'SILENT');
    text($('b', box), m.peak > -60 ? sign(Math.round(m.peak)) + ' dB' : '— dB'); text($('span', box), word); box.classList.toggle('inv', word === 'CLIPPING');
    const here = i ? online : true;
    attr($('.here', r.root), 'fill', here ? '#fff' : 'none'); text($('em', r.root), here ? 'ONLINE' : 'WAITING');
    const c = i ? far?.clock ?? { port: 'NONE', s: online ? 'NO MIDI' : 'WAITING', err: 0 } : mine, sound = i ? far?.sound : S.sound;
    lamp(ports[i][0], has, sound, !has ? 'NONE' : sound ? 'SIGNAL' : 'READY');
    lamp(ports[i][1], c.port !== 'NONE', (c.port === 'SIGNAL' || c.port === 'SENDING') && blink, c.port);
    if (i) { text($('.dev', ports[1][0]), far?.audio || 'Not connected'); text($('.dev', ports[1][1]), far?.midi || 'Not connected'); }
    const lock = c.s === 'LOCK' || c.s === 'DRIFT', dot = $('circle', syncRows[i]);
    attr(dot, 'r', c.port === 'NONE' ? 0 : 5); attr(dot, 'cx', lock ? clamp(60 + c.err * 5.8, 4, 116).toFixed(1) : 60);
    text($('.lock', syncRows[i]), lock ? `${c.s} ${c.err < 0 ? '−' : '+'}${Math.abs(c.err).toFixed(1)} ms` : c.s);
    const on = c.port !== 'NONE', ring = $(i ? '.rb' : '.ra'), ang = ((beat ?? 0) + (lock ? c.err * tr.cur.bpm / 60000 : 0)) / 4 % 1 * Math.PI * 2;
    attr(ring, 'stroke-dasharray', on ? 'none' : '3 7');
    attr($(i ? '.hb' : '.ha'), 'd', on || (!i && beat !== null) || (i && online && beat !== null) ? ray(175, ang, i ? 102 : 126, i ? 126 : 150) : 'M0 0');
  });

  const m = S.meters[2]; meter(m, en.mix, now, dt);
  const a = cells(m.l), b = cells(m.r), h = cells(m.peak);
  attr($('.mix .spec path'), 'd', spectrum(en.mix.spec));
  attr($('.mix .lit'), 'd', a || b ? hbars(a, 7) + hbars(b, 19) : 'M0 0'); attr($('.mix .hold'), 'd', h ? `M${(22 + h * 6.15).toFixed(1)} 5v25` : 'M0 0');
  text($('.mixhead .num'), (m.peak > -60 ? sign(Math.round(m.peak)) + ' dB ' : '') + verdict(m.peak, -3, 'SILENT'));

  text($('.dial b'), String(tr.cur.bpm));
  beatEls.forEach((el, i) => el.classList.toggle('on', beat !== null && Math.floor(beat % 4) === i));
  play.classList.toggle('on', tr.cur.playing); text($('span', play), tr.cur.playing ? 'STOP' : 'PLAY'); attr($('path', play), 'd', tr.cur.playing ? 'M2 2h16v16H2z' : 'M3 1l16 9-16 9z');
  const sec = (en.frames || 0) / RATE; text($('b', rec), `${two(sec / 3600)}:${two(sec / 60 % 60)}:${two(sec % 60)}`);

  attr($('.wire'), 'stroke-dasharray', online ? 'none' : '3 7'); attr($('.far'), 'fill', online ? '#fff' : 'none');
  const flow = beat === null ? 0 : beat % 2 / 2, dot = online && beat !== null ? 4 : 0;
  attr($('.pa'), 'r', dot); attr($('.pb'), 'r', dot); attr($('.pa'), 'cx', (14 + flow * 372).toFixed(1)); attr($('.pb'), 'cx', (386 - flow * 372).toFixed(1));
  text(linkText, !online ? net.status : !en.delay ? 'MEASURING' : `AUTO ${en.delay} ms` + (en.loss > 0.01 ? ` LOSS ${Math.round(en.loss * 100)}%` : ''));
}
