import { afterEach, describe, expect, it, vi } from 'vitest';
import { shareLink } from '../src/browser.js';

const URL = 'https://example.org/xiangqi/#fen=x';
afterEach(() => vi.unstubAllGlobals());

describe('shareLink', () => {
  const setUp = (
    share?: () => Promise<void>,
    copy: () => Promise<void> = async () => undefined,
  ) => {
    const writeText = vi.fn(copy);
    const prompt = vi.fn();
    vi.stubGlobal('navigator', { share, clipboard: { writeText } });
    vi.stubGlobal('window', { prompt });
    return { writeText, prompt };
  };
  const fail = (name: string) => () => Promise.reject(new DOMException('no', name));

  it('uses the share sheet, and says nothing when it is closed', async () => {
    for (const share of [async () => undefined, fail('AbortError')]) {
      const { writeText } = setUp(vi.fn(share));
      expect(await shareLink({ url: URL, to: 'game' })).toBe(null);
      expect(writeText).not.toHaveBeenCalled();
    }
  });

  it('copies the link when there is no share sheet or it fails', async () => {
    for (const share of [undefined, fail('NotAllowedError')]) {
      const { writeText } = setUp(share);
      expect(await shareLink({ url: URL, to: 'game' })).toBe('Link to this game copied.');
      expect(writeText).toHaveBeenCalledWith(URL);
    }
  });

  it('shows the link when it cannot be copied', async () => {
    const { prompt } = setUp(undefined, fail('NotAllowedError'));
    expect(await shareLink({ url: URL, to: 'game' })).toBe(null);
    expect(prompt.mock.calls[0]).toContain(URL);
  });
});
