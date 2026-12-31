import { describe, expect, it } from 'vitest';
import { checkFixture } from './fixtures.js';

const schema = 'xiangqi-fixtures/fen';
const good = {
  schema,
  fixture_schema_version: 1,
  contract_version: 0,
  cases: [{ id: 'a', provenance: { kind: 'handcrafted', source: 'here' } }],
};
const withCase = (over: object) => ({ ...good, cases: [{ ...good.cases[0], ...over }] });

describe('fixture loader', () => {
  it('accepts a well-formed file', () => {
    expect(() => checkFixture(good, 'x', schema)).not.toThrow();
  });

  it.each([
    ['another schema', { ...good, schema: 'xiangqi-fixtures/perft' }, /header/],
    ['another contract version', { ...good, contract_version: 1 }, /header/],
    ['no case list', { ...good, cases: undefined }, /cases is missing/],
    ['an empty case list', { ...good, cases: [] }, /cases is missing or empty/],
    ['a duplicate id', { ...good, cases: [good.cases[0], good.cases[0]] }, /duplicate id a/],
    ['a null case', { ...good, cases: [null] }, /cases\[0\] is not an object/],
    ['an empty id', withCase({ id: '' }), /has no id/],
    ['no provenance', withCase({ provenance: undefined }), /provenance/],
    ['an unknown kind', withCase({ provenance: { kind: 'guess', source: 'x' } }), /provenance/],
    ['an empty source', withCase({ provenance: { kind: 'published', source: ' ' } }), /provenance/],
  ])('rejects %s', (_, file, message) => {
    expect(() => checkFixture(file, 'x', schema)).toThrow(message);
  });

  it('rejects a transforms file with only one of its two lists', () => {
    const file = { ...good, schema: 'xiangqi-fixtures/transforms', positions: good.cases };
    expect(() => checkFixture(file, 'x', file.schema)).toThrow(/moves is missing/);
  });
});
