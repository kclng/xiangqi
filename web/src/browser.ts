/** Small helpers around browser APIs. */

import type { Controller } from './controller.js';
import type { Link } from './link.js';

/**
 * Open the link to a game or position in the address bar, if there is one. Then drop it from
 * there, so that reloading does not open it again.
 */
export function openAddress(controller: Controller): void {
  const { pathname, search, hash } = window.location;
  if (controller.openLink(hash, (question) => window.confirm(question))) {
    window.history.replaceState(null, '', pathname + search);
  }
}

/** Offer a link through the share sheet, or copy it. Returns a message to show, or null. */
export async function shareLink({ url, to }: Link): Promise<string | null> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ url });
      return null;
    } catch (error) {
      // Closed without sharing. Not every browser makes this a DOMException.
      if ((error as { name?: unknown } | null)?.name === 'AbortError') return null;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return `Link to this ${to} copied.`;
  } catch {
    window.prompt(`Copy this link to the ${to}:`, url);
    return null;
  }
}
