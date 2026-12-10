# smn-playground — record of steps

A dated record of what was built, why, and what was found along the way. Each entry says what the step
was for, what was decided and why, and what it established. Times are IST. "GN" is G. Nagarjuna; the
building and checking were done with Claude (Anthropic) in review sessions on this repository.

---

## 2026-11-24 · Origin

**Brief (GN).** For investors, graphs and mathematics do not carry the idea. What does is that one
module, like a Lego block, builds many morphologies, and that those bodies live in a habitat: an
aquarium or a terrarium. The model was `playground.mujoco.org`, which showcases MuJoCo.

**First decision: the playground must not say more than the bench.** This project exists to keep the
presentation true to the paper. So every exhibit carries the ledger status of the experiment it
shows, and anything that is not a bench experiment is labelled as such. The morphology–habitat note
had already shown that several "blocks" are diagram-only: DOF variety, more than one CAZ per joint,
and a branched body with sensors and a floor. Those appear on the page as locked tiles, not as
renders.

**Second decision: live simulation rather than recorded video** (GN: "a live in-browser simulation is
good for a non-technical audience"). This required MuJoCo WASM, and it raised the question of fidelity.

## 2026-11-24 · v1: live bench in the browser

- **Engine.** `@mujoco/mujoco` 4.0.1, the official WASM build. The Python side was pinned to the same
  `mujoco==4.0.1`, so that any difference would come from the port, not the engine.
- **Port.** `OpponentBoard`, `MessagingBeam` (open loop, `entrain = 0`, as in every experiment shown),
  `ScalarField`, `apply_anisotropic_drag`, `apply_ground_friction` and the medusa's `apply_medium`
  were ported line for line.
- **Bodies.** A chain of 3–12 blocks, in water (C0 settings) or on ground (gravity_locomotion
  settings), and the medusa (medusa_swim settings), in water only. The medusa on ground shows a
  "Not on the bench" card.
- **Parity against Python.** Crawlers without contact are bit-level (≤ 1.3e-15 m). The medusa is
  chaotic: perturbing the Python bench by 1e-15 already moves its trajectory by 1.4e-3. Its 24 s rise
  is 0.065 in the browser, against 0.058–0.064 across the perturbed Python ensemble.
- **A WASM pitfall caught by the parity test.** Out-parameters must live on the WASM heap
  (`DoubleBuffer`). Passing a JS `Float64Array` silently left the velocities at zero, and the crawlers
  did not move.
- **CSP.** Embind generates its invokers with `new Function`. A page hosted under a CSP without
  `unsafe-eval` would therefore fail to start. `patches/mujoco-js-noeval.patch` falls back to a
  closure invoker (Emscripten's DYNAMIC_EXECUTION=0 semantics). It was tested under such a CSP.

## 2026-11-24 · v2: GN's three points

1. **Firefox did not start WebGL.** It could not be tested here. The page now catches the failure,
   shows the browser's own reason, and falls back to a flat 2-D renderer (top view for chains, side
   view for the bell).
2. **The world-model from the agent's perspective, by mounting transducers.**
   - Chemical (both sides) and touch skin can be mounted or unmounted. An unmounted modality gives a
     structural zero, as in the umwelt experiment's "sensory access".
   - A panel shows the body in its own frame (head on top) and kymographs over the last 40 s: felt
     change, change attributed to the world, and touch.
   - The attribution is a port of **Q1's per-zone dual-port reafference** (`sweep_q1_modulation.py`,
     ✅ on the ledger). Two departures are declared on the page: it runs noise-free, and the food's
     field is a Gaussian rather than Q1's linear slope, so the cancellation is only approximate.
     Residuals match a Q1-faithful Python reference to 9.6e-15.
3. **Objects did not resist.**
   - Tank walls (`with_walls`) and static cylinders (`objects`) now come from `build_crawler_xml`.
     C1's object is placed by default, and users can add rocks while the body moves. The builder was
     ported to JS (byte-identical on 73 configurations), so that adding a rock recompiles the model
     and carries the state over.
   - Decorative scenery was moved outside the arena, so that nothing within reach looks solid without
     being solid.
   - There is no halt: the body keeps pushing. Halting is the next block.
   - Contact runs agree to within the bench's own floor: perturbing the Python run by 1e-15 moves it
     7.7e-4 to 1.1e-3 m, and the browser stays within that.
   - ✅ is shown only for C0 in an empty world.

