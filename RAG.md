# Ailana RAG Pipeline

Retrieval-augmented guideline lookup for the Ailana voice agent. Fetches relevant Fannie Mae (and eventually Freddie Mac) guideline chunks from a pgvector database and injects them into the LLM prompt so Ailana can cite specific numbers, waiting periods, and thresholds instead of deflecting.

---

## Stack

| Layer | Technology |
|---|---|
| Vector store | PostgreSQL 16 + pgvector 0.8.5 (Docker: `pgvector/pgvector:pg16`) |
| Embedding model | OpenAI `text-embedding-3-small` — 1536 dims |
| Vector index | HNSW, cosine (`m=16, ef_construction=64`) |
| ORM | Prisma (root-level, not in `backend/`) |
| Agent integration | LiveKit Agents v1.6.4, `llmNode` override in `agent.ts` |

---

## Current state

| Item | Status |
|---|---|
| DB schema + HNSW index | Live |
| Fannie Mae Selling Guide ingested | 402 chunks, 73 sections, avg 527 tokens/chunk |
| Trigger gates | Active — 37 unit tests passing |
| Agent integration | Active in `agent.ts` |
| Section 0 (stage `'0'`) eligible | Yes — added alongside stages 1–4 |
| Shadow mode | Off (`RAG_SHADOW_MODE` not set → defaults to `false`) |
| Freddie Mac / FHA / VA / USDA | Not ingested — out-of-corpus questions hand off to LO |
| Golden-set evaluation / latency benchmark | Not run yet |
| GCP production deployment | Not done yet |

---

## Environment variables (`backend/.env`)

```bash
# Feature flags
RAG_ENABLED=true
RAG_SHADOW_MODE=false          # true = retrieve + log but do NOT inject (dark launch)

# Retrieval
RAG_TOP_K=3
RAG_MIN_SIMILARITY=0.35        # Calibrate against a golden set before tightening
RAG_MAX_CONTEXT_TOKENS=1200    # Cap on injected text — protects LLM latency

# Embedding
RAG_EMBED_MODEL=text-embedding-3-small
RAG_EMBED_DIMS=1536
RAG_EMBED_CACHE_SIZE=500

# Stages eligible for RAG
RAG_ELIGIBLE_STAGES=0,1,2,2.5,3,3A,3B,4,5
```

---

## File layout

```
backend/src/rag/
  config.ts              — all env vars and tunables in one place
  embeddings.ts          — OpenAI embedding wrapper + LRU cache + batch
  vector-search.ts       — pgvector cosine search + sibling chunk fetch
  rag-trigger.ts         — 3-gate trigger system (flag → stage → keyword/intent)
  retrieve-guidance.ts   — main orchestrator: trigger → search → format → log
  index.ts               — barrel re-export
  ingest/
    parse-pdf.ts         — PDF → per-page text
    clean.ts             — boilerplate removal, hyphenation fix, unicode normalise
    structure.ts         — heading detection, section tree per source
    chunker.ts           — section-aware chunking (target 500 tokens, max 800)
    qa-report.ts         — QA gate report (histogram, samples, needle test)
    ingest.ts            — orchestrator: parse → clean → structure → chunk → embed → store

backend/guidelines/
  fannie.pdf             — gitignored

backend/src/__tests__/
  rag-trigger.test.ts        — 37 pure unit tests (no DB, no API key)
  rag-retrieval.test.ts      — 11 integration tests (needs live DB + API key)
  rag-answer-quality.test.ts — LLM-as-judge end-to-end (needs live DB + API key, ~$0.04/run)
```

---

## npm scripts

```bash
npm run rag:ingest          # Full ingestion
npm run rag:ingest:dry      # Dry run — QA report only, no writes
npm run rag:qa              # Alias for dry run
```

The ingestion script (`ingest.ts`) is idempotent — re-running skips any chunk whose `contentHash` already has an embedding.

---

## How the trigger works

Three gates, cheapest first. All gates must pass before any embedding call is made.

**Gate 0 — Feature flag**
`RAG_ENABLED` env var. Off = skip everything.

**Gate 1 — Stage eligibility**
Only runs in stages `0, 1, 2, 2.5, 3, 3B, 4`. Stage 5 (escalation/LO handoff) is excluded.

**Gate 2 — Keyword + intent**
Two-tier keyword system:
- **Tier 1 (always fire):** Domain-specific terms that never appear in casual chat — `bankruptcy`, `chapter 7`, `foreclosure`, `fha`, `pmi`, `dti`, `debt-to-income`, `ltv`, `fannie`, `freddie`, `gift funds`, `buydown`, etc.
- **Tier 2 (need question intent):** Common words like `loan`, `payment`, `credit`, `income`, `rate` — only trigger if the message also contains a question signal (`?`, `what`, `how`, `can I`, `is it`, etc.)

