# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 G. Nagarjuna and Durgaprasad Karnam
"""EXPLORATORY: the crawler's CAZ block in TENDON form, so that blocks can be joined into closed bodies.

Why a tendon form. The crawler's junction is a hinge driven by an opponent pair of pull-only TORQUE motors
(gear +-0.05, ctrl 0..2.5). A torque motor needs a joint to act on. A ring, a disk of chains or a sheet has
junctions that close a loop, and a loop closure in MuJoCo is an equality constraint (``connect``), not a joint:
there is nothing for a torque motor to act on. So every junction here, tree or closure alike, carries the same
block in tendon form:

* a pin (a hinge about z for tree junctions; an equality ``connect`` for loop closures);
* an opponent pair of pull-only tendons, LEFT and RIGHT of the junction, each a spatial tendon from a site on
  segment A to a site on segment B at lateral offset +-W (the segment half-width) and distance ``a`` from the
  pin, wrapped over a pulley (a cylinder of radius W at the pin, no contact, no mass) so the moment arm stays W at
  every bend. (Straight tendons were tried first: the contracting side gains leverage as it bends while the
  stretched side loses it, and the junction snaps through to the limit at full pull.) Each tendon has a motor (gear -1, ctrl 0..F_MAX: it can only pull) and a pull-only spring
  (zero force when slack, stiffness K_T when stretched beyond its rest length);
* afferents from the same junction: the relative yaw angle and relative yaw rate of A and B (proprioception),
  computed from the two segments' own frames, so a closure junction is read exactly like a hinge junction.

Calibration to the crawler block. Moment arm ~ W = 0.025 m, so F_MAX = 5 N gives 0.125 N m, the crawler motor's
0.05 x 2.5. One stretched tendon of stiffness K_T gives rotational stiffness ~ K_T W^2; K_T = 960 N/m gives
0.6 N m/rad, the restoring element the canonical-block series showed a chain needs (docs/experiments/sm_block.md).
The board command a in 0..2.5 (OpponentBoard) maps to force a/2.5 x F_MAX.

Nothing in this module is pre-registered. It is a builder for exploration (experiments/explore_closed_bodies.py).
"""
from __future__ import annotations
import numpy as np
import mujoco

H, W = 0.07, 0.025          # segment half-length, half-width (crawler defaults)
A_SITE = 0.6 * H            # site distance from the pin along each segment
F_MAX = 5.0                 # N, max pull per tendon
K_T = 960.0                 # N/m, pull-only tendon spring
B_T = 0.3                   # N s/m, tendon damping
CMAX = 2.5                  # board units (OpponentBoard cmax)
SEG_MASS = 0.05


def _rot(v, th):
    c, s = np.cos(th), np.sin(th)
    return np.array([c * v[0] - s * v[1], s * v[0] + c * v[1]])


