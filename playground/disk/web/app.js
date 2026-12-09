// Two-layer disk page — the bench's disk live on MuJoCo WASM, rendered with three.js
import * as THREE from 'three';
import { OrbitControls } from './OrbitControls.js';
import loadMujoco from './mujoco.js';
import { DiskSim, PULSE_STEPS, WIN_STEPS } from './disk.js';

const $ = s => document.querySelector(s);
const state = { mode: 'poke', fold: 'intact', speed: 0.25 };
let mj, DATA, sim, R3 = {}, lastSummary = null;
const ECTO = new THREE.Color(0xe8a64a), ENDO = new THREE.Color(0xe0708c), WAVE = new THREE.Color(0x9fe9ff), DIM = new THREE.Color(0x1a2a3a);
const v3 = (a, i) => new THREE.Vector3(a[i], a[i + 2], -a[i + 1]);           // mj z-up -> three y-up

// ---------------------------------------------------------------- 3-D scene ----------------
function scene() {
  const cv = $('#cv'), renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const S = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, 1, 0.01, 50);
  cam.position.set(0.55, 0.62, 0.78);
  const ctl = new OrbitControls(cam, cv); ctl.enableDamping = true; ctl.target.set(0, 0, 0); ctl.minDistance = 0.3; ctl.maxDistance = 3;
  S.add(new THREE.HemisphereLight(0xcfe8ff, 0x101820, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(1, 2, 1.5); S.add(key);
  const ro = new ResizeObserver(() => { const w = cv.clientWidth, h = cv.clientHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); });
  ro.observe($('#stage'));
  Object.assign(R3, { renderer, S, cam, ctl, cv });
}
function buildBody() {
  if (R3.body) { R3.S.remove(R3.body); R3.body.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); }
  const sp = sim.spec, n = sp.pos.length, NS = 8, NR = 4, body = new THREE.Group();
  const idx = (f, r, c) => (f === 'outer' ? 0 : NR * NS) + r * NS + (c % NS);
  // one vertex per node + one centre vertex per face (mean of ring 0, for the fan)
  const P = new Float32Array(3 * (n + 2)), C = new Float32Array(3 * (n + 2)), tri = [];
  for (const [f, ctr] of [['outer', n], ['inner', n + 1]]) {
    for (let c = 0; c < NS; c++) tri.push(ctr, idx(f, 0, c), idx(f, 0, c + 1));
    for (let r = 0; r < NR - 1; r++) for (let c = 0; c < NS; c++) tri.push(idx(f, r, c), idx(f, r + 1, c), idx(f, r + 1, c + 1), idx(f, r, c), idx(f, r + 1, c + 1), idx(f, r, c + 1));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(tri);
  const faces = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.55, transparent: true, opacity: 0.62, depthWrite: false }));
  body.add(faces);
  // the rim fold: a band joining outer rim to inner rim (absent when cut)
  let fold = null;
  if (state.fold === 'intact') {
    const ft = []; for (let c = 0; c < NS; c++) ft.push(idx('outer', 3, c), idx('inner', 3, c), idx('inner', 3, c + 1), idx('outer', 3, c), idx('inner', 3, c + 1), idx('outer', 3, c + 1));
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', g.attributes.position); fg.setAttribute('color', g.attributes.color); fg.setIndex(ft);
    fold = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.28, roughness: 0.6, depthWrite: false })); body.add(fold);
  }
  // links as fine lines, node beads for picking
  const L = new Float32Array(6 * sp.edges.length), lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(L, 3));
  const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x0d1620, transparent: true, opacity: 0.45 })); body.add(lines);
  const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.011, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffffff }), n);
  beads.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3 * n), 3); body.add(beads);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.004, 8, 32), new THREE.MeshBasicMaterial({ color: 0x9fe9ff })); ring.visible = false; body.add(ring);
  R3.S.add(body); Object.assign(R3, { body, faces, fold, lines, beads, P, C, ring, n });
}
function colour(a, sp, face, vmax) {       // log speed -> blend face colour into the wave colour
  // poke: absolute scale (the wave against a still body); babble: relative to the fastest point now
  const t = state.mode === 'poke' ? Math.max(0, Math.min(1, (Math.log10(sp + 1e-6) + 3.2) / 2.6))
                                  : 0.7 * Math.max(0, Math.min(1, Math.log10(sp / vmax * 30 + 1e-9) / Math.log10(30)));
  const base = (face === 'outer' ? ECTO : ENDO).clone().lerp(DIM, 0.25);
  return base.lerp(WAVE, t * t);
}
function sync() {
  const sp = sim.spec, n = R3.n, x = sim.d.xpos, P = R3.P, C = R3.C, M = new THREE.Matrix4();
  const cs = [new THREE.Vector3(), new THREE.Vector3()], cc = [new THREE.Color(0, 0, 0), new THREE.Color(0, 0, 0)];
  const vmax = Math.max(1e-9, ...sim.speed);
  for (let a = 0; a < n; a++) {
    const p = v3(x, 3 * sim.bid[a]); P.set([p.x, p.y, p.z], 3 * a);
    const col = colour(a, sim.speed[a], sp.face[a], vmax); C.set([col.r, col.g, col.b], 3 * a);
    M.makeTranslation(p.x, p.y, p.z); R3.beads.setMatrixAt(a, M); R3.beads.setColorAt(a, col);
    if (sp.ring[a] === 0) { const f = sp.face[a] === 'outer' ? 0 : 1; cs[f].add(p); cc[f].r += col.r / 8; cc[f].g += col.g / 8; cc[f].b += col.b / 8; }
  }
  for (const f of [0, 1]) { const p = cs[f].divideScalar(8); P.set([p.x, p.y, p.z], 3 * (n + f)); C.set([cc[f].r, cc[f].g, cc[f].b], 3 * (n + f)); }
  const g = R3.faces.geometry; g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; g.computeVertexNormals();
  const L = R3.lines.geometry.attributes.position.array;
  sp.edges.forEach(([a, b], i) => { L.set(P.subarray(3 * a, 3 * a + 3), 6 * i); L.set(P.subarray(3 * b, 3 * b + 3), 6 * i + 3); });
  R3.lines.geometry.attributes.position.needsUpdate = true;
  R3.beads.instanceMatrix.needsUpdate = true; R3.beads.instanceColor.needsUpdate = true;
  if (sim.k !== null && state.mode === 'poke') { const p = v3(x, 3 * sim.bid[sim.k]); R3.ring.position.copy(p).add(new THREE.Vector3(0, 0.014, 0)); R3.ring.rotation.x = Math.PI / 2; R3.ring.visible = true; } else R3.ring.visible = false;
}
function pick(e) {
  if (state.mode !== 'poke') return;
  const r = R3.cv.getBoundingClientRect(), ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, R3.cam);
  // nearest node to the ray, outer face preferred where both are close
  let best = null, bd = 0.05;
  for (let a = 0; a < R3.n; a++) {
    const p = new THREE.Vector3(R3.P[3 * a], R3.P[3 * a + 1], R3.P[3 * a + 2]), dd = ray.ray.distanceToPoint(p) + (sim.spec.face[a] === 'inner' ? 0.008 : 0);
    if (dd < bd) { bd = dd; best = a; }
  }
  if (best !== null) poke(best);
}

