# PR Reviewer — Architecture

> AI-powered GitHub Pull Request Reviewer built with NestJS, TypeScript, PostgreSQL, Prisma, Redis, BullMQ, GitHub REST API, LLM API, and Docker.

---

## 1. High-Level Overview

```
┌────────────┐   POST /reviews    ┌──────────────────┐   enqueue    ┌───────────────┐
│  Frontend  │ ─────────────────▶ │  ReviewsModule   │ ───────────▶ │  Redis / BullMQ│
│  (client)  │ ◀───────────────── │  (HTTP layer)    │              │   (queue)     │
└────────────┘   GET /reviews/:id  └────────┬─────────┘              └───────┬───────┘
                                          │ fetch PR                       │ dequeue
                                          ▼                                ▼
                                 ┌──────────────────┐          ┌───────────────────────┐
                                 │  GitHubModule    │          │  ReviewWorkerModule   │
                                 │  (REST API)      │          │  (BullMQ processor)   │
                                 └────────┬─────────┘          └───────────┬───────────┘
                                          │                                │ chunk + analyze
                                          ▼                                ▼
                                 ┌──────────────────┐          ┌───────────────────────┐
                                 │  PrismaModule    │          │  AiModule             │
                                 │  (PostgreSQL)    │◀─────────│  (LLM provider)       │
                                 └──────────────────┘          └───────────────────────┘
```

**Two review flows:**

| Flow | Trigger | Status |
|------|---------|--------|
| **Manual Review** | `POST /reviews` with a PR URL | ✅ Implemented now |
| **Automatic Review** | GitHub App webhook (`pull_request` event) | 🔜 Extensible hook |

Both flows converge on the **same queue + worker pipeline**, so the only difference is the entry point.

---

## 2. Module Map

```
src/
├── main.ts
├── app.module.ts
│
├── common/
│   ├── constants/
│   │   └── queue.constants.ts          # Queue name tokens
│   ├── decorators/
│   ├── filters/
│   │   └── all-exceptions.filter.ts
│   ├── interceptors/
│   │   └── logging.interceptor.ts
│   └── utils/
│
├── config/
│   ├── config.module.ts
│   ├── env.validation.ts               # Joi/zod env schema
│   └── configuration.ts                # typed config factory
│
├── prisma/
│   ├── prisma.module.ts                # Global
│   ├── prisma.service.ts               # extends PrismaClient, onModuleDestroy
│   └── prisma-exception.filter.ts
│
├── github/
│   ├── github.module.ts
│   ├── github.service.ts               # REST API calls (octokit or fetch)
│   ├── github-url-parser.service.ts    # Pure URL parsing — no I/O
│   ├── interfaces/
│   │   ├── github-pr.interface.ts
│   │   ├── github-file-diff.interface.ts
│   │   └── github-client-options.interface.ts
│   └── dto/
│       └── parsed-pr-url.dto.ts
│
├── reviews/
│   ├── reviews.module.ts
│   ├── reviews.controller.ts           # Thin controller
│   ├── reviews.service.ts              # Orchestrates create flow
│   ├── dto/
│   │   ├── create-review.dto.ts        # { pullRequestUrl: string }
│   │   └── review-response.dto.ts
│   ├── interfaces/
│   │   ├── review-job-payload.interface.ts
│   │   └── review-result.interface.ts
│   └── enums/
│       └── review-status.enum.ts
│
├── review-queue/
│   ├── review-queue.module.ts          # Registers BullMQ queue
│   └── review-queue.constants.ts
│
├── review-worker/
│   ├── review-worker.module.ts         # Registers BullMQ processor
│   ├── review-processor.ts             # @Processor — job entry point
│   ├── services/
│   │   ├── diff-processor.service.ts   # Filter + chunk changed code
│   │   ├── ai-reviewer.service.ts      # Calls LLM, returns findings
│   │   └── finding-validator.service.ts# Validate/filter AI output
│   └── interfaces/
│       ├── code-chunk.interface.ts
│       ├── ai-finding.interface.ts
│       └── llm-request.interface.ts
│
├── ai/
│   ├── ai.module.ts
│   ├── llm-provider.interface.ts       # Replaceable provider contract
│   ├── providers/
│   │   ├── openai.provider.ts          # implements LlmProvider
│   │   └── anthropic.provider.ts       # (future)
│   ├── llm-provider.factory.ts         # selects provider by config
│   └── dto/
│       └── llm-response.dto.ts
│
└── webhooks/                            # 🔜 Future — GitHub App
    ├── webhooks.module.ts
    ├── webhooks.controller.ts           # POST /webhooks/github
    ├── webhook-signature.service.ts     # Verify X-Hub-Signature-256
    └── dto/
        └── pull-request-webhook.dto.ts
```

