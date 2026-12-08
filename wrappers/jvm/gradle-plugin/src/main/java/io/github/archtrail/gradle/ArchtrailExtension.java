package io.github.archtrail.gradle;

import org.gradle.api.provider.Property;

/** {@code archtrail { version = "0.5.0" }}: settings shared by every archtrail task. */
public abstract class ArchtrailExtension {
  /** The archtrail version to run. Default: the plugin's version. */
  public abstract Property<String> getVersion();
}
