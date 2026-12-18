# KubeTrim: Kubernetes rightsizing and cost advisor

> Find the cluster capacity you pay for but never use, see what it costs, and download corrected manifests.

Built with **MongoDB · Express · React · Node.js**.

![CI](https://github.com/<your-username>/kubetrim/actions/workflows/ci.yml/badge.svg)

![Demo](docs/demo.gif)

---

## 1. The problem

Every app on Kubernetes declares how much CPU and memory to **reserve** (its _requests_). The scheduler holds that
capacity back for the app whether it is used or not, so reservations, not usage, decide how many servers you pay for.

Engineers rarely know the right numbers, so they guess high "to be safe" and never revisit them. CAST AI's
[2026 State of Kubernetes Optimization report](https://cast.ai/blog/2026-state-of-kubernetes-resource-optimization-cpu-at-8-memory-at-20-and-getting-worse/),
based on tens of thousands of production clusters, found **average CPU utilization of 8% and memory of 20%**, and the
figures are getting worse year on year. The opposite mistake also happens: some apps reserve too little and get
**OOM-killed** or throttled under load.

The habit continues because nobody can easily see _reserved vs. actually used_ side by side, priced in money, with a
safe fix ready to apply.

## 2. The solution

KubeTrim takes two inputs, **manifests** (what is reserved) and **usage metrics** (what is used), and:

1. **Analyses every container**, labelling it _oversized_, _at risk_, _no requests_, _right-sized_ or _no data_.
2. **Recommends requests and limits** from real usage percentiles plus safety headroom.
3. **Prices the gap** per workload and per namespace, as monthly reserved cost before and after.
4. **Simulates node count** by bin-packing pods onto each node type: "12 nodes today, 7 after".
5. **Writes corrected YAML** that changes only the `resources` fields and keeps comments, with a reviewable diff.

## 3. Features

| Area      | What you get                                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------------------------------- |
| Auth      | Register / log in (JWT), per-user clusters, ownership enforced on every route                                               |
| Ingestion | Multi-file, multi-document YAML upload; CSV/JSON metrics upload (Prometheus units accepted); one-click demo dataset         |
| Analysis  | p95/p99-based recommendations, 10 diagnostic flags (OOM risk, throttling, eviction risk…), confidence levels, saved history |
| Cost      | Provider price models (AWS/GCP/Azure, overridable), monthly cost per workload/namespace, savings %                          |
| Charts    | Hourly usage per container with current vs. recommended request/limit lines                                                 |
| Simulator | 2-D first-fit-decreasing packing across 5 node types per provider, DaemonSet overhead, theoretical lower bound              |
| Export    | Minimal-diff YAML patching, status filters, side-by-side diff viewer, single-file download                                  |

## 4. Tech stack

- **Frontend:** React 19, React Router, Recharts, `diff`, Vite
- **Backend:** Node.js, Express 5, Zod (validation), Multer (uploads), JSON Web Tokens, bcrypt, Helmet, express-rate-limit
- **Database:** MongoDB 7 via Mongoose, using a **time-series collection** and **`$percentile`** aggregation
- **YAML:** `yaml` (document-model editing that keeps comments)
- **Testing:** Jest, Supertest, mongodb-memory-server, Vitest
- **Quality:** ESLint (incl. React hooks rules), Prettier, GitHub Actions CI (lint, tests on a real MongoDB 7, build)

## 5. Architecture

```mermaid
flowchart LR
  subgraph Client [React client]
    UI[Pages and panels] --> API[api/client.js<br/>axios + error normaliser]
  end
  API -->|REST /api| R[Express routes<br/>auth · validate · upload]
  R --> C[Controllers] --> S[Services]
  S --> P[Parsers<br/>manifests · metrics]
  S --> E[Engine: pure functions<br/>recommender · costModel<br/>binpack · yamlPatcher]
  S --> M[(MongoDB 7)]
  M --- U[users]
  M --- CL[clusters<br/>+ raw manifests]
  M --- W[workloads]
  M --- TS[metrics<br/>time-series collection]
  M --- A[analyses<br/>snapshots]
```

```
kubetrim/
├── .github/workflows/ci.yml   lint, tests on MongoDB 7, build
├── client/                  React app
│   └── src/
│       ├── api/client.js        axios instance, auth header, error normalisation
│       ├── context/             AuthContext (session restore, logout on 401)
│       ├── hooks/useApi.js      data fetching that ignores stale responses
│       ├── components/          Overview, Workloads, WorkloadDetail (drawer), UsageChart, Simulator, Export (diff), Data panels
│       └── pages/               Auth, Clusters, Cluster
└── server/
    ├── src/
    │   ├── routes/ → controllers/ → services/ → models/      request flow
    │   ├── engine/              pure, unit-tested business logic (no I/O)
    │   ├── parsers/             YAML manifest + CSV/JSON metrics parsing and validation
    │   ├── middleware/          auth, zod validation, uploads, central error handler
    │   ├── seed/                deterministic demo cluster generator
    │   └── utils/               Kubernetes quantity parsing ("500m", "1Gi"), stats, ApiError
    ├── scripts/                 seedDemo.js, exportPrometheus.js
    └── tests/                   unit/ (engine, parsers) and integration/ (full API on MongoDB 7)
```

### Key design decisions

**Requests vs. usage, CPU vs. memory.** CPU is _compressible_ (going over only slows a container), so its request is
sized from **p95 × 1.15**. Memory is _not_ (going over gets the pod evicted or OOM-killed), so its request uses
**p99 × 1.2** and its limit **max × 1.25**. KubeTrim never _adds_ a CPU limit, because CPU limits cause throttling; it
only resizes ones that already exist.

**Statistics in the database.** Usage samples live in a MongoDB **time-series collection** (bucketed and compressed by
`meta`). Per-container percentiles come from one `$group` stage using `$percentile` (MongoDB 7.0+, approximate method),
so raw samples never leave the database. On older MongoDB the service falls back to computing them in Node, and an
integration test checks that both agree within 3%.

**Engine is pure.** Everything under `server/src/engine` is plain functions with no database or HTTP access. That keeps
the core logic easy to test (most of the unit tests target it) and lets services stay thin.

**Bin packing.** Each replica becomes an item sized by its summed requests. Items are sorted by _dominant share_ (the
larger of cpu/nodeCpu and mem/nodeMem) and placed first-fit on whichever node has room in **both** dimensions. DaemonSet
requests are subtracted from every node's capacity first. Bin packing is NP-hard, so the UI also shows the lower bound
`ceil(max(Σcpu/cap, Σmem/cap))` to make any gap from optimal visible.

**Minimal-diff YAML.** The patcher edits the YAML _document model_ (comments survive) and only re-serialises documents
it actually changed; every other document is copied byte-for-byte from the original upload.

**Errors.** Every error, whether from Zod, Mongoose, Multer, JWT, a duplicate key or `ApiError`, goes through one handler that
returns `{ error: { message, details? } }` with the right status code. Manifest uploads are parsed _before_ anything is
deleted, so a bad upload never leaves a cluster half-updated.

## 6. Setup

**Prerequisites:** Node.js 18+ and MongoDB **7.0+** (local install, Atlas, or `docker compose up -d`).

```bash
git clone https://github.com/<your-username>/kubetrim.git
cd kubetrim
npm install            # root helper (concurrently)
npm run install:all    # server + client dependencies

cp server/.env.example server/.env    # set MONGO_URI / JWT_SECRET if needed
docker compose up -d                  # optional: starts MongoDB 7 on :27017
```

## 7. Running

```bash
npm run seed   # optional: creates demo@kubetrim.dev / demo12345 with an analysed demo cluster
npm run dev    # API on http://localhost:5000, web app on http://localhost:5173
```

Or create an account in the app, create a cluster, open **Data → Load demo cluster**.

**Analysing a real cluster:** export a week of usage from Prometheus, then upload it along with your manifests:

```bash
node server/scripts/exportPrometheus.js --url http://localhost:9090 --days 7 --step 5m > metrics.csv
```

### API reference

All routes except auth require `Authorization: Bearer <token>`.

| Method               | Route                                                            | Purpose                                                                |
| -------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------- |
| POST                 | `/api/auth/register`, `/api/auth/login`                          | Create account / log in → `{ user, token }`                            |
| GET                  | `/api/auth/me`                                                   | Current user                                                           |
| GET / POST           | `/api/clusters`                                                  | List / create clusters                                                 |
| GET / PATCH / DELETE | `/api/clusters/:id`                                              | Read / update (name, provider, price overrides) / delete with all data |
| POST                 | `/api/clusters/:id/manifests`                                    | Upload YAML (`files`, multipart, up to 20)                             |
| POST                 | `/api/clusters/:id/metrics`                                      | Upload CSV/JSON (`file`, multipart)                                    |
| POST                 | `/api/clusters/:id/demo`                                         | Load the demo dataset                                                  |
| GET                  | `/api/clusters/:id/workloads`                                    | Parsed workloads                                                       |
| POST                 | `/api/clusters/:id/analyses`                                     | Run analysis (optional headroom overrides)                             |
| GET                  | `/api/clusters/:id/analyses[/latest\|/:analysisId]`              | History / latest / one                                                 |
| GET                  | `/api/clusters/:id/usage?workload=ns/name&bucket=hour`           | Usage time series for charts                                           |
| POST                 | `/api/clusters/:id/simulate`                                     | Node packing comparison                                                |
| GET                  | `/api/clusters/:id/export[/download]?statuses=at-risk,oversized` | Patched YAML preview / download                                        |

## 8. Screenshots

|                                                 |                                                             |
| ----------------------------------------------- | ----------------------------------------------------------- |
| ![Login](docs/screenshots/01-login.png)         | ![Clusters](docs/screenshots/02-clusters.png)               |
| ![Workloads](docs/screenshots/04-workloads.png) | ![Workload detail](docs/screenshots/05-workload-detail.png) |
| ![Simulator](docs/screenshots/06-simulator.png) | ![Export diff](docs/screenshots/07-export-diff.png)         |
| ![Overview](docs/screenshots/03-overview.png)   | ![Data](docs/screenshots/08-data.png)                       |

**Demo video:** [docs/demo.mp4](docs/demo.mp4), a 36-second walkthrough: login → overview → at-risk and oversized
workloads → node simulator → YAML diff → data upload.

<!-- Optional: add a narrated walkthrough (Loom / YouTube) explaining the design decisions. -->

## 9. Testing

```bash
npm test --prefix server                     # unit + integration (downloads MongoDB 7 on first run)
TEST_MONGO_URI=mongodb://127.0.0.1:27017 \
  npm test --prefix server                   # same, but against an existing MongoDB (e.g. docker compose)
cd server && npx jest tests/unit             # unit only, no database needed
npm test --prefix client                     # client helpers
npm run lint && npm run format:check         # ESLint + Prettier
```

Every push runs `.github/workflows/ci.yml`: lint, formatting, server tests against a MongoDB 7 service container,
client tests and a production build.

| Suite                     | Covers                                                                                                                                                                                                                                                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `units.test.js`           | Kubernetes quantity parsing/formatting: `500m`, `1Gi`, `1G`, invalid units, round trips                                                                                                                                                                                |
| `manifestParser.test.js`  | Every workload kind's container path, `kind: List`, defaults, duplicates, YAML syntax errors with line numbers                                                                                                                                                         |
| `metricsParser.test.js`   | CSV/JSON, Prometheus units, timestamp formats, partial vs. mostly-invalid files                                                                                                                                                                                        |
| `recommender.test.js`     | Percentile math, each flag, status priority, minimums, headroom, no-data and low-confidence cases                                                                                                                                                                      |
| `binpack.test.js`         | 2-D constraints, FFD ordering, oversized pods, DaemonSet overhead, lower bound; plus edge cases added with Code0: zero replicas, exact-fit boundaries, DaemonSet leaving zero capacity, CPU-heavy + memory-heavy pairing, a non-optimal FFD case, multi-container pods |
| `yamlPatcher.test.js`     | Comment preservation, byte-identical untouched documents, creating `resources`, re-parse check                                                                                                                                                                         |
| `schemas.test.js`         | Request validation: defaults, strict updates, status lists, email normalisation                                                                                                                                                                                        |
| `demoPipeline.test.js`    | Whole engine on the demo data: each showcase workload lands in its intended status                                                                                                                                                                                     |
| `integration/api.test.js` | Auth, ownership (404 for other users), uploads and rollback safety, full analysis → usage → simulate → export → delete, and **`$percentile` vs. reference**                                                                                                            |

### Bugs found and fixed during development

- **Inflated lower bound:** pods too large for any node were counted in the simulator's theoretical minimum, so it
  could exceed the actual node count. The bound now only counts pods that can be placed.
- **Stack overflow on large uploads:** `Math.min(...timestamps)` throws for very large arrays; replaced with a loop.
- **Pod-name parsing:** stripping suffixes in sequence turned `my-cache-0` into `my`; now exactly one pattern applies.
- **Time-series race:** an insert before the collection existed would create a _regular_ collection; startup now waits
  for `Metric.init()`.
- **Noisy diffs:** re-serialising whole files reformatted untouched documents; untouched documents are now copied verbatim.
- **Rename reset the provider:** the update schema was `createCluster.partial()`, and the `provider` default survived
  `.partial()`, so renaming a GCP cluster silently switched it to AWS (and an empty PATCH passed validation). The update
  schema is now defined separately and is strict; covered by a regression test.
- **Stale responses:** switching filters or workloads quickly could let a slow, older request overwrite a newer one.
  A small `useApi` hook now ignores responses for requests that are no longer current (found via the React hooks linter).
- **Invisible character:** a literal byte-order-mark inside a regex (flagged by ESLint) was replaced with `\uFEFF`.

## 10. Known limitations

- **Costs are estimates** from approximate on-demand list prices (overridable per cluster); discounts, spot pricing and
  reserved instances are not modelled.
- **Requests, not bills.** Cost reflects reserved capacity; real savings appear only once the node count actually drops
  (see the simulator).
- **Workload matching by name.** Metrics join to manifests on `namespace/workload/container`. The Prometheus export script
  derives workload names from pod names with a heuristic that can mis-handle unusual naming.
- **Autoscalers are not modelled.** HPA/VPA interaction is out of scope; for HPA-managed workloads, CPU recommendations
  should be read with the HPA's target utilisation in mind.
- **DaemonSet cost is per node**, since the node count is unknown until simulated. GPU resources are ignored.
- **Bin packing is a heuristic** (FFD), and it ignores affinity, taints, topology spread and pod limits per node.
- **YAML formatting:** a _changed_ document is re-serialised by the YAML library, so spacing before inline comments in
  that document may be normalised.
- **Uploads are held in memory** (2 MB per manifest file, 40 MB for metrics).
- **Metric replacement is not transactional:** old samples are deleted before new ones are inserted, so a failure midway
  leaves a partial set (re-uploading fixes it).
- **Price overrides have an API but no UI yet** (`PATCH /api/clusters/:id` with `pricing`). A plan for the form is
  drafted (see Code0 task 5).

Found during the Code0 code review (task 1) and confirmed against the code; not yet fixed:

- **Failed metric uploads can leave stale summaries:** if an insert fails, `cluster.metricsSummary` keeps the previous
  upload's counts while the stored samples are partial.
- **Duplicate rows are double-counted:** overlapping exports inflate the sample count, which also raises the confidence
  rating.
- **Metrics parsing edge cases:** a JSON file containing `null` returns 500 instead of 400; JSON keys are not
  case-normalised (CSV headers are); compact dates such as `20240101` are read as Unix seconds; an invalid
  `cpu_millicores` value blocks a valid `cpu_cores` in the same row; one ragged CSV row fails the whole file; values in
  the wrong unit (bytes in `memory_mib`) are not caught by a plausibility check.
- **Low-confidence recommendations still count towards savings:** `LOW_CONFIDENCE` is informational and does not
  change a workload's status.
- **Approximate vs. exact percentiles:** MongoDB 7+ uses approximate `$percentile`; the pre-7.0 fallback is exact, so
  results near a threshold can differ by MongoDB version. The version check reads the server binary version, not the
  feature compatibility version, so a 7.0 server still running at FCV 6.0 would fail the aggregation.

### Planned improvements

From the Code0 review of the `$percentile` aggregation (task 2), in order of impact:

1. **Compute usage statistics once per upload** and store them, so analyses stop re-scanning every sample. This also
   removes the version-dependent percentile differences and the `$push` 16 MB limit in the fallback.
2. **Fall back automatically** when `$percentile` fails, instead of trusting the server version string.
3. **Move `pod` out of the time-series `meta` field** so buckets follow one container series and compress better.
4. **Sort samples by series and timestamp before inserting**, so buckets fill one series at a time.

## 11. AI development experience with Code0

**How the project was built.** The initial implementation was developed with AI assistance. I then used the Code0 VS
Code extension on the codebase to understand it, review it, test it and refactor it, and checked its output by running
the tests and build, and by reading the code it referred to. Code0 works agentically: it searches and reads the
relevant files, proposes a plan for larger changes (which needs approval before any code is written), and runs the
commands it is allowed to run. It was also explicit about what it had and hadn't checked, which made its output easy to
verify.

| #   | Task                                                                         | How Code0 helped                                                                                                                                                                                                                                                                                                                                       | What was verified independently                                                                                                                                                                                                                                                                                                | Outcome                                                                                                                                                                               |
| --- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Understanding:** trace a usage sample from CSV upload to recommendation    | Walked through `ingestService` → `metricsParser` → `metricsService` → `analysisService` → `recommender` with file and line references, summarised every formula and flag threshold, and listed 13 unhandled edge cases (data integrity, parsing, matching, statistics, recommendations), noting which ones were already handled.                       | Checked the reported edge cases against the code: e.g. `metricsParser.js:89` (`data.samples` on `null` JSON), header lowercasing only for CSV (line 98), and the `cpu === null` fallback that never triggers when the first column is `NaN` (line 48).                                                                         | Confirmed issues documented under **Known limitations**; the two highest-impact ones (stale summary after a failed upload, low-confidence savings) are next to fix.                   |
| 2   | **Database review:** `$percentile` aggregation on the time-series collection | Confirmed the pipeline is correct (the `meta.cluster` match reaches the index, `null`s are ignored, approximate mode keeps memory bounded) and found a real failure mode: the version check reads the binary version, not the FCV. Ranked performance fixes, biggest win first: compute stats once per upload, move `pod` out of `meta`, sort inserts. | Code0 said nothing tests the production `$percentile` path. That is not correct: `tests/integration/api.test.js` (_"MongoDB $percentile agrees with the reference implementation"_) runs the real aggregation on MongoDB 7 and compares it with `utils/stats.js` within 3%. Its scale estimates are untested (it ran nothing). | Correctness concerns documented; performance changes recorded under **Planned improvements**. No code changed.                                                                        |
| 3   | **Testing:** edge-case tests for `engine/binpack.js`                         | Delegated drafting to its test-writer helper, then re-derived every expected value from `binpack.js`, completed a test the helper's draft cut off, and added a `compareNodeTypes` case. Added 12 tests covering zero replicas, exact-fit boundaries (and one unit over), DaemonSet overhead, CPU/memory-heavy pairing and a non-optimal FFD case.      | Ran `npx jest tests/unit/binpack.test.js`: **20/20 passing** (8 existing + 12 new). The hand-worked FFD case checks out (CPU 500/400/400/300/200/200 on 1000m nodes → 3 nodes vs. a lower bound of 2).                                                                                                                         | No bug found in `binpack.js`. Two behaviours are now pinned by tests: an empty cluster still costs one node, and a DaemonSet using a node's full CPU makes that node type infeasible. |
| 4   | **Refactoring:** split `WorkloadsPanel.jsx`                                  | Moved the detail drawer into `WorkloadDetail.jsx` and the chart into `UsageChart.jsx` (with the helpers only they use: `COLORS`, `Delta`), left `WorkloadsPanel.jsx` with just the table and filters, and removed the now-unused imports.                                                                                                              | `vite build` succeeds and `vitest run` passes 4/4. Code0 pointed out that those tests don't render the drawer, so the drawer and charts need a manual check in the running app (open any workload; it should look and behave exactly as before).                                                                               | Same behaviour and styling, smaller components.                                                                                                                                       |
| 5   | **Feature planning:** pricing-override form on the cluster page              | Found that the server already supports `PATCH /api/clusters/:id` with `pricing` and the client already has `api.updateCluster`, so the change is client-only. Wrote a plan: a tested `validatePricing` helper that mirrors the server's zod rule (positive, ≤ 10), a form on the Data tab, and re-running the analysis after saving.                   | The plan's validation matches the server's existing rule in `validators/schemas.js` (positive, at most 10, strict), and `clusterService.update` already stores `pricing`. Code0 refused to start before the plan was approved in its panel, which kept unreviewed code out of the repo.                                        | Plan ready (`validatePricing` + `PricingForm`); implementation is the next step.                                                                                                      |

**Takeaways**

- Code0 was most useful for **reviewing and explaining** code: the edge-case list and the FCV issue were real problems
  that the existing tests did not catch.
- Its output still needed checking: it missed the existing integration test for `$percentile`, and its helper's test
  draft was truncated, which Code0 itself caught and fixed.
- The plan-then-approve flow for new features, plus its habit of stating what it had _not_ verified, made it clear
  which parts still needed checking by hand.
