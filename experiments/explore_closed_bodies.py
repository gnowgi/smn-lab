# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 G. Nagarjuna and Durgaprasad Karnam
"""EXPLORATORY (not pre-registered; not an experiment): closed bodies from the crawler's own blocks.

Question (G. Nagarjuna, 10 Dec 2026): can chains of the SAME CAZ blocks used in the chained crawlers be linked
into a ring, a disk, a sheet or a sphere -- and, in the spirit of exploration, what conditions yield what?

Block. smn_lab/caz_tendon.py: the crawler block in tendon form (pin + opponent pair of pull-only tendons over a
pulley of radius W + pull-only tendon springs), so a loop-closing junction (an equality connect, which has no
joint for a torque motor) carries the same block as a hinge junction. Rungs between spokes are contractile
tendons ('tendon-like links between the blocks').

Sections (all planar, gravity off, contact off, the bench's anisotropic water drag):

  A  calibration  -- tendon-form open chain vs the torque-motor crawler block: statics and the babble self-model.
  B  ring         -- the same 12 blocks open (a chain) vs closed (a ring): babble self-model, motion per junction.
  C  ring rhythm  -- a ring-wrapped messaging beam: lags consistent with closure (N lag = 2 pi m) vs not;
                     what moves (translation, rotation, bend).
  D  spoked disk  -- 8 spokes x 4 blocks on a fixed hub, rungs absent / passive / tonic / babbling:
                     propagation of one spoke's wobble, and the babble self-model of the whole body.

Run:  ../.venv/bin/python explore_closed_bodies.py      (about 5 minutes)
Writes samples/explore_closed_bodies/summary.json and figures/explore_closed_bodies.png
"""
from __future__ import annotations
import os, sys, json, time
import numpy as np
import mujoco
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE))
from smn_lab.caz_tendon import Sim, ring, chain, spoked_disk, CMAX, F_MAX
from smn_lab.crawler import apply_anisotropic_drag, build_crawler_xml
from smn_lab.control import MessagingBeam, OpponentBoard
from smn_lab.self_model import transfer

DT = 0.002
T_WARM, T_REC = 4.0, 40.0
SEEDS = (0, 1, 2)
NOISE = 0.02                               # proprioceptive noise (as self_model_topology)
OU_TC, OU_SIG = 0.15, 8.0                  # babble drive (as self_model_topology)
DRAG_BABBLE = dict(c_long=0.6, c_trans=4.0)   # as self_model_topology
DRAG_SWIM = dict(c_long=0.5, c_trans=7.0)     # as c0_crawler / chain_disk_probe


# ---------------------------------------------------------------------------------------------- read-outs
def nbr_acc(G, adj):
    """fraction of zones whose strongest co-mover is a true body-neighbour (adj: boolean matrix)."""
    return float(np.mean([adj[i, int(np.argmax(G[i]))] for i in range(len(G))]))


def hop_curve(G, hops, maxh):
    return [float(G[hops == h].mean()) if (hops == h).any() else None for h in range(1, maxh + 1)]


def cyc_hops(n):
    i = np.arange(n); d = np.abs(i[:, None] - i[None]); return np.minimum(d, n - d)


def lin_hops(n):
    i = np.arange(n); return np.abs(i[:, None] - i[None])


# ---------------------------------------------------------------------------------------------- babble
def babble(sim, seed, rung_babble=False, rung_tonic=0.0, drag=DRAG_BABBLE, T_rec=T_REC):
    """Every junction (and, optionally, every rung) is its own zone with an independent OU drive. Returns the
    per-zone efference TAU and afferent VEL (relative yaw rate for junctions, tendon velocity for rungs),
    proprioceptive noise added, common mode removed per zone type."""
    m, d = sim.model, sim.data
    rng = np.random.default_rng(seed)
    nj, nr = len(sim.J), (len(sim.rung_act) if rung_babble else 0)
    tau = np.zeros(nj + nr)
    n_warm, n_rec = int(T_WARM / DT), int(T_rec / DT)
    TAU = np.zeros((n_rec, nj + nr)); VEL = np.zeros((n_rec, nj + nr))
    stable = True
    for i in range(n_warm + n_rec):
        tau += (-tau / OU_TC) * DT + OU_SIG * np.sqrt(DT) * rng.standard_normal(nj + nr)
        sim.set_board(np.clip(tau[:nj], 0, CMAX), np.clip(-tau[:nj], 0, CMAX))
        if nr:
            sim.set_rungs(np.clip(tau[nj:], 0, CMAX) / CMAX * F_MAX)
        elif sim.rung_act:
            sim.set_rungs(rung_tonic)
        apply_anisotropic_drag(m, d, sim.segs, **drag)
        mujoco.mj_step(m, d)
        if i % 500 == 0 and not sim.finite():
            stable = False; break
        if i >= n_warm:
            r = i - n_warm
            TAU[r] = tau
            v = sim.rates()
            if nr:
                v = np.concatenate([v, d.ten_velocity[sim.rung_ten]])
            VEL[r] = v + rng.normal(0, NOISE, nj + nr)
    VEL[:, :nj] -= VEL[:, :nj].mean(1, keepdims=True)
    if nr:
        VEL[:, nj:] -= VEL[:, nj:].mean(1, keepdims=True)
    return TAU, VEL, stable


