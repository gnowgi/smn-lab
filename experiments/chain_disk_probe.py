# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 G. Nagarjuna and Durgaprasad Karnam
"""EXPLORATORY (not pre-registered): a disk built from the crawler's own chains.

Question (G. Nagarjuna, 9 Dec 2026): connect chains of n blocks into a disk; if a chain initiates a wobble,
how does it propagate?

Body. K chains ("spokes") radiate from a fixed hub. Each chain is the crawler's block: rigid segments joined
by hinges (axis z, in-plane), each hinge driven by the bench's opponent pair of pull-only torque motors
(gear ±0.05, ctrl 0..2.5) with a parallel joint spring k_pee = 0.6 -- the restoring element the canonical-
block probes showed a chain needs (sm_block.md). Neighbouring chains are tied segment-to-segment by passive
viscoelastic RING links (spatial tendons, stiffness k_ring, damping b_ring): connective tissue, no actuator.
Medium: the bench's anisotropic drag (C0 water). Gravity off, contact off, planar.

Drive. Chain 0 runs the bench's MessagingBeam (amp 0.8 rad, 0.9 Hz) through OpponentBoards. The other chains
are either PASSIVE (ctrl 0: only springs and links) or HOLDING (their boards track 0 rad: active posture).

Read-out (after 5 s warm-up, 20 s): per chain, the RMS joint angle (mean over joints) relative to chain 0,
and the lag of each chain's mean joint angle behind chain 0's (peak of the cross-correlation).

Run:  ../.venv/bin/python chain_disk_probe.py
"""
from __future__ import annotations
import os, sys, json
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import mujoco
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE))
from smn_lab.crawler import apply_anisotropic_drag
from smn_lab.control import MessagingBeam, OpponentBoard

K, N = 8, 5                       # chains, blocks per chain
H, W, HUB = 0.07, 0.025, 0.10     # segment half-length, half-width (crawler defaults), hub radius
DT, T_WARM, T_REC = 0.002, 5.0, 20.0


def chain_disk_xml(k_ring=20.0, b_ring=0.6, k_pee=0.6, k=K, n=N):
    def chain(c):
        th = 2 * np.pi * c / k; ca, sa = np.cos(th), np.sin(th)
        # first segment centre at HUB + H along the spoke; children continue outward in the parent frame
        s = (f'    <body name="c{c}s0" pos="{(HUB + H) * ca:.6f} {(HUB + H) * sa:.6f} 0.1" euler="0 0 {np.degrees(th):.6f}">\n'
             f'      <joint name="c{c}j0" type="hinge" axis="0 0 1" pos="{-H} 0 0" range="-50 50" stiffness="{k_pee}" damping="0.05"/>\n')
        close = ""
        for i in range(n):
            if i > 0:
                s += (f'      <body name="c{c}s{i}" pos="{2 * H} 0 0">\n'
                      f'      <joint name="c{c}j{i}" type="hinge" axis="0 0 1" pos="{-H} 0 0" range="-50 50" stiffness="{k_pee}" damping="0.05"/>\n')
                close = "      </body>\n" + close
            s += (f'      <geom type="box" size="{H} {W} {W}" mass="0.05" rgba="0.3 0.5 0.8 1"/>\n'
                  f'      <site name="c{c}m{i}" pos="0 0 0" size="0.01"/>\n')
        return s + close + "    </body>\n"
    bodies = "".join(chain(c) for c in range(k))
    tend = "".join(f'    <spatial name="r{c}_{i}" stiffness="{k_ring}" damping="{b_ring}">'
                   f'<site site="c{c}m{i}"/><site site="c{(c + 1) % k}m{i}"/></spatial>\n'
                   for c in range(k) for i in range(n)) if k_ring > 0 else ""
    acts = "".join(f'    <motor name="c{c}p{i}" joint="c{c}j{i}" gear="0.05" ctrlrange="0 2.5"/>\n'
                   f'    <motor name="c{c}n{i}" joint="c{c}j{i}" gear="-0.05" ctrlrange="0 2.5"/>\n'
                   for c in range(k) for i in range(n))
    return f"""<mujoco model="chain_disk">
  <compiler angle="degree" autolimits="true"/>
  <option timestep="{DT}" gravity="0 0 0" integrator="implicitfast"><flag contact="disable"/></option>
  <worldbody>
{bodies}  </worldbody>
  <tendon>
{tend}  </tendon>
  <actuator>
{acts}  </actuator>
</mujoco>"""