**Bench finding: the touch skin is ambiguous at the box corners.** In `build_crawler_xml` the touch
site is exactly the size of the segment's box (`size="{h} {w} {w}"`). Contacts at the box corners
therefore lie on the site boundary, and whether they are counted is decided by round-off. At
t = 27.5 s, with an 8-block crawler against a wall, native Python read touch0 = 0.8539 N, while the
contact normals summed to 0.8731 N; two 0.0096 N corner contacts were dropped. This affects C1's
touch readings. *Proposed fix:* make the site slightly larger than the geom (×1.05).

## 2026-11-24 · Probe: a non-uniform wobble (`tools/probes/wobble.py`)

8-block crawler in water, 30 s per condition.

| condition | net displacement (m) | forward fraction of path | joints' frequencies locked? | heading change |
|---|---|---|---|---|
| uniform (bench) | 2.34 | 0.94 | yes | 0° |
| amplitude tapers head→tail (1→0.3) | 1.08 | 0.82 | yes | 1° |
| amplitude grows head→tail (0.3→1) | 1.13 | 0.96 | yes | 0° |
| one dead joint (j4) | 1.56 | 0.88 | yes | 1° |
| one-sided bias (+0.15 rad) | 2.02 | 0.88 | yes | −45°, turns steadily |
| ±10% frequency spread, coupling 4 | 1.67 | 0.90 | yes | 1° |
| ±40% frequency spread, coupling 4 | 0.64 | 0.65 | no (0.22 Hz spread) | 3° |
| ±10% frequency spread, coupling 0 | 0.33 | 0.25 | no (0.18 Hz spread) | −8° |

- Uneven amplitude costs distance but not coherence.
- A one-sided bias produces a steady turn, by the same mechanism as food steering.
- Uneven rhythm is where the network matters: neighbour coupling locks a ±10% spread into a single
  wave, while without coupling the body thrashes rather than travels.

This is a quick probe, not a ledger result: one deterministic run per condition, water only.

## 2026-11-25 · Floor height in the terrarium; uneven ground

**The shadow below the crawler (GN).** The bench's ground crawler has no floor geometry. Gravity is
off in its MJCF (`gravity_on=False`), and weight enters only as μ·m·g inside `apply_ground_friction`.
The body is held in its plane by the head's slide joints at z0 = 0.1, so its belly sits at 0.075. The
page had drawn the floor at 0. It now draws it at 0.075, where the friction law treats the body as
resting. Real contact under gravity (`free_root=True`) exists on the bench, but its own docstring says
it still needs contact-dynamics tuning.

**Uneven ground (GN: let the wobble depend on the resistance of uneven territory).**
- *Extension, not on the bench.* The friction scale is a field,
  s(x, y) = exp(Σ aᵢ·exp(−rᵢ²/2σ²)), with σ = 0.35 and aᵢ = ±ln 3, so the coefficient ranges from
  1/3 to 3 times the bench value and the anisotropy is unchanged. The bench's `apply_ground_friction`
  is applied per segment with its local coefficient. The page labels it as an extension.
- *Parity.* Bit-level (1.8e-15 m).
- *Display.* A "bend it achieves" band in the agent's-frame panel shows each joint's achieved bend
  against its 0.8 rad command.

**Probe: does terrain resistance change the wobble? (`tools/probes/terrain_probe.py`)** 8 blocks, on
ground.

| friction × | entrainment | bend achieved (rad, of 0.8 commanded) | f_beam (Hz) | speed (m/s) | muscle saturated |
|---|---|---|---|---|---|
| 0.3 | 0 | 0.367 | 0.900 | 0.312 | 0% |
| 1 | 0 | 0.234 | 0.900 | 0.147 | 12% |
| 3 | 0 | 0.187 | 0.900 | 0.018 | 23% |
| 0.3 | 2 (inter) | 0.470 | 0.736 | 0.231 | 0% |
| 1 | 2 (inter) | 0.391 | 0.742 | 0.202 | 0% |
| 3 | 2 (inter) | 0.340 | 0.733 | 0.047 | 3% |

