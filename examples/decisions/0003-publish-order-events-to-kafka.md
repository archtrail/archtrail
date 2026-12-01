# 3. Publish order events to Kafka

Date: 2026-03-02

## Status

Accepted

Supersedes [2. Send order confirmations synchronously](0002-send-order-confirmations-synchronously.md)

## Context

Since [decision 2](0002-send-order-confirmations-synchronously.md), checkout waits for the Notification Service, and through it for the email provider. A slow provider made checkout time out twice in February.

## Decision

The Order Service publishes `OrderConfirmed` to the Order Events topic on Kafka and returns. The Notification Service consumes the topic and sends the email on its own time.

See the [checkout sequence](../diagrams/payments/checkout.md#checkout-sequence) and the [production deployment](../diagrams/platform/deployment.mmd).

## Consequences

- Checkout no longer depends on the email provider.
- Emails can arrive a few seconds later.
- Kafka becomes part of the platform, with its own on-call.
