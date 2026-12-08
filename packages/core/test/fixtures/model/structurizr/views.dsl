workspace "Big Bank" "Internet banking" {

    !identifiers hierarchical

    model {
        customer = person "Personal Banking Customer" "A customer of the bank."
        group "Big Bank plc" {
            staff = person "Customer Service Staff" "Staff within the bank."
            mainframe = softwareSystem "Mainframe Banking System" "Stores core banking information." "Existing System"
            email = softwareSystem "E-mail System" "The internal e-mail system." "Existing System"

            ibs = softwareSystem "Internet Banking System" "Lets customers view their accounts." {
                spa = container "Single-Page Application" "Banking in the browser." "JavaScript and Angular" "Web Browser"
                api = container "API Application" "Banking over JSON/HTTPS." "Java and Spring MVC" {
                    signin = component "Sign In Controller" "Signs users in." "Spring MVC Rest Controller"
                    accounts = component "Accounts Summary Controller" "Lists accounts." "Spring MVC Rest Controller"
                    security = component "Security Component" "Checks passwords." "Spring Bean"
                    facade = component "Mainframe Banking System Facade" "Talks to the mainframe." "Spring Bean"
                }
                db = container "Database" "Stores credentials." "Oracle Database Schema" "Database"
            }
        }

        # relationships between people and software systems
        customer -> ibs "Views account balances, and makes payments using"
        ibs -> mainframe "Gets account information from, and makes payments using"
        ibs -> email "Sends e-mail using"
        email -> customer "Sends e-mails to"
        staff -> mainframe "Uses"

        # relationships to and from containers
        customer -> ibs.spa "Views account balances, and makes payments using"
        ibs.spa -> ibs.api.signin "Makes API calls to" "JSON/HTTPS"
        ibs.spa -> ibs.api.accounts "Makes API calls to" "JSON/HTTPS"
        ibs.api.signin -> ibs.api.security "Uses"
        ibs.api.accounts -> ibs.api.facade "Uses"
        ibs.api.security -> ibs.db "Reads from and writes to" "SQL/TCP"
        ibs.api.facade -> mainframe "Makes API calls to" "XML/HTTPS"
    }

    views {
        systemlandscape "SystemLandscape" {
            include *
            autoLayout
        }

        systemcontext ibs "SystemContext" {
            include *
            animation {
                ibs
                customer
            }
            autoLayout
            description "The system context diagram for the Internet Banking System."
        }

        container ibs "Containers" {
            include *
            autoLayout lr
        }

        component ibs.api "Components" {
            include *
            autoLayout
        }

        dynamic ibs.api "SignIn" "Summarises how the sign in feature works." {
            ibs.spa -> ibs.api.signin "Submits credentials to"
            ibs.api.signin -> ibs.api.security "Validates credentials using"
            ibs.api.security -> ibs.db "select * from users where username = ?"
            autoLayout
        }

        deployment ibs "Live" "LiveDeployment" {
            include *
        }

        styles {
            element "Database" {
                shape Cylinder
            }
            element "Existing System" {
                background #999999
            }
        }
    }
}