Short messages (< 10 chars or < 2 words) are skipped before keyword matching.

**Gate 3 (post-retrieval) — Similarity threshold**
`RAG_MIN_SIMILARITY=0.35`. Chunks below this are filtered out. If nothing passes, context is not injected.

The trigger logic is in `rag-trigger.ts`. Run the unit tests to verify any changes:
```bash
npx tsx backend/src/__tests__/rag-trigger.test.ts
```

---

## How retrieval works (`retrieve-guidance.ts`)

1. `shouldTriggerRAG(userMessage, currentStage)` — runs the 3-gate check
2. `generateEmbedding("Fannie Mae Selling Guide\n\n" + userMessage)` — prefixed to align with how chunks were embedded
3. `vectorSearch(query, topK=3, minSimilarity=0.35)` — raw SQL against pgvector HNSW index; also fetches the adjacent sibling chunk (`chunkIndex + 1`) to capture exclusion clauses
4. Format into a `--- RETRIEVED GUIDELINE CONTEXT ---` block capped at `RAG_MAX_CONTEXT_TOKENS`
5. Log to `rag_queries` table (async, never blocks the turn)

If retrieval fails for any reason the conversation continues normally — the try/catch in `agent.ts` guarantees no crash.

---

## How agent integration works (`agent.ts`)

RAG runs at the top of `llmNode`, before any Section 0 routing or stage fast-paths:

```
llmNode called
  ↓
[RAG block] — retrieve context (non-blocking try/catch)
  ↓
Section 0 handoff check
  ↓
Stage fast-paths (stage 2 closing offer, verbal submit, etc.)
  ↓
[RAG inject] — if ragContext non-empty, insert as a chat message
  ↓
super.llmNode(chatCtx, ...)
```

RAG context is injected as a message with `id: 'lk.rag_context'`. At the end of each turn `onUserTurnCompleted` removes it by that ID, so it never accumulates in persistent chat history.

The interim pre-fetch fires on non-final STT transcripts: if the partial text matches a Tier 1 keyword, an embedding call starts immediately so the cache is warm by the time `llmNode` runs.

---

## Prompt rules (what the LLM is told)

All three stage prompts that cover RAG-eligible turns (`stage0-opening.ts`, the Section 0 variant in `stage1-greeting.ts`, `stage2-prequalification.ts`) include:

> **GUIDELINE CONTEXT OVERRIDE:** When a "RETRIEVED GUIDELINE CONTEXT" block is present, you MUST cite the specific numbers, waiting periods, percentages, and thresholds from it. Give the borrower a real, detailed answer — not a vague deflection. Only defer to the licensed advisor for final case-specific determinations.

SAFE ACT guardrails still apply and override everything: never quote rates, never calculate payments, never approve or disqualify.

---

## Database schema (key tables)

```
guideline_documents    — one row per ingested PDF version
  id, source, documentName, version, effectiveDate, isActive, supersededBy

guideline_chunks       — one row per chunk
  id, documentId, source, isActive
  chunkIndex, content, headingPath, sectionId, pageStart, pageEnd
  tokenCount, contentHash, chunkType, crossRefs, metadata
  embedding vector(1536), embeddingModel

rag_queries            — one row per RAG call (analytics / audit)
  id, sessionId, stage, query (sanitised)
  triggered, triggerReason, retrievedChunks (JSON)
  injected, topScore, cacheHit
  embeddingLatencyMs, searchLatencyMs, totalLatencyMs
```

The HNSW index on `guideline_chunks.embedding`:
```sql
CREATE INDEX idx_guideline_chunks_embedding_hnsw
  ON guideline_chunks USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
```

---

## Ingesting a new document

```bash
cd ConvergentAI/backend
npm run rag:ingest:dry -- --pdf guidelines/fannie.pdf --source fannie_mae --name "Fannie Mae Selling Guide" --version "2026-Q4"
# Review QA report, then:
npm run rag:ingest -- --pdf guidelines/fannie.pdf --source fannie_mae --name "Fannie Mae Selling Guide" --version "2026-Q4"
```

For a **guide version update**, ingest as a new document, then in one transaction set the old `GuidelineDocument.isActive = false` and `supersededBy = <new id>`. Retrieval always filters `isActive = true`.

To delete all chunks for a source (e.g. to re-ingest from scratch):
```bash
cd ConvergentAI/backend
node delete-doc.mjs   # deletes all fannie_mae documents and their chunks
```