class Body:
    """A planar body of rigid segments joined by tendon-form CAZ junctions.

    Segments form a tree (each child attached end-to-end to its parent at a relative yaw); extra junctions close
    loops. Optional RUNGS are contractile tendons between segment mid-points (a motor that can only pull plus a
    pull-only spring) -- the 'tendon-like links between the blocks'.
    """

    def __init__(self, name="caz_body"):
        self.name = name
        self.segs = []          # dict(name, parent, yaw (rel), pos (rel, 2d) | world pose for roots)
        self.junctions = []     # dict(name, A, B, pA, tA, pB, tB, kind: 'hinge'|'closure'|'anchor')
        self.rungs = []         # dict(name, A, B)
        self.fixed = []         # fixed (world-welded) bodies, e.g. a hub: dict(name, size)

    # ---- construction -------------------------------------------------------------------------------------
    def add_fixed(self, name, radius):
        self.fixed.append(dict(name=name, radius=radius))

    def add_root(self, name, x, y, yaw, free=True):
        self.segs.append(dict(name=name, parent=None, x=x, y=y, yaw=yaw, free=free))

    def add_child(self, name, parent, rel_yaw):
        """Child attached end-to-end at parent's +H end, turned by rel_yaw; its pin is a hinge (a junction)."""
        self.segs.append(dict(name=name, parent=parent, rel_yaw=rel_yaw))
        self.junctions.append(dict(name=f"J_{parent}_{name}", A=parent, B=name, kind="hinge",
                                   pA=np.array([H, 0.]), tA=np.array([1., 0.]),
                                   pB=np.array([-H, 0.]), tB=np.array([1., 0.])))

    def add_anchor_hinge(self, name, fixed, x, y, yaw):
        """A segment pinned by a hinge to a fixed body (e.g. a spoke's first block on the hub)."""
        self.segs.append(dict(name=name, parent=fixed, x=x, y=y, yaw=yaw, anchored=True))
        t = np.array([np.cos(yaw), np.sin(yaw)])
        p = np.array([x, y]) - H * t
        self.junctions.append(dict(name=f"J_{fixed}_{name}", A=fixed, B=name, kind="hinge",
                                   pA=p, tA=t, pB=np.array([-H, 0.]), tB=np.array([1., 0.])))

    def close(self, A, B):
        """Close a loop: A's +H end pinned to B's -H end by an equality connect, with a junction CAZ."""
        self.junctions.append(dict(name=f"J_{A}_{B}", A=A, B=B, kind="closure",
                                   pA=np.array([H, 0.]), tA=np.array([1., 0.]),
                                   pB=np.array([-H, 0.]), tB=np.array([1., 0.])))

    def add_rung(self, A, B):
        self.rungs.append(dict(name=f"R_{A}_{B}", A=A, B=B))

    # ---- MJCF ---------------------------------------------------------------------------------------------
    def xml(self, timestep=0.002, joint_damping=0.05, bend_limit=60.0, rung_k=0.0, rung_b=0.3,
            rung_fmax=5.0, junction_k=K_T):
        kids = {}
        for s in self.segs:
            kids.setdefault(s["parent"], []).append(s)
        sites = {}  # body -> list of (site name, x, y)
        wraps = {}  # body -> list of (geom name, x, y): a pulley of radius W at each pin

        def site(body, nm, p):
            sites.setdefault(body, []).append((nm, p[0], p[1]))

        for j in self.junctions:
            nA, nB = np.array([-j["tA"][1], j["tA"][0]]), np.array([-j["tB"][1], j["tB"][0]])
            for side, sg in (("L", 1.0), ("R", -1.0)):
                site(j["A"], f"{j['name']}_{side}a", j["pA"] - A_SITE * j["tA"] + sg * W * nA)
                site(j["B"], f"{j['name']}_{side}b", j["pB"] + A_SITE * j["tB"] + sg * W * nB)
                site(j["A"], f"{j['name']}_{side}s", j["pA"] + sg * 2 * W * nA)      # wrap side-site
            wraps.setdefault(j["A"], []).append((f"{j['name']}_w", j["pA"][0], j["pA"][1]))
        for r in self.rungs:
            site(r["A"], f"{r['name']}_a", (0., 0.)); site(r["B"], f"{r['name']}_b", (0., 0.))

        def sitexml(body, ind):
            return ("".join(f'{ind}<site name="{nm}" pos="{x:.6f} {y:.6f} 0" size="0.004"/>\n'
                            for nm, x, y in sites.get(body, []))
                    + "".join(f'{ind}<geom name="{nm}" type="cylinder" size="{W} {W}" pos="{x:.6f} {y:.6f} 0" '
                              f'contype="0" conaffinity="0" density="0" rgba="0.8 0.6 0.3 0.4"/>\n'
                              for nm, x, y in wraps.get(body, [])))

        def seg_xml(s, ind):
            if s["parent"] is None:
                head = (f'{ind}<body name="{s["name"]}" pos="{s["x"]:.6f} {s["y"]:.6f} 0.1" '
                        f'euler="0 0 {np.degrees(s["yaw"]):.6f}">\n')
                if s["free"]:
                    head += (f'{ind}  <joint name="{s["name"]}_x" type="slide" axis="1 0 0"/>\n'
                             f'{ind}  <joint name="{s["name"]}_y" type="slide" axis="0 1 0"/>\n'
                             f'{ind}  <joint name="{s["name"]}_r" type="hinge" axis="0 0 1"/>\n')
            elif s.get("anchored"):
                head = (f'{ind}<body name="{s["name"]}" pos="{s["x"]:.6f} {s["y"]:.6f} 0.1" '
                        f'euler="0 0 {np.degrees(s["yaw"]):.6f}">\n'
                        f'{ind}  <joint name="{s["name"]}_q" type="hinge" axis="0 0 1" pos="{-H} 0 0" '
                        f'range="{-bend_limit} {bend_limit}" damping="{joint_damping}"/>\n')
            else:
                th = s["rel_yaw"]
                c = np.array([H, 0.]) + _rot(np.array([H, 0.]), th)
                head = (f'{ind}<body name="{s["name"]}" pos="{c[0]:.6f} {c[1]:.6f} 0" '
                        f'euler="0 0 {np.degrees(th):.6f}">\n'
                        f'{ind}  <joint name="{s["name"]}_q" type="hinge" axis="0 0 1" pos="{-H} 0 0" '
                        f'range="{np.degrees(th) - bend_limit} {np.degrees(th) + bend_limit}" '
                        f'ref="{np.degrees(th)}" damping="{joint_damping}"/>\n')
            out = head + (f'{ind}  <geom type="box" size="{H} {W} {W}" mass="{SEG_MASS}" '
                          f'rgba="0.30 0.55 0.85 1"/>\n') + sitexml(s["name"], ind + "  ")
            for k in kids.get(s["name"], []):
                if not k.get("anchored"):
                    out += seg_xml(k, ind + "  ")
            return out + f"{ind}</body>\n"

        world = ""
        for f in self.fixed:
            world += (f'    <body name="{f["name"]}" pos="0 0 0.1">\n'
                      f'      <geom type="cylinder" size="{f["radius"]} {W}" rgba="0.5 0.5 0.5 1"/>\n'
                      + sitexml(f["name"], "      ") + "    </body>\n")
        for s in self.segs:
            if s["parent"] is None or s.get("anchored"):
                world += seg_xml(s, "    ")
        eq = "".join(f'    <connect body1="{j["A"]}" body2="{j["B"]}" anchor="{H} 0 0"/>\n'
                     for j in self.junctions if j["kind"] == "closure")
        ten, act = "", ""
        for j in self.junctions:
            for side in "LR":
                ten += (f'    <spatial name="{j["name"]}_{side}" stiffness="{junction_k}" damping="{B_T}">'
                        f'<site site="{j["name"]}_{side}a"/><geom geom="{j["name"]}_w" sidesite="{j["name"]}_{side}s"/>'
                        f'<site site="{j["name"]}_{side}b"/></spatial>\n')
                act += (f'    <motor name="{j["name"]}_{side}" tendon="{j["name"]}_{side}" gear="-1" '
                        f'ctrlrange="0 {F_MAX}"/>\n')
        for r in self.rungs:
            ten += (f'    <spatial name="{r["name"]}" stiffness="{rung_k}" damping="{rung_b}">'
                    f'<site site="{r["name"]}_a"/><site site="{r["name"]}_b"/></spatial>\n')
            act += f'    <motor name="{r["name"]}" tendon="{r["name"]}" gear="-1" ctrlrange="0 {rung_fmax}"/>\n'
        return f"""<mujoco model="{self.name}">
  <compiler angle="degree" autolimits="true"/>
  <option timestep="{timestep}" gravity="0 0 0" integrator="implicitfast"><flag contact="disable"/></option>
  <worldbody>
{world}  </worldbody>
  <equality>
{eq}  </equality>
  <tendon>
{ten}  </tendon>
  <actuator>
{act}  </actuator>
</mujoco>"""


