// Closed-bodies page — the exploratory ring and spoked disk, live on MuJoCo WASM, rendered with three.js
import * as THREE from 'three';
import { OrbitControls } from './OrbitControls.js';
import loadMujoco from './mujoco.js';
import { ClosedSim, Driver } from './closed.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const state = { body: 'ring', ring: '2', open: 'beam', disk: 'spoke', rung: 'tonic', nb: 'passive', speed: 1 };
let mj, G, sim, drv, R3 = {}, hist;
const SEG = new THREE.Color(0x7fa4c8), MR = new THREE.Color(0xe0574d), ML = new THREE.Color(0x4f86ee), RUNG = new THREE.Color(0xe8a64a), IDLE = new THREE.Color(0x1d4a55);
const v3 = (a, i) => new THREE.Vector3(a[i], a[i + 2], -a[i + 1]);           // mj z-up -> three y-up
const NB = 4, K = 8, WIN = 4.0, EVERY = 25;                                   // stats window (s), sample every 25 steps

// ---------------------------------------------------------------- what to run -------------
function condition() {
  if (state.body === 'ring') {
    if (state.ring === 'b') return { spec: 'ring', kind: 'babble' };
    const lag = state.ring === 'x' ? 1.2 : 2 * Math.PI * Number(state.ring) / 12;
    return { spec: 'ring', kind: 'ring', opt: { lag } };
  }
  if (state.body === 'open') return state.open === 'b' ? { spec: 'open', kind: 'babble' } : { spec: 'open', kind: 'chain' };
  const spec = `disk_${state.rung}`, tonic = G.bodies[spec].tonic || 0;
  return state.disk === 'b' ? { spec, kind: 'babble', opt: { tonic } } : { spec, kind: 'spoke', opt: { others: state.nb, tonic, nb: NB } };
}
function benchKey() {           // the probe's result for this condition, if it ran one
  if (state.body === 'ring' && state.ring !== 'b')
    return { 0: 'closed_lag_0', 1: 'closed_lag_2pi_over_n', 2: 'closed_lag_4pi_over_n', 3: 'closed_lag_6pi_over_n', x: 'closed_lag_1.2_inconsistent' }[state.ring];
  if (state.body === 'open' && state.open === 'beam') return 'open_chain_crawler_beam';
  return null;
}

