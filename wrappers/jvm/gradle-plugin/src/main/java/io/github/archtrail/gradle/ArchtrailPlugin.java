package io.github.archtrail.gradle;

import java.util.List;
import org.gradle.api.Plugin;
import org.gradle.api.Project;

/**
 * Adds two tasks: {@code archtrail}, which runs archtrail with the arguments given on the
 * command line ({@code ./gradlew archtrail --arg=build}), and {@code archtrailValidate}, which
 * runs {@code archtrail validate} and is not wired to {@code check} unless you wire it.
 */
public class ArchtrailPlugin implements Plugin<Project> {
  @Override
  public void apply(Project project) {
    ArchtrailExtension extension =
        project.getExtensions().create("archtrail", ArchtrailExtension.class);
    // The plugin's own version, from its jar's manifest.
    String own = ArchtrailPlugin.class.getPackage().getImplementationVersion();
    if (own != null) extension.getVersion().convention(own);

    project
        .getTasks()
        .withType(ArchtrailTask.class)
        .configureEach(
            task -> {
              task.getArchtrailVersion().convention(extension.getVersion());
              task.getWorkingDir().convention(project.getLayout().getProjectDirectory());
            });

    project
        .getTasks()
        .register(
            "archtrail",
            ArchtrailTask.class,
            task -> {
              task.setGroup("documentation");
              task.setDescription("Runs archtrail with the arguments given by --arg.");
            });
    project
        .getTasks()
        .register(
            "archtrailValidate",
            ArchtrailTask.class,
            task -> {
              task.setGroup("verification");
              task.setDescription("Checks that every architecture diagram can be read.");
              task.getArgs().convention(List.of("validate"));
            });
  }
}