// ---------------------------------------------------------------- flattened map ------------
function drawMap() {
  const cv = $('#map'), g = cv.getContext('2d'), W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(devicePixelRatio, 2);
  if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; } g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const sp = sim.spec, half = W / 2, sc = Math.min(half, H) / (2 * 0.41), cy = H / 2 + 6;
  const xy = a => { const [x, y] = sp.pos[a]; const cx = sp.face[a] === 'outer' ? half / 2 : half * 1.5; return [cx + x * sc, cy - y * sc]; };
  const dark = matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light' || document.documentElement.dataset.theme === 'dark';
  g.lineWidth = 1;
  sp.edges.forEach(([a, b]) => { const fold = sp.face[a] !== sp.face[b]; if (fold) return; g.strokeStyle = dark ? '#2a3846' : '#d9dde2'; const p = xy(a), q = xy(b); g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); });
  if (state.fold === 'intact') { g.strokeStyle = dark ? 'rgba(160,200,230,.25)' : 'rgba(40,80,120,.2)'; g.setLineDash([3, 4]);
    sp.edges.forEach(([a, b]) => { if (sp.face[a] === sp.face[b]) return; const p = xy(a), q = xy(b); g.beginPath(); g.moveTo(...p); g.quadraticCurveTo((p[0] + q[0]) / 2, Math.min(p[1], q[1]) - 40, ...q); g.stroke(); }); g.setLineDash([]); }
  const val = state.mode === 'poke' ? sim.resp : sim.speed, vmax = Math.max(1e-9, ...val), lo = vmax * 1e-5;
  for (let a = 0; a < sp.pos.length; a++) {
    const t = Math.max(0, Math.min(1, Math.log10(Math.max(val[a], lo) / lo) / 5)), [px, py] = xy(a);
    g.beginPath(); g.arc(px, py, 6.5, 0, 7); g.fillStyle = infer(t); g.fill(); g.strokeStyle = dark ? '#000' : '#333'; g.lineWidth = 0.5; g.stroke();
  }
  if (sim.k !== null && state.mode === 'poke') { const [px, py] = xy(sim.k); g.beginPath(); g.arc(px, py, 11, 0, 7); g.strokeStyle = '#00b8ee'; g.lineWidth = 2; g.stroke(); }
  g.fillStyle = dark ? '#95a2ae' : '#5a6570'; g.font = '12px Inter, sans-serif'; g.fillText('outer face', 6, 14); g.fillText('inner face', half + 6, 14);
  g.fillText(state.mode === 'poke' ? 'colour: motion since the poke (log, 5 decades)' : 'colour: speed now (log)', 6, H - 4);
}
function infer(t) {                        // inferno-like ramp, as on the bench figure
  const s = [[0, 0, 4], [87, 16, 110], [188, 55, 84], [249, 142, 9], [252, 255, 164]], x = t * 4, i = Math.min(3, Math.floor(x)), f = x - i;
  const c = s[i].map((v, j) => Math.round(v + (s[i + 1][j] - v) * f)); return `rgb(${c})`;
}

