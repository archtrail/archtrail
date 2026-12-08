# archtrail for Maven and Gradle

Runs the [archtrail](https://github.com/archtrail/archtrail) CLI from a JVM build, without Node.js: the first run downloads the archtrail release for this machine (Node.js included), checks its SHA-256 and keeps it in the user's cache. Needs Java 11 or later.

- `launcher`: the download and run logic, shared by both plugins (no dependencies).
- `maven-plugin`: `io.github.archtrail:archtrail-maven-plugin`.
- `gradle-plugin`: the `io.github.archtrail` Gradle plugin; it compiles the launcher in.

## Maven

```xml
<plugin>
  <groupId>io.github.archtrail</groupId>
  <artifactId>archtrail-maven-plugin</artifactId>
  <version>0.6.0</version>
  <executions>
    <execution>
      <!-- archtrail validate in the verify phase: the build fails when a diagram cannot be read -->
      <goals><goal>validate</goal></goals>
      <configuration>
        <args><arg>--strict</arg></args>
      </configuration>
    </execution>
  </executions>
</plugin>
```

Any command: `mvn archtrail:run -Darchtrail.args=build,-o,target/architecture`.

| Parameter          | Property                     |                                                   |
| ------------------ | ---------------------------- | ------------------------------------------------- |
| `args`             | `archtrail.args`             | Arguments; for `validate`, those after `validate` |
| `version`          | `archtrail.version`          | archtrail version. Default: the plugin's          |
| `workingDirectory` | `archtrail.workingDirectory` | Default: the project directory                    |
| `skip`             | `archtrail.skip`             | Skip the run                                      |
| `failOnError`      | `archtrail.failOnError`      | Fail the build on a non-zero exit. Default `true` |

## Gradle

```kotlin
plugins {
    id("io.github.archtrail") version "0.6.0"
}

// Optional: run validate with `check`
tasks.named("check") { dependsOn("archtrailValidate") }

// Your own commands
tasks.register<io.github.archtrail.gradle.ArchtrailTask>("architectureSite") {
    args = listOf("build", "-o", layout.buildDirectory.dir("architecture").get().asFile.path)
}
```

Any command: `./gradlew archtrail --arg=diff --arg=--base --arg=origin/main`. The archtrail version defaults to the plugin's; set `archtrail { version = "…" }` to change it.

## Environment

`ARCHTRAIL_VERSION` (takes precedence over build settings), `ARCHTRAIL_DOWNLOAD_URL` (a mirror), `ARCHTRAIL_CACHE` (the cache directory). See [the wrappers README](../README.md).