def run(k_ring=20.0, others="passive", seed_phase=None, drive_all=False):
    m = mujoco.MjModel.from_xml_string(chain_disk_xml(k_ring=k_ring)); d = mujoco.MjData(m)
    # tendon rest lengths = initial distances (MuJoCo's springlength default -1 does this at qpos0)
    jq = [[m.jnt_qposadr[m.joint(f"c{c}j{i}").id] for i in range(N)] for c in range(K)]
    jv = [[m.jnt_dofadr[m.joint(f"c{c}j{i}").id] for i in range(N)] for c in range(K)]
    ap = [[m.actuator(f"c{c}p{i}").id for i in range(N)] for c in range(K)]
    an = [[m.actuator(f"c{c}n{i}").id for i in range(N)] for c in range(K)]
    seg = [m.body(f"c{c}s{i}").id for c in range(K) for i in range(N)]
    drivers = range(K) if drive_all else [0]
    beams = {c: MessagingBeam(n_joints=N, amp=0.8, freq=0.9) for c in drivers}
    if seed_phase is not None:
        rng = np.random.default_rng(seed_phase)
        for c in drivers: beams[c].phase += rng.uniform(0, 2 * np.pi)
    boards = [[OpponentBoard(kp=4.0, kd=0.4, cmax=2.5) for _ in range(N)] for _ in range(K)]
    mujoco.mj_forward(m, d); Q = []
    for i in range(int((T_WARM + T_REC) / DT)):
        for c in range(K):
            if c in beams: tc = beams[c].command(DT)
            elif others == "holding": tc = np.zeros(N)
            else: d.ctrl[ap[c]] = 0; d.ctrl[an[c]] = 0; continue
            for j in range(N):
                a, b, _ = boards[c][j].commands(float(d.qpos[jq[c][j]]), float(d.qvel[jv[c][j]]), tc[j], 0.0)
                d.ctrl[ap[c][j]] = a; d.ctrl[an[c][j]] = b
        apply_anisotropic_drag(m, d, seg, c_long=0.5, c_trans=7.0)
        mujoco.mj_step(m, d)
        if i * DT >= T_WARM: Q.append([[d.qpos[jq[c][j]] for j in range(N)] for c in range(K)])
    return np.array(Q)                                   # time × chain × joint


def lag(a, b):                                           # lag of b behind a, s (0..1.2 s)
    a = a - a.mean(); b = b - b.mean(); cc = np.correlate(b, a, mode="full")[len(a) - 1:len(a) - 1 + int(1.2 / DT)]
    return np.argmax(cc) * DT


def describe(Q):
    rms = np.sqrt((Q ** 2).mean(0))                      # chain × joint
    rel = rms.mean(1) / rms[0].mean()
    mean_ang = Q.mean(2)
    lags = [lag(mean_ang[:, 0], mean_ang[:, c]) for c in range(K)]
    return rms, rel, lags


def kuramoto(Q):                                         # phase coherence of the chains' root joints over time
    from numpy.fft import fft, ifft
    def phase(x):
        X = fft(x - x.mean()); h = np.zeros(len(x)); h[0] = 1; h[1:len(x) // 2] = 2; return np.angle(ifft(X * h))
    ph = np.array([phase(Q[:, c, 0]) for c in range(K)])
    return np.abs(np.exp(1j * ph).mean(0))


if __name__ == "__main__":
    print(f"MuJoCo {mujoco.__version__}  (exploratory, not pre-registered)  K={K} chains × N={N} blocks")
    out = {}
    for k_ring in (0.0, 2.0, 20.0, 80.0):
        for others in ("passive", "holding"):
            rms, rel, lags = describe(run(k_ring, others)); out[f"{k_ring}_{others}"] = dict(rel=rel.tolist(), lags=lags, rms=rms.tolist())
            print(f"ring k={k_ring:>4}  neighbours {others:<8}  wobble vs driven chain, by ring distance 0..4: "
                  + "  ".join(f"{np.mean([rel[c] for c in range(K) if min(c, K - c) == dd]):.3f}" for dd in range(5))
                  + "   lag at distance 1: " + f"{lags[1]:.2f} s")
    # every chain with its own rhythm, random initial phases: do the ring links pull them into step?
    for k_ring in (0.0, 20.0, 80.0):
        R = kuramoto(run(k_ring, drive_all=True, seed_phase=1))
        print(f"all chains driven, random phases, ring k={k_ring:>4}: phase coherence R first 2 s {R[:1000].mean():.2f} -> last 2 s {R[-1000:].mean():.2f}")
        out[f"sync_{k_ring}"] = dict(R_start=float(R[:1000].mean()), R_end=float(R[-1000:].mean()))
    os.makedirs(os.path.join(HERE, "..", "samples", "chain_disk"), exist_ok=True)
    json.dump(out, open(os.path.join(HERE, "..", "samples", "chain_disk", "summary.json"), "w"), indent=1)