// ---------------------------------------------------------------- controls -----------------
function load() {
  if (sim) sim.dispose();
  sim = new DiskSim(mj, DATA[state.fold]);
  if (state.mode === 'babble') sim.babble(); else { sim.rest(); sim.mode = 'poke'; sim.i = PULSE_STEPS + WIN_STEPS; }
  buildBody(); sync(); clearNums();
}
function poke(k) { sim.poke(k); clearNums(); $('#numTitle').textContent = `The poke under way (${sim.spec.face[k]} face, ring ${sim.spec.ring[k] + 1})`; }
function clearNums() {
  for (const id of ['n-trans', 'n-rim', 'n-ttp']) $('#' + id).textContent = '–';
  if (state.mode === 'babble') { $('#numTitle').textContent = 'Switch to Poke to measure a disturbance'; for (const id of ['r-trans', 'r-rim', 'r-ttp']) $('#' + id).textContent = ''; }
}
function showNums() {
  const sp = sim.spec, k = sim.k, f0 = sp.face[k], f1 = f0 === 'outer' ? 'inner' : 'outer', R = sim.resp, T = sim.ttp;
  const tot = f => { let s = 0; for (let a = 0; a < R.length; a++) if (sp.face[a] === f) s += R[a]; return s; };
  const mean = (arr, f, r) => { let s = 0, n = 0; for (let a = 0; a < arr.length; a++) if (sp.face[a] === f && sp.ring[a] === r) { s += arr[a]; n++; } return s / n; };
  const trans = tot(f1) / (tot(f0) + 1e-12), rim = mean(R, f1, 3) / (mean(R, f1, 0) + 1e-12);
  $('#numTitle').textContent = `What the last poke did (${f0} face, ring ${sp.ring[k] + 1}, fold ${state.fold})`;
  $('#n-trans').textContent = `${(100 * trans).toFixed(trans < 0.001 ? 3 : 2)}%`;
  const crossed = state.fold === 'intact';
  $('#n-rim').textContent = crossed ? `${rim.toFixed(rim < 10 ? 1 : 0)}×` : 'no crossing';
  $('#n-ttp').textContent = crossed ? `${Math.round(1000 * mean(T, f0, sp.ring[k]))} → ${Math.round(1000 * mean(T, f1, 3))} ms` : 'no crossing';
  $('#n-trans').previousElementSibling.textContent = `reached the ${f1} face`;
  $('#n-rim').previousElementSibling.textContent = `${f1} rim against ${f1} centre`;
  $('#n-ttp').previousElementSibling.textContent = `peak at the touch → peak at the ${f1} rim`;
  const B = DATA.bench, std = f0 === 'outer' && sp.ring[k] === 1;
  $('#r-trans').textContent = std ? `bench: ${(100 * (state.fold === 'intact' ? B.transmission_intact : B.transmission_cut)).toFixed(2)}% (${state.fold})` : '';
  $('#r-rim').textContent = std && state.fold === 'intact' ? `bench: ${B.rim_over_centre.toFixed(0)}×` : '';
  $('#r-ttp').textContent = std && state.fold === 'intact' ? `bench: ${Math.round(B.ttp_touch_ms)} → ${Math.round(B.ttp_inner_rim_ms)} ms` : '';
}
function press(ids, on) { ids.forEach(id => $(id).setAttribute('aria-pressed', String(id === on))); }
function wire() {
  $('#m-poke').onclick = () => { state.mode = 'poke'; press(['#m-poke', '#m-babble'], '#m-poke'); $('#hint').textContent = 'Click a point on the outer face to poke it: a 12 N push for 40 ms. Drag to turn the disk, scroll to zoom.'; load(); };
  $('#m-babble').onclick = () => { state.mode = 'babble'; press(['#m-poke', '#m-babble'], '#m-babble'); $('#hint').textContent = 'Every unit pulls at random, independently: the exploratory drive from which the bench recovers the disk\'s self-model.'; load(); };
  $('#f-intact').onclick = () => { state.fold = 'intact'; press(['#f-intact', '#f-cut'], '#f-intact'); load(); };
  $('#f-cut').onclick = () => { state.fold = 'cut'; press(['#f-intact', '#f-cut'], '#f-cut'); load(); };
  $('#s-slow').onclick = () => { state.speed = 0.25; press(['#s-slow', '#s-real'], '#s-slow'); };
  $('#s-real').onclick = () => { state.speed = 1; press(['#s-slow', '#s-real'], '#s-real'); };
  let down = null;
  R3.cv.addEventListener('pointerdown', e => down = [e.clientX, e.clientY]);
  R3.cv.addEventListener('pointerup', e => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) pick(e); });
}
function selfCheck() {                    // the page re-runs the bench's reference poke and compares node by node
  $('#sha').textContent = DATA.commit;
  const rows = [];
  for (const key of ['intact', 'cut']) {
    const s = new DiskSim(mj, DATA[key]); s.poke(DATA[key].k); while (s.step()); const sm = s.summary();
    const dev = Math.max(...s.resp.map((v, i) => Math.abs(v - DATA[key].resp_single[i]))); s.dispose();
    rows.push([`Fold ${key}: largest per-point difference from the bench, poke at outer ring 2`, '0 (reference)', dev === 0 ? '0, identical' : dev.toExponential(1)]);
    rows.push([`Fold ${key}: motion reaching the inner face`, `${(100 * DATA.bench['transmission_' + key]).toFixed(2)}% (mean of 8 spokes)`, `${(100 * sm.transmission).toFixed(2)}% (one spoke)`]);
    if (key === 'intact') rows.push(['Fold intact: inner rim against inner centre', `${DATA.bench.rim_over_centre.toFixed(1)}×`, `${sm.rimOverCentre.toFixed(1)}×`]);
  }
  rows.push(['Time to peak: outer touch → inner rim', `${Math.round(DATA.bench.ttp_touch_ms)} → ${Math.round(DATA.bench.ttp_inner_rim_ms)} ms`, 'shown after each poke']);
  const tb = $('#par tbody');
  for (const r of rows) { const tr = document.createElement('tr'); r.forEach((c, i) => { const td = document.createElement('td'); td.textContent = c; if (i) td.className = 'n'; tr.append(td); }); tb.append(tr); }
}

