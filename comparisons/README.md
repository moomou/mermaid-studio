# Side-by-Side Comparisons: Standard Mermaid vs. Mermaid Studio

Every image below renders **identical Mermaid source** in equal side-by-side panels
(left: Standard Mermaid, right: Mermaid Studio). Regenerate at any time with:

```sh
npm run compare
```

| Diagram | Standard Mermaid (fitted label) | Mermaid Studio (fitted label) | Edge Crossings | Group Intrusions | Sharp Joins |
| --- | ---: | ---: | ---: | ---: | ---: |
| [KidsMealToys deployment](#deployment) | 1212 x 3442 (2.6px) | 1510 x 1630 (5.6px) | 4 | 0 | 0 |
| [Data platform](#data) | 644 x 1695 (5.3px) | 1172 x 587 (11.7px) | 1 | 0 | 0 |
| [OAuth2 / OIDC with Backend-for-Frontend](#oauth2-oidc-bff) | 1997 x 1293 (6.9px) | 880 x 903 (10px) | 3 | 0 | 0 |
| [Kubernetes Production Request Lifecycle](#k8s-request-lifecycle) | 2564 x 846 (5.4px) | 1217 x 873 (10.4px) | 9 | 0 | 0 |
| [Optimizing Compiler & Diagnostics Pipeline](#compiler-pipeline-diagnostics) | 3672 x 480 (3.7px) | 1279 x 741 (10.8px) | 0 | 0 | 0 |
| [Multi-Producer Multi-Consumer Event Broker](#event-broker-fanout-fanin) | 1411 x 895 (9.8px) | 955 x 806 (11.2px) | 1 | 0 | 0 |
| [Raft Consensus & Log Replication](#raft-consensus) | 1658 x 1379 (6.6px) | 1365 x 850 (10.1px) | 8 | 0 | 0 |
| [Mixed-Direction Manufacturing & QA Loop](#mixed-direction-subgraphs) | 1574 x 1259 (7.2px) | 741 x 981 (9.2px) | 0 | 0 | 0 |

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
