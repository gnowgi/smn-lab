# Memo: revisions to consider for the SMN preprint after v3

*Opened 29 Nov 2026. A standing list to be worked through when the draft is next revised. It
records what the bench found between 24 and 26 Nov 2026 that bears on v3's text. For each item it
gives where v3 says it, what the bench showed and where the evidence lives, and a suggested
revision. Items are closed here, with the revision that closed them, rather than deleted.*

**Priority.**
- **Must:** the text and the evidence now disagree, or v3 contradicts itself.
- **Should:** v3 is silent where it now needs to speak.
- **Consider:** a sharpening the evidence licenses but does not force.

Evidence references are to the `exp/playground` branch of `gnowgi/smn-lab`; commit IDs are given
where they fix the record.

---

## 1 · The elastic substrate is two elements, and the restoring one is parallel — **Must**

**Where.**
- §3.5 says: "Each Sensation Modulator is a muscle–tendon unit—an active contractile element in
  series with a passive elastic one". The same paragraph calls Eq. 3's k(q − q0) "the passive elastic
  restoring of the muscle–tendon substrate".
- C7 and §3.10 ("Elasticity (k)") rest on that term.

**What the bench showed.**
- A force-producing contractile element in series with a spring supplies **no** restoring
  stiffness. The spring transmits whatever force the contractile element makes, wherever the joint
  is. With co-contraction (2 + 2 N) and no parallel element, a 0.02 N·m push moves the joint 0.79 rad
  and it never returns. With a parallel spring (k = 0.6) it moves 0.033 rad and returns to zero.
  - `tests/test_sm_block.py`, `test_series_spring_alone_does_not_restore`
  - `test_parallel_element_restores` (commit `c1ca992`)
- In the canonical-block series, the series tendon neither helps nor hurts the self-model read-out.
  The block and the torque-motor chain score identically: neighbour 1.00, order 0.89. Only the
  parallel element matters to it (`docs/experiments/sm_block.md`, P3; commit `afab1c3`).

**Why it matters.** As written, v3 assigns the keystone property to the wrong element. A reader who
builds §3.5 literally, as a series-elastic actuator, builds a body with no restoring term. It then
recovers its self-model only by accident of its joint stops (item 2).

**Suggested revision.**
- §3.5: "Each Sensation Modulator is a muscle–tendon unit: an active contractile element with a
  passive elastic element in series (the tendon) and one in parallel (the connective tissue). The
  restoring term k (q − q0) of (3) is the parallel element's, or equivalently a length-dependence
  of the contractile force; the series element transmits force but restores nothing."
- §3.10 and C7: say "parallel (restoring) elasticity" wherever k is meant.

## 2 · C7 in its correct form: a restoring element, within a bounded range of stiffness — **Should**

**Where.**
- C7: "the passive restoring k(q − q0) of (3) is finite and load-bearing … in the rigid limit
  k → ∞ the self-model of §5 collapses to chance".
- §5.2 ("Why only if elastic").

**What the bench showed** (exploratory probes, after the pre-registered run;
`experiments/sm_block_probes.py`).
- **Stops count as restoring elements.** A body with no parallel spring still recovered its
  self-model, but only while something else restored its joints:
  - its 45° bend limits (72% of the time at a limit); or,
  - with the limits opened, its contractile elements pinned at their travel stops (20% of the time),
    which turns each tendon into a fixed spring across the joint.
- **With every restoring element removed, the chain is not a body.** It folds through itself, the
  solver diverges in 5/5 seeds, and recovery falls to 0.31. The torque-motor chain with k = 0 does
  the same.
- **The loss with stiffness is graded, not a cliff.** On the torque-motor chain, neighbour recovery
  is:

  | k | 0.6 | 5 | 20 | 80 |
  |---|---|---|---|---|
  | neighbour | 1.00 | 0.94 | 0.60 | 0.40 |

**Suggested revision.** State C7's two limits, which fail for different reasons:
- k → ∞: the body moves as one common mode, and the read-out finds no gradient. This is the
  framework's falsifier.
- No restoring element at all (k → 0 with nothing else restoring): the body cannot hold a
  configuration. It ceases to be a body, rather than falsifying the read-out.

"The substrate must be restoring and compliant" is the commitment the evidence supports. The
graded loss between k ≈ 5 and k ≈ 80 is a better picture than a single falsifying limit.

## 3 · Table 3, first row — **Should**

**Where.** Table 3 gives "Antagonistic actuation with series elastic compliance" as the nearest
equivalent of the opponent pair and its elastic substrate.

**Suggested revision.** "Antagonistic actuation with series and parallel compliance (the Hill
three-element muscle)". Add to the right-hand column that it is the parallel, restoring element
whose attenuation the self-model reads. This follows from items 1–2.

## 4 · Recovery quality: diagnostic or order parameter? — **Must** (internal inconsistency)

**Where.**
- Table 2 lists "self-model graph recovery" under *Diagnostic*.
- §5.2 says: "The order parameter is recovery quality".

**Why it matters.** §2.1 makes the admissibility of order parameters a methodological commitment.
The canonical-block pre-registration had to choose between the two readings, and followed Table 2
and §12: recovery is a diagnostic, and the test is the separation from matched foils.

**Suggested revision.** In §5.2: "The test is the separation of recovery quality—a diagnostic in the
sense of Table 2—between the elastic body and its matched foils".

## 5 · What the bench's bodies actually implement: declare the conditions — **Should**

