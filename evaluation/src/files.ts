import { renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Under another name first, so that there is never half a file, and the old one until the end. */
export function replaceText(file: URL | string, text: string): void {
  const path = typeof file === 'string' ? file : fileURLToPath(file);
  writeFileSync(`${path}.unfinished`, text);
  renameSync(`${path}.unfinished`, path);
}
