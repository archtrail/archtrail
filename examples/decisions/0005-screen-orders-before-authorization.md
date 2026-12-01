---

status: proposed
date: 2026-05-30
decision-makers: [risk-team, payments-team]
---

# Screen orders before authorizing the payment

## Context and Problem Statement

The Fraud Service scores orders after the Payment Provider authorizes them, so a fraudulent order still costs an authorization fee.

## Decision Outcome

Proposed: the Order Service asks the Fraud Service for a risk score first, and only asks the Payment Service to authorize orders below the threshold. The [checkout sequence](../diagrams/payments/checkout.md#checkout-sequence) already shows this order of calls.