class Sim:
    """Compile a Body; make every tendon spring pull-only about its rest length; expose junction afferents."""

    def __init__(self, body: Body, **xml_kw):
        self.body = body
        self.model = mujoco.MjModel.from_xml_string(body.xml(**xml_kw))
        self.data = mujoco.MjData(self.model)
        m, d = self.model, self.data
        mujoco.mj_forward(m, d)
        for t in range(m.ntendon):                       # pull-only: dead band [0, L0]
            m.tendon_lengthspring[t] = [0.0, d.ten_length[t]]
        self.J = body.junctions
        self.bA = [m.body(j["A"]).id for j in self.J]
        self.bB = [m.body(j["B"]).id for j in self.J]
        self.aL = [m.actuator(f'{j["name"]}_L').id for j in self.J]
        self.aR = [m.actuator(f'{j["name"]}_R').id for j in self.J]
        self.rung_act = [m.actuator(r["name"]).id for r in body.rungs]
        self.rung_ten = [m.tendon(r["name"]).id for r in body.rungs]
        self.segs = [m.body(s["name"]).id for s in body.segs]
        self.rest = self._yaw_rel()                       # junction rest angles
        mujoco.mj_forward(m, d)

    def _yaw(self, b):
        R = self.data.xmat[b]
        return np.arctan2(R[3], R[0])

    def _yaw_rel(self):
        return np.array([self._yaw(b) - self._yaw(a) for a, b in zip(self.bA, self.bB)])

    def angles(self):
        q = self._yaw_rel() - self.rest
        return (q + np.pi) % (2 * np.pi) - np.pi

    def rates(self):
        cv = self.data.cvel                              # [ang(3), lin(3)] in world-aligned com frame
        return np.array([cv[b, 2] - cv[a, 2] for a, b in zip(self.bA, self.bB)])

    def set_board(self, a, b):
        """Board commands (0..CMAX) per junction -> LEFT/RIGHT tendon pulls (0..F_MAX)."""
        d = self.data
        d.ctrl[self.aL] = np.clip(np.asarray(a) / CMAX, 0, 1) * F_MAX
        d.ctrl[self.aR] = np.clip(np.asarray(b) / CMAX, 0, 1) * F_MAX

    def set_rungs(self, f):
        if self.rung_act:
            self.data.ctrl[self.rung_act] = f

    def finite(self):
        d = self.data
        return bool(np.isfinite(d.qpos).all() and np.isfinite(d.qvel).all() and np.abs(d.qvel).max() < 1e3)


