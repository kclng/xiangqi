/**
 * Made-up weights in 16 bits, as their bits: 0.016 to 0.031, half of them negative. How fast a
 * network is does not depend on them. `training/xiangqi/speed_networks.py` makes the same ones.
 */
export const madeUpHalves = (count: number): Uint16Array =>
  fill(
    new Uint16Array(count),
    (state) => ((state >>> 31) << 15) | 0x2400 | ((state >>> 21) & 0x3ff),
  );

/** The same for networks that compute in 8 bits: from -64 to 63. */
export const madeUpBytes = (count: number): Int8Array =>
  fill(new Int8Array(count), (state) => (state >>> 25) - 64);

function fill<T extends Uint16Array | Int8Array>(weights: T, value: (state: number) => number): T {
  let state = 1;
  for (let i = 0; i < weights.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    weights[i] = value(state);
  }
  return weights;
}
