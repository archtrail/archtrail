plugins {
    `java-gradle-plugin`
}

group = "io.github.archtrail"
version = "0.7.0"

repositories {
    mavenCentral()
}

tasks.withType<JavaCompile>().configureEach {
    // The plugin runs on the JVM Gradle runs on: 11 and later.
    options.release = 11
    options.compilerArgs.add("-Xlint:all")
}

sourceSets {
    main {
        // The launcher is compiled into the plugin: one jar, no dependency to resolve.
        java.srcDir("../launcher/src/main/java")
    }
}

tasks.jar {
    manifest {
        attributes("Implementation-Version" to project.version)
    }
}

gradlePlugin {
    website = "https://archtrail.github.io/archtrail/"
    vcsUrl = "https://github.com/archtrail/archtrail"
    plugins {
        create("archtrail") {
            id = "io.github.archtrail"
            implementationClass = "io.github.archtrail.gradle.ArchtrailPlugin"
            displayName = "archtrail"
            description = "Validates architecture diagrams and builds their site from a Gradle build."
            tags = listOf("architecture", "diagrams", "documentation", "plantuml", "mermaid")
        }
    }
}