- **The shape of the wobble follows the ground.** Ground friction, unlike water drag applied at each
  segment's centre, loads the joints, so the bend shrinks on rough ground as the muscles saturate.
- **The rhythm does not.** f_beam stays flat, even with the bench's inter-segmental entrainment
  switched on. This is the S0b open problem, now seen on ground as well.
- *Side finding.* At the bench's own friction, the ground crawler achieves only about 0.23 rad of its
  0.8 rad command. It is already largely held back by load, which bears on step 3 of the S0b fix plan
  (the load-limited actuator).

## 2026-11-25 · Is the pulling element elastic? (GN)

| body | pulling element | elasticity |
|---|---|---|
| crawler (C0, C1, the playground chain) | ideal torque-motor opponent pair at each hinge | **none**: `joint_stiffness=0.0`; only the controller's gain (`kp=4`) acts like a spring |
| lattice bodies (sheet, tube, nested, Hydra, medusa, worms) | motor on a spatial tendon | spring on the tendon (`stiffness` 18–20), **in parallel** with the motor |
| manipulator | ideal torque motors | spring on the joint, not in the muscle |

**Bench finding: the lattice spring is labelled "series", but it is parallel.** The comments in
`lattice.py` and `medusa.py` speak of "the series spring". In MuJoCo, the motor force and the tendon
spring act along the same length, so the spring is in parallel. Either the wording or the model should
change. `docs/assumptions.md` already lists muscle–tendon impedance in its refinement backlog, and
Prediction 3 adds impedance inside the controller rather than in the muscle.

## 2026-11-25 · Alignment with preprint v3 (`smn-v3.pdf`, §§3–6)

**GN's statement of the goal.** The playground should present what is to be built on v3's modular
approach, and become an experimental bench for embodied cognition and artificial life, as NetLogo is
for complex systems. Gravity and the elastic substrate are the physical variables, the CAZ block is
kept constant while morphology varies, and the self-model and world-model are computed by reading the
DFN and the IN.

**Agreed:** one block, four moves (§4.1), one invariant mechanism (§4.5), and the self-model and
world-model read from the messaging network (DFN: own-action contrast with the α gate, C4; IN: the
broadcast Π under network closure, §4.4).

**Amendments recorded.**
1. **The physical parameters** (§3.10) also include the medium and damping (b), the opponency type
   (skeletal, hydrostatic or distributed), transducer physics (A, σ, η) and messaging physics
   (τ_b, C_b, λ_b, ε_b). Elasticity k is the load-bearing one (C7).
2. **The block is not yet one block, and in the chain neither variable is simulated.**
   - In the chain, k = 0 (torque motors) and gravity is off.
   - The bell has a parallel spring, with gravity and contact disabled.
   - Neither is the muscle–tendon unit of Eqs. 1–3: pull-only, contractile element in series with an
     elastic one, with the afferent s = Ψ(q, q̇, F) read from the same tissue.
3. **What the agent computes must stay separate from what we score** (§5.2).
   - Under coordinated locomotion G_ij collapses; the bench audit records this.
   - A live self-model panel should therefore show the collapse, as an experiment, not hide it.

**The current playground against v3**

| v3 element | current playground |
|---|---|
| SM = muscle + series-elastic tendon, k finite (Eq. 3, C7) | chain: k = 0, torque motors; bell: parallel spring |
| gravity as a load the balance holds | off in the chain, entering only through friction; off in the bell |
| medium / damping (b) | present: water drag, ground friction, uneven ground |
| board: drive, a₀, E_R, halt gate (Eqs. 4–8) | drive (PD) only |
| DFN: own-action contrast + α (C4) | contrast only (Q1 residual) |
| IN: broadcast Π with network closure | absent; beam messages go between neighbours only |
| self-model G_ij (Eq. 10) | not computed live |
| world-model: residual (Eqs. 11–12) and φ̂ update (Eq. 13) | residual only |
| four moves | scale only in the playground (sheet, tube, worms and medusa exist on the bench) |
| messaging physics | messages are instantaneous |

