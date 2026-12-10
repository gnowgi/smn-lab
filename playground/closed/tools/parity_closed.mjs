// The closed-bodies page vs the Python builder + probe drivers: junction angles every 50 steps for 3 s.
// Usage (from playground/, after tools/build.sh): node closed/tools/parity_closed.mjs closed/web/closed.json
import load from '@mujoco/mujoco'; import fs from 'fs'; import { ClosedSim, Driver } from '../../dist/closed/closed.js';   // run tools/build.sh first
const mj = await load(); const R = JSON.parse(fs.readFileSync(process.argv[2]));
const cases = { ring_2waves: ['ring', 'ring', { lag: 4 * Math.PI / 12 }], open_crawler: ['open', 'chain', {}],
                disk_tonic_holding: ['disk_tonic', 'spoke', { others: 'holding', tonic: R.bodies.disk_tonic.tonic }] };
const rows = {};
for (const [key, [body, kind, opt]] of Object.entries(cases)) {
  const s = new ClosedSim(mj, R.bodies[body], R), drv = new Driver(s, kind, opt); let dev = 0, scale = 0;
  for (let i = 0; i < R.ref[key].length * R.ref_every; i++) {
    drv.step();
    if ((i + 1) % R.ref_every === 0) { const q = s.angles(), ref = R.ref[key][(i + 1) / R.ref_every - 1];
      ref.forEach((v, k) => { dev = Math.max(dev, Math.abs(v - q[k])); scale = Math.max(scale, Math.abs(v)); }); }
  }
  rows[key] = { max_abs_dev_rad: dev, max_angle_rad: scale }; s.dispose();
}
console.log(JSON.stringify(rows, null, 1), 'JS MuJoCo', mj.mj_versionString ? mj.mj_versionString() : '');
