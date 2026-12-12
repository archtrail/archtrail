workspace {
    model {
        user = person "User"
        crm = softwareSystem "CRM" {
            -> mail "Sends e-mail using" "SMTP"
        }
        mail = softwareSystem "Mail Server"
        user -> crm "Manages customers in" "HTTPS"
        sync = crm -> billing "Syncs accounts with" "REST" "Async"
        billing = softwareSystem "Billing" {
            user -> this "Pays bills in"
            this -> mail "Sends invoices using" {
                tags "Critical"
            }
        }
        user -> nowhere "Is not declared"
    }
    views {
        systemLandscape {
            include *
        }
    }
}
