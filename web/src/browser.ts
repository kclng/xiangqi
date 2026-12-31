/** Small helpers around browser APIs. */

import type { Controller } from './controller.js';

/**
 * Open the position link in the address bar, if there is one. Then drop it from
 * there, so that reloading does not open it again.
 */
export function openAddress(controller: Controller): void {
  const { pathname, search, hash } = window.location;
  if (controller.openLink(hash, (question) => window.confirm(question))) {
    window.history.replaceState(null, '', pathname + search);
  }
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