**Planned order of work** (before anything is added to the page):
1. One canonical SM/CAZ block in MuJoCo, shared by bench and playground: a pull-only tendon actuator,
   a series elastic element, and length, velocity and force sensors on the same tendon as the
   afferent. Pre-register that self-model recovery separates from the rigid (k → ∞) and floppy
   (k → 0) foils.
2. Real gravity and contact in the terrarium.
3. An explicit messaging network: Π with network closure, the α gate, and the board's a₀, E_R and halt
   gate, with live G_ij and φ̂ read from them.
4. One body-and-habitat specification that both the browser and the Python bench load, so that
   every playground finding is auditable on the bench (the parity discipline above, generalized).

## 2026-11-25 · Uneven ground recorded; a correction; the canonical SM block pre-registered

**Uneven ground.** The code and its log entry are in commit `82aa3ff`. Republishing the public page
awaits GN's explicit go-ahead.

**Correction to the elasticity entry above.** The statement that "the crawler has k = 0" holds for
the *locomotion* experiments (C0, gravity_locomotion) and for the playground's chain. It does not
hold for the bench's chain self-model test: `self_model_topology.py` sets a parallel joint spring
(`joint_stiffness=0.6`, with 80 for the rigid foil). That test already implements Eq. 3's
k(q − q0). The v3 alignment table should be read with this in mind: k = 0 applies to the playground
chain, not to every bench chain.

**The canonical SM block** (`smn_lab/sm_block.py`, from MuJoCo constructors). It is the
three-element Hill-type muscle:

- a pull-only contractile element: a motor on an internal slide DOF, with viscosity;
- a series elastic element: a fixed tendon L = ∓r·q + x with a dead band, so it pulls only when
  stretched;
- a parallel elastic element: the joint stiffness, i.e. Eq. 3's k(q − q0);
- afferents read from the same tissue: tendon length/tension, CE force, joint angle and velocity.

r·F_max equals the bench torque motors' peak torque. Its statics are fixed by
`tests/test_sm_block.py`, all passing: series equilibrium (tension = CE force to 10⁻³ N),
pull-only slack, q = rF/k_pee, and co-contraction holding the joint with both tendons taut.

**Finding for v3, from the construction itself.** A force-producing contractile element in series
with a spring gives no restoring stiffness. At co-contraction 2 + 2 N with no parallel element, a
0.02 N·m push moves the joint 0.79 rad and it never returns; with k_pee = 0.6 it moves 0.033 rad
and returns to zero. So §3.5's "a contractile element in series with a passive elastic one" does
not by itself supply Eq. 3's k(q − q0). *Suggested wording for v3:* the SM has a series and a
parallel elastic element, and the restoring term of Eq. 3 is the parallel one (or a CE
force–length relation).

**A second v3 note.** Table 2 classes self-model graph recovery as a *diagnostic*, while §5.2 calls
recovery quality the *order parameter*. The pre-registration follows Table 2 and §12: the test is
the separation from matched foils.

**Pre-registration** (`docs/experiments/sm_block.md`, written before any run, linked from the nav
and the status ledger as "pre-registered, unrun"):

- **H1.** The self-model on the block, replicating `self_model_topology.py`. Conditions: block,
  PEE-only, SEE-only, rigid foil, frozen foil.
  - P1: block neighbour accuracy ≥ 0.90 and order accuracy ≥ 0.80.
  - P2: rigid foil ≤ 0.60, and ≥ 0.30 below the block.
  - P3 (X): PEE-only within 0.10 of the block.
  - P4 (X): SEE-only — two competing outcomes, both reported.
- **H2.** No regression: C0 and gravity_locomotion on the block reach ≥ 50% of the torque-motor
  displacement, with gains unchanged and no retuning within this pre-registration.
- **H3 (X).** Whether the tendon afferent and the joint lag carry ground friction while the command
  does not.

Status: awaiting GN's approval of the hypotheses and thresholds before `experiments/sm_block.py` is
written and run.

## 2026-11-26 · Public page republished; the canonical block's first series

**Published.** With GN's go-ahead, the uneven-ground update (terrarium floor at belly height, uneven
ground, the bend band) is live on the public page.

