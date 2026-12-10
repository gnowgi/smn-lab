// closed.js — closed bodies from the crawler's CAZ block (tendon form), on MuJoCo WASM.
// EXPLORATORY, not on the bench ledger. Ports smn_lab/caz_tendon.py :: Sim and the drivers of
// experiments/explore_closed_bodies.py (RingBeam, rhythm, babble, one-spoke wobble). The MJCF is the
// builder's own, shipped verbatim in closed.json.
// SPDX-License-Identifier: GPL-3.0-or-later
import { OpponentBoard, MessagingBeam, applyAnisotropicDrag } from './smn.js';

export function mulberry(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function gauss(rng) { let u = 0; while (u === 0) u = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()); }

// ---- experiments/explore_closed_bodies.py :: RingBeam (messages wrap: junction n-1 talks to junction 0)
export class RingBeam extends MessagingBeam {
  command(dt) {
    const n = this.n, ph = this.phase, dphi = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const m = Math.sin((ph[(i - 1 + n) % n] - ph[i]) - this.phaseLag) + Math.sin((ph[(i + 1) % n] - ph[i]) + this.phaseLag);
      this.msg[i] = m; dphi[i] = this.w + this.coupling * m;
    }
    for (let i = 0; i < n; i++) { ph[i] = ph[i] + dphi[i] * dt; this.cmd[i] = this.amp * Math.sin(ph[i]); }
    return this.cmd;
  }
}

