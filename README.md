# Lomi Labs take-home: document extraction & review

PDFs come in, an LLM extracts the expected fields, and a reviewer checks every value against the exact line it came from. When a revised PDF arrives, reviews whose evidence didn't change carry over, and only the changed values go back to a human.

- [Live Demo](https://lomi.asrvd.dev)
- [Excalidraw](https://excalidraw.com/#json=-WCmaRakZvJYyxU_LZp7o,9UVjZucI6iGCl7D9wKgLmA)

[![Watch the walkthrough](https://www.loom.com/v1/videos/03aa00b3507a497bbecdb45f301a6061/thumbnail.gif)](https://www.loom.com/share/03aa00b3507a497bbecdb45f301a6061)

![Excalidraw Flowchart](./assets/excalidraw.png)

## Quick start

```sh
cp .env.example .env          # set ANTHROPIC_API_KEY
docker compose up --build
```

Then open **http://localhost:3000**.

On first start, compose runs the migrations and seeds **version 1** of the three fixtures (`doc-invoice-001`, `doc-lease-001`, `doc-report-001`). The worker picks them up, and they reach `extracted` within a few seconds.

**What to click first**

1. Open **Invoice — Meridian Office Supplies**. Approve a few values and **correct** one (for example the vendor name).
2. Click **Upload new version** and upload `fixtures/documents/invoice-001.v2.pdf`.
3. After it extracts, only `due_date` and `total_amount` are pending. They're marked *changed*, with their v1 value and review shown underneath. The other three are *carried over from v1*, and a corrected value carries its correction.
4. Open **Market report**. `median_household_income` is a **gap** ("Not stated in document"), not a guess.
5. Click the file icon on any value to jump to and highlight its source line in the PDF.

| Service | URL |
|---|---|
| Review UI | http://localhost:3000 |
| API | http://localhost:4000 (`GET /health`) |
| Postgres / Redis | `localhost:5432` / `localhost:6379` |

### Local development (without containers for the apps)

```sh
pnpm install
docker compose up -d postgres redis
cp .env.example .env              # localhost URLs, UPLOAD_DIR, ANTHROPIC_API_KEY
pnpm db:migrate && pnpm db:seed
pnpm dev                          # api + worker + web + package watchers via turbo
```

```sh
pnpm turbo build lint typecheck test
```

### Production deploy (Caddy)

Point an A record for `lomi.asrvd.dev` at a VM with Docker and ports 80/443 open, then:

```sh
cp .env.example .env    # set ANTHROPIC_API_KEY and POSTGRES_PASSWORD
docker compose -f docker-compose.prod.yml up -d --build
```

Caddy is the only service with published ports and gets a Let's Encrypt certificate for the host. It serves the UI at `https://lomi.asrvd.dev` and proxies `https://lomi.asrvd.dev/api/*` to the API with the `/api` prefix stripped. The UI and API share an origin, so CORS doesn't come into play. Override the host with `DOMAIN`.

`NEXT_PUBLIC_API_URL` is inlined into the client bundle by `next build`, so the compose file passes it as a **build arg** (`https://$DOMAIN/api`). If you change `DOMAIN`, rebuild `web`.

## Stack

| Layer | Choice |
|---|---|
| Monorepo | pnpm workspaces + Turborepo |
| API | Node.js, TypeScript, Express 5, multer |
| Worker | BullMQ on Redis |
| Database | Postgres via Prisma 7 (driver adapter `@prisma/adapter-pg`) |
| Extraction | `unpdf` for text, Anthropic Claude (`claude-haiku-5-5`, overridable via `ANTHROPIC_MODEL`) with structured JSON output |
| UI | Next.js, shadcn/ui, react-pdf |
| Validation | Zod (request bodies) |
| Tests | Vitest |

Haiku is enough for this task: every fixture extracts correctly at about 3k tokens and 3–4s per document, and the evidence check (below) doesn't rely on the model being careful.

## Monorepo layout

```
apps/
  api/          HTTP API: uploads, reads, reviews, retry
  worker/       BullMQ consumer: extraction, heartbeat, sweeper
  web/          Next.js review UI
packages/
  db/           Prisma schema, migrations, client, seed
  shared/       Types, Zod request schemas, field definitions, queue contract, value normaliser
  extraction/   Pure pipeline logic: PDF parsing, prompt, LLM call, evidence grounding, carry-over planning
  storage/      put/get file storage (local volume today, the seam for S3)
  ui/           shadcn components
  eslint-config, typescript-config
```

The dependencies point one way: `shared` ← `extraction` ← `worker`, and the apps sit on top of `db`, `storage` and `shared`.

**Why this split:**
- **`extraction` is pure**, with no Prisma and no BullMQ. Everything the brief tests hardest (grounding, gaps, the "unchanged" rule) is a plain function with unit tests and no database. The worker only orchestrates and writes.
- **The API and the worker are separate processes**, so a worker crash or restart never affects uploads or reviews.
- **`shared` holds the contracts** both sides must agree on: the queue name and job options, field definitions, the normaliser and the response types. That isn't theoretical: a real bug came from the API and the worker defining job options separately (see *Bugs found by testing*).
- **`storage` is its own package** because both the API (writes) and the worker (reads) need it, and it's the one place S3 would plug in.

Turbo wires `build → typecheck/test` through `dependsOn: ["^build"]`, so packages build before the apps that use them, and unchanged packages are cached.

## Schema

```
Document 1─* DocumentVersion 1─* ExtractedValue 1─* Review
                    └──────────* ExtractionRun
ExtractedValue.previousValueId → ExtractedValue   (same field, previous version)
Review.carriedFromReviewId     → Review           (the human review a carried copy came from)
```

- **`Document`**: identity only (type, title).
- **`DocumentVersion`**: one row per uploaded PDF. It holds `version` (unique per document), the file key and hash, **the parsed text of that version**, and the processing state: `status` (`queued | extracting | extracted | failed | superseded`), `error`, `attempts`, `heartbeatAt`. Evidence checks and the review UI for version N always use version N's own text, even after N+1 exists.
- **`ExtractedValue`**: one row per field per version (unique `(versionId, field)`). It stores the normalised `value` (`null` = gap), the `rawValue` as written, the verbatim `evidence`, `evidenceContext` (the normalised source line, used for carry-over), `gapReason`, `status` (`pending | approved | corrected | carried_over`), and `evidenceChanged`. Values are immutable: what the model extracted is never overwritten.
- **`Review`**: **append-only**. Every approve or correct is a new row, and the latest one is the current decision. A correction lives **beside** the extracted value (`correctedValue`), never replacing it, so the API returns both `value` and `finalValue`.
- **`ExtractionRun`**: one row per LLM attempt, with the prompt, prompt version, model, raw response, error and timings.

Two status fields mean different things: **`DocumentVersion.status` describes processing**, while "is this the current version?" is the highest version number (`isCurrent` in the API). A finished v1 stays `extracted` after v2 arrives. Only versions still in flight become `superseded`.

`ExtractedValue.status` is stored rather than recalculated on every read, and **only one function writes it**: in the same transaction as the review row it comes from, or inside carry-over.

## How extraction is coordinated

**Postgres is the system of record. Redis only says "go".** Everything a user can see (values, reviews, status, errors, runs) lives in Postgres. A Redis job only carries a `versionId`.

**Upload:** validate the PDF (magic bytes, size) → write the file (temp file plus rename) → **one transaction** creates the version as `queued` → enqueue with `jobId = versionId` → `202`. Enqueueing happens after the commit and is best-effort: if Redis is down, the upload still succeeds and the sweeper enqueues it later.

**Worker, per job:**
1. **Claim**: `UPDATE … SET status='extracting' WHERE id=? AND status IN ('queued','failed')`. If 0 rows match, someone else owns it, or it's done or superseded, so return.
2. **Heartbeat**: `heartbeatAt` is updated every 5s while working.
3. **Parse** once and store `parsedText`, reusing it on retries.
4. **LLM call**, with the `ExtractionRun` opened before the call and closed with the raw response or the error.
5. **Grounding** (below) turns each field into a value or a gap.
6. **One transaction**: `UPDATE … SET status='extracted' WHERE status='extracting'`. If 0 rows match, the version was superseded mid-flight, so discard everything. Otherwise insert the values and run carry-over.
7. **On error**: retryable errors go back to `queued` (keeping the last error for context) and BullMQ retries with backoff. Permanent ones (bad key, refusal, unreadable PDF, missing file) become `failed` with a readable reason, via `UnrecoverableError`.

**Sweeper** (on boot and every 10s): versions in `extracting` with a heartbeat older than 20s are reset to `queued` (their open runs are closed with an explanation). Then every `queued` version is enqueued. `jobId = versionId` makes that a no-op when the job already exists.

**How the failure cases play out (all tested by hand):**

| Failure | Result |
|---|---|
| `kill -9` on the worker during the LLM call | The heartbeat goes stale, the sweeper re-queues it, and it completes in about 30s with no duplicate values. |
| `FLUSHALL` with jobs waiting | The boot or periodic sweep rebuilds the queue from Postgres. |
| `FLUSHALL` in the middle of a job | The worker finishes and Postgres is correct. BullMQ logs "Missing key for job…" because its job record was deleted, which is harmless. |
| Redis down at upload | The upload still returns `202`, and the sweeper enqueues once Redis is back. |
| Postgres down | The API and worker return errors and nothing is enqueued. Nothing is half-written, because every state change is a single transaction. |
| Same version extracted twice (retry, recovery, double click) | The atomic claim, values written only together with the final status change, and the unique `(versionId, field)` constraint prevent duplicates. |

## Evidence grounding (the hallucination defence)

The model returns, per field, the value **as written** plus a verbatim quote. Then, in code:

1. The quote must be found in **this version's** parsed text. Matching ignores whitespace runs, case and typographic variants (curly quotes, dashes), and the stored evidence is sliced from the source text, not taken from the model's copy.
2. The value must appear inside its own quote (for numbers, the same number must, for example `2350` in `$2,350.00`).
3. The value is normalised **in code** by field type: dates to ISO, money to a 2-decimal string, percentages to percentage points, and numbers from text like "twenty-four (24)".

Any failure becomes a **gap** (`value: null`) with a specific reason. A missing field, an empty value or malformed output becomes a gap too, never a guess.

## Carry-over: what "unchanged" means

When version N finishes extracting, each field is compared with the same field in the **latest earlier version that actually finished extracting** (skipping superseded and failed ones).

**A field is unchanged when its source line and its value are both the same.** The source line is the full line(s) of text containing the evidence, whitespace-normalised. Comparing the model's quote directly doesn't work: the model trims quotes differently between runs (`INV-2025-0847` vs `Invoice Number: INV-2025-0847`). Comparing positions doesn't work either, because the text moves between versions (v2 adds a "REVISED" line and a paragraph).

| Field | Previous version reviewed? | Result |
|---|---|---|
| unchanged | yes | `carried_over`, with a copy of the latest review (approvals and corrections) |
| unchanged | no | `pending` (nothing to carry) |
| changed | either | `pending`, `changed: true`, previous value and review shown |
| new field | – | `pending`, no history |

The rule leans toward safety. A false "changed" costs a reviewer a few seconds, while a false "unchanged" would let an unreviewed value through. The decision logic (`planCarryOver`) is a pure, unit-tested function.

On the invoice fixtures, uploading v2 sends exactly `due_date` and `total_amount` back to review.

## Open decisions and what I chose

| Decision | Choice | Why |
|---|---|---|
| Correction model | **Beside the extracted value** (append-only reviews) | Keeps provenance: what the model said, and who changed it to what. |
| Approving a corrected value | **Confirms the value shown on screen** (keeps the correction) | Approving originally reverted silently to the extracted value, which threw away the reviewer's fix. To go back to the original value, correct it to that. |
| v2 arrives while v1 is still extracting | **Supersede**: v1 becomes `superseded` and its results are discarded | The client has replaced the file, so nobody should spend review time on v1. The final conditional update makes the race safe without locks. |
| Which versions can be reviewed | **Only the current one** (`409` otherwise; older versions are read-only in the UI) | Uploading a revision moves the review to it. |
| Storing parsed text vs parsing again | **Stored per version** | Evidence checks and the UI for version N must always match N's text. Parsing happens once. |
| Value status | **Stored**, written by a single function inside a transaction | Simple reads for lists and progress. Only two code paths ever change it. |
| Duplicate uploads | Same bytes as the **latest** version → `409`; same bytes as any document → `409` pointing to it | Stops double clicks and retries. Re-uploading an **older** version's file is allowed, as a revert. |
| UI updates | **Poll every 2s, only while something is queued or extracting** | Extraction takes seconds and there's one reviewer per document, so SSE or websockets would add infrastructure for no visible gain. |
| Percent corrections | Accept `3.9` or `3.9%`. Extraction still requires `%` in the source. | The UI context makes the reviewer's input unambiguous, while text in a document isn't. |
| LLM output | Strings with `""` meaning empty, instead of nullable fields | Claude limits how many nullable fields a schema can have. Empty strings are turned into `null` plus a reason in code. |

## Bugs found by testing

1. **A version stuck in `queued` forever after a worker crash.** The API and the worker set different BullMQ job options, and only the worker removed completed jobs. After a crash, BullMQ re-ran the stalled job, which did nothing and "completed", and stayed in Redis. When the sweeper re-queued the version, `add()` was silently ignored because a job with that ID still existed. **Fix:** a single set of job options in `@lomi/shared` with `removeOnComplete/removeOnFail`.
2. **Permanent errors retried 3 times.** A 401 was marked not retryable, but that flag was ignored. **Fix:** throw `UnrecoverableError`.
3. **`failed` showing between retries.** **Fix:** keep the version `queued` with the last error until the final attempt.
4. **Orphaned run rows after a crash.** **Fix:** the sweeper closes them with an explanation.
5. **A corrupt PDF crashed the detail page**, hiding the Retry button. **Fix:** handle viewer errors inside the viewer, with an error boundary.
6. **The API and worker crashed on a fresh Docker build.** Bundling workspace packages pulled `pg` (CommonJS) into an ESM bundle. **Fix:** import workspace packages normally instead of bundling them.

## Tests

`pnpm turbo test` runs the carry-over planner's unit tests (`packages/extraction/src/diff.test.ts`), the decision that's easiest to get subtly wrong:
- an unchanged field with a review carries that review over
- an unchanged field with no review stays pending
- a changed value goes back to review
- a changed source line goes back to review, even when the value is the same
- a field with no previous version gets no history

Grounding and normalisation were checked by hand against the fixtures (paraphrased quotes, values that appear twice, reformatted numbers, gaps, and date, money and percent formats), but don't have unit tests yet. They're pure functions, so they're the cheapest tests to add next.

Recovery behaviour (crash, `FLUSHALL`, supersede race, bad key, corrupt PDF, reviewing a stale version, Redis down at upload) was tested by hand against the full stack. The step after that would be integration tests against real Postgres and Redis (for example with Testcontainers).

## What I cut, and what I'd do next

- **Automated integration tests** for the crash, flush and supersede scenarios (tested by hand only).
- **Carry-over timing:** carry-over runs once, when the new version finishes. A review made on v1 after that point doesn't reach v2.
- **Line granularity:** if something else on the same line changes, the field is flagged as changed. That's safe but can be noisy, and a span-level comparison would fix it.
- **Duplicate quotes:** if a quote appears twice in a document, the first occurrence is used.
- **Document-type sanity check:** warn when a new version looks like a different document (for example a different invoice number).
- **Auth, multiple reviewers, audit of who reviewed what.**
- **Currency:** all fixtures are USD, so money is stored without a currency code.
- **Changes to the field list:** a field added later shows up as pending with no history, and a removed field stays only in older versions.

## At 10,000 documents

- **List and progress:** paginate, and keep per-version progress counts updated in the review transaction instead of counting on every request.
- **One sweeper:** today each worker replica sweeps (safe, but redundant). I'd use a single scheduled sweeper.
- **Storage:** S3 behind the existing `put`/`get` interface, possibly with content-hash keys to deduplicate files (optional).
- **Queues:** separate queues for slow work so it can't block simple extractions. Rate limiting and concurrency tuned to the LLM provider's limits.
- **Updates:** push events (SSE) instead of polling once many reviewers work at once.
- **Observability:** cost, latency and failure rate per `ExtractionRun`, with alerts.
- **Carry-over:** batch its writes, since today it writes one row at a time per field.

## How I worked with AI

I used Claude Code as my coding agent ([session logs](https://gist.github.com/asrvd/55417d1b8b98a281055d958aba7255c1)), and Claude chat for design discussion: schema, recovery strategy, the carry-over rule and trade-offs. I made the design decisions and the agent did most of the implementation, with each diff reviewed.
