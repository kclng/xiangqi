/**
 * `models/manifest.json`: the networks that the app can play with (spec §3.4). The build ships
 * only what it lists, and the worker checks each file before it uses it. No engine here, as the
 * build reads this file too.
 *
 * Fields may be added without a new `schemaVersion`. A new version means that an older page
 * cannot read the manifest any more, and it says so rather than guess.
 */

export const SCHEMA_VERSION = 1;
/** The limits of the spec: no checkpoint above 10 MB, and 50 MB in all. */
export const MAX_BYTES = 10_000_000;
export const MAX_TOTAL_BYTES = 50_000_000;

export interface Rating {
  readonly value: number;
  /** The range that holds it with a chance of 95%. */
  readonly low: number;
  readonly high: number;
  readonly games: number;
  /** What the numbers are measured against. Not Elo. */
  readonly anchor: string;
}

/** Where a network came from (spec §3.4). More may be added. */
export interface Provenance {
  readonly data: string;
  /** Under which terms its data may be used, which decides the network's own license. */
  readonly dataLicense: string;
  /** Whose moves or scores it learned: "none" if only the games' own. */
  readonly teacher: string;
  /** How much the teacher searched for each label: "none" without one. */
  readonly nodeBudget: string;
  readonly [more: string]: string;
}

export interface NetworkEntry {
  /** Also the bot's id in `bots.ts`, and in saved games. Never renamed. */
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  /** In `models/`, with the start of its SHA-256 in the name. */
  readonly file: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly contractVersion: number;
  readonly encoding: string;
  readonly ruleset: string;
  readonly onnx: {
    readonly opset: number;
    readonly precision: string;
    readonly inputShape: readonly (number | string)[];
  };
  /** As the app plays it, which may differ from how the benchmark does. Null until measured. */
  readonly rating: Rating | null;
  readonly provenance: Provenance;
  /** Never empty, and never "TBD": a network without one may not be published. */
  readonly license: string;
  /** How many positions a search looks at with it: 0 is none. */
  readonly defaultSimulations: number;
  readonly weaknesses: readonly string[];
}

export interface Manifest {
  readonly schemaVersion: number;
  readonly networks: readonly NetworkEntry[];
}

const SHA256 = /^[0-9a-f]{64}$/;

/** Throws unless every entry is complete, and its file could be shipped. */
export function checkManifest(value: unknown): Manifest {
  const manifest = value as Manifest;
  if (manifest?.schemaVersion !== SCHEMA_VERSION) {
    throw new RangeError(
      `models: schema version ${manifest?.schemaVersion}, not ${SCHEMA_VERSION}`,
    );
  }
  if (!Array.isArray(manifest.networks)) throw new RangeError('models: no list of networks');
  const ids = new Set<string>();
  let total = 0;
  for (const entry of manifest.networks) {
    const { id, file, sha256, sizeBytes } = entry;
    const problem = (what: string): never => {
      throw new RangeError(`models: ${id ?? '?'}: ${what}`);
    };
    if (typeof id !== 'string' || ids.has(id)) problem('no id, or twice');
    ids.add(id);
    if (typeof sha256 !== 'string' || !SHA256.test(sha256)) problem('no SHA-256');
    // Plain names only: the file must stay in the folder.
    if (typeof file !== 'string' || !/^[\w.-]+\.onnx$/.test(file)) problem('no file');
    if (!file.includes(sha256.slice(0, 8))) problem('the start of its SHA-256 is not in its name');
    if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_BYTES) {
      problem(`${sizeBytes} bytes, above ${MAX_BYTES}`);
    }
    total += sizeBytes;
    const { license, provenance, weaknesses } = entry;
    if (typeof license !== 'string' || !license.trim() || /^\s*TBD/i.test(license)) {
      problem('no license: it may not be published');
    }
    for (const field of ['data', 'dataLicense', 'teacher', 'nodeBudget'] as const) {
      if (typeof provenance?.[field] !== 'string' || !provenance[field].trim()) {
        problem(`no ${field} in its provenance`);
      }
    }
    if (!Array.isArray(weaknesses)) problem('no weaknesses');
  }
  if (total > MAX_TOTAL_BYTES) throw new RangeError(`models: ${total} bytes in all`);
  return manifest;
}