// ---------------------------------------------------------------- 3-D scene ----------------
function scene() {
  const cv = $('#cv'), renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const S = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, 1, 0.01, 50);
  const ctl = new OrbitControls(cam, cv); ctl.enableDamping = true; ctl.minDistance = 0.3; ctl.maxDistance = 5;
  S.add(new THREE.HemisphereLight(0xcfe8ff, 0x0b2a30, 1.7));
  const key = new THREE.DirectionalLight(0xffffff, 1.3); key.position.set(0.6, 2, 1); S.add(key);
  const ro = new ResizeObserver(() => { const w = cv.clientWidth, h = cv.clientHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); });
  ro.observe($('#stage'));
  Object.assign(R3, { renderer, S, cam, ctl, cv });
}
function buildBody() {
  if (R3.body) { R3.S.remove(R3.body); R3.body.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); }
  const body = new THREE.Group(), n = sim.segs.length, H = G.H, W = G.W;
  const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(2 * H * 0.97, 2 * W, 2 * W), new THREE.MeshStandardMaterial({ color: SEG, roughness: 0.5 }), n);
  body.add(boxes);
  let hub = null;
  if (sim.spec.fixed.length) {
    hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2 * W, 40), new THREE.MeshStandardMaterial({ color: 0x8a9799, roughness: 0.6 }));
    body.add(hub);
  }
  // muscles: per junction a left and a right line (site a -> site b), and rungs
  const m = sim.m, site = nm => m.site(nm).id;
  const mus = sim.J.flatMap(j => ['L', 'R'].map(s => [site(`${j.name}_${s}a`), site(`${j.name}_${s}b`)]));
  const rungs = sim.spec.rungs.map(r => [site(`${r}_a`), site(`${r}_b`)]);
  const mk = cnt => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * cnt), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(6 * cnt), 3)); return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true })); };
  const mLines = mk(mus.length), rLines = rungs.length ? mk(rungs.length) : null;
  body.add(mLines); if (rLines) body.add(rLines);
  // a closing-junction marker
  const close = sim.J.map((j, k) => j.kind === 'closure' ? k : -1).filter(k => k >= 0);
  const ringMark = close.length ? new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.004, 8, 32), new THREE.MeshBasicMaterial({ color: 0x9fe9ff })) : null;
  if (ringMark) { ringMark.rotation.x = Math.PI / 2; body.add(ringMark); }
  R3.S.add(body); Object.assign(R3, { body, boxes, hub, mus, rungs, mLines, rLines, ringMark, close });
  const far = state.body === 'disk' ? 2.1 : 1.15; R3.cam.position.set(0, far, far * 0.55); R3.ctl.target.set(0, 0, 0);
}
function sync() {
  const d = sim.d, x = d.xpos, xq = d.xquat, M = new THREE.Matrix4(), Q = new THREE.Quaternion();
  sim.segs.forEach((b, i) => {
    const p = v3(x, 3 * b); Q.set(xq[4 * b + 1], xq[4 * b + 3], -xq[4 * b + 2], xq[4 * b]);   // (w,x,y,z) z-up -> three
    M.compose(p, Q, new THREE.Vector3(1, 1, 1)); R3.boxes.setMatrixAt(i, M);
  });
  R3.boxes.instanceMatrix.needsUpdate = true;
  if (R3.hub) { const b = sim.m.body('hub').id; R3.hub.position.copy(v3(x, 3 * b)); }
  const sx = d.site_xpos, lift = 0.028;
  const put = (lines, pairs, col) => {
    const P = lines.geometry.attributes.position.array, C = lines.geometry.attributes.color.array;
    pairs.forEach(([a, b], i) => {
      P.set([sx[3 * a], sx[3 * a + 2] + lift, -sx[3 * a + 1], sx[3 * b], sx[3 * b + 2] + lift, -sx[3 * b + 1]], 6 * i);
      const c = col(i); C.set([c.r, c.g, c.b, c.r, c.g, c.b], 6 * i);
    });
    lines.geometry.attributes.position.needsUpdate = true; lines.geometry.attributes.color.needsUpdate = true;
  };
  const F = G.F_MAX;
  put(R3.mLines, R3.mus, i => { const k = i >> 1, f = (i & 1 ? sim.pullR[k] : sim.pullL[k]) / F; return IDLE.clone().lerp(i & 1 ? ML : MR, Math.min(1, 0.15 + 0.85 * Math.sqrt(f)) * (f > 0.01 ? 1 : 0.15)); });
  if (R3.rLines) {
    const tl = d.ten_length, ls = sim.m.tendon_lengthspring, kR = sim.spec.kw.rung_k || 0;
    put(R3.rLines, R3.rungs, i => {
      const t = sim.rTen[i], stretch = Math.max(0, tl[t] - ls[2 * t + 1]);
      const tens = kR * stretch + sim.rungPull[i];                 // spring + active pull, N
      return IDLE.clone().lerp(RUNG, Math.min(1, 0.25 + Math.sqrt(tens / 3)));
    });
  }
  if (R3.ringMark) { const k = R3.close[0], b = sim.bB[k]; const p = v3(x, 3 * b); const yaw = sim.yaw(b); R3.ringMark.position.set(p.x - G.H * Math.cos(yaw), p.y + 0.03, p.z + G.H * Math.sin(yaw)); }
  if (state.body !== 'disk') { const [cx, cy] = sim.centroid(); const t = new THREE.Vector3(cx, 0, -cy); R3.ctl.target.lerp(t, 0.05); }
}