---

## 3. Module Responsibilities

### 3.1 `ConfigModule`
- Validates environment variables at boot (fail fast).
- Exposes a strongly-typed `ConfigService` wrapper.
- Keys: `DATABASE_URL`, `REDIS_URL`, `GITHUB_TOKEN`, `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`, `QUEUE_CONCURRENCY`, etc.

### 3.2 `PrismaModule` *(global)*
- Wraps `PrismaClient` as an injectable NestJS service.
- Handles lifecycle (`$connect` / `$disconnect`).
- Provides a Prisma-specific exception filter that maps `PrismaClientKnownRequestError` to HTTP 4xx.

### 3.3 `GitHubModule`
**The single boundary for everything GitHub.** AI and worker code never call GitHub directly.

| Component | Responsibility |
|-----------|---------------|
| `GithubService` | Fetch PR metadata, list changed files, fetch patches via GitHub REST API. Handles rate limits & pagination. |
| `GithubUrlParserService` | **Pure function service** — parses a PR URL into `{ owner, repo, pullNumber }`. No network I/O. Fully unit-testable. |

> 🔒 **Rule enforced here:** Users never supply diffs or repo metadata. The `GithubService` fetches everything from the URL alone.

### 3.4 `ReviewsModule`
The HTTP-facing module for the **Manual Review** flow.

| Component | Responsibility |
|-----------|---------------|
| `ReviewsController` | **Thin.** Validates DTO, delegates to service, returns response. No business logic. |
| `ReviewsService` | Orchestrates: parse URL → fetch PR metadata → persist `Review` row → enqueue BullMQ job → return review id + status. |

### 3.5 `ReviewQueueModule`
- Registers the BullMQ `Queue` using `BullModule.registerQueue({ name: REVIEW_QUEUE })`.
- Injected by `ReviewsService` to add jobs.

### 3.6 `ReviewWorkerModule`
**The asynchronous brain.** Runs outside the HTTP request lifecycle.

| Component | Responsibility |
|-----------|---------------|
| `ReviewProcessor` | `@Processor(REVIEW_QUEUE)`. Entry point for each job. Orchestrates the worker pipeline. |
| `DiffProcessorService` | Filters out non-code files (lock files, generated assets), normalizes patches, splits large diffs into token-bounded **chunks**. |
| `AiReviewerService` | Sends each chunk to the LLM via the provider interface, collects raw findings. **No GitHub logic here.** |
| `FindingValidatorService` | Validates AI findings (dedupe, drop low-confidence, filter hallucinated line refs), maps to domain `Finding` records. |

### 3.7 `AiModule`
**Replaceable LLM layer.**

```
LlmProvider (interface)
   ▲
   │ implements
   ├── OpenAiProvider
   └── AnthropicProvider  (future)
```

- `LlmProvider` interface defines: `analyzeChunk(chunk: CodeChunk): Promise<LlmResponse>`.
- `LlmProviderFactory` selects the active provider from `ConfigService.LLM_PROVIDER`.
- Worker depends only on the **interface**, never a concrete provider → swap providers without touching worker code.

### 3.8 `WebhooksModule` *(future — stubbed now)*
- Receives GitHub App `pull_request` webhooks.
- Verifies signature via `WebhookSignatureService`.
- Transforms webhook payload into the **same** `ReviewJobPayload` and enqueues it on `REVIEW_QUEUE`.
- This is why manual + automatic flows share one pipeline.

---

## 4. Database Entities (Prisma Schema)

