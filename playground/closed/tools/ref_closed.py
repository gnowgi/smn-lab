"""Data + reference for the closed-bodies page (EXPLORATORY bodies, see playground/LOG.md 2026-12-10).

Builds each body with smn_lab.caz_tendon (the builder the probe uses, unchanged), ships its MJCF and names, and
records a deterministic reference trace (rhythm drivers, no noise) with smn_lab.caz_tendon.Sim and the probe's
own RingBeam / MessagingBeam / OpponentBoard, so the page can be checked step for step.

Usage (from playground/):  ../.venv/bin/python closed/tools/ref_closed.py <repo> closed/web/closed.json
"""
import json, os, sys, subprocess
import numpy as np, mujoco
REPO = sys.argv[1]; sys.path.insert(0, REPO); sys.path.insert(0, os.path.join(REPO, "experiments"))
from smn_lab.caz_tendon import Sim, ring, spoked_disk, CMAX, F_MAX, K_T, H, W
from smn_lab.crawler import apply_anisotropic_drag
from smn_lab.control import MessagingBeam, OpponentBoard
import explore_closed_bodies as E

N_RING, K, NB = 12, E.K, E.NB
REF_STEPS, REF_EVERY = 1500, 50


def spec(name, body, **kw):
    s = Sim(body, **kw)
    return s, dict(name=name, xml=body.xml(**kw),
                   junctions=[dict(name=j["name"], A=j["A"], B=j["B"], kind=j["kind"]) for j in body.junctions],
                   rungs=[r["name"] for r in body.rungs], segs=[x["name"] for x in body.segs],
                   fixed=[f["name"] for f in body.fixed], kw={k: float(v) for k, v in kw.items()})


def trace(sim, driver, lag=1.2, others="passive", tonic=0.0):
    """the page's rhythm loop, step for step: beam -> boards -> tendon pulls -> drag -> mj_step."""
    m, d = sim.model, sim.data; nj = len(sim.J)
    boards = [OpponentBoard(kp=4.0, kd=0.4, cmax=CMAX) for _ in range(nj)]
    if driver == "ring": beam = E.RingBeam(n_joints=nj, amp=0.8, freq=0.9, phase_lag=lag); act = range(nj)
    elif driver == "chain": beam = MessagingBeam(n_joints=nj, amp=0.8, freq=0.9, phase_lag=1.2); act = range(nj)
    else: beam = MessagingBeam(n_joints=NB, amp=0.8, freq=0.9, phase_lag=1.2); act = range(NB)
    out = []
    for i in range(REF_STEPS):
        tcb = beam.command(E.DT); tc = np.zeros(nj); tc[:len(tcb)] = tcb
        q, qd = sim.angles(), sim.rates(); a, b = np.zeros(nj), np.zeros(nj)
        for k in range(nj):
            if k in act or others == "holding":
                a[k], b[k], _ = boards[k].commands(float(q[k]), float(qd[k]), float(tc[k]), 0.0)
        sim.set_board(a, b); sim.set_rungs(tonic)
        apply_anisotropic_drag(m, d, sim.segs, **E.DRAG_SWIM); mujoco.mj_step(m, d)
        if (i + 1) % REF_EVERY == 0: out.append(sim.angles().tolist())
    return out


out = {"mujoco": mujoco.__version__, "DT": E.DT, "CMAX": CMAX, "F_MAX": F_MAX, "K_T": K_T, "H": H, "W": W,
       "commit": subprocess.run(["git", "-C", REPO, "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip(),
       "OU": dict(tc=E.OU_TC, sig=E.OU_SIG), "drag_swim": E.DRAG_SWIM, "ref_every": REF_EVERY, "bodies": {}, "ref": {}}
s, sp = spec("ring", ring(N_RING)); out["bodies"]["ring"] = sp
out["ref"]["ring_2waves"] = trace(s, "ring", lag=4 * np.pi / N_RING)
s, sp = spec("open", ring(N_RING, closed=False)); out["bodies"]["open"] = sp
out["ref"]["open_crawler"] = trace(s, "chain")
for cond, c in E.RUNGS.items():
    s, sp = spec(f"disk_{cond}", spoked_disk(K, NB, rungs=c["rungs"]), rung_k=c["rung_k"])
    sp["tonic"] = c["tonic"]; out["bodies"][f"disk_{cond}"] = sp
s = Sim(spoked_disk(K, NB, rungs=True), rung_k=200.0)
out["ref"]["disk_tonic_holding"] = trace(s, "spoke", others="holding", tonic=E.RUNGS["tonic"]["tonic"])
summ = json.load(open(os.path.join(REPO, "samples", "explore_closed_bodies", "summary.json")))
out["bench"] = dict(C=summ["C"], D=summ["D"], B=summ["B"], engine=summ["engine"])
json.dump(out, open(sys.argv[2], "w")); print("wrote", sys.argv[2], mujoco.__version__)
