/**
 * The cases in test/cases/, in the shape of shared/fixtures/ (see engine/test/fixtures.ts), so that
 * they can move there when there is a Python version. Each file is checked when it is read, so a
 * broken case fails loudly instead of testing nothing.
 */

import { readFileSync } from 'node:fs';

const DIR = new URL('./cases/', import.meta.url);

export interface Provenance {
  kind: 'published' | 'handcrafted' | 'generated';
  source: string;
  url?: string;
}

interface Case {
  id: string;
  provenance: Provenance;
}

export interface PerftCase extends Case {
  fen: string;
  depths: Record<string, number>;
}

export interface MovegenCase extends Case {
  fen: string;
  note: string;
  in_check: boolean;
  legal_moves: string[];
}

export interface FenCase extends Case {
  input: string;
  expect: 'accept' | 'reject';
  /** For a rejected input: the package's reason. */
  code?: string;
  note: string;
}

type Check = (c: Record<string, unknown>) => boolean;

const text = (v: unknown): boolean => typeof v === 'string' && v.length > 0;
// A FEN input may be empty on purpose: refusing the empty text is one of the cases.
const input = (v: unknown): boolean => typeof v === 'string';
const SHAPES: Readonly<Record<string, Check>> = {
  perft: (c) =>
    text(c.fen) &&
    typeof c.depths === 'object' &&
    c.depths !== null &&
    Object.keys(c.depths).length > 0 &&
    Object.entries(c.depths).every(([d, n]) => /^[1-9]$/.test(d) && Number.isInteger(n)),
  movegen: (c) =>
    text(c.fen) &&
    text(c.note) &&
    typeof c.in_check === 'boolean' &&
    Array.isArray(c.legal_moves) &&
    c.legal_moves.every(text),
  fen: (c) =>
    input(c.input) &&
    text(c.note) &&
    (c.expect === 'accept' ? c.code === undefined : c.expect === 'reject' && text(c.code)),
};

function readCases(name: keyof typeof SHAPES & string): unknown[] {
  const data = JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')) as Record<
    string,
    unknown
  >;
  const problem = (what: string): Error => new Error(`test/cases/${name}.json: ${what}`);
  if (data.schema !== `chess-fixtures/${name}`) throw problem(`schema ${String(data.schema)}`);
  if (data.fixture_schema_version !== 1) throw problem('fixture_schema_version is not 1');
  if (data.contract_version !== 1) throw problem('contract_version is not 1');
  if (!Array.isArray(data.cases) || data.cases.length === 0) throw problem('no cases');
  const ids = new Set<string>();
  for (const c of data.cases as Record<string, unknown>[]) {
    const id = String(c.id);
    if (!text(c.id) || ids.has(id)) throw problem(`missing or repeated id ${id}`);
    ids.add(id);
    const p = c.provenance as Partial<Provenance> | undefined;
    if (!p || !['published', 'handcrafted', 'generated'].includes(p.kind!) || !text(p.source)) {
      throw problem(`${id}: provenance`);
    }
    if (!SHAPES[name]!(c)) throw problem(`${id}: fields`);
  }
  return data.cases;
}

export const perftCases = (): PerftCase[] => readCases('perft') as PerftCase[];
export const movegenCases = (): MovegenCase[] => readCases('movegen') as MovegenCase[];
export const fenCases = (): FenCase[] => readCases('fen') as FenCase[];