**Run order, so that nothing was chosen after the fact.**
- GN approved the pre-registration.
- An addendum fixed the engine (MuJoCo 3.9.0, the bench's own) and every detail the page left open:
  `aa21507`.
- The first run stopped at t = 12 ms in the PEE-only condition: k_see = 10⁶ on a 1 g CE is unstable
  at dt = 2 ms. Before any PEE-only data existed, a protocol deviation was committed: PEE-only, the
  infinitely stiff tendon limit, is scored on the torque-motor reference, which is that limit
  (`1ce0068`).
- The series was then run.

**Pre-registered verdicts (all pass; identical on 4.0.1).**
- H1: the block recovers the chain as the torque motors do (neighbour 1.00, order 0.89). The rigid
  foil collapses (0.23 / 0.30), and the frozen foil sits at chance.
- P3: PEE-only matches the block, with no difference.
- H2: C0 keeps 97% of its displacement and distance closed; the ground crawler keeps 91%, with
  gains unchanged.

The block is a drop-in replacement for the torque motors.

**H3's premise was wrong, and the page says so.** The torque motors' commanded force is not blind
to the ground: the board reads the joint, so the command rises with friction by about as much as
the block's tendon tension (+26% against +24%). The difference is one of kind: an afferent from
the pulling tissue, against an efference. At this tendon stiffness it is not a difference in
information.

**Exploratory probes, after the results** (`experiments/sm_block_probes.py`). P4's SEE-only body
recovered while sitting at its bend limits 72% of the time.
- With the limits opened, the contractile elements sit at their travel stops 20% of the time, which
  turns the tendon into a hidden parallel spring.
- With every stop removed, the chain folds through itself, the solver diverges in 5/5 seeds, and
  recovery collapses (0.31). The torque-motor chain with k = 0 behaves the same way.

So the self-model needs a *restoring* element, a parallel spring or a stop; series compliance alone
does not supply one. This is C7 in its correct form, and it bears on the v3 wording noted on
25 Nov. Joint stops are an undeclared restoring element in every bench chain with a bend limit.

## 2026-11-29 · Revision memo for the preprint

The consequences for v3 found so far are collected in `reviews/v3-revision-memo.md`, a standing
list to be worked through at the next revision. Each item gives where v3 says it, the bench
evidence and where it lives, and a suggested revision. The eight items:

1. Series vs parallel elasticity (§3.5, §3.10, C7).
2. C7 as a restoring element within a bounded range of stiffness.
3. Table 3, first row.
4. Table 2 against §5.2 on recovery quality.
5. Appendix B conditions: stops, gravity, Eq. 2, "series spring".
6. Afferent vs efference.
7. Terrain shapes the wobble, not the rhythm.
8. The Eq. 14 raw-count clause, carried from the ledger, and touch values.

## 2026-12-09 · The two-layer disk, for a conversation with a Hydra biomechanist

For GN's meeting with Prof. Shivprasad Patil (IISER Pune physics; AFM nanomechanics, viscoelasticity
of single macromolecules, Hydra biomechanics), a focused page shows the bench's **two-layer disk**
(no tentacles) live. It is published as its own private artifact, so the public playground was not
changed the night before the meeting: <https://claude.ai/artifact/U1cYf51V3SWnFyGcC63GaD>.
Source: `playground/disk/`.

- **Model.** The MJCF from `smn_lab.lattice._lattice_mjcf`, shipped verbatim. It has 64 point
  masses in two faces and 120 viscoelastic links (spring + damper, pull-only contractile unit):
  112 within the faces and 8 across the rim fold. The mesoglea carries no mechanical link. The
  medium is overdamped, with no gravity, no contact and no tentacles.
- **Poke.** The protocol of `disk_perturbation_propagation.pulse`, step by step: 12 N for 40 ms out
  of plane, a 1.2 s window, and the response integrated as speed per node.
- **Babble.** The OU drive of `diploblast_disk_self_model.py`, with the same parameters; JS
  random numbers, so not seed-identical.
- **Parity.** At the bench's reference poke (outer face, ring 2, spoke 0), every node's integrated
  response is identical to the Python bench, with the fold intact and with it cut. The page reruns
  that check itself on load.
