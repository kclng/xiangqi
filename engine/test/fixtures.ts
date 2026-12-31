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
  cases: { id: string; fen: string; depths: Record<string, number>; provenance: Provenance }[];
}

export interface MovegenFixture extends Header {
  cases: {
    id: string;
    fen: string;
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
  positions: { id: string; fen: string; mirror: string; color_swap: string }[];
  moves: { move: string; mirror: string; color_swap: string }[];
}

export function loadFixture<T extends Header>(name: string, schema: string): T {
  const data = JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')) as T;
  if (data.schema !== schema || data.fixture_schema_version !== 1 || data.contract_version !== 0) {
    throw new Error(`unexpected fixture header in ${name}.json`);
  }
  return data;
}
