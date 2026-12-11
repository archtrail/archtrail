/** An HTTP error from a code host's API, with its status. */
export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/**
 * Updates the first of `ids` that may be edited, and says whether one was. A comment that
 * is someone else's (403) or gone (404) is skipped: anyone can write archtrail's marker,
 * and such a comment must not keep archtrail from commenting.
 */
export async function updateFirst(
  ids: readonly number[],
  update: (id: number) => Promise<unknown>,
): Promise<boolean> {
  for (const id of ids) {
    try {
      await update(id);
      return true;
    } catch (error) {
      if (error instanceof HttpError && (error.status === 403 || error.status === 404)) continue;
      throw error;
    }
  }
  return false;
}