- **The bench's published numbers, reproduced on MuJoCo 3.9.0 and 4.0.1:**
  - transmission to the inner face: 0.60% with the fold intact, 0.01% with it cut;
  - inner rim against inner centre: 55×;
  - time to peak: 129 ms at the touch, 379 ms at the inner rim.
- **"Where measurement could enter"** names three uniform placeholders as open questions: the link
  stiffness (20 N/m), a single-relaxation damper (0.6), and a mechanically absent mesoglea. Each is a
  place where measured tissue mechanics would change the bench's predictions. No claim about real
  Hydra is made.
- **Not shown:** tentacles; the IN messaging net across the mesoglea; gravity; contact; any claim
  about real Hydra.
- **Limitation.** The page has no 2-D fallback: without WebGL it shows the error.
- **Fix, same evening.** GN's local run gave "file not found". The disk page needs the engine and
  three.js files, which are not in git, and `tools/build.sh` had not been extended to assemble them
  for it. It now builds `dist/disk/`. This was checked from a fresh clone: every file is served, the
  page's self-check passes, and the first poke gives the bench's numbers.

## 2026-12-09 · Probe: a disk made of the crawler's chains — how does a wobble spread?

**Question (GN).** The disk's units (point masses joined by springy links) are not joined the way the
crawler's blocks are (rigid segments joined at hinges driven by opponent pairs). What if chains of
blocks are tied together into a disk, and one chain starts to wobble?

**Body** (`experiments/chain_disk_probe.py`; exploratory, not pre-registered). Eight chains of five
crawler blocks radiate from a fixed hub, each hinge driven by the bench's torque-motor opponent pair
with a parallel joint spring (k = 0.6, the restoring element the canonical-block probes showed is
needed). Neighbouring chains are tied block-to-block by passive viscoelastic ring links of stiffness
k_ring and damping 0.6. The medium is the C0 water drag; gravity and contact are off.

**One chain wobbles** (beam at 0.8 rad, 0.9 Hz). Each chain's wobble, relative to the driven chain,
at ring distance 1 / 2 / 3 / 4, after 5 s, over 20 s:

| ring links | neighbours passive | neighbours holding posture |
|---|---|---|
| none | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |
| k = 2 | 0.019 / 0.001 / 0 / 0 | 0.017 / 0.001 / 0 / 0 |
| k = 20 | 0.081 / 0.013 / 0.003 / 0.001 | 0.070 / 0.011 / 0.002 / 0.001 |
| k = 80 | 0.191 / 0.055 / 0.023 / 0.018 | 0.165 / 0.046 / 0.019 / 0.015 |

- **Decremental, not a travelling wave.** The wobble spreads as an elastic drag that falls roughly
  3–6× per chain. The nearest neighbour moves almost in step: within 3–33° at the drive frequency,
  so no wave travels around the disk.
- **Stiffer ties carry further.** Neighbours that actively hold their posture absorb a little more,
  about 12–15%.
- **What the links do to the driver.** In a neighbour, the motion is largest near the root at
  k = 20, and spread along the chain at k = 80. The ring links also load the driven chain itself,
  whose achieved bend is 0.03–0.12 rad (root to tip) against its 0.8 rad command.

**Every chain wobbles, with random starting phases.** Does tying the chains together pull their
rhythms into step? No. The coherence of the chains' phases stays at 0.14–0.16 from the first two
seconds to the last, whether the chains are untied or tied with k = 20 or k = 80. The beams run
open-loop, so mechanics can drag a neighbour's body, but cannot reset its rhythm. This is the S0b
open problem again. A rhythm that spreads across the disk needs either entrainment through
proprioception or a messaging channel between chains. In v3's terms that is the distinction between
the decremental mechanical net and the non-decremental broadcast (IN); mechanics alone gives only
the former.

## 2026-12-10 · Exploration: closed bodies from the crawler's own blocks

GN's question: can chains of the *same* CAZ blocks used in the chained crawlers be linked into a ring, a
disk, a sheet or a sphere? He framed it as exploration rather than experiment: which conditions give which
results. Tendon-like links between blocks are acceptable. Nothing here is pre-registered.

- Code: `smn_lab/caz_tendon.py` (builder) and `experiments/explore_closed_bodies.py` (the probe, about
  2 minutes).
