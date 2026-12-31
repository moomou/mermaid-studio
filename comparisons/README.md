# Side-by-Side Comparisons: Standard Mermaid vs. Mermaid Studio

Every image below renders **identical Mermaid source** in equal side-by-side panels
(left: Standard Mermaid, right: Mermaid Studio). Regenerate at any time with:

```sh
npm run compare
```

## Whole corpus

Each canvas runs the **same 46 cases**. The 9 expected native fallbacks are
checked but not counted as Studio results. Each row summarizes the same
37 flowcharts. Fit compares node text in Studio against Standard, rounded to
0.1px. Other pairs are **Standard / Studio**.

| Usable canvas | Fit: larger / equal / smaller | Below 8px | Label risks | Heading hits | Tight turns | Wire length | Excess length |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 860 x 566 | 20 / 16 / 1 | 9 / 1 | 14 / 0 | 14 / 0 | 0 / 0 | 78448 / 59088 | 4396 / 8315 |
| 764 x 366 | 25 / 9 / 3 | 13 / 8 | 14 / 0 | 14 / 0 | 0 / 0 | 78448 / 58696 | 4396 / 7730 |
| 366 x 566 | 29 / 4 / 4 | 14 / 12 | 14 / 0 | 14 / 0 | 0 / 0 | 78448 / 58136 | 4396 / 8418 |

| Studio canvas | Crossing pairs (both solid) | Backtracks | Opposing ports | Group intrusions | Sharp joins | Extra label lines | Obscured markers |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 860 x 566 | 61 (41) | 0 | 0 | 0 | 0 | 5 | 0 |
| 764 x 366 | 56 (41) | 0 | 0 | 0 | 0 | 5 | 0 |
| 366 x 566 | 64 (43) | 0 | 0 | 0 | 0 | 11 | 0 |

[Per-case results](./corpus.csv) include the longest detour in each drawing.
The 8px cutoff flags small fitted node text for inspection, not a legibility guarantee.
Excess length sums how much farther each path travels than a straight line
between its ends, including loops. Extra label lines exclude explicit line breaks.
Obscured markers count endpoints whose marker centerline runs under a label.
Counts are not scores: a dense rank can require many crossings, while a single
long return or an unreadable label can make a sparse graph hard to follow.

## Featured comparisons

Pairs are **Standard / Studio**. The panels have the same node, visible edge and
edge-label counts. Fitted size is for node text; zoom may still be necessary.

