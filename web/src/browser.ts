/** Small helpers around browser APIs. */

/** Drop a position link from the address bar, so reloading does not open it again. */
export function clearHash(): void {
  const { pathname, search, hash } = window.location;
  if (hash) window.history.replaceState(null, '', pathname + search);
}

/** Offer a link through the share sheet, or copy it. Returns a message to show, or null. */
export async function shareLink(url: string): Promise<string | null> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ url });
      return null;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return null; // closed
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'Link to this position copied.';
  } catch {
    window.prompt('Copy this link to the position:', url);
    return null;
  }
}
