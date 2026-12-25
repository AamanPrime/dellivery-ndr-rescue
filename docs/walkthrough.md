# Five-minute demo and operations walkthrough

## Show the decision, then the evidence

1. From **Overview**, use **New conversation → Live sandbox → Address issue → Hinglish**. This creates a fresh NDR with a sandbox-assigned brand. Send `Flat 302, Lake Road, SBI ATM ke paas, pin 40002`. The agent asks for six digits. Send `999999` to exercise the TMS serviceability rejection. Send `400021 hai`. Check the complete recap before confirming `Haan sahi hai`.
2. Close the customer preview. **Timeline** shows both rejections, the successful check, consent and one write. **Shipment** shows the stored result. Address changes leave some sandbox NDRs open, so the poller remembers the completed NDR.
3. Start a **COD not ready** conversation in Tamil. Send `ஆன்லைனில் செலுத்தலாமா?` and `ஆம், சரி`. Explain why the TMS owns the link. A pending payment is not a receipt.
4. In an active thread, click **Take over**. Open **Customer view** in another tab, send a message and verify that AI is silent. Reply as the desk. Send `STOP` from the customer tab. The desk cannot resume or send another message.
5. Open **Analytics** to show the cost assumption and breakdown. Show **Brand rules** and uncheck prepaid for a test brand. A local simulation for that brand goes to ops. Use **Demo workspace → Open private workspace** with the operator token to inspect the paginated TMS feed. Keep credentials off the shared screen.

The public overview is simulated history plus the browser session's test conversations. The private feed and independent evaluator tenants are isolated.

## Ritu: “Your bot booked the wrong slot. What happened?”

“I’m sorry. We asked a courier to visit at a time the customer didn’t want. I’m taking ownership of this shipment. First I’ll pause automated handling, check the actual TMS booking and ask dispatch to hold it. I won’t submit another booking while the first one is uncertain.

“I’ll compare the customer's last correction with our recap, their confirmation, the time in IST and the TMS record. If contact is allowed, the desk will confirm the intended slot with the customer. Dispatch needs to amend the original run: this sandbox has no undo endpoint. I’ll verify the corrected run with the hub before reporting it as fixed.

“Within the hour I’ll give you the number of similarly affected shipments, the immediate containment and the next update time. If this is a parsing error we’ll route that phrasing to the desk and add a regression test. If it’s a write retry, we’ll inspect the saved operation key and the courier timeline before re-enabling scheduling.”

## Trade-offs to defend

- **Language and provider routing:** Rules and the local classifier handle common replies. OpenRouter classifies eligible ambiguous turns, and DeepSeek through AgentRouter chooses from approved next steps. These providers only receive fixed category labels, never message text, identifiers or addresses. The customer sees the proposed values before confirmation, and the third unclear turn goes to ops.
- **Polling:** the documented webhook can lose events. Repeated full scans recover shifted pages. A four-second page cadence leaves budget for customer actions under ordinary load. A long backlog calls for upstream capacity planning.
- **Single process:** SQLite and per-thread serialization keep the pilot deployable. Multi-replica operation needs shared locks, shared throttling, transactional jobs and a common suppression registry.
- **Measurement:** compare final delivered and returned scans by randomized arm, language, reason, hub and brand. Ask finance for actual provider cost and operator time. Report a week-one operational readout before the return window matures.