// ---------------------------------------------------------------- statistics ---------------
function resetHist() { hist = { q: [], yaw: [], xy: [], lastYaw: null, unw: 0 }; }
function sample() {
  const q = Array.from(sim.angles()); let y = sim.meanYaw();
  if (hist.lastYaw !== null) { let dy = y - hist.lastYaw; dy -= 2 * Math.PI * Math.round(dy / (2 * Math.PI)); hist.unw += dy; } hist.lastYaw = y;
  hist.q.push(q); hist.yaw.push(hist.unw); hist.xy.push(sim.centroid());
  const keep = Math.round(WIN / (EVERY * sim.dt)); for (const k of ['q', 'yaw', 'xy']) if (hist[k].length > keep) hist[k].shift();
}
function nums() {
  const n = hist.q.length; if (n < 10) return;
  const T = (n - 1) * EVERY * sim.dt; let s = 0, c = 0; for (const r of hist.q) for (const v of r) { s += v * v; c++; }
  const bend = Math.sqrt(s / c), spin = (hist.yaw[n - 1] - hist.yaw[0]) / T * 180 / Math.PI;
  const drift = Math.hypot(hist.xy[n - 1][0] - hist.xy[0][0], hist.xy[n - 1][1] - hist.xy[0][1]) / T * 1000;
  $('#n-bend').textContent = `${bend.toFixed(3)} rad`;
  if (state.body === 'disk') {
    const per = Array.from({ length: K }, (_, c) => { let ss = 0, cc = 0; for (const r of hist.q) for (let i = 0; i < NB; i++) { ss += r[c * NB + i] ** 2; cc++; } return Math.sqrt(ss / cc); });
    hist.per = per;
    if (state.disk === 'spoke') { const nb = (per[1] + per[K - 1]) / 2 / (per[0] + 1e-12), far = per[K / 2] / (per[0] + 1e-12);
      $('#n-spin').textContent = nb.toFixed(3); $('#n-drift').textContent = far.toFixed(3);
      const B = G.bench.D.propagation[`${state.rung}_${state.nb}`];
      $('#r-spin').textContent = B ? `Python, 20 s: ${B[1].toFixed(3)}` : ''; $('#r-drift').textContent = B ? `Python, 20 s: ${B[4].toFixed(3)}` : '';
    } else { $('#n-spin').textContent = '–'; $('#n-drift').textContent = '–'; $('#r-spin').textContent = ''; $('#r-drift').textContent = ''; }
    $('#r-bend').textContent = '';
  } else {
    $('#n-spin').textContent = `${spin.toFixed(1)}°/s`; $('#n-drift').textContent = `${drift.toFixed(2)} mm/s`;
    const B = benchKey() && G.bench.C[benchKey()];
    $('#r-bend').textContent = B ? `Python, 20 s: ${B.bend_rms_rad.toFixed(3)}` : '';
    $('#r-spin').textContent = B ? `Python, 20 s: ${B.spin_deg_s.toFixed(1)}°/s` : '';
    $('#r-drift').textContent = B ? `Python, 20 s: ${B.speed_mm_s.toFixed(2)}` : '';
  }
}
function drawFig() {
  const cv = $('#fig'), g = cv.getContext('2d'), Wd = cv.clientWidth, Hd = cv.clientHeight, dpr = Math.min(devicePixelRatio, 2);
  if (cv.width !== Wd * dpr) { cv.width = Wd * dpr; cv.height = Hd * dpr; } g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, Wd, Hd);
  const dark = document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  const ink = dark ? '#97a6a3' : '#5b6967', grid = dark ? '#2a3639' : '#e2ded6';
  g.font = '12px Inter, sans-serif'; g.lineWidth = 1;
  if (state.body === 'disk' && state.disk === 'spoke' && hist.per) {       // wobble per spoke, relative to the driven one
    const per = hist.per, B = G.bench.D.propagation[`${state.rung}_${state.nb}`], bw = (Wd - 40) / K, y0 = Hd - 22, top = 14;
    const yl = v => y0 - (y0 - top) * (Math.log10(Math.max(v, 1e-3)) + 3) / 3;          // log, 1e-3 .. 1
    for (const v of [1, 0.1, 0.01, 0.001]) { g.strokeStyle = grid; g.beginPath(); g.moveTo(34, yl(v)); g.lineTo(Wd, yl(v)); g.stroke(); g.fillStyle = ink; g.fillText(String(v), 0, yl(v) + 4); }
    per.forEach((v, c) => { const r = v / (per[0] + 1e-12); g.fillStyle = c === 0 ? '#e0574d' : '#7fa4c8'; g.fillRect(38 + c * bw + 4, yl(r), bw - 8, y0 - yl(r)); g.fillStyle = ink; g.fillText(c === 0 ? 'driven' : String(Math.min(c, K - c)), 38 + c * bw + bw / 2 - 12, Hd - 6); });
    if (B) { g.strokeStyle = '#e8a64a'; g.lineWidth = 2; per.forEach((_, c) => { const dd = Math.min(c, K - c), y = yl(B[dd]); g.beginPath(); g.moveTo(38 + c * bw + 2, y); g.lineTo(38 + (c + 1) * bw - 2, y); g.stroke(); }); }
    return;
  }
  // junction bends now, one bar each (ring order, or spoke by spoke)
  const q = sim.angles(), n = q.length, bw = (Wd - 10) / n, mid = Hd / 2, sc = (Hd / 2 - 16) / 0.3;
  g.strokeStyle = grid; g.beginPath(); g.moveTo(0, mid); g.lineTo(Wd, mid); g.stroke();
  for (let k = 0; k < n; k++) {
    const h = Math.max(-0.3, Math.min(0.3, q[k])) * sc; g.fillStyle = q[k] >= 0 ? '#e0574d' : '#4f86ee';
    g.fillRect(5 + k * bw + 1, h >= 0 ? mid - h : mid, Math.max(1, bw - 2), Math.abs(h));
    if (sim.J[k].kind === 'closure') { g.strokeStyle = '#2aa9c9'; g.lineWidth = 2; g.strokeRect(5 + k * bw, 6, bw, Hd - 12); g.lineWidth = 1; }
  }
  g.fillStyle = ink; g.fillText('+0.3 rad', 6, 12); g.fillText('−0.3 rad', 6, Hd - 4);
}