def ring(n, closed=True):
    """n blocks on a regular n-gon (rest shape), root free in the plane. Open: the same blocks, last pin left
    open (n-1 junctions)."""
    b = Body(f"ring{n}{'' if closed else '_open'}")
    d = 2 * np.pi / n
    R = H / np.tan(np.pi / n)                            # apothem: segment centres on this circle
    b.add_root("s0", 0.0, -R, 0.0)
    for i in range(1, n):
        b.add_child(f"s{i}", f"s{i - 1}", d)
    if closed:
        b.close(f"s{n - 1}", "s0")
    return b


def chain(n):
    """n blocks straight, root free: the crawler's chain with tendon-form junctions."""
    b = Body(f"chain{n}")
    b.add_root("s0", 0.0, 0.0, 0.0)
    for i in range(1, n):
        b.add_child(f"s{i}", f"s{i - 1}", 0.0)
    return b


def spoked_disk(k, n, hub=0.10, rungs=True):
    """k spokes of n blocks on a fixed hub; spoke c's first block pinned to the hub by a junction CAZ.
    Rungs (if any) tie block i of spoke c to block i of spoke c+1."""
    b = Body(f"spoked{k}x{n}")
    b.add_fixed("hub", hub)
    for c in range(k):
        th = 2 * np.pi * c / k
        b.add_anchor_hinge(f"c{c}s0", "hub", (hub + H) * np.cos(th), (hub + H) * np.sin(th), th)
        for i in range(1, n):
            b.add_child(f"c{c}s{i}", f"c{c}s{i - 1}", 0.0)
    if rungs:
        for c in range(k):
            for i in range(n):
                b.add_rung(f"c{c}s{i}", f"c{(c + 1) % k}s{i}")
    return b
