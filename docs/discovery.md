# Discovery: Dellivery NDR rescue

**Decision for Ritu, Head of Last-Mile Operations.** Run a four-week, controlled pilot on COD shipments from consenting brands. Start with one hub and a small share of eligible orders. The operating target is first contact within 30 minutes of the failed attempt, while the courier can still change the next run.

## People and process

- **Customer:** At the door, a missed call, incomplete landmark, lack of cash or disputed order becomes a failed attempt. An unfamiliar caller later asks the customer to repeat the same details. A written recap in the customer's language lets them correct mistakes before action.
- **Fatima and 40 desk operators in Gurugram:** Work a spreadsheet, call customers individually and reach roughly 35%. Some calls land after the return decision. Operators need one queue with the actual courier reason, messages and actions, plus immediate control over a thread.
- **Karan and dispatch:** The TMS is the system of record. A duplicate booking can put a shipment on the courier's run twice. A lost HTTP response does not establish whether a write committed.
- **Brands and finance:** Roughly 18% of COD orders fail on attempt one. Each return costs ₹150–₹200. The brief reports a 31% RTO baseline for pilot brands. Confirm the cohort behind that number before comparing it to first-attempt failure.

## Proposed service

Poll all open NDR pages repeatedly because webhook delivery is unreliable. Deduplicate by tenant and NDR. Offer a delivery day and slot for unreachable customers or deferred orders. For a bad address, collect house/flat number, street, landmark and PIN, then check serviceability. For COD problems, offer a TMS-issued payment link. Ask a customer disputing the order to confirm a return. Show the proposed change, require a separate affirmative reply and record the TMS acknowledgement. Keep the original rejection, edits and outcome visible to operations.

Use English, Hindi, Hinglish and Tamil; follow the customer's reply language. Send one reminder after 30 minutes of silence, then queue for ops after another 90 minutes. These intervals are pilot assumptions. Abuse closes politely without changing a shipment. STOP blocks contact immediately, acknowledges once and records opt-out in the TMS.

**Scope boundary:** Web chat and [Meta WhatsApp test conversations](../README.md#whatsapp-cloud-api), one confirmed intervention per NDR, manual takeover and configurable brand policy. The carrier handles payment collection, route capacity and final delivery scans. No proactive calls, refunds, discounts, free-shipping promises, automated cross-city rerouting or delivery guarantees. A production WhatsApp launch requires a verified customer-to-shipment mapping, consent records, approved NDR templates, quiet hours and a reviewed retention policy.

## Four-week scorecard

| Measure | Definition and decision |
| --- | --- |
| RTO | Returned shipments / mature eligible shipments for each cohort. Target **below 24%**, against 31% after aligning denominators. Also report RTO among NDRs separately. |
| Re-attempt success | Delivered on the next run / attempted re-deliveries with a final scan. Target **above 70%**. Track booked but unattempted jobs separately. |
| Speed | Time from failed scan to first outbound message: target every eligible case within 30 minutes. Median first message to TMS-confirmed outcome **under two hours**; report p90 and unresolved age. |
| Reach and economics | Measure replies / contacted alongside the 35% phone baseline. Track outbound fees, infrastructure and operator minutes per rescue against the ₹10 threshold. Calculate actual incremental value from avoided returns in the holdout comparison. |

The console counts a scheduled attempt, address change or payment-link request as a **provisional rescue**. A confirmed return is resolved and excluded from rescues. Final success requires courier scans and payment settlement beyond this sandbox.

## Week one and risk controls

Randomize eligible customers within brand, hub and reason into chat and business-as-usual calling. Keep repeat orders in the same arm. Review daily by language, including a human sample of ambiguous messages, wrong dates, bad PINs, payment disputes and return confirmations. Track 429s, retries, queue depth and backlog age. Separate historical backfill from new arrivals in SLA reporting.

Pause automation for duplicate bookings, contact after STOP or a material privacy incident. Freeze the affected thread, verify dispatch state, give the desk ownership and preserve the timeline. Confirm cut-off times, reminder policy, escalation staffing and access to final scans before expanding.