| Diagram | Standard (fitted text) | Studio (fitted text) | Label risks | Heading hits | Tight turns | Wire length |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [KidsMealToys deployment](#deployment) | 1212 x 3442 (2.6px) | 2092 x 945 (6.6px) | 0 / 0 | 2 / 0 | 0 / 0 | 9860 / 6976 |
| [Data platform](#data) | 644 x 1695 (5.3px) | 1172 x 587 (11.7px) | 0 / 0 | 2 / 0 | 0 / 0 | 2183 / 2277 |
| [OAuth2 / OIDC with Backend-for-Frontend](#oauth2-oidc-bff) | 1997 x 1293 (6.9px) | 1174 x 844 (10.7px) | 2 / 0 | 0 / 0 | 0 / 0 | 9557 / 4062 |
| [Kubernetes Production Request Lifecycle](#k8s-request-lifecycle) | 2564 x 846 (5.4px) | 1217 x 837 (10.8px) | 0 / 0 | 2 / 0 | 0 / 0 | 4083 / 4245 |
| [Optimizing Compiler & Diagnostics Pipeline](#compiler-pipeline-diagnostics) | 3672 x 480 (3.7px) | 1279 x 741 (10.8px) | 0 / 0 | 0 / 0 | 0 / 0 | 11501 / 4325 |
| [Multi-Producer Multi-Consumer Event Broker](#event-broker-fanout-fanin) | 1411 x 895 (9.8px) | 934 x 806 (11.2px) | 0 / 0 | 2 / 0 | 0 / 0 | 5674 / 4619 |
| [Raft Consensus & Log Replication](#raft-consensus) | 1658 x 1379 (6.6px) | 1349 x 850 (10.2px) | 4 / 0 | 1 / 0 | 0 / 0 | 6332 / 5449 |
| [Mixed-Direction Manufacturing & QA Loop](#mixed-direction-subgraphs) | 1574 x 1259 (7.2px) | 741 x 945 (9.6px) | 0 / 0 | 1 / 0 | 0 / 0 | 4042 / 2375 |
| **Total** | | | **6 / 0** | **10 / 0** | **0 / 0** | **53232 / 34328** |

Both sides use the same browser measurements before fitting. A **label risk** is an
edge label with no matching path or another path within six units of its box
(76 labels per side). **Heading hits** count heading boxes touched by a wire.
**Tight turns** count paths turning at least 60 degrees across two adjacent spans
of about eight units each, including bends inside a single curve. **Wire length**
sums path lengths in SVG units, including each traversal of a shared stem.

## Studio routing checks

| Diagram | Crossing pairs | Backtracks | Opposing ports | Group intrusions | Sharp joins |
| --- | ---: | ---: | ---: | ---: | ---: |
| [KidsMealToys deployment](#deployment) | 3 | 0 | 0 | 0 | 0 |
| [Data platform](#data) | 1 | 0 | 0 | 0 | 0 |
| [OAuth2 / OIDC with Backend-for-Frontend](#oauth2-oidc-bff) | 1 | 0 | 0 | 0 | 0 |
| [Kubernetes Production Request Lifecycle](#k8s-request-lifecycle) | 7 | 0 | 0 | 0 | 0 |
| [Optimizing Compiler & Diagnostics Pipeline](#compiler-pipeline-diagnostics) | 0 | 0 | 0 | 0 | 0 |
| [Multi-Producer Multi-Consumer Event Broker](#event-broker-fanout-fanin) | 0 | 0 | 0 | 0 | 0 |
| [Raft Consensus & Log Replication](#raft-consensus) | 7 | 0 | 0 | 0 | 0 |
| [Mixed-Direction Manufacturing & QA Loop](#mixed-direction-subgraphs) | 0 | 0 | 0 | 0 | 0 |

Crossings count pairs of sampled curves, not distinct intersection points.
Backtracks count directed solid backbone edges returning to an earlier section
or reversing by more than one node font size within a common flow direction. Feedback
and row wraps into later sections are not reversals. Opposing ports count
arrivals and departures less than ten units apart at the same entity.
Intrusions count wires entering unrelated declared groups. Sharp joins measure
tangent discontinuities, not curvature. These are diagnostics, not a combined
score: trace the main path, check grouping and read each return label in context.

## KidsMealToys deployment
<a id="deployment"></a>

24-node production deployment flow with 5 declared boundaries and cross-stage feedback.

![KidsMealToys deployment: Standard Mermaid vs. Mermaid Studio](./deployment.png)

## Data platform
<a id="data"></a>

Nested ingestion, batch compute, quality gate, and serving pipeline with alert loops.

![Data platform: Standard Mermaid vs. Mermaid Studio](./data.png)

## OAuth2 / OIDC with Backend-for-Frontend
<a id="oauth2-oidc-bff"></a>

Bidirectional multi-subgraph auth flow with PKCE, token exchange, and refresh loops.

![OAuth2 / OIDC with Backend-for-Frontend: Standard Mermaid vs. Mermaid Studio](./oauth2-oidc-bff.png)

## Kubernetes Production Request Lifecycle
<a id="k8s-request-lifecycle"></a>

Nested cluster/namespace/pod boundaries with telemetry and managed data tier.

![Kubernetes Production Request Lifecycle: Standard Mermaid vs. Mermaid Studio](./k8s-request-lifecycle.png)

## Optimizing Compiler & Diagnostics Pipeline
<a id="compiler-pipeline-diagnostics"></a>

Multi-stage LR pipeline with optimization loop and cross-stage diagnostic sink.

![Optimizing Compiler & Diagnostics Pipeline: Standard Mermaid vs. Mermaid Studio](./compiler-pipeline-diagnostics.png)

## Multi-Producer Multi-Consumer Event Broker
<a id="event-broker-fanout-fanin"></a>

High fan-in and fan-out messaging backbone with dead-letter queue and replay loop.

![Multi-Producer Multi-Consumer Event Broker: Standard Mermaid vs. Mermaid Studio](./event-broker-fanout-fanin.png)

## Raft Consensus & Log Replication
<a id="raft-consensus"></a>

Cyclic node state machine, quorum commit loop, and client redirection.

![Raft Consensus & Log Replication: Standard Mermaid vs. Mermaid Studio](./raft-consensus.png)

## Mixed-Direction Manufacturing & QA Loop
<a id="mixed-direction-subgraphs"></a>

Explicit LR, RL, and TB subgraph directions preserved with rework feedback.

![Mixed-Direction Manufacturing & QA Loop: Standard Mermaid vs. Mermaid Studio](./mixed-direction-subgraphs.png)
