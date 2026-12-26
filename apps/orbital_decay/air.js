/* Air density and drag scaling for the orbital decay simulator.
   Densities: U.S. Standard Atmosphere 1976 (kg/m^3). Between the rows the logarithm is interpolated. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DecayAir = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TABLE = [
    [0, 1.225], [5, 0.7364], [10, 0.4135], [20, 0.08891], [30, 0.01841], [40, 3.996e-3], [50, 1.027e-3],
    [60, 3.097e-4], [70, 8.283e-5], [80, 1.846e-5], [90, 3.416e-6], [100, 5.606e-7], [110, 9.708e-8],
    [120, 2.222e-8], [130, 8.152e-9], [140, 3.831e-9], [150, 2.076e-9], [175, 6.4e-10], [200, 2.541e-10],
    [250, 6.073e-11], [300, 1.916e-11], [350, 7.014e-12], [400, 2.803e-12], [500, 5.215e-13], [600, 1.137e-13],
    [700, 3.07e-14], [800, 1.136e-14], [900, 5.759e-15], [1000, 3.561e-15]
  ];
  const H = TABLE.map((r) => r[0] * 1000), L = TABLE.map((r) => Math.log(r[1]));
  const LAST = H.length - 1;

  function density(h) {
    if (h <= 0) return TABLE[0][1];
    let i = LAST - 1;                       // above 1000 km the last slope is carried on
    while (i > 0 && h < H[i]) i--;
    return Math.exp(L[i] + (L[i + 1] - L[i]) * (h - H[i]) / (H[i + 1] - H[i]));
  }

  // Real decay takes months, so drag is magnified high up. The magnified drag never exceeds
  // MAX_SHARE of gravity: the path stays a spiral, and in dense air the real drag takes over.
  const MAX_SHARE = 5e-4;
  function boost(realDrag, gravity, wanted) {
    if (realDrag <= 0) return wanted;
    return Math.max(1, Math.min(wanted, MAX_SHARE * gravity / realDrag));
  }
  return { density, boost, MAX_SHARE };
});
