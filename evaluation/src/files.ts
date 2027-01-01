import { renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Under another name first, so that there is never half a file, and the old one until the end. */
export function replaceText(file: URL | string, text: string): void {
  const path = typeof file === 'string' ? file : fileURLToPath(file);
  // Two commands at once must not write into the same one.
  const unfinished = `${path}.${process.pid}.unfinished`;
  writeFileSync(unfinished, text);
  renameSync(unfinished, path);
}