# ---------------------------------------------------------------------------------------------- A calibration
def section_A():
    out = {}
    # statics: full one-sided pull on one junction of a free 2-block chain
    s = Sim(chain(2)); s.set_board([CMAX], [0])
    for _ in range(3000): mujoco.mj_step(s.model, s.data)
    out["static_bend_full_pull_rad"] = float(s.angles()[0])
    out["torque_block_static_bend_rad"] = 0.05 * 2.5 / 0.6
    # babble self-model, 8 blocks (7 junctions), tendon form vs the crawler's torque form (self_model_topology)
    n = 8; adj = lin_hops(n - 1) == 1
    na, curves = [], []
    for sd in SEEDS:
        TAU, VEL, ok = babble(Sim(chain(n)), sd)
        G = transfer(TAU, VEL); na.append(nbr_acc(G, adj)); curves.append(hop_curve(G, lin_hops(n - 1), 4))
    out["tendon_chain8_neighbour"] = float(np.mean(na))
    out["tendon_chain8_hop_curve"] = np.mean(curves, 0).tolist()
    # the torque-motor crawler under the identical protocol (k_pee 0.6, bend limit 45)
    m = mujoco.MjModel.from_xml_string(build_crawler_xml(n_seg=n, joint_stiffness=0.6, joint_damping=0.05,
                                                         bend_limit_deg=45.0))
    na_t = []
    for sd in SEEDS:
        d = mujoco.MjData(m); rng = np.random.default_rng(sd)
        segs = [m.body(f"seg{k}").id for k in range(n)]
        jv = [m.jnt_dofadr[m.joint(f"j{k}").id] for k in range(1, n)]
        ap = [m.actuator(f"m_j{k}_p").id for k in range(1, n)]; an = [m.actuator(f"m_j{k}_n").id for k in range(1, n)]
        tau = np.zeros(n - 1); TAU, VEL = [], []
        for i in range(int((T_WARM + T_REC) / DT)):
            tau += (-tau / OU_TC) * DT + OU_SIG * np.sqrt(DT) * rng.standard_normal(n - 1)
            d.ctrl[ap] = np.clip(tau, 0, 2.5); d.ctrl[an] = np.clip(-tau, 0, 2.5)
            apply_anisotropic_drag(m, d, segs, **DRAG_BABBLE); mujoco.mj_step(m, d)
            if i * DT >= T_WARM:
                TAU.append(tau.copy()); VEL.append(d.qvel[jv] + rng.normal(0, NOISE, n - 1))
        TAU, VEL = np.array(TAU), np.array(VEL); VEL -= VEL.mean(1, keepdims=True)
        na_t.append(nbr_acc(transfer(TAU, VEL), adj))
    out["torque_chain8_neighbour"] = float(np.mean(na_t))
    return out


# ---------------------------------------------------------------------------------------------- B ring
def section_B(n=12):
    out = {}
    for closed in (False, True):
        nz = n if closed else n - 1
        hops = cyc_hops(n) if closed else lin_hops(nz)
        na, curves, rms, stab = [], [], [], True
        for sd in SEEDS:
            sim = Sim(ring(n, closed=closed))
            TAU, VEL, ok = babble(sim, sd); stab &= ok
            G = transfer(TAU, VEL); na.append(nbr_acc(G, hops == 1)); curves.append(hop_curve(G, hops, 6))
            rms.append(float(np.sqrt((VEL ** 2).mean())))
        out["closed" if closed else "open"] = dict(junctions=nz, neighbour=float(np.mean(na)),
                                                   hop_curve=np.mean(curves, 0).tolist(),
                                                   rms_rel_rate=float(np.mean(rms)), stable=stab)
    return out