- Outputs: `samples/explore_closed_bodies/summary.json` and `figures/explore_closed_bodies.png`.
- Engine: MuJoCo 3.9.0.

**Why the block needs a tendon form.** In the crawler, the block is a hinge driven by two opposed
pull-only torque motors. A torque motor needs a joint to act on. Closing a loop in MuJoCo uses an
equality constraint (`connect`) rather than a joint, so the closing junction gives a torque motor nothing
to drive. Every junction here therefore carries the same block in tendon form:

- a pin: a hinge for tree junctions, `connect` for closures;
- left and right pull-only tendons over a pulley of radius W at the pin, each with a pull-only motor
  (0..5 N) and a pull-only spring (960 N/m);
- afferents read from the two segments' own frames: relative yaw and relative yaw rate. A closure
  junction is read the same way as a hinge.

An earlier version used straight tendons without the pulley. It failed: as the junction bends, the
contracting side gains leverage and the stretched side loses it, so at full pull the junction snaps
through to its limit.

**A · Calibration against the crawler block.** At full one-sided pull, the static bend is 0.25 rad,
against 0.21 rad for the torque block. The equivalent stiffness is therefore 0.5 rather than
0.6 N·m/rad. The babble self-model of an 8-block chain recovers the chain equally well in both forms:
neighbour accuracy 0.95 for each (3 seeds, same protocol as `self_model_topology`).

**B · The same 12 blocks, open and closed.** The babble self-model reads the ring as a ring: every
junction's strongest co-mover is a ring neighbour (1.00, neighbours counted modulo 12). The gain falls
with hops much as it does in the open chain. Closing the loop adds the one missing edge and changes
little else locally.

**C · Rhythm on a ring.** The messaging beam is wrapped so that the last junction talks to the first.

| condition | achieved bend RMS (rad) | spin (°/s) | net translation (mm/s) |
|---|---|---|---|
| open chain (ring rest shape), crawler beam, lag 1.2 | 0.103 | −7.0 | 0.76 |
| ring, lag 0 (all junctions in phase) | 0.001 | 0.0 | 0.00 |
| ring, lag 2π/12 (one wave around) | 0.008 | −0.07 | 0.01 |
| ring, lag 4π/12 (two waves) | 0.071 | −9.2 | 0.19 |
| ring, lag 6π/12 (three waves) | 0.118 | −5.2 | 0.43 |
| ring, lag 1.2 (inconsistent with closure) | 0.071 | −9.2 | 0.17 |

- **The closure filters modes.** A pinned ring of N blocks has N junction angles but only N − 3 shape
  freedoms. The total turning is fixed (2π), and so is the closing point. Bending patterns with zero
  or one wave around the ring are therefore blocked by mechanics alone: commanded at full amplitude,
  they produce almost no bend (0.001–0.008 rad). Two or more waves pass.
- **A ring wave turns rather than crawls.** A bend wave travelling around a closed ring spins the
  ring (5–9°/s) with very little net translation. The open chain in the same curved rest shape crawls
  and circles.
- **The messaging net is closed too.** A wrapped beam can hold only a total twist of 2πm. The
  inconsistent lag of 1.2 settled to 1.022 rad, the realized lag of the two-wave pattern (4π/12 = 1.047
  commanded), and the run is numerically identical to the commanded two-wave run. This rounding is
  done by the messaging layer, not the mechanics: a closed IN constrains which rhythms exist.

**D · A spoked disk of blocks.** The disk has 8 spokes of 4 blocks on a fixed hub. Each spoke's first
block is pinned to the hub by a junction block. Rungs, which are contractile pull-only tendons, tie
block i of each spoke to block i of the next. Spoke 0 runs the crawler's beam. The table gives the
wobble at ring distance 1 / 2 / 3 / 4 as a fraction of the driven spoke:

| rungs | neighbours passive | neighbours holding posture |
|---|---|---|
| none | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |
| passive (k = 200 N/m) | 0.146 / 0.073 / 0.041 / 0.030 | 0.130 / 0.062 / 0.033 / 0.023 |
| tonic (k = 200, 1.5 N held) | 0.163 / 0.087 / 0.051 / 0.038 | 0.143 / 0.072 / 0.040 / 0.029 |

