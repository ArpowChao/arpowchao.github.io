/* One set of ball and air physics for every baseball page (SPIN pitching, BARREL batting, the overview page).
 * Only the tuning stays with each page, because each was matched to its own data:
 *   SPIN   drag 0.33,  lift × 1      (pitch model default)
 *   BARREL drag 0.398, lift × 1.042  (matched to carries of about 83 / 114 / 103 m at 10° / 28° / 45°)
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BaseballAero = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const RADIUS = 0.0366;                         // m
  const BALL = { mass: 0.145, radius: RADIUS, area: Math.PI * RADIUS * RADIUS };
  const G = 9.80665;
  const RHO_ISA = 1.225;                         // kg/m³ at sea level, 15 °C
  const RHO_20C = 1.2;                           // kg/m³ at sea level, about 20 °C (used by SPIN)
  const COORS_M = 1600;                          // altitude of Coors Field, Denver

  // Lift coefficient from spin parameter S = r·ω⊥ / v (Sawicki, Hubbard & Stronge, Am. J. Phys. 71, 1152, 2003).
  function liftCoefficient(S) { return S > 1e-9 ? 1 / (2.32 + 0.4 / S) : 0; }

  // Air density at an altitude (standard atmosphere, up to 5000 m), scaled from a chosen sea-level value.
  function airDensity(altitudeM, seaLevel) {
    const h = Math.min(5000, Math.max(-200, Number(altitudeM) || 0));
    return (seaLevel || RHO_ISA) * Math.pow(1 - 2.25577e-5 * h, 4.25588);
  }
  return { BALL, G, RHO_ISA, RHO_20C, COORS_M, liftCoefficient, airDensity };
});