---

## Running the tests

```bash
# Unit tests — no DB or API key needed, runs in CI
npx tsx backend/src/__tests__/rag-trigger.test.ts

# Integration tests — needs DATABASE_URL + OPENAI_API_KEY
npx tsx backend/src/__tests__/rag-retrieval.test.ts

# LLM-as-judge quality test — needs live DB + OPENAI_API_KEY, costs ~$0.04
npx tsx backend/src/__tests__/rag-answer-quality.test.ts
```

The trigger unit test is included in `run-all-tests.ts`. The integration and quality tests are excluded because they need live external services.

The quality test scores 5 questions on 4 criteria per answer: `cited_specifics`, `factually_accurate`, `no_deflection`, `safe_act_compliant`. It prints an overall accuracy percentage.

---

## Monitoring queries

```sql
-- Daily volume and latency
SELECT date_trunc('day', "createdAt") AS day,
       count(*) AS queries,
       round(avg("topScore")::numeric, 3) AS avg_top_score,
       count(*) FILTER (WHERE NOT injected) AS not_injected,
       round(percentile_cont(0.95) WITHIN GROUP (ORDER BY "totalLatencyMs")::numeric) AS p95_ms
FROM rag_queries
WHERE "createdAt" > now() - interval '7 days'
GROUP BY 1 ORDER BY 1 DESC;

-- Weak retrievals to review (candidates for trigger tuning)
SELECT query, "topScore", stage, "createdAt"
FROM rag_queries
WHERE triggered AND ("topScore" IS NULL OR "topScore" < 0.30)
ORDER BY "createdAt" DESC LIMIT 50;

-- Cache hit rate
SELECT
  count(*) FILTER (WHERE "cacheHit") AS cache_hits,
  count(*) AS total,
  round(count(*) FILTER (WHERE "cacheHit")::numeric / count(*) * 100) AS hit_pct
FROM rag_queries
WHERE "createdAt" > now() - interval '24 hours';
```

---

## Latency notes

| Stage | Typical |
|---|---|
| Trigger gates | < 1 ms |
| Embedding — cache hit | ~0 ms |
| Embedding — OpenAI API (cache miss) | ~100–300 ms |
| pgvector HNSW search (~400 chunks) | ~2–10 ms |
| **Total — cache hit** | **~5–15 ms** |
| **Total — cache miss** | **~110–320 ms** |

The embedding API call is the dominant cost. The interim pre-fetch on non-final STT transcripts is the main mitigation — the cache is usually warm before `llmNode` runs.

Injected tokens also add LLM prefill time (~1,800 tokens for 3 × 600-token chunks). `RAG_MAX_CONTEXT_TOKENS=1200` caps this.

---

## Rollback

```bash
# Instant, no deploy needed
RAG_ENABLED=false   # set in .env or GCP env → restart service
```

The pipeline is designed so any retrieval failure is silent — the agent continues the conversation normally.

---

## Production deployment (GCP — not done yet)

1. `prisma/schema.prisma` + `prisma/migrations/` → DevOps
2. Cloud SQL must have pgvector ≥ 0.5.0. If the migration user can't create extensions: `CREATE EXTENSION IF NOT EXISTS vector;` as a privileged user first, then `npx prisma migrate deploy`.
3. Export data locally, import to production:
   ```bash
   pg_dump --data-only --table=guideline_documents --table=guideline_chunks "$LOCAL_DATABASE_URL" > rag_data.sql
   # DevOps: psql < rag_data.sql && psql -c "ANALYZE guideline_chunks;"
   ```
4. Set `RAG_SHADOW_MODE=true` for the first few days, review `rag_queries`, then switch off.
5. `OPENAI_API_KEY` must be in Secret Manager, not in the image or repo.

---

## Known issues / next steps

| Item | Notes |
|---|---|
| **False positive in trigger** | `is (?:it\|there\|this\|that\|a\|the\|my)` can match "is around" / "is about" because `a` matches the start of words. Fix: add `\b` after the alternation. Low impact but worth fixing. |
| **Golden-set evaluation** | Not run. No measured Recall@3 or calibrated threshold. `RAG_MIN_SIMILARITY=0.35` is a reasonable starting point, not a measured value. |
| **Latency benchmark** | Not measured from the production GCP region. Local numbers are not meaningful. |
| **Freddie Mac / FHA / VA / USDA** | No chunks ingested. These questions currently hand off to the LO via the `out_of_scope` path in the trigger. |
| **Sibling chunk fetch** | Currently fetches only `chunkIndex + 1`. Adding `chunkIndex - 1` would capture lead-in paragraphs for rules that start mid-section. |
