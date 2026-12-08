workspace "Shop" {
    model {
        buyer = person "Buyer" "Someone who buys."
        shop = softwareSystem "Online Shop" "Sells things." {
            web = container "Web App" "The storefront." "TypeScript" {
                cart = component "Cart" "Keeps the basket." "React"
            }
            api = container "Orders API" {
                description "Takes orders."
                technology "Go"
                tags "Backend"
            }
        }
        payments = softwareSystem "Payment Provider" "Takes payments." "External"
        buyer -> web "Shops on"
        api -> payments "Charges cards with"
        softwareSystem "Warehouse"
        !element api {
            -> web "Notifies"
        }
    }
    views {
        container shop {
            include *
        }
    }
}
