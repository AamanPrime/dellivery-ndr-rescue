# Dellivery NDR Rescue architecture

[Live demo](https://dellivery-ndr-rescue-3erv.onrender.com/) · [Setup](README.md#setup) · [API examples](docs/technical.md#evaluator) · [Pilot design](docs/discovery.md)

**A customer saying “yes” and a carrier accepting a booking are two different events.** Rescue records both. Between them, the operations desk can see a pending change, and the customer never gets a success message based on a timeout.

A non-delivery report (NDR) identifies a failed attempt. An air waybill (AWB) identifies the shipment. Rescue owns the conversation, consent and outstanding work. The carrier’s transport management system (TMS) owns the shipment state.

## System diagram

```mermaid
flowchart TB
    Web["React desk and customer chat"] --> API
    Eval["Evaluator"] --> API
    Meta["Meta WhatsApp Cloud API"] -->|Signed webhook| WA
    subgraph Service["One Node.js process"]
        API["Express routes and access checks"] --> Agent
        WA["WhatsApp adapter"] -->|Enqueue| DB
        Worker["Four-second worker"] -->|Drain inbox| WA
        WA -->|Customer turn| Agent
        Worker -->|Due threads| Agent
        Worker -->|Poll open NDRs| TMS
        Agent["Conversation policy and local NLU"] <-->|Load and save| DB[("SQLite")]
        Agent -->|Fixed signals| Router["Optional model router"]
        Router -->|Validated next step| Agent
        Agent -->|PIN checks and confirmed changes| TMS["TMS adapter"]
    end
    Router <-->|One free request by default| OR["OpenRouter"]
    TMS <-->|HTTPS| Carrier["Carrier sandbox"]
    WA -->|Replies and approved invitations| Meta
```

The [Express app](server/app.ts) selects the workspace, policy and gateway. The [worker](server/index.ts) runs in the same process, so background jobs and interactive requests share locks and rate limits. Local simulation substitutes [a simulated gateway](server/tms.ts) that checks example PIN ranges and performs no external writes.

| Entry point | Access and isolation |
| --- | --- |
| Public desk | Signed browser session with synthetic history and session-specific edits. A signed customer link grants access to one conversation; anyone holding it can reply. |
| Private desk | Bearer `OPS_TOKEN` gates the feed associated with the configured TMS key. Polling follows `next_page` across pages of 50 open NDRs. |
| Evaluator | `ENABLE_EVAL` gates both routes. The supplied key determines the workspace. Subsequent messages use the conversation UUID as a capability. |
| WhatsApp | [The adapter](server/whatsapp.ts) checks the raw-body signature, sender and configured testers. Only a fresh private test can bind a phone. Public, evaluator and imported threads cannot initiate WhatsApp contact. |

## Trace one address correction

Try the [Hinglish example](README.md#one-missing-digit-one-quick-fix) and inspect **Timeline** after each turn.

1. **Collect.** “Flat 302, Lake Road, SBI ATM ke paas, pin 40002” gives the agent a partial address. The five-digit PIN fails locally. The flat, street and landmark stay on the thread.
2. **Validate.** “400021 hai” fills the missing field. On a sandbox thread, `GET /v1/pincodes/400021` must report both `valid` and `serviceable`. The agent reads the assembled address back to the customer.
3. **Confirm.** “Haan sahi hai” accepts the current proposal. A correction instead changes what must be confirmed. An operator taking over clears the proposal.
4. **Commit.** The server stores the exact change and its retry key before sending the POST. It records success only after acknowledgement or matching read-back. A corrected address counts as a provisional rescue; final delivery requires a later carrier scan.

### Who decides what?

| Decision | Owner | Constraint |
| --- | --- | --- |
| Language, intent, dates and address fields | [Local NLU](server/nlu.ts) | Rules and character TF-IDF handle English, Hindi, Hinglish and Tamil. Reattempts span today through day three in IST, excluding Sunday. |
| Clarification for ambiguous input | [Model router](server/model-router.ts) | With a key, `openrouter/free` receives fixed cues, language, reason and allowed actions. One call by default; invalid, late or unavailable responses fall back locally. Raw messages, AWBs, phone numbers and addresses stay out of prompts. |
| Customer wording and shipment changes | [Agent](server/agent.ts) and [approved copy](server/copy.ts) | Brand policy limits actions and languages. Local code validates confirmation. The model has no shipment tools and cannot promise discounts or refunds. |
| Silence, escalation and opt-out | [Agent timers and operator actions](server/agent.ts) | An unanswered opener gets one reminder after 30 minutes, then handoff 90 minutes later by default. `STOP` immediately blocks further contact after one acknowledgement and queues opt-out without asking for confirmation. |

## Data model

The [SQLite schema](server/store.ts) has three tables. A [thread](server/agent.ts) contains its messages, timeline and at most one pending TMS job. Keeping them together lets a single row update persist consent and the work it authorizes.

| Table | Keys and searchable fields | Encrypted contents |
| --- | --- | --- |
| `threads` | Primary key `(space, id)`; unique `(space, ref)`; `source`, `due`, `contact`, `stopped` | `body`: full thread, including shipment context, any tenant credential, partial fields, proposal, job and outcome. `card`: compact [dashboard summary](shared/types.ts). |
| `kv` | Primary key `k` | `v`: workspace brand policies, schema version and sandbox configuration. |
| `wa_inbox` | Primary key `key` is a keyed event digest; `space` scopes pending work | `payload`: selected webhook event. Acknowledgement clears the payload and retains the digest to reject replays. |

`ref` is a keyed digest of workspace and NDR ID. Reimporting the same NDR finds its thread; a later failed attempt can have a different NDR ID on the same AWB. `contact` supports suppression across linked threads. `due` indexes the next timer or retry, so the worker can find work without decrypting every transcript.

**Storage boundary.** SQLite uses write-ahead logging and full synchronization. AES-256-GCM protects the payload columns; routing metadata and timestamps remain queryable. The local default stores a generated key beside the database. Use a separately managed `DATA_KEY` and protect backups in a real deployment. Meta necessarily receives the recipient and outbound message text.

## When the carrier commits but the reply disappears

```mermaid
sequenceDiagram
    participant C as Customer
    participant A as Agent
    participant D as SQLite
    participant T as TMS
    C->>A: Confirm the displayed change
    A->>D: Save pending job, key K and due time
    A->>T: POST change with Idempotency-Key K
    T--xA: Carrier commits, response lost
    A->>T: Retry same payload and key within budget
    alt Acknowledgement received
        A->>D: Clear job and record outcome
        A-->>C: Confirm success
    else Transient attempts exhausted
        A->>T: GET shipment by AWB
        alt State matches requested change
            A->>D: Clear job and record outcome
            A-->>C: Confirm success
        else State differs or read fails
            A->>D: Retain job K and schedule retry
            A-->>C: Report pending status
        end
    end
```

[`commit` and `flush`](server/agent.ts) derive the key from the NDR ID, AWB and complete change. [The TMS client](server/tms.ts) shares a sliding window of **30 requests per minute per key** across reads, polling, writes and retries. It honors `Retry-After`, attempts a request up to five times and reads back after transient exhaustion. Uncertain jobs back off from 30 seconds to 15 minutes.

This design relies on the TMS honoring `Idempotency-Key`. A matching read confirms the desired state, but cannot identify which actor wrote it. A definitive rejection such as an unserviceable PIN calls for a correction or handoff. A timeout alone never authorizes a replacement booking.

### External contracts

Both evaluator routes accept JSON. [Contract tests](tests/api.test.ts) exercise the handlers; [request and response examples](docs/technical.md#evaluator) show a complete exchange.

| Route | Request | Response fields |
| --- | --- | --- |
| `POST /api/eval/conversations` | `{"awb":"…","tms_api_key":"…"}` | `conversation_id`, `messages` |
| `POST /api/eval/conversations/{id}/messages` | `{"text":"…"}` | `messages` |

These are the exact internal `Change.kind` values and [carrier endpoints](https://d2fx6o52qv8n2b.cloudfront.net/) mapped by `operation()`:

| Change | POST path | Read-back evidence |
| --- | --- | --- |
| `reattempt` | `/v1/shipments/{awb}/reattempt` | Both date and slot match `next_attempt`. |
| `address_update` | `/v1/shipments/{awb}/address` | Line, landmark, city and PIN all match. |
| `prepaid` | `/v1/shipments/{awb}/payment-mode` | `PREPAID_PENDING` or `PREPAID`. Pending means the link was requested; payment remains unverified. |
| `rto` | `/v1/shipments/{awb}/rto` | `RTO_CONFIRMED` |
| `opt_out` | `/v1/shipments/{awb}/opt-out` | `opted_out` is true. |

WhatsApp uses `GET /api/whatsapp/webhook` for verification and `POST /api/whatsapp/webhook` for events. The adapter saves accepted events before returning HTTP 200. Graph acceptance and delivery receipts are separate states. Ambiguous sends require review because resending could contact a customer twice. Free-form replies stay inside the 24-hour customer window.

## Trade-offs

| Choice | Benefit | Cost and next decision |
| --- | --- | --- |
| One process, SQLite and in-process locks | Simple deployment; serialized turns and atomic thread saves. | Multiple replicas would have independent locks and quotas. Move to shared storage, leased jobs and a per-key distributed limiter before scaling out. |
| Poll the feed | Works without a public inbound TMS webhook and recovers missed pages. | A 2,000-row feed needs 40 page requests, already more than one minute of quota. Prioritize customer writes and use `ndr.created` plus reconciliation polling at scale. |
| Fixed model cues and approved replies | Limits disclosure and keeps shipment authority local. | Unrecognized phrasing can lose meaning. Review escalations by language and test new examples on a held-out set. |
| Free hosting and verified WhatsApp testers | Makes a public demo possible without contacting imported customers. | Sleep delays timers; ephemeral storage can lose jobs, suppression records and bindings while carrier writes survive. Use always-on workers, persistent storage and verified consent before real outreach. |

## How to verify the design

Run `npm test` for [consent and timers](tests/agent.test.ts), [provider privacy](tests/model-router.test.ts), [carrier failure recovery](tests/tms.test.ts), [API isolation](tests/api.test.ts) and [WhatsApp replay handling](tests/whatsapp.test.ts). See the [verification guide](docs/technical.md#verification) for browser, replay and sandbox checks.

The 300-case replay checks expected conversation outcomes. To establish business impact, join final scans to the original shipment, compare against a randomized calling group and report return-to-origin rate, reattempt success and median resolution time. Track time to **delivered** outreach separately from the time an opener was queued. [Pilot plan and pause criteria](docs/discovery.md).
