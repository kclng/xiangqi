/** The cases in test/cases/, in the shape of shared/fixtures/, so that they can move there later. */

import { readFileSync } from 'node:fs';

const DIR = new URL('./cases/', import.meta.url);

export interface PerftFixture {
  cases: { id: string; fen: string; depths: Record<string, number> }[];
}

export interface MovegenFixture {
  cases: { id: string; fen: string; note: string; in_check: boolean; legal_moves: string[] }[];
}

export interface FenFixture {
  accept: { id: string; fen: string; note: string }[];
  refuse: { id: string; fen: string; code: string; note: string }[];
}

export function loadCases<T>(name: string, schema: string): T {
  const data = JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')) as T & {
    schema: string;
  };
  if (data.schema !== schema) throw new Error(`${name}.json: schema ${data.schema}`);
  return data;
}
