workspace {
    model {
        u = person "User"
        s = softwareSystem "System" {
            c = container "Container"
        }
        u -> c "Uses"
    }
}
