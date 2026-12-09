"""Reference for the disk page: the bench's own disk_perturbation_propagation.py functions, called unchanged."""
import json, sys, os, numpy as np, mujoco
REPO = sys.argv[1]; sys.path.insert(0, REPO); sys.path.insert(0, os.path.join(REPO, "experiments"))
import disk_perturbation_propagation as D
from smn_lab.lattice import _lattice_mjcf
out = {"mujoco": mujoco.__version__, "consts": dict(DT=D.DT, PULSE_STEPS=D.PULSE_STEPS, WIN_STEPS=D.WIN_STEPS, FORCE=D.FORCE, N_SPOKE=D.N_SPOKE, N_RING=D.N_RING)}
for fold in (True, False):
    pos, edges, face, ring, layout, io, ii = D.disk_spec(fold)
    xml = _lattice_mjcf(pos, edges, lat_stiff=20.0, link_damp=0.6, seg_damp=4.0, seg_mass=0.05, cmax=3.0, name="disk_perturb")
    m, d, bid = D.build(pos, edges, "disk_perturb")
    k = io(1, 0); resp, over = D.pulse(m, d, bid, k)
    R = D.run(fold)                                            # the bench's 8-spoke average + time-to-peak
    key = "intact" if fold else "cut"
    out[key] = dict(xml=xml, pos=pos.tolist(), edges=[list(map(int, e)) for e in edges], face=face.tolist(), ring=ring.tolist(),
                    k=int(k), resp_single=resp.tolist(), resp_mean=R["resp"].tolist(), ttp=R["ttp"].tolist())
A, B = D.run(True), D.run(False)
fa = A["face"]
out["summary"] = dict(
    transmission_intact=float(A["resp"][fa == "inner"].sum() / A["resp"][fa == "outer"].sum()),
    transmission_cut=float(B["resp"][fa == "inner"].sum() / B["resp"][fa == "outer"].sum()),
    rim_over_centre=float(A["r_by"][("inner", 3)] / A["r_by"][("inner", 0)]),
    ttp_touch_ms=1000 * float(A["t_by"][("outer", 1)]), ttp_inner_rim_ms=1000 * float(A["t_by"][("inner", 3)]))
json.dump(out, open(sys.argv[2], "w")); print(json.dumps(out["summary"], indent=1), mujoco.__version__)