- **The wobble spreads decrementally, as in the 9 Dec probe.** Rungs that carry a steady tone
  transmit more: a slack pull-only rung transmits only when it is stretched, and a tensed rung
  transmits both ways. Neighbours that hold their posture absorb more.
- **Babble self-model of the whole disk.** With junctions only as zones, the strongest co-mover of
  0.94–1.00 of junctions is a junction sharing a block. Almost always it lies in the junction's own
  spoke.
- **Rungs as zones.** When the rungs also babble as zones of their own, a different neighbourhood
  appears. A rung's strongest co-mover is almost never a zone that shares its block (0.04). It is the
  parallel rung across the same gap, one level in or out. Scored against the sheet's own key (zones
  that bound a common cell), the rungs come out at 0.99 and the whole body at 0.94. Once the links are
  active, the self-model reads the disk as a sheet of cells rather than as a bundle of chains.

**What this suggests, still exploratory.**

- The same block builds closed bodies. The ring and the spoked disk are stable at dt = 2 ms in every
  condition tried, and the self-model recovers their topology. For a sheet, that topology is its
  cells.
- Closure is itself a variable. It removes freedoms and filters rhythms, both in the mechanics and in
  the messaging net.
- Still open:
  - a folding sheet, tube or sphere, which needs pitch and roll pins (v3's "configure DOF" move);
  - gravity and ground for closed bodies;
  - the canonical Hill block, rather than this simplified tendon form, at the junctions.

## 2026-12-10 · Pages: a morphology switcher, and a live page for the closed bodies

GN asked for the demo to switch between morphologies from the landing page.

**Switcher.** Every page now opens with a "Bodies" bar linking all three pages:

- `/`: crawlers and medusa in two habitats;
- `/disk/`: the two-layer disk;
- `/closed/`: the ring and the spoked disk.

The links are relative, so they work in a local build (`tools/build.sh`, then
`python3 -m http.server -d dist 8000`).

**Closed-bodies page** (`closed/`). It is a live MuJoCo page for the exploratory bodies above:

- the 12-block ring;
- the same blocks with the loop left open;
- the 8 × 4 spoked disk with rungs absent, slack or toned.

Drivers: ring waves 0–3, the crawler's lag, one spoke wobbling with the other spokes limp or holding,
and babble. Throughout, the page labels itself exploratory and off the ledger.

Files:

- `closed/tools/ref_closed.py` builds the bodies with `smn_lab.caz_tendon`, unchanged. It writes
  `closed/web/closed.json`, holding the MJCF, the names, three reference traces and the probe's results.
- `closed/web/closed.js` ports `caz_tendon.Sim` and the probe's drivers.

Parity, checked in Node with `closed/tools/parity_closed.mjs` and again by the page itself on load,
comparing every junction angle every 0.1 s for 3 s:

| run | engines | largest difference |
|---|---|---|
| ring, 2 waves | browser MuJoCo 4.0.1 vs Python 3.9.0 | 4.9e-15 rad |
| open chain, crawler beam | browser MuJoCo 4.0.1 vs Python 3.9.0 | 2.2e-15 rad |
| spoked disk, toned rungs, others holding | browser MuJoCo 4.0.1 vs Python 3.9.0 | 1.6e-8 rad |

Live readings match the probe after warm-up:

- ring, 2 waves: bend 0.071 rad and spin −9.2°/s;
- open chain: bend 0.101 rad and spin −7.1°/s;
- disk, toned rungs: nearest-spoke ratio 0.150 against Python's 0.163, and opposite spoke 0.037
  against 0.038.

A bug was fixed before these checks. The page's spin read-out first averaged the raw segment yaws,
which jump whenever one segment crosses ±π. It now unwraps along the body before averaging, as the
probe does.

Not yet on the public artifact. Publishing would put `disk/` and `closed/` inside the public playground,
and that needs GN's go-ahead.

## Publication

- Live page: <https://claude.ai/artifact/PepmNmqmfnP6vyWuaAi3eD> (public).
- v1, v2 and the 25 Nov changes (terrarium floor height, uneven ground, the bend band) are live;
  the last was republished on 26 Nov with GN's go-ahead.