// ---- smn_lab/caz_tendon.py :: Sim
export class ClosedSim {
  constructor(mj, spec, G) {
    this.mj = mj; this.spec = spec; this.G = G;
    const m = this.m = mj.MjModel.from_xml_string(spec.xml), d = this.d = new mj.MjData(m);
    this.dt = m.opt.timestep;
    mj.mj_forward(m, d);
    const ls = m.tendon_lengthspring, tl = d.ten_length;           // pull-only springs: dead band [0, L0]
    for (let t = 0; t < m.ntendon; t++) { ls[2 * t] = 0.0; ls[2 * t + 1] = tl[t]; }
    this.J = spec.junctions; this.nj = this.J.length;
    this.bA = this.J.map(j => m.body(j.A).id); this.bB = this.J.map(j => m.body(j.B).id);
    this.aL = this.J.map(j => m.actuator(`${j.name}_L`).id); this.aR = this.J.map(j => m.actuator(`${j.name}_R`).id);
    this.rAct = spec.rungs.map(r => m.actuator(r).id); this.rTen = spec.rungs.map(r => m.tendon(r).id);
    this.segs = spec.segs.map(s => m.body(s).id);
    this.rest = new Float64Array(this.nj); this.rest.set(this.yawRel());
    mj.mj_forward(m, d);
    this.buf = new mj.DoubleBuffer(6); this.i = 0;
    this.q = new Float64Array(this.nj); this.qd = new Float64Array(this.nj);
    this.pullL = new Float64Array(this.nj); this.pullR = new Float64Array(this.nj); this.rungPull = new Float64Array(spec.rungs.length);
  }
  yaw(b) { const R = this.d.xmat; return Math.atan2(R[9 * b + 3], R[9 * b]); }
  yawRel() { return this.bA.map((a, k) => this.yaw(this.bB[k]) - this.yaw(a)); }
  angles() {
    const y = this.yawRel();
    for (let k = 0; k < this.nj; k++) { const q = y[k] - this.rest[k]; this.q[k] = ((q + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; }
    return this.q;
  }
  rates() { const cv = this.d.cvel; for (let k = 0; k < this.nj; k++) this.qd[k] = cv[6 * this.bB[k] + 2] - cv[6 * this.bA[k] + 2]; return this.qd; }
  setBoard(a, b) {
    const c = this.d.ctrl, F = this.G.F_MAX, C = this.G.CMAX, cl = x => Math.min(Math.max(x / C, 0), 1) * F;
    for (let k = 0; k < this.nj; k++) { c[this.aL[k]] = this.pullL[k] = cl(a[k]); c[this.aR[k]] = this.pullR[k] = cl(b[k]); }
  }
  setRungs(f) { const c = this.d.ctrl; this.rAct.forEach((a, i) => { c[a] = this.rungPull[i] = typeof f === 'number' ? f : f[i]; }); }
  step() {
    applyAnisotropicDrag(this.mj, this.m, this.d, this.segs, this.G.drag_swim.c_long, this.G.drag_swim.c_trans, 0.03, this.buf);
    this.mj.mj_step(this.m, this.d); this.i += 1;
  }
  finite() { const v = this.d.qvel; for (let i = 0; i < v.length; i++) if (!Number.isFinite(v[i]) || Math.abs(v[i]) > 1e3) return false; return true; }
  meanYaw() {                       // as the probe: unwrap along the body (segment to segment), then average
    let prev = null, off = 0, sum = 0;
    for (const b of this.segs) { let y = this.yaw(b); if (prev !== null) { const d = y + off - prev; off -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); } y += off; sum += y; prev = y; }
    return sum / this.segs.length;
  }
  centroid() { const x = this.d.xpos; let sx = 0, sy = 0; for (const b of this.segs) { sx += x[3 * b]; sy += x[3 * b + 1]; } return [sx / this.segs.length, sy / this.segs.length]; }
  dispose() { this.buf.delete(); this.d.delete(); this.m.delete(); }
}

// ---- the drivers. 'ring' (RingBeam on every junction), 'chain' (crawler beam on every junction),
//      'spoke' (crawler beam on spoke 0; others passive or holding posture), 'babble' (independent OU per junction)
export class Driver {
  constructor(sim, kind, { lag = 1.2, others = 'passive', tonic = 0.0, nb = 4, seed = 1 } = {}) {
    Object.assign(this, { sim, kind, others, tonic, nb });
    const nj = sim.nj;
    this.boards = Array.from({ length: nj }, () => new OpponentBoard(4.0, 0.4, sim.G.CMAX));
    if (kind === 'ring') this.beam = new RingBeam(nj, { amp: 0.8, freq: 0.9, phaseLag: lag });
    if (kind === 'chain') this.beam = new MessagingBeam(nj, { amp: 0.8, freq: 0.9, phaseLag: 1.2 });
    if (kind === 'spoke') this.beam = new MessagingBeam(nb, { amp: 0.8, freq: 0.9, phaseLag: 1.2 });
    if (this.beam) this.beam.turnGain = 0;
    this.rng = mulberry(seed); this.tau = new Float64Array(nj);
    this.a = new Float64Array(nj); this.b = new Float64Array(nj); this.tc = new Float64Array(nj);
  }
  step() {
    const s = this.sim, nj = s.nj, C = s.G.CMAX;
    if (this.kind === 'babble') {
      const { tc: T, sig } = s.G.OU, dt = s.dt;
      for (let k = 0; k < nj; k++) {
        this.tau[k] += (-this.tau[k] / T) * dt + sig * Math.sqrt(dt) * gauss(this.rng);
        this.a[k] = Math.min(Math.max(this.tau[k], 0), C); this.b[k] = Math.min(Math.max(-this.tau[k], 0), C);
      }
    } else {
      const cmd = this.beam.command(s.dt), act = this.kind === 'spoke' ? this.nb : nj;
      this.tc.fill(0); for (let k = 0; k < cmd.length; k++) this.tc[k] = cmd[k];
      const q = s.angles(), qd = s.rates();
      for (let k = 0; k < nj; k++) {
        if (k < act || this.others === 'holding') { const [x, y] = this.boards[k].commands(q[k], qd[k], this.tc[k], 0.0); this.a[k] = x; this.b[k] = y; }
        else { this.a[k] = 0; this.b[k] = 0; }
      }
    }
    s.setBoard(this.a, this.b); if (s.rAct.length) s.setRungs(this.tonic);
    s.step();
  }
}
