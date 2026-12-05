export interface ShowcaseCase {
  id: string;
  title: string;
  summary: string;
  source: string;
}

export const showcaseCases: ShowcaseCase[] = [
  {
    id: 'oauth2-oidc-bff',
    title: 'OAuth2 / OIDC with Backend-for-Frontend',
    summary: 'Bidirectional multi-subgraph auth flow with PKCE, token exchange, and refresh loops',
    source: `---
title: OAuth2 / OIDC with Backend-for-Frontend (BFF)
---
flowchart TB
  subgraph browser["User Browser"]
    spa[Single Page App]
    cookie[HttpOnly Session Cookie]
    spa --> cookie
  end

  subgraph bff["Backend-for-Frontend"]
    login[Login Handler<br/>PKCE Challenge]
    callback[OAuth Callback<br/>State Verification]
    proxy[Authenticated API Proxy]
    refresh[Token Refresh Manager]
    sess[(Encrypted Session Store)]
    login --> sess
    callback --> sess
    proxy --> sess
    proxy --> refresh
    refresh --> sess
  end

  subgraph idp["Identity Provider (OIDC)"]
    authorize[Authorization Endpoint]
    mfa{MFA / Consent<br/>Required?}
    token_ep[Token Endpoint<br/>PKCE Verify]
    jwks[JWKS Public Keys]
    authorize --> mfa
    mfa -->|Verified| callback
    token_ep -. Verify signature .-> jwks
  end

  subgraph apis["Downstream Resource APIs"]
    gateway[Resource Gateway]
    billing[Billing API]
    profile[Profile API]
    gateway --> billing
    gateway --> profile
  end

  spa -->|1. Start login| login
  login -->|2. Redirect + PKCE| authorize
  callback -->|3. Exchange code| token_ep
  token_ep -->|4. ID + Access + Refresh tokens| callback
  callback -->|5. Set cookie| cookie
  spa -->|6. API call + cookie| proxy
  proxy -->|7. Bearer Access Token| gateway
  refresh -->|Refresh grant| token_ep
  gateway -. 401 Expired .-> refresh
`,
  },
  {
    id: 'k8s-request-lifecycle',
    title: 'Kubernetes Production Request Lifecycle',
    summary: 'Nested cluster/namespace/pod boundaries with telemetry and managed data tier',
    source: `---
title: Kubernetes Production Request Lifecycle
---
flowchart LR
  user([End User]) --> dns[Route53 DNS]
  dns --> lb[Cloud Load Balancer]

  subgraph cluster["Kubernetes Cluster (prod-us-east)"]
    subgraph ingress_ns["Ingress Namespace"]
      ing[NGINX Ingress<br/>TLS Termination]
      rl[Rate Limiter]
      ing --> rl
    end

    subgraph app_ns["Application Namespace"]
      svc[ClusterIP Service]
      subgraph pod1["API Pod 1"]
        envoy1[Envoy Sidecar] --> app1[App Container]
      end
      subgraph pod2["API Pod 2"]
        envoy2[Envoy Sidecar] --> app2[App Container]
      end
      svc --> envoy1
      svc --> envoy2
    end

    subgraph obs_ns["Observability"]
      prom[(Prometheus)]
      jaeger[(Jaeger Tracing)]
    end

    rl --> svc
    envoy1 -. Metrics .-> prom
    envoy2 -. Metrics .-> prom
    envoy1 -. Spans .-> jaeger
    envoy2 -. Spans .-> jaeger
  end

  subgraph stateful["Managed Data Tier"]
    pg_p[(Postgres Primary)]
    pg_r[(Postgres Read Replica)]
    cache[(ElastiCache Redis)]
    pg_p -->|Streaming WAL| pg_r
  end

  lb --> ing
  app1 --> cache
  app2 --> cache
  app1 -->|Writes| pg_p
  app2 -->|Reads| pg_r
`,
  },
  {
    id: 'compiler-pipeline-diagnostics',
    title: 'Optimizing Compiler & Diagnostics Pipeline',
    summary: 'Multi-stage LR pipeline with optimization loop and cross-stage diagnostic sink',
    source: `---
title: Optimizing Compiler & Diagnostics Pipeline
---
flowchart LR
  src[/Source Files/]

  subgraph frontend["Compiler Frontend"]
    lex[Lexer / Tokenizer]
    parse[Recursive Descent Parser]
    ast[AST Builder]
    sema[Name Resolution &<br/>Type Checker]
    src --> lex --> parse --> ast --> sema
  end

  subgraph middle["IR & Optimization Loop"]
    lower[Lower to SSA IR]
    cfg[CFG & Dominator Analysis]
    opt[Optimization Passes<br/>Inline / DCE / LICM]
    fixed{Fixed point<br/>or max iter?}
    sema --> lower --> cfg --> opt --> fixed
    fixed -->|More passes| opt
  end

  subgraph backend["Code Generation"]
    isel[Instruction Selection]
    regalloc[Graph-Coloring<br/>Register Allocator]
    emit[Object File Emitter]
    link[Linker]
    bin([Executable Binary])
    fixed -->|Converged| isel --> regalloc --> emit --> link --> bin
  end

  diag[(Diagnostics &<br/>Error Reporter)]
  lex -. Syntax errors .-> diag
  parse -. Parse errors .-> diag
  sema -. Type errors .-> diag
  opt -. Warnings .-> diag
  link -. Undefined symbols .-> diag
`,
  },
  {
    id: 'event-broker-fanout-fanin',
    title: 'Multi-Producer Multi-Consumer Event Broker',
    summary: 'High fan-in and fan-out messaging backbone with dead-letter queue and replay loop',
    source: `---
title: Multi-Producer Multi-Consumer Event Broker
---
flowchart TB
  subgraph producers["Event Producers"]
    p1[Checkout App]
    p2[Mobile Telemetry]
    p3[Billing Cron]
    p4[Warehouse Scanner]
    p5[Partner Webhook]
  end

  subgraph broker["Streaming Backbone"]
    ingress[Schema Registry &<br/>Validation Proxy]
    kafka{{Kafka Partitioned Topics}}
    ingress --> kafka
  end

  subgraph consumers["Consumer Groups"]
    c1[Real-Time Fraud]
    c2[Email & Push]
    c3[Search Indexer]
    c4[Data Warehouse Sink]
    c5[Billing Ledger]
  end

  dlq[(Dead Letter Topic)]
  ops[Replay & Alerting Tool]

  p1 -->|orders.v2| ingress
  p2 -->|clicks.v1| ingress
  p3 -->|invoices.v1| ingress
  p4 -->|shipments.v2| ingress
  p5 -->|external.v1| ingress

  kafka -->|orders| c1
  kafka -->|alerts| c2
  kafka -->|catalog| c3
  kafka -->|all topics| c4
  kafka -->|invoices| c5

  c1 -. Poison pill .-> dlq
  c2 -. Delivery error .-> dlq
  c3 -. Index timeout .-> dlq
  c5 -. Schema error .-> dlq
  dlq --> ops
  ops -. Replay events .-> kafka
`,
  },
  {
    id: 'raft-consensus',
    title: 'Raft Consensus & Log Replication',
    summary: 'Cyclic node state machine, quorum commit loop, and client redirection',
    source: `---
title: Raft Consensus & Log Replication
---
flowchart TB
  client([Client Request])

  subgraph states["Node Role State Machine"]
    follower[Follower<br/>Passive replication]
    candidate[Candidate<br/>Requesting votes]
    leader[Leader<br/>Handles writes & log]
    follower -->|Election timeout| candidate
    candidate -->|Split vote / timeout| candidate
    candidate -->|Quorum votes received| leader
    candidate -->|Higher term discovered| follower
    leader -->|Higher term discovered| follower
    follower -. Heartbeat reset .-> follower
  end

  subgraph replication["Log Replication & Commit"]
    append[Append to local log]
    broadcast[Send AppendEntries RPC<br/>to all peers]
    quorum{Majority<br/>acknowledged?}
    commit[Advance commitIndex<br/>apply to state machine]
    retry[Decrement nextIndex<br/>retry log sync]
    append --> broadcast --> quorum
    quorum -->|Yes| commit
    quorum -->|No / Log mismatch| retry
    retry --> broadcast
  end

  subgraph storage["Durable State"]
    wal[(Write-Ahead Log)]
    snap[(Snapshots)]
    fsm[(Key-Value State Machine)]
    append --> wal
    commit --> fsm
    fsm -. Compact log .-> snap
  end

  client -->|Write command| leader
  client -. Sent to follower .-> follower
  follower -. Redirect to leader .-> client
  leader --> append
  commit -->|Ack response| client
  leader -. Periodic heartbeat .-> follower
`,
  },
  {
    id: 'mixed-direction-subgraphs',
    title: 'Mixed-Direction Manufacturing & QA Loop',
    summary: 'Explicit LR, RL, and TB subgraph directions preserved with rework feedback',
    source: `---
title: Mixed-Direction Manufacturing & QA Loop
---
flowchart TB
  subgraph intake["1. Order Intake (LR)"]
    direction LR
    po[Purchase Order] --> bom[BOM Explosion] --> sched[Schedule Slot]
  end

  subgraph fab["2. Fabrication Line (LR)"]
    direction LR
    cut[CNC Cut] --> weld[Robotic Weld] --> coat[Powder Coat] --> cure[Thermal Cure]
  end

  subgraph qa["3. Reverse Inspection Belt (RL)"]
    direction RL
    pack[Final Pack] --> label[Serial Barcode] --> test[Stress Test] --> inspect[Optical Scan]
  end

  subgraph rework["4. Rework & Scrap"]
    triage{Repairable?}
    fix[Manual Rework Bench]
    scrap[Scrap Recycling]
    triage -->|Yes| fix
    triage -->|No| scrap
  end

  intake --> fab
  cure --> inspect
  test -->|Defect found| triage
  fix -. Re-enter line .-> weld
  pack --> ship([Dispatch to Warehouse])
`,
  },
];