```prisma
model Review {
  id            String         @id @default(uuid())
  // GitHub identifiers
  ghOwner       String
  ghRepo        String
  ghPrNumber    Int
  ghPrUrl       String
  ghPrTitle     String?
  ghPrAuthor    String?
  // Lifecycle
  status        ReviewStatus   @default(PENDING)
  triggeredBy   ReviewTrigger  @default(MANUAL)
  // Job tracking
  jobId         String?        // BullMQ job id
  startedAt     DateTime?
  completedAt   DateTime?
  errorMessage  String?
  // Relations
  findings      Finding[]
  // Meta
  createdAt     DateTime       @default(now())
  updatedAt     DateTime       @updatedAt

  @@unique([ghOwner, ghRepo, ghPrNumber])
  @@index([status])
}

model Finding {
  id            String         @id @default(uuid())
  reviewId      String
  review        Review         @relation(fields: [reviewId], references: [id], onDelete: Cascade)
  // Finding content
  filePath      String
  startLine     Int?
  endLine       Int?
  severity      FindingSeverity
  category      String         // e.g. "security", "performance", "style"
  message       String
  suggestion    String?
  confidence    Float          // 0..1
  // Meta
  createdAt     DateTime       @default(now())

  @@index([reviewId])
}

enum ReviewStatus {
  PENDING       // queued, waiting for worker
  FETCHING      // fetching PR data from GitHub
  ANALYZING     // AI review in progress
  COMPLETED
  FAILED
}

enum ReviewTrigger {
  MANUAL
  WEBHOOK
}

enum FindingSeverity {
  INFO
  WARNING
  ERROR
  CRITICAL
}
```

---

## 5. Key DTOs & Interfaces

### Create Review (input)
```ts
// reviews/dto/create-review.dto.ts
export class CreateReviewDto {
  @IsString()
  @Matches(
    /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/,
    { message: 'Invalid GitHub PR URL' },
  )
  pullRequestUrl!: string;
}
```

### Parsed PR URL
```ts
// github/dto/parsed-pr-url.dto.ts
export class ParsedPrUrlDto {
  owner!: string;
  repo!: string;
  pullNumber!: number;
}
```

### Review Job Payload *(the contract between HTTP and worker)*
```ts
// reviews/interfaces/review-job-payload.interface.ts
export interface ReviewJobPayload {
  reviewId: string;
  owner: string;
  repo: string;
  pullNumber: number;
  triggeredBy: 'MANUAL' | 'WEBHOOK';
}
```

### Code Chunk *(worker internal)*
```ts
// review-worker/interfaces/code-chunk.interface.ts
export interface CodeChunk {
  filePath: string;
  language: string;
  patch: string;          // normalized diff hunk
  startLine: number;
  endLine: number;
  chunkIndex: number;
  totalChunks: number;
}
```

### AI Finding
```ts
// review-worker/interfaces/ai-finding.interface.ts
export interface AiFinding {
  filePath: string;
  startLine: number | null;
  endLine: number | null;
  severity: 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL';
  category: string;
  message: string;
  suggestion: string | null;
  confidence: number;
}
```

### LLM Provider Interface *(replaceable)*
```ts
// ai/llm-provider.interface.ts
export interface LlmProvider {
  analyzeChunk(chunk: CodeChunk): Promise<LlmResponse>;
}

export interface LlmResponse {
  findings: AiFinding[];
  model: string;
  tokensUsed: number;
}
```

---

## 6. Review Lifecycle

```
PENDING ──▶ FETCHING ──▶ ANALYZING ──▶ COMPLETED
   │            │             │
   └────────────┴─────────────┴──▶ FAILED (error + message)
```

| Status | Set by | Meaning |
|--------|--------|---------|
| `PENDING` | `ReviewsService` at creation | Job queued, not yet picked up |
| `FETCHING` | `ReviewProcessor` start | Worker fetching files/patches from GitHub |
| `ANALYZING` | `ReviewProcessor` after fetch | AI analysis in progress |
| `COMPLETED` | `ReviewProcessor` on success | Findings persisted |
| `FAILED` | `ReviewProcessor` on error | `errorMessage` populated |

---

## 7. Request Flow — Manual Review

```
1. Client → POST /reviews { pullRequestUrl }
2. ReviewsController
   ├─ Validates CreateReviewDto (URL format)
   └─ Calls ReviewsService.createReview(dto)
3. ReviewsService.createReview
   ├─ GithubUrlParserService.parse(url) → { owner, repo, pullNumber }
   ├─ GithubService.getPrMetadata(owner, repo, pullNumber) → title, author, etc.
   ├─ PrismaService.review.create({ … status: PENDING, triggeredBy: MANUAL })
   ├─ ReviewQueue.add(REVIEW_QUEUE, { reviewId, owner, repo, pullNumber, triggeredBy })
   │   └─ store returned job.id on the Review row
   └─ return { reviewId, status: 'PENDING' }   ← fast HTTP response
4. Client polls GET /reviews/:id → returns current status + findings (when ready)
```

