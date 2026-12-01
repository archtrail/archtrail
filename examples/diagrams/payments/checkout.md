# Checkout

How a customer order turns into a captured payment.

## Checkout sequence

```mermaid
sequenceDiagram
    autonumber
    actor Customer
    participant Web as Web App
    participant Orders as Order Service
    participant Fraud as Fraud Service
    participant Payments as Payment Service
    participant PSP as Payment Provider
    participant Events as Order Events
    participant Notify as Notification Service

    Customer->>Web: Place order
    Web->>Orders: POST /orders
    Orders->>Fraud: Screen order
    Fraud-->>Orders: Risk score: low
    Orders->>Payments: Authorize amount
    Payments->>PSP: Create authorization
    PSP-->>Payments: Authorized
    Payments-->>Orders: Authorization id
    Orders-->>Web: Order confirmed
    Web-->>Customer: Confirmation page
    Orders-)Events: OrderConfirmed
    Events-)Notify: OrderConfirmed
    Notify-)Customer: Confirmation email
```

## Order lifecycle

```mermaid
stateDiagram-v2
    [*] --> Created
    Created --> Rejected: fraud suspected
    Created --> Authorized: payment authorized
    Created --> Cancelled: payment declined
    Authorized --> Captured: shipped
    Authorized --> Cancelled: customer cancels
    Captured --> Refunded: refund issued
    Captured --> [*]
    Refunded --> [*]
    Cancelled --> [*]
    Rejected --> [*]
```
