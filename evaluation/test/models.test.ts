import manifest from '../../models/manifest.json' with { type: 'json' };
import { BOTS, BOT_IDS } from '../../web/src/bots.js';
import { checkManifest } from '../../web/src/models.js';
import { NETWORK_BOTS, isNetworkBot } from '../../web/src/network.js';
import { CONTRACT_VERSION, ENCODING, RULESET } from '@xiangqi/engine';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Here rather than in web/, which has no access to files.
describe('the networks in models/', () => {
  const folder = new URL('../../models/', import.meta.url);
  const { networks } = checkManifest(manifest);

  it('are there for every network bot, and only for them', () => {
    expect(networks.map(({ id }) => id).sort()).toEqual(Object.keys(NETWORK_BOTS).sort());
    expect(BOT_IDS.filter(isNetworkBot).sort()).toEqual(Object.keys(NETWORK_BOTS).sort());
    for (const id of BOT_IDS.filter(isNetworkBot)) expect(BOTS[id].name).toMatch(/^net-/);
  });

  it('are the files the manifest says, for the rules and encoding of today', () => {
    for (const entry of networks) {
      const bytes = readFileSync(new URL(entry.file, folder));
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(entry.sha256);
      expect(bytes.length).toBe(entry.sizeBytes);
      expect(entry).toMatchObject({
        contractVersion: CONTRACT_VERSION,
        encoding: ENCODING,
        ruleset: RULESET,
        name: BOTS[entry.id as keyof typeof BOTS].name,
      });
    }
  });

  it('has no network that the manifest does not list', () => {
    const files = readdirSync(folder).filter((name) => name.endsWith('.onnx'));
    expect(files.sort()).toEqual(networks.map(({ file }) => file).sort());
  });
});