// ---------------------------------------------------------------- controls -----------------
const HINT = {
  ring: { 0: 'Every junction commanded in step: the closed ring cannot do it, and hardly moves.', 1: 'One wave around the ring: also blocked by the closure.', 2: 'Two waves run around the ring, which turns.', 3: 'Three waves: the ring turns and bends more.', x: "The crawler's lag (1.2 rad) does not fit a closed ring; the wrapped messages settle at two waves.", b: 'Every junction pulls at random, independently: the drive from which the bench reads a self-model.' },
  open: { beam: 'The same twelve blocks, loop left open, driven like a crawler: it swims and circles.', b: 'Every junction pulls at random, independently.' },
  disk: { spoke: 'Spoke 0, on the right, runs the crawler\'s rhythm; watch how much reaches the other spokes.', b: 'Every junction pulls at random, independently. Rungs keep their setting.' },
};
function load() {
  if (sim) sim.dispose();
  const c = condition(); sim = new ClosedSim(mj, G.bodies[c.spec], G); drv = new Driver(sim, c.kind, c.opt || {});
  resetHist(); buildBody(); sync();
  for (const id of ['n-bend', 'n-spin', 'n-drift']) $('#' + id).textContent = '–';
  const disk = state.body === 'disk';
  $('#g-ring').classList.toggle('on', state.body === 'ring'); $('#g-open').classList.toggle('on', state.body === 'open');
  $('#g-disk').classList.toggle('on', disk); $('#g-rung').classList.toggle('on', disk); $('#g-nb').classList.toggle('on', disk && state.disk === 'spoke');
  $('#lg-rung').style.display = disk ? '' : 'none';
  $('#l-spin').textContent = disk ? 'nearest spokes / driven spoke' : 'spin';
  $('#l-drift').textContent = disk ? 'opposite spoke / driven spoke' : 'net drift';
  $('#figTitle').textContent = disk ? (state.disk === 'spoke' ? 'Wobble in each spoke' : 'Junction bends, spoke by spoke') : 'Junction bends around the body';
  $('#figNote').textContent = disk ? (state.disk === 'spoke' ? 'RMS bend of each spoke against the driven one (log scale); amber marks the Python run.' : 'Each bar is one junction now, four per spoke from the hub out.')
    : (state.body === 'ring' ? 'Each bar is one junction\'s bend now; the closing junction is outlined.' : 'Each bar is one junction\'s bend now.');
  $('#hint').textContent = state.body === 'ring' ? HINT.ring[state.ring] : state.body === 'open' ? HINT.open[state.open] : HINT.disk[state.disk];
}
function press(sel, attr, val) { $$(sel + ' button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset[attr] === val))); }
function wire() {
  const bodyBtn = { ring: '#b-ring', open: '#b-open', disk: '#b-disk' };
  for (const [k, id] of Object.entries(bodyBtn)) $(id).onclick = () => { state.body = k; Object.entries(bodyBtn).forEach(([kk, ii]) => $(ii).setAttribute('aria-pressed', String(kk === k))); load(); };
  $$('#g-ring button').forEach(b => b.onclick = () => { state.ring = b.dataset.w; press('#g-ring', 'w', state.ring); load(); });
  $$('#g-open button').forEach(b => b.onclick = () => { state.open = b.dataset.o; press('#g-open', 'o', state.open); load(); });
  $$('#g-disk button').forEach(b => b.onclick = () => { state.disk = b.dataset.d; press('#g-disk', 'd', state.disk); load(); });
  $$('#g-rung button').forEach(b => b.onclick = () => { state.rung = b.dataset.r; press('#g-rung', 'r', state.rung); load(); });
  $$('#g-nb button').forEach(b => b.onclick = () => { state.nb = b.dataset.n; press('#g-nb', 'n', state.nb); load(); });
  $('#s-real').onclick = () => { state.speed = 1; $('#s-real').setAttribute('aria-pressed', 'true'); $('#s-fast').setAttribute('aria-pressed', 'false'); };
  $('#s-fast').onclick = () => { state.speed = 4; $('#s-real').setAttribute('aria-pressed', 'false'); $('#s-fast').setAttribute('aria-pressed', 'true'); };
}
function selfCheck() {                    // re-run the Python reference traces, junction by junction
  $('#sha').textContent = G.commit;
  const cases = [['ring_2waves', 'Ring, 2 waves', 'ring', 'ring', { lag: 4 * Math.PI / 12 }], ['open_crawler', 'Same blocks open, crawler beam', 'open', 'chain', {}],
                 ['disk_tonic_holding', 'Spoked disk, toned rungs, others holding', 'disk_tonic', 'spoke', { others: 'holding', tonic: G.bodies.disk_tonic.tonic }]];
  const tb = $('#par tbody');
  for (const [key, label, body, kind, opt] of cases) {
    const s = new ClosedSim(mj, G.bodies[body], G), dv = new Driver(s, kind, opt); let dev = 0, mx = 0;
    for (let i = 0; i < G.ref[key].length * G.ref_every; i++) {
      dv.step();
      if ((i + 1) % G.ref_every === 0) { const q = s.angles(); G.ref[key][(i + 1) / G.ref_every - 1].forEach((v, k) => { dev = Math.max(dev, Math.abs(v - q[k])); mx = Math.max(mx, Math.abs(v)); }); }
    }
    s.dispose();
    const tr = document.createElement('tr');
    [label, `${mx.toFixed(3)} rad`, dev === 0 ? '0, identical' : `${dev.toExponential(1)} rad`].forEach((c, i) => { const td = document.createElement('td'); td.textContent = c; if (i) td.className = 'n'; tr.append(td); });
    tb.append(tr);
  }
}

(async () => {
  try {
    [mj, G] = await Promise.all([loadMujoco(), fetch('./closed.json').then(r => r.json())]);
    scene(); load(); wire();
    setTimeout(selfCheck, 50);
    let last = performance.now(), acc = 0, frames = 0;
    const loop = now => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; acc += dt * state.speed;
      let k = 0; while (acc >= sim.dt && k < 800) { drv.step(); if (sim.i % EVERY === 0) sample(); acc -= sim.dt; k++; }
      if (!sim.finite()) { load(); }
      sync(); if (frames++ % 6 === 0) nums(); drawFig(); R3.ctl.update(); R3.renderer.render(R3.S, R3.cam); requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  } catch (err) {
    $('#stage').insertAdjacentHTML('beforeend', '<div style="position:absolute;inset:0;display:grid;place-items:center;color:#fff;padding:24px;text-align:center"><div><h3>The physics engine or 3D graphics could not start</h3><p id="err"></p></div></div>');
    $('#err').textContent = String(err && err.message || err); console.error(err);
  }
})();
