package io.github.archtrail.maven;

import java.util.ArrayList;
import java.util.List;
import org.apache.maven.plugins.annotations.LifecyclePhase;
import org.apache.maven.plugins.annotations.Mojo;

/**
 * Runs {@code archtrail validate}, in the {@code verify} phase by default: the build fails when a
 * diagram cannot be read. Extra arguments, such as {@code --strict}, go in {@code args}.
 */
@Mojo(
    name = "validate",
    defaultPhase = LifecyclePhase.VERIFY,
    threadSafe = true,
    requiresProject = false)
public class ValidateMojo extends RunMojo {
  @Override
  protected List<String> arguments() {
    List<String> arguments = new ArrayList<>();
    arguments.add("validate");
    arguments.addAll(args);
    return arguments;
  }
}
