workspace {
    !identifiers hierarchical
    model {
        a = softwareSystem "Alpha" {
            api = container "Alpha API"
            db = container "Alpha DB"
            api -> db "Reads from"
        }
        b = softwareSystem "Beta" {
            api = container "Beta API"
        }
        b.api -> a.api "Calls"
    }
    views {
        container a {
            include *
        }
    }
}