> ⚡ The HTTP request only parses, fetches lightweight metadata, persists a row, and enqueues. **No AI work runs in the request.**

---

## 8. Worker Flow — BullMQ Processor

```
ReviewProcessor.process(job)
│
├─ 1. Update Review.status = FETCHING
├─ 2. GithubService.getChangedFiles(owner, repo, pullNumber)
│      → list of { filename, patch, status, additions, deletions }
├─ 3. Update Review.status = ANALYZING
├─ 4. DiffProcessorService.process(files)
│      ├─ filter out non-reviewable files (lockfiles, generated, binaries)
│      ├─ normalize patches
│      └─ split into CodeChunk[] (token-bounded)
├─ 5. For each chunk:
│      AiReviewerService.reviewChunk(chunk)
│        └─ LlmProvider.analyzeChunk(chunk) → LlmResponse
├─ 6. FindingValidatorService.validate(allFindings)
│      ├─ deduplicate
│      ├─ drop confidence < threshold
│      ├─ verify line refs exist in patch
│      └─ map to Finding[] domain objects
├─ 7. PrismaService.finding.createMany({ findings })
├─ 8. Update Review.status = COMPLETED, completedAt = now
└─ catch → Update Review.status = FAILED, errorMessage
```

---

## 9. Service Boundaries — Enforced Rules

| Rule | How enforced |
|------|--------------|
| Users never provide diffs/metadata | `CreateReviewDto` only accepts `pullRequestUrl`. All data fetched by `GithubService`. |
| GitHub logic separate from AI logic | `GitHubModule` and `AiModule` share no code. `ReviewProcessor` is the only place that wires them together. |
| URL parsing is reusable | `GithubUrlParserService` is pure, injectable, and used by both `ReviewsService` and future `WebhooksController`. |
| Controller stays thin | `ReviewsController` only validates + delegates. All logic in `ReviewsService`. |
| No long AI work in HTTP | AI runs only inside `ReviewProcessor` (BullMQ worker). HTTP returns immediately with `PENDING`. |
| BullMQ for async | `ReviewQueueModule` (producer) + `ReviewWorkerModule` (consumer) via Redis. |
| LLM provider replaceable | Worker depends on `LlmProvider` **interface**. `LlmProviderFactory` picks concrete impl from config. |
| Webhook-ready | `ReviewJobPayload.triggeredBy` field + shared queue. Future webhook just enqueues the same payload. |

---

## 10. Dependency Graph (imports)

```
AppModule
 ├─ ConfigModule
 ├─ PrismaModule (global)
 ├─ GithubModule
 ├─ ReviewsModule
 │   ├─ GithubModule
 │   ├─ PrismaModule
 │   └─ ReviewQueueModule
 ├─ ReviewQueueModule (BullMQ queue registration)
 ├─ ReviewWorkerModule
 │   ├─ GithubModule
 │   ├─ AiModule
 │   ├─ PrismaModule
 │   └─ ReviewQueueModule
 └─ WebhooksModule (future)
     ├─ GithubModule
     └─ ReviewQueueModule
```

> **Note:** `ReviewWorkerModule` can run in the same process (dev) or a separate process (prod) by importing it conditionally based on `WORKER_ENABLED` env. This lets you scale web and worker independently in Docker.

---

## 11. Docker Topology (target)

```
┌─────────────┐  ┌─────────────┐  ┌──────────┐  ┌──────────┐
│  web (API)  │  │  worker     │  │ postgres │  │  redis   │
│  nest start │  │  nest start │  │  :5432   │  │  :6379   │
└──────┬──────┘  └──────┬──────┘  └──────────┘  └──────────┘
       │                │
       └──────┬─────────┘
              ▼
         (shared image, different entrypoint / env)
```

---

## 12. Extensibility — GitHub App Webhook (future)

When adding automatic reviews:

1. Implement `WebhooksController` with `POST /webhooks/github`.
2. `WebhookSignatureService` verifies `X-Hub-Signature-256` using the App secret.
3. Map webhook payload → `ReviewJobPayload` with `triggeredBy: 'WEBHOOK'`.
4. Enqueue on the **same** `REVIEW_QUEUE`.
5. No changes to worker, AI, or persistence layers.

The architecture is designed so the **only new code** is the webhook entry point.
