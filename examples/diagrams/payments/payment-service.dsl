workspace "Payment Service" "How payments are taken, recorded and refunded." {

    !identifiers hierarchical

    model {
        agent = person "Support Agent" "Handles customer requests."
        orders = softwareSystem "Order Service" "Places orders."
        psp = softwareSystem "Payment Provider" "Charges cards." "External"

        payments = softwareSystem "Payment Service" "Takes payments and refunds them." {
            api = container "Payments API" "Charges and refunds." "Kotlin, Spring Boot"
            worker = container "Refund Worker" "Runs refunds in the background." "Kotlin"
            ledger = container "Ledger" "Every payment and refund entry." "PostgreSQL" "Database"
            queue = container "Refund Queue" "Refunds waiting to run." "RabbitMQ" "Queue"

            api -> ledger "Records payments in" "SQL"
            api -> queue "Queues refunds on" "AMQP"
            worker -> queue "Takes refunds from" "AMQP"
            worker -> ledger "Records refunds in" "SQL"
        }

        orders -> payments.api "Charges orders through" "HTTPS"
        agent -> payments.api "Refunds orders through" "Back Office"
        payments.api -> psp "Charges cards with" "HTTPS"
        payments.worker -> psp "Refunds captures with" "HTTPS"
    }

    views {
        systemContext payments "Context" {
            include *
            autoLayout lr
        }

        container payments "Containers" {
            include *
            autoLayout lr
        }

        dynamic payments "Refund" {
            title "Refund, step by step"
            agent -> payments.api "Asks for a refund"
            payments.api -> payments.queue "Queues the refund"
            payments.worker -> payments.queue "Takes the refund"
            payments.worker -> psp "Refunds the capture"
            payments.worker -> payments.ledger "Records the refund"
            autoLayout lr
        }
    }
}
