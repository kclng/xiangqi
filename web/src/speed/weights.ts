/**
 * Made-up weights, evenly spread from -0.05 to 0.05. How fast a network is does not depend on
 * them. `training/xiangqi/speed_test.py` makes the same ones.
 */
export const madeUpWeights = (count: number): Float32Array =>
  fill(new Float32Array(count), (state) => (state / 2 ** 32 - 0.5) / 10);

/** The same for networks that compute in 8 bits: from -64 to 63. */
export const madeUpBytes = (count: number): Int8Array =>
  fill(new Int8Array(count), (state) => (state >>> 25) - 64);

function fill<T extends Float32Array | Int8Array>(weights: T, value: (state: number) => number): T {
  let state = 1;
  for (let i = 0; i < weights.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    weights[i] = value(state);
  }
  return weights;
}