(async () => {
  try {
    [mj, DATA] = await Promise.all([loadMujoco(), fetch('./disk.json').then(r => r.json())]);
    scene(); load(); wire(); selfCheck();
    let last = performance.now(), acc = 0;
    const loop = now => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; acc += dt * state.speed;
      let k = 0; while (acc >= sim.dt && k < 400) { if (!sim.step() && state.mode === 'poke') { acc = 0; break; } acc -= sim.dt; k++; }
      if (state.mode === 'poke' && sim.k !== null && sim.pokeDone && !lastSummary) { showNums(); lastSummary = true; }
      if (state.mode === 'poke' && sim.k !== null && !sim.pokeDone) lastSummary = null;
      sync(); drawMap(); R3.ctl.update(); R3.renderer.render(R3.S, R3.cam); requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    setTimeout(() => { if (state.mode === 'poke' && sim.k === null) poke(DATA[state.fold].k); }, 900);   // a first poke, at the bench's reference point
  } catch (err) {
    $('#stage').insertAdjacentHTML('beforeend', '<div style="position:absolute;inset:0;display:grid;place-items:center;color:#fff;padding:24px;text-align:center"><div><h3>The physics engine or 3D graphics could not start</h3><p id="err"></p></div></div>');
    $('#err').textContent = String(err && err.message || err); console.error(err);
  }
})();