**Where.**
- Appendix B (the paragraph on "points of standing").
- §3.12: "the opponent balance holding a configuration against gravity and the medium".
- §3.10: "Gravity and mass".

**What the bench showed** (`playground/LOG.md`, 24–26 Nov).
- **(a) Joint stops are a restoring element.** Every chain body has a bend limit, and the limits act
  as an undeclared restoring element (item 2). Any claim that rests on "k = 0" in those bodies
  depends on them.
- **(b) Gravity is mostly absent from the crawlers.** The locomoting crawlers (C0,
  gravity_locomotion, and the bodies the playground shows) run with gravity off in the simulator.
  Weight enters only as μ·m·g inside the ground-friction law, and the body is held in its plane.
  C1 alone has gravity and a floor. The lattice and cnidarian bodies have gravity and contact
  disabled.
- **(c) Eq. 2 is not realized by the torque motors.** The bench's torque-motor chains realize
  Eq. 1's pull-only force, but not Eq. 2's same-tissue afferent s = Ψ(q, q̇, F); their only "force"
  signal is the command. The canonical block realizes both. If the bench adopts it before the
  revision, Appendix B can say so.
- **(d) The lattice bodies' "series spring" is parallel.** Their tendon spring is described as a
  "series spring" in the bench code, but in MuJoCo it is a parallel spring. This is bench
  housekeeping, but v3 should not inherit the description.

**Suggested revision.** Add (a)–(c) to Appendix B's points of standing, beside the existing note
that the modular unit is run overdamped. They are conditions of the implementation, not
commitments of the architecture. §3.10's "Gravity and mass" should not read as though the bench
already exercises gravity as a load.

## 6 · The afferent from the pulling tissue: a difference of kind, not yet of information — **Consider**

**Where.** §3.3 (Eqs. 1–2, C2): "there is no internal boundary between 'the sensor' and 'the
actuator'".

**What the bench showed** (`sm_block.md`, H3).
- On ground at friction ×0.3 / ×1 / ×3, the block's tendon tension rises 2.72 → 3.23 → 3.36 N.
- The torque motors' commanded force rises 2.64 → 3.19 → 3.34 N, because the board reads the joint.
- The joint's lag behind command rises by ≈ 0.035 s in both.

So the afferent carries the ground, but at this tendon stiffness it carries what the closed-loop
command already does.

**Suggested revision.** Leave C2 as a structural commitment, which is what it is: the afferent comes
from the tissue, not from a copy of the command. Avoid any phrasing that implies the single-substrate
afferent is *more informative* than efference, until a softer tendon or a length-dependent
contractile force shows that it is. That experiment is a candidate for the next pre-registration.

## 7 · Terrain shapes the wobble, not the rhythm — **Consider**

**Where.**
- §9 (the phase-oscillator description of chains).
- The register "BAP-backdrop entrainment".
- Any passage implying that the body's mechanics set its locomotor rhythm.

**What the bench showed** (`playground/LOG.md`, 25 Nov; `playground/tools/probes/terrain_probe.py`).
- On ground, raising friction from ×0.3 to ×3 shrinks the achieved bend from 0.37 to 0.19 rad,
  because the muscles saturate.
- The oscillators' frequency stays at 0.90 Hz throughout. With the bench's inter-segmental
  entrainment switched on, it detunes to ≈ 0.74 Hz but still does not track the ground.
- This is the S0b open problem, now seen on ground as well as in water.

**Suggested revision.** Where v3 speaks of the body shaping its rhythm, mark it as predicted, not
shown. The shape of the wave follows the ground mechanically; the rhythm does not yet.

## 8 · Carried from the status ledger (pre-existing; verify against v3) — **Must, if still present**

**§6.3, Eq. 14 and the clause "raw transducer count entering nowhere".** The bench's audit of Q1b
(ledger 🟠) found the opposite on its own observable:
- sub-sampling a fixed 9-zone body reproduces the density trend;
- raw transducers on a fixed 3-zone body buy *more* resolution;
- at matched transducer count, 3 zones × 3 reads ≈ 9 zones × 1 read.

v3 still asserts the clause (§6.3, at "with raw transducer count entering nowhere"). Table 7, row 10
records "scaled as derived".

**Suggested revision.**
- Either restrict Eq. 14 to the per-zone modulation result (Q1, ✅) and drop the raw-count clause,
  or state it as pending the pre-registered two-source discrimination test (Q1c).
- The exponent 0.49 ± 0.14 comes from six points. Present it as consistent with ρ^½ rather than as
  establishing a power law.

**Touch skin (bench, check before citing values).** The touch site in `build_crawler_xml` coincides
with the segment's box, so contacts at its corners are counted by round-off (`playground/LOG.md`,
24 Nov). If any touch-force values from C1-derived experiments (Table 7, rows 8–9) are quoted, they
should be re-checked after the bench fix.

---

## Status

| # | item | priority | status |
|---|---|---|---|
| 1 | series vs parallel elasticity (§3.5, §3.10, C7) | Must | open |
| 2 | C7 in its correct form | Should | open |
| 3 | Table 3, first row | Should | open |
| 4 | Table 2 vs §5.2 | Must | open |
| 5 | Appendix B: stops, gravity, Eq. 2, "series spring" | Should | open |
| 6 | afferent vs efference (C2) | Consider | open; experiment candidate |
| 7 | terrain shapes the wobble, not the rhythm | Consider | open |
| 8 | Eq. 14 raw-count clause; touch values | Must if present | open; verify |
