workspace {
    !const ORG "Acme"
    model {
        !include people.dsl
        s = softwareSystem "${ORG} Portal"
        o = softwareSystem "Other"
        s -> o "Uses"
        unknownKeyword "x"
        deploymentEnvironment "Live" {
            deploymentNode "Server" {
                containerInstance s
            }
        }
        dev = deploymentEnvironment "Development" {
            deploymentNode "Laptop"
        }
    }
    views {
        systemLandscape {
            include element.tag==External
            include *
            exclude o
        }
    }
}
