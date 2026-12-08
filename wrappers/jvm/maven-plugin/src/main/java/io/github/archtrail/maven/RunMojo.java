package io.github.archtrail.maven;

import io.github.archtrail.launcher.Launcher;
import io.github.archtrail.launcher.LauncherException;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import org.apache.maven.plugin.AbstractMojo;
import org.apache.maven.plugin.MojoExecutionException;
import org.apache.maven.plugin.MojoFailureException;
import org.apache.maven.plugins.annotations.Mojo;
import org.apache.maven.plugins.annotations.Parameter;

/**
 * Runs archtrail with the given arguments, e.g. {@code mvn archtrail:run
 * -Darchtrail.args=build,-o,target/architecture}. The first run downloads the archtrail release
 * for this machine (Node.js included) and keeps it in the user's cache.
 */
@Mojo(name = "run", threadSafe = true, requiresProject = false)
public class RunMojo extends AbstractMojo {
  /** Arguments for archtrail; on the command line, separated by commas. */
  @Parameter(property = "archtrail.args")
  protected List<String> args = new ArrayList<>();

  /** archtrail version to run. Default: the plugin's version. */
  @Parameter(property = "archtrail.version")
  protected String version;

  /** Directory archtrail runs in. */
  @Parameter(property = "archtrail.workingDirectory", defaultValue = "${basedir}")
  protected File workingDirectory;

  /** Skip the run. */
  @Parameter(property = "archtrail.skip", defaultValue = "false")
  protected boolean skip;

  /** Fail the build when archtrail exits with an error. */
  @Parameter(property = "archtrail.failOnError", defaultValue = "true")
  protected boolean failOnError;

  @Parameter(defaultValue = "${plugin.version}", readonly = true)
  protected String pluginVersion;

  /** The arguments archtrail runs with. */
  protected List<String> arguments() {
    return args;
  }

  @Override
  public void execute() throws MojoExecutionException, MojoFailureException {
    if (skip) {
      getLog().info("archtrail: skipped");
      return;
    }
    List<String> arguments = arguments();
    int code;
    try {
      String wanted = version == null || version.isBlank() ? pluginVersion : version;
      code = new Launcher().run(wanted, arguments, workingDirectory.toPath(), System.err);
    } catch (LauncherException e) {
      throw new MojoExecutionException("archtrail: " + e.getMessage(), e);
    } catch (IOException e) {
      throw new MojoExecutionException("archtrail could not run: " + e.getMessage(), e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new MojoExecutionException("archtrail was interrupted", e);
    }
    if (code != 0) {
      String message = "archtrail " + String.join(" ", arguments) + " exited with code " + code;
      if (failOnError) throw new MojoFailureException(message);
      getLog().warn(message);
    }
  }
}
