// The disk page vs the bench: per-node response to the reference poke. Usage (from playground/): node disk/tools/parity_disk.mjs REF.json  (REF.json from: python3 disk/tools/ref_disk.py <repo> REF.json)
import load from '@mujoco/mujoco'; import fs from 'fs'; import { DiskSim, PULSE_STEPS, WIN_STEPS } from '../web/disk.js';
const mj = await load(); const R = JSON.parse(fs.readFileSync(process.argv[2])); const rows = {};
for (const key of ['intact', 'cut']) {
  const s = new DiskSim(mj, R[key]); s.poke(R[key].k); while (s.step()); 
  const dev = Math.max(...s.resp.map((v, i) => Math.abs(v - R[key].resp_single[i])));
  rows[key] = { max_abs_dev: dev, scale: Math.max(...R[key].resp_single), ...s.summary() }; s.dispose();
}
console.log(JSON.stringify(rows, null, 1));
