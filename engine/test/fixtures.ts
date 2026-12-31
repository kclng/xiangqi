import { readFileSync } from 'node:fs';

const DIR = new URL('../../shared/fixtures/', import.meta.url);

export interface Provenance {
  kind: 'published' | 'handcrafted' | 'generated';
  source: string;
  url?: string;
}

interface Header {
  schema: string;
  fixture_schema_version: number;
  contract_version: number;
}

export interface PerftFixture extends Header {
  cases: {
    id: string;
    fen: string;
    original_fen: string;
    dialect: string;
    depths: Record<string, number>;
    provenance: Provenance;
  }[];
}

export interface MovegenFixture extends Header {
  cases: {
    id: string;
    fen: string;
    fen_mode?: 'strict' | 'permissive';
    note: string;
    in_check: boolean;
    legal_moves: string[];
    provenance: Provenance;
  }[];
}

export interface FenFixture extends Header {
  cases: {
    id: string;
    mode: 'strict' | 'permissive';
    input: string;
    expect: 'accept' | 'reject';
    canonical?: string;
    normalizations?: string[];
    note: string;
    provenance: Provenance;
  }[];
}

export interface TransformsFixture extends Header {
  positions: {
    id: string;
    fen: string;
    mirror: string;
    color_swap: string;
    provenance: Provenance;
  }[];
  moves: { move: string; mirror: string; color_swap: string; provenance: Provenance }[];
}

const KINDS = new Set(['published', 'handcrafted', 'generated']);

/**
 * Load a fixture file and check its header, that every case has a provenance
 * with a known kind and a source, and that case ids are unique. A malformed
 * file fails here, with its name, rather than as a confusing test failure.
 */
export function loadFixture<T extends Header>(name: string, schema: string): T {
  const data = JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')) as T;
  const fail = (why: string): never => {
    throw new Error(`shared/fixtures/${name}.json: ${why}`);
  };
  if (data.schema !== schema || data.fixture_schema_version !== 1 || data.contract_version !== 0) {
    fail('unexpected header');
  }
  const record = data as unknown as Record<string, unknown>;
  for (const list of ['cases', 'positions', 'moves']) {
    const items = record[list];
    if (items === undefined) continue;
    if (!Array.isArray(items)) fail(`${list} is not an array`);
    const ids = new Set<string>();
    (items as Record<string, unknown>[]).forEach((item, i) => {
      const id = (item.id ?? item.move) as unknown;
      if (typeof id !== 'string') fail(`${list}[${i}] has no id`);
      if (ids.has(id as string)) fail(`duplicate id ${String(id)} in ${list}`);
      ids.add(id as string);
      const prov = item.provenance as Partial<Provenance> | undefined;
      if (!prov || !KINDS.has(prov.kind ?? '') || typeof prov.source !== 'string') {
        fail(`${list}[${i}] (${String(id)}) has no valid provenance`);
      }
    });
  }
  return data;
}
