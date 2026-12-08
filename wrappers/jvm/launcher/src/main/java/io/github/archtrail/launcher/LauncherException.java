package io.github.archtrail.launcher;

/** Something the person running archtrail can fix: the message says what. */
public final class LauncherException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  public LauncherException(String message) {
    super(message);
  }
}
