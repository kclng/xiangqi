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

export interface EncodingFixture extends Header {
  encoding: string;
  cases: {
    id: string;
    initial_fen: string;
    moves_iccs: string[];
    note: string;
    /** Squares by plane, for reading. `ones` says the same in numbers. */
    pieces: string[][];
    ones: number[];
    repeated: boolean;
    /** Whether a side gave check with every move since the position last came up. */
    own_checks: boolean;
    their_checks: boolean;
    halfmove: number;
    policy: Record<string, number>;
    provenance: Provenance;
  }[];
  values: {
    id: string;
    result: 'red_win' | 'black_win' | 'draw';
    side: 'red' | 'black';
    index: number;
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

export interface GameFixture extends Header {
  cases: {
    id: string;
    initial_fen: string;
    fen_mode?: 'strict' | 'permissive';
    ply_cap: number | null;
    moves_iccs: string[];
    note: string;
    fens: string[];
    result: string;
    reason: string | null;
    in_check: boolean;
    occurrences: number;
    provenance: Provenance;
  }[];
}

export interface RecordFixture extends Header {
  cases: {
    id: string;
    expect: 'accept' | 'reject';
    /** Rejected cases only: the field at fault, or null if the record is not an object. */
    field?: string | null;
    note: string;
    record: unknown;
    provenance: Provenance;
  }[];
}

/** The case lists each schema must have. */
const LISTS: Readonly<Record<string, readonly string[]>> = {
  'xiangqi-fixtures/perft': ['cases'],
  'xiangqi-fixtures/movegen': ['cases'],
  'xiangqi-fixtures/fen': ['cases'],
  'xiangqi-fixtures/transforms': ['positions', 'moves'],
  'xiangqi-fixtures/game': ['cases'],
  'xiangqi-fixtures/record': ['cases'],
  'xiangqi-fixtures/encoding': ['cases', 'values'],
};
/** Files whose answers changed after contract version 0. */
const VERSIONS: Readonly<Record<string, number>> = {
  'xiangqi-fixtures/record': 1,
  'xiangqi-fixtures/encoding': 1,
};
const KINDS = new Set(['published', 'handcrafted', 'generated']);

/** Load a fixture file and check it with `checkFixture`. */
export function loadFixture<T extends Header>(name: string, schema: string): T {
  const data: unknown = JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8'));
  checkFixture(data, name, schema);
  return data as T;
}

/**
 * Check a fixture file's header, that it has the non-empty case lists its schema
 * needs, that case ids are unique, and that every case has a provenance with a
 * known kind and a non-empty source. A malformed file fails here, with its
 * name, rather than as a confusing test failure (or as tests that never run).
 */
export function checkFixture(data: unknown, name: string, schema: string): void {
  const fail = (why: string): never => {
    throw new Error(`shared/fixtures/${name}.json: ${why}`);
  };
  const file = data as Record<string, unknown>;
  const version = VERSIONS[schema] ?? 0;
  if (
    file.schema !== schema ||
    file.fixture_schema_version !== 1 ||
    file.contract_version !== version
  ) {
    fail('unexpected header');
  }
  for (const list of LISTS[schema] ?? fail(`unknown schema ${schema}`)) {
    const items = file[list];
    if (!Array.isArray(items) || items.length === 0) fail(`${list} is missing or empty`);
    const ids = new Set<string>();
    (items as Record<string, unknown>[]).forEach((item, i) => {
      if (typeof item !== 'object' || item === null) return fail(`${list}[${i}] is not an object`);
      const id = item.id ?? item.move;
      if (typeof id !== 'string' || id.trim() === '') return fail(`${list}[${i}] has no id`);
      if (ids.has(id)) fail(`duplicate id ${id} in ${list}`);
      ids.add(id);
      const prov = item.provenance as Partial<Provenance> | undefined;
      const source = prov?.source;
      if (!KINDS.has(prov?.kind ?? '') || typeof source !== 'string' || source.trim() === '') {
        fail(`${list}[${i}] (${id}) has no valid provenance`);
      }
    });
  }
}
