workspace {
    model {
        app = softwareSystem "App" {
            web = container "Web"
            store = container "Store" "" "PostgreSQL" "Storage"
            events = container "Events" "" "Kafka" "Bus"
            cache = container "Cache" "" "Redis" "Database"
            web -> store "Reads"
            web -> events "Publishes to"
            web -> cache "Caches in"
        }
    }
    views {
        container app {
            include *
        }
        styles {
            element "Storage" {
                shape Cylinder
            }
            element "Bus" {
                shape Pipe
            }
        }
    }
}
