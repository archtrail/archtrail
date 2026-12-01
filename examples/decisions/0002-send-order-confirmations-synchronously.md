# 2. Send order confirmations synchronously

Date: 2026-01-20

## Status

Superseded by [3. Publish order events to Kafka](0003-publish-order-events-to-kafka.md)

## Context

Customers expect a confirmation email right after they order.

## Decision

The Order Service calls the Notification Service directly once the payment is authorized.

## Consequences

Checkout waits for the email provider. When it is slow, so is checkout.
