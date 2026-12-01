---

status: accepted
date: 2026-04-14
decision-makers: [payments-team]
diagrams: [payments/refund.puml]
---

# Keep refunds in the Payment Service

## Context and Problem Statement

Support agents refund orders from the Back Office. Should refunds get their own service, or stay in the Payment Service that captured the payment?

## Considered Options

- A separate Refund Service
- Refunds in the Payment Service

## Decision Outcome

Chosen option: "Refunds in the Payment Service", because it already holds the authorization and the capture, and writes every movement to the Ledger.

### Consequences

- Good, because the Ledger has one writer for payment movements.
- Bad, because the Payment Service grows; revisit if refunds get their own rules.
