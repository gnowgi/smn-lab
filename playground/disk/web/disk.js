// disk.js — the bench's two-layer disk on MuJoCo WASM.
// Port of experiments/disk_perturbation_propagation.py :: pulse (poke protocol) and
// experiments/diploblast_disk_self_model.py :: babble (OU drive, pull-only). The MJCF is the bench's own
// (smn_lab.lattice._lattice_mjcf), shipped verbatim in disk.json.
// SPDX-License-Identifier: GPL-3.0-or-later
export const PULSE_STEPS = 20, WIN_STEPS = 600, FORCE = 12.0;   // 0.04 s push, 1.2 s window, 12 N
export const U_TC = 0.15, U_SIG = 5.0;                         // babble OU (diploblast_disk_self_model.py)

function gauss(rng) { let u = 0, v = 0; while (u === 0) u = rng(); v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
export function mulberry(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export class DiskSim {
  constructor(mj, spec) {
    this.mj = mj; this.spec = spec; this.n = spec.pos.length;
    this.m = mj.MjModel.from_xml_string(spec.xml); this.d = new mj.MjData(this.m);
    this.dt = this.m.opt.timestep; this.bid = spec.pos.map((_, i) => this.m.body(`b${i}`).id);
    this.u = new Float64Array(this.m.nu); this.rng = mulberry(1);
    this.speed = new Float64Array(this.n); this.resetPoke(); this.mode = 'babble';
  }
  rest() { const d = this.d; d.qpos.fill(0); d.qvel.fill(0); d.ctrl.fill(0); d.xfrc_applied.fill(0); this.mj.mj_forward(this.m, d); }
  // ---- poke: disk_perturbation_propagation.pulse, step by step
  poke(k) {
    this.rest(); this.mode = 'poke'; this.k = k; this.i = 0;
    this.resp = new Float64Array(this.n); this.peak = new Float64Array(this.n); this.ttp = new Float64Array(this.n);
  }
  resetPoke() { this.k = null; this.i = 0; this.resp = new Float64Array(this.n); this.peak = new Float64Array(this.n); this.ttp = new Float64Array(this.n); }
  get pokeDone() { return this.mode === 'poke' && this.i >= PULSE_STEPS + WIN_STEPS; }
  babble() { this.rest(); this.mode = 'babble'; this.u.fill(0); this.resetPoke(); }
  step() {
    const { mj, m, d } = this;
    if (this.mode === 'poke') {
      if (this.pokeDone) return false;
      const x = d.xfrc_applied; x.fill(0);
      if (this.i < PULSE_STEPS) x[6 * this.bid[this.k] + 2] = FORCE;     // push out of plane (+z)
      mj.mj_step(m, d);
    } else {
      const u = this.u, c = d.ctrl, s = Math.sqrt(this.dt);
      for (let j = 0; j < u.length; j++) { u[j] += (-u[j] / U_TC) * this.dt + U_SIG * s * gauss(this.rng); c[j] = Math.max(0, u[j]); }
      mj.mj_step(m, d);
    }
    const v = d.qvel;
    for (let a = 0; a < this.n; a++) {
      const sp = Math.sqrt(v[3 * a] ** 2 + v[3 * a + 1] ** 2 + v[3 * a + 2] ** 2);   // = np.linalg.norm
      this.speed[a] = sp;
      if (this.mode === 'poke') { this.resp[a] += sp * this.dt; if (sp > this.peak[a]) { this.peak[a] = sp; this.ttp[a] = this.i * this.dt; } }
    }
    if (this.mode === 'poke') this.i += 1;
    return true;
  }
  // the bench's summary quantities for the current poke
  summary() {
    const f = this.spec.face, r = this.spec.ring, R = this.resp; let out = 0, inn = 0; const by = (fc, rg) => { let s = 0, n = 0; for (let a = 0; a < this.n; a++) if (f[a] === fc && r[a] === rg) { s += R[a]; n++; } return s / n; };
    for (let a = 0; a < this.n; a++) (f[a] === 'outer' ? (out += R[a]) : (inn += R[a]));
    const tt = (fc, rg) => { let s = 0, n = 0; for (let a = 0; a < this.n; a++) if (f[a] === fc && r[a] === rg) { s += this.ttp[a]; n++; } return s / n; };
    return { transmission: inn / (out + 1e-12), rimOverCentre: by('inner', 3) / (by('inner', 0) + 1e-12), outerTotal: out, innerTotal: inn };
  }
  dispose() { this.d.delete(); this.m.delete(); }
}
