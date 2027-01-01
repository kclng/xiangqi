/**
 * Made-up weights, evenly spread from -0.05 to 0.05. How fast a network is does not depend on
 * them. `training/xiangqi/speed_test.py` makes the same ones.
 */
export function madeUpWeights(count: number): Float32Array {
  const weights = new Float32Array(count);
  let state = 1;
  for (let i = 0; i < count; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    weights[i] = (state / 2 ** 32 - 0.5) / 10;
  }
  return weights;
}