# ---------------------------------------------------------------------------------------------- C ring rhythm
class RingBeam(MessagingBeam):
    """MessagingBeam with the neighbour messages wrapped around the ring (junction n-1 talks to junction 0)."""

    def command(self, dt, bias=0.0, theta=None, theta_dot=None):
        n = self.n; dphi = np.full(n, self.w)
        for i in range(n):
            m = (np.sin((self.phase[(i - 1) % n] - self.phase[i]) - self.phase_lag)
                 + np.sin((self.phase[(i + 1) % n] - self.phase[i]) + self.phase_lag))
            self.msg[i] = m; dphi[i] += self.coupling * m
        self.phase = self.phase + dphi * dt
        return self.amp * np.sin(self.phase) + bias


def rhythm(sim, beam, T=20.0):
    m, d = sim.model, sim.data
    nj = len(sim.J); boards = [OpponentBoard(kp=4.0, kd=0.4, cmax=CMAX) for _ in range(nj)]
    yaw0 = None; xy, ang, track, yaws = [], [], [], []
    for i in range(int((T_WARM + T) / DT)):
        tc = beam.command(DT); q, qd = sim.angles(), sim.rates()
        ab = [boards[k].commands(float(q[k]), float(qd[k]), float(tc[k]), 0.0) for k in range(nj)]
        sim.set_board([a for a, b, _ in ab], [b for a, b, _ in ab])
        apply_anisotropic_drag(m, d, sim.segs, **DRAG_SWIM); mujoco.mj_step(m, d)
        if i % 500 == 0 and not sim.finite():
            return dict(stable=False)
        if i * DT >= T_WARM:
            xy.append(d.xpos[sim.segs, :2].mean(0)); ang.append(q); track.append(np.abs(q - tc))
            yaws.append(np.unwrap([np.arctan2(d.xmat[b][3], d.xmat[b][0]) for b in sim.segs]).mean())
    xy, ang, yaws = np.array(xy), np.array(ang), np.unwrap(np.array(yaws))
    # phase relations actually realized between neighbouring junctions (Hilbert)
    X = np.fft.fft(ang - ang.mean(0), axis=0); h = np.zeros(len(X)); h[0] = 1; h[1:len(X) // 2] = 2
    ph = np.angle(np.fft.ifft(X * h[:, None], axis=0))   # analytic-signal phase (numpy Hilbert)
    dph = np.angle(np.exp(1j * (ph[:, 1:] - ph[:, :-1]))).mean(0)
    return dict(stable=True,
                speed_mm_s=float(np.linalg.norm(xy[-1] - xy[0]) / T * 1e3),
                path_mm_s=float(np.linalg.norm(np.diff(xy, axis=0), axis=1).sum() / T * 1e3),
                spin_deg_s=float(np.degrees(yaws[-1] - yaws[0]) / T),
                bend_rms_rad=float(np.sqrt((ang ** 2).mean())),
                realized_lag_rad=float(np.mean(-dph)))


def section_C(n=12):
    out = {}
    out["open_chain_crawler_beam"] = rhythm(Sim(ring(n, closed=False)),
                                            MessagingBeam(n_joints=n - 1, amp=0.8, freq=0.9, phase_lag=1.2))
    for label, lag in (("closed_lag_0", 0.0), ("closed_lag_2pi_over_n", 2 * np.pi / n),
                       ("closed_lag_4pi_over_n", 4 * np.pi / n), ("closed_lag_6pi_over_n", 6 * np.pi / n),
                       ("closed_lag_1.2_inconsistent", 1.2)):
        out[label] = rhythm(Sim(ring(n)), RingBeam(n_joints=n, amp=0.8, freq=0.9, phase_lag=lag))
        out[label]["commanded_lag_rad"] = lag
    return out


# ---------------------------------------------------------------------------------------------- D spoked disk
K, NB = 8, 4
RUNGS = {"none": dict(rungs=False, rung_k=0.0, tonic=0.0),
         "passive": dict(rungs=True, rung_k=200.0, tonic=0.0),
         "tonic": dict(rungs=True, rung_k=200.0, tonic=1.5)}


def disk_sim(cond):
    c = RUNGS[cond]
    return Sim(spoked_disk(K, NB, rungs=c["rungs"]), rung_k=c["rung_k"])


def propagate(cond, others):
    """spoke 0 runs the crawler's messaging beam; the other spokes hold (board tracks 0) or are passive."""
    sim = disk_sim(cond); m, d = sim.model, sim.data
    nj = len(sim.J); boards = [OpponentBoard(kp=4.0, kd=0.4, cmax=CMAX) for _ in range(nj)]
    beam = MessagingBeam(n_joints=NB, amp=0.8, freq=0.9, phase_lag=1.2)
    Q = []
    for i in range(int((T_WARM + 20.0) / DT)):
        tc = np.zeros(nj); tc[:NB] = beam.command(DT)
        q, qd = sim.angles(), sim.rates()
        a, b = np.zeros(nj), np.zeros(nj)
        for k in range(nj):
            if k < NB or others == "holding":
                a[k], b[k], _ = boards[k].commands(float(q[k]), float(qd[k]), float(tc[k]), 0.0)
        sim.set_board(a, b); sim.set_rungs(RUNGS[cond]["tonic"])
        apply_anisotropic_drag(m, d, sim.segs, **DRAG_SWIM); mujoco.mj_step(m, d)
        if i * DT >= T_WARM: Q.append(q)
    Q = np.array(Q).reshape(-1, K, NB)                    # junction order: spoke c, block i
    rms = np.sqrt((Q ** 2).mean(0)).mean(1); rel = rms / rms[0]
    return [float(np.mean([rel[c] for c in range(K) if min(c, K - c) == dd])) for dd in range(K // 2 + 1)]


def disk_adjacency(sim, rung_zones):
    """zones (junctions, then rungs if zones) are body-neighbours if they act on a common MOVABLE segment."""
    zs = [(j["A"], j["B"]) for j in sim.J] + ([(r["A"], r["B"]) for r in sim.body.rungs] if rung_zones else [])
    movable = lambda x: x != "hub"
    adj = np.zeros((len(zs), len(zs)), bool)
    for i, (a, b) in enumerate(zs):
        for k, (c, e) in enumerate(zs):
            if i != k and ({x for x in (a, b) if movable(x)} & {x for x in (c, e) if movable(x)}):
                adj[i, k] = True
    return adj, zs


def disk_cells(zs, nj):
    """Second answer key, for a SHEET: zones are neighbours if they bound a common cell. Cell (c, i) lies between
    spokes c and c+1 and between rung levels i-1 and i (level -1 = the hub). A junction on spoke c at level i
    (pin into block i) bounds cells (c-1, i) and (c, i); rung c at level i bounds cells (c, i) and (c, i+1)."""
    cells = []
    for z, (a, b) in enumerate(zs):
        cb, ib = int(b.split("s")[0][1:]), int(b.split("s")[1])
        if z < nj:
            cells.append({((cb - 1) % K, ib), (cb, ib)})
        else:
            ca = int(a.split("s")[0][1:])
            cells.append({(ca, ib), (ca, ib + 1)} if ib + 1 < NB else {(ca, ib)})
    n = len(zs); adj = np.zeros((n, n), bool)
    for i in range(n):
        for k in range(n):
            adj[i, k] = i != k and bool(cells[i] & cells[k])
    return adj


def disk_self_model(cond, rung_zones):
    na, kinds, nj_acc, nr_acc, cell_acc, cell_r = [], [], [], [], [], []
    for sd in SEEDS:
        sim = disk_sim(cond)
        TAU, VEL, ok = babble(sim, sd, rung_babble=rung_zones, rung_tonic=RUNGS[cond]["tonic"], T_rec=30.0)
        G = transfer(TAU, VEL); adj, zs = disk_adjacency(sim, rung_zones); na.append(nbr_acc(G, adj))
        spoke = lambda z: z[1].split("s")[0][1:]
        nj = len(sim.J)
        same = [i < nj and int(np.argmax(G[i])) < nj and spoke(zs[i]) == spoke(zs[int(np.argmax(G[i]))])
                for i in range(nj)]
        kinds.append(np.mean(same))
        nj_acc.append(nbr_acc(G, adj)) if not rung_zones else nj_acc.append(
            float(np.mean([adj[i, int(np.argmax(G[i]))] for i in range(nj)])))
        if rung_zones:
            nr_acc.append(float(np.mean([adj[i, int(np.argmax(G[i]))] for i in range(nj, len(G))])))
        seg_or_cell = adj | disk_cells(zs, nj)
        cell_acc.append(nbr_acc(G, seg_or_cell))
        if rung_zones:
            cell_r.append(float(np.mean([seg_or_cell[i, int(np.argmax(G[i]))] for i in range(nj, len(G))])))
    return dict(neighbour=float(np.mean(na)), neighbour_segment_or_cell=float(np.mean(cell_acc)),
                neighbour_rung_zones_segment_or_cell=(float(np.mean(cell_r)) if cell_r else None), neighbour_junction_zones=float(np.mean(nj_acc)),
                neighbour_rung_zones=(float(np.mean(nr_acc)) if nr_acc else None),
                junction_partner_in_own_spoke=float(np.mean(kinds)), stable=ok)


def section_D():
    out = {"propagation": {}, "self_model": {}}
    for cond in RUNGS:
        for others in ("passive", "holding"):
            out["propagation"][f"{cond}_{others}"] = propagate(cond, others)
    for cond, rz in (("none", False), ("passive", False), ("tonic", False), ("passive", True)):
        out["self_model"][f"{cond}{'_rung_zones' if rz else ''}"] = disk_self_model(cond, rz)
    return out


# ---------------------------------------------------------------------------------------------- figure
def figure(res, path):
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    fig, ax = plt.subplots(1, 3, figsize=(12, 3.4))
    for key, lab in (("open", "12 blocks open (chain)"), ("closed", "12 blocks closed (ring)")):
        c = res["B"][key]["hop_curve"]; ax[0].plot(range(1, len(c) + 1), c, "o-", label=lab)
    ax[0].set_xlabel("hops between junctions"); ax[0].set_ylabel("transfer gain G"); ax[0].legend(frameon=False)
    ax[0].set_title("B  babble self-model")
    for k, v in res["C"].items():
        if not v.get("stable"): continue
        ax[1].plot(v["bend_rms_rad"], abs(v["spin_deg_s"]), "s" if k.startswith("open") else "o", color="k")
        ax[1].annotate(k.replace("closed_lag_", "ring, lag ").replace("_over_n", "/n").replace("pi", "\u03c0")
                       .replace("_inconsistent", " (inconsistent)").replace("open_chain_crawler_beam",
                       "open chain, crawler beam"), (v["bend_rms_rad"], abs(v["spin_deg_s"])),
                       fontsize=6, textcoords="offset points",
                       xytext={"closed_lag_0": (4, -9), "closed_lag_1.2_inconsistent": (4, -9)}.get(k, (4, 3)))
    ax[1].set_xlabel("achieved bend, RMS (rad)"); ax[1].set_ylabel("|spin| (deg/s)")
    ax[1].set_title("C  ring rhythm: what the closure lets through")
    for k, v in res["D"]["propagation"].items():
        if k.startswith("none"): continue                 # no rungs: exactly 0 beyond the driven spoke
        ax[2].plot(range(len(v)), v, "o-" if k.endswith("holding") else "s--", label=k.replace("_", ", "))
    ax[2].set_yscale("log"); ax[2].set_xlabel("spokes away from the driven spoke")
    ax[2].set_ylabel("wobble / driven spoke"); ax[2].legend(frameon=False, fontsize=6); ax[2].set_title("D  spoked disk (no rungs: 0)")
    fig.suptitle("EXPLORATORY: closed bodies from the crawler's CAZ block (tendon form)", fontsize=9)
    fig.tight_layout(); fig.savefig(path, dpi=130)


if __name__ == "__main__":
    t0 = time.time()
    print(f"MuJoCo {mujoco.__version__}  (exploratory, not pre-registered)")
    res = {"engine": mujoco.__version__}
    res["A"] = section_A(); print("A", json.dumps(res["A"]), f"{time.time() - t0:.0f}s")
    res["B"] = section_B(); print("B", json.dumps(res["B"]), f"{time.time() - t0:.0f}s")
    res["C"] = section_C(); print("C", json.dumps(res["C"]), f"{time.time() - t0:.0f}s")
    res["D"] = section_D(); print("D", json.dumps(res["D"]), f"{time.time() - t0:.0f}s")
    od = os.path.join(HERE, "..", "samples", "explore_closed_bodies"); os.makedirs(od, exist_ok=True)
    json.dump(res, open(os.path.join(od, "summary.json"), "w"), indent=1)
    figure(res, os.path.join(HERE, "..", "figures", "explore_closed_bodies.png"))
