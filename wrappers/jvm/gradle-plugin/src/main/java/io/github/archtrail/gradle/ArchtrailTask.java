package io.github.archtrail.gradle;

import io.github.archtrail.launcher.Launcher;
import io.github.archtrail.launcher.LauncherException;
import java.io.IOException;
import java.util.List;
import org.gradle.api.DefaultTask;
import org.gradle.api.GradleException;
import org.gradle.api.file.DirectoryProperty;
import org.gradle.api.provider.ListProperty;
import org.gradle.api.provider.Property;
import org.gradle.api.tasks.Input;
import org.gradle.api.tasks.Internal;
import org.gradle.api.tasks.TaskAction;
import org.gradle.api.tasks.UntrackedTask;
import org.gradle.api.tasks.options.Option;

/**
 * Runs archtrail with the given arguments. The first run downloads the archtrail release for
 * this machine (Node.js included) and keeps it in the user's cache.
 *
 * <pre>
 * tasks.register&lt;io.github.archtrail.gradle.ArchtrailTask&gt;("architectureSite") {
 *     args.set(listOf("build", "-o", "build/architecture"))
 * }
 * </pre>
 */
@UntrackedTask(because = "archtrail reads the diagrams and git history itself")
public abstract class ArchtrailTask extends DefaultTask {
  /** Arguments for archtrail; on the command line, {@code --arg=validate --arg=--strict}. */
  @Input
  @Option(option = "arg", description = "An argument for archtrail; repeat for several.")
  public abstract ListProperty<String> getArgs();

  /** The archtrail version to run. */
  @Input
  public abstract Property<String> getArchtrailVersion();

  /** The directory archtrail runs in. Default: the project directory. */
  @Internal
  public abstract DirectoryProperty getWorkingDir();

  @TaskAction
  public void run() {
    List<String> args = getArgs().get();
    int code;
    try {
      code =
          new Launcher()
              .run(
                  getArchtrailVersion().get(),
                  args,
                  getWorkingDir().get().getAsFile().toPath(),
                  System.err);
    } catch (LauncherException e) {
      throw new GradleException("archtrail: " + e.getMessage(), e);
    } catch (IOException e) {
      throw new GradleException("archtrail could not run: " + e.getMessage(), e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new GradleException("archtrail was interrupted", e);
    }
    if (code != 0) {
      throw new GradleException(
          "archtrail " + String.join(" ", args) + " exited with code " + code);
    }
  }
}
