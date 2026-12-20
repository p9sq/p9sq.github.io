// planetRadius.js
// 18-option planet/moon radius calculator — forward (mass→radius) and inverse (radius→mass)
// Improved: density fix, chthonian physics, smooth HJ inflation onset, rockyIcy bounds,
//           predIcy inverse fix, youngGiant bisection fix, hotJupiter inverse, formatted output.

const readline = require("readline");

// ---------------------------------------------------------------------------
// Physical constants
// ---------------------------------------------------------------------------
const EARTH_RADIUS_KM = 6378.137; // IAU equatorial radius of Earth (km), the R_Earth unit
const EARTH_MEAN_RADIUS_KM = 6371.0; // volumetric mean radius, the base of EARTH_DENSITY
const EARTH_MASS_KG = 5.9722e24;
// Earth mean density (g/cm³) from mass and mean radius, so asteroid densities close exactly
const EARTH_DENSITY =
  EARTH_MASS_KG / ((4 / 3) * Math.PI * Math.pow(6371.0e3, 3)) / 1000;
const M_JUP = 317.8; // Jupiter mass in Earth masses
const R_JUP_RE = 71492 / EARTH_RADIUS_KM; // Jupiter equatorial radius (71492 km) in R_Earth
const MAX_R_EARTH = 2.3 * R_JUP_RE; // physical upper limit for hot Jupiters (~2.3 RJ, above HAT-P-67 Ab at ~2.14 RJ)
const AU_M = 1.496e11; // 1 AU in metres
const SIGMA = 5.6704e-8; // Stefan-Boltzmann constant (W/m²/K⁴)
const L_SUN = 3.828e26; // Solar luminosity (W)
const R_SUN = 6.957e8; // Solar radius (m)
const S_EARTH = 1361.0; // Earth's incident stellar flux (W/m²)
const GAS_EXP_SUB = 0.1416; // sub-Jupiter gas giant exponent, Saturn and Jupiter equatorial radii

// Volumetric mean radius divided by equatorial radius. Radii here are equatorial,
// density needs the volume, so each class gets the ratio of its anchor bodies.
const EARTH_VOL = EARTH_MEAN_RADIUS_KM / EARTH_RADIUS_KM;
const JUP_VOL = 69911 / 71492;
const SAT_VOL = 58232 / 60268;
const ICE_VOL = (25362 / 25559 + 24622 / 24764) / 2; // Uranus and Neptune mean
const VOL_FACTOR = {
  iron: EARTH_VOL,
  rocky: EARTH_VOL,
  water: EARTH_VOL,
  carbonia: EARTH_VOL,
  chthonian: EARTH_VOL,
  custom: EARTH_VOL,
  iceGiant: ICE_VOL,
  youngGiant: JUP_VOL,
  megaEarth: EARTH_VOL,
  // Moons, asteroids, transit radii and hot Jupiters stay at 1. Their anchors are
  // mean radii of near-spherical bodies, or tidally locked.
};

// ---------------------------------------------------------------------------
// Calibration anchors. Radii are in R_Earth = 6378.137 km (equatorial).
// Moon and Mercury anchors are mean radii divided by 6378.137.
// Saturn, Jupiter, Uranus and Neptune anchors are equatorial radii.
//   Mercury:   0.0553  M_E -> 0.3825 R_E, density 5.427 g/cm³  (iron model, fitted)
//   Earth:     1.0     M_E -> 1.0    R_E, density 5.514 g/cm³
//   Tethys:    0.000103 M_E -> 0.0829 R_E  \
//   Dione:     0.000185 M_E -> 0.0975 R_E   | predIcy small-body fit
//   Rhea:      0.000377 M_E -> 0.1195 R_E  /
//   Callisto:  0.0180  M_E -> 0.3780 R_E   \
//   Titan:     0.0225  M_E -> 0.4038 R_E    | icyBody fit (Pluto not well-described here)
//   Ganymede:  0.0248  M_E -> 0.4130 R_E   /
//   Triton:    0.00359 M_E -> 0.2118 R_E  \ rockyIcy 2-point fit
//   Europa:    0.00804 M_E -> 0.2448 R_E  / (valid range: ~0.002–0.020 M_E)
//   Uranus:    14.54   M_E -> 4.007  R_E, density 1.270 g/cm³
//   Neptune:   17.15   M_E -> 3.883  R_E, density 1.638 g/cm³
//   Saturn:    95.16   M_E -> 9.4492 R_E, density 0.687 g/cm³
//   Jupiter:   317.83  M_E -> 11.2089 R_E, density 1.326 g/cm³
// Moon fit scales are the old scales times 6371.0/6378.137. The exponents did not change.
// ---------------------------------------------------------------------------

const COMPOSITIONS = {
  iron: {
    label: "Iron planet (Mercury-like, large iron core)",
    scale: 0.78877, // fitted to Mercury (0.0553 M_E, 0.3825 R_E)
    exponent: 0.25,
  },
  rocky: {
    label: "Rocky planet (Earth-like, silicate mantle)",
    scale: 1.0,
    exponent: 0.27,
  },
  water: {
    label: "Water/ocean world (ice-rich, volatile-heavy)",
    scale: 1.26,
    exponent: 0.27,
  },
  icyBody: {
    // Calibrated to Callisto, Titan, Ganymede.
    // Pluto (0.00218 M_E, 0.187 R_E, 1.86 g/cm³) is rocky-icy in composition
    // and is not well-described by this model — see rockyIcy.
    label: "Icy body (Titan/Ganymede-like, ice-dominated)",
    scale: 1.23212,
    exponent: 0.2948,
  },
  predIcy: {
    // Two-segment model — the segments are intentionally discontinuous at 0.002 M_Earth:
    //   <= 0.002 M_Earth: power law calibrated by least-squares to Tethys, Dione, Rhea
    //     (volumetric mean radii from NASA fact sheets):
    //       Tethys: 0.000103 ME → 529 km (0.0829 RE), ρ = 0.984 g/cm³
    //       Dione:  0.000185 ME → 622 km (0.0975 RE), ρ = 1.476 g/cm³
    //       Rhea:   0.000377 ME → 762 km (0.1195 RE), ρ = 1.233 g/cm³
    //     Model reproduces all three to within <1%. Valid down to ~Tethys mass (~1e-4 ME).
    //     Below that it extrapolates — at Proteus scale (7e-6 ME) use rockyIcy instead.
    //     Note: at sub-moon masses (< ~0.001 ME) predIcy density exceeds the rocky model
    //     because both power laws extrapolate far below their calibration ranges. This is
    //     a known limitation, not a bug — real icy moons and rocky moons overlap in density
    //     at small sizes (Tethys 0.98, Dione 1.48, Rhea 1.23 g/cm³ vs. rocky model ~1.0–1.5).
    //   >  0.002 M_Earth: extended fit for high-ice-fraction larger bodies
    //     -> at 1 M_Earth:  R~1.41 R_E, ρ~1.97 g/cm³ (less dense than water world)
    //     -> at 10 M_Earth: R~2.81 R_E, ρ~2.48 g/cm³
    label:
      "Predominantly icy (Tethys/Dione/Rhea-like, extended to super-Earths)",
    scale: 1.09957,
    exponent: 0.2816,
    scaleExt: 1.40842,
    exponentExt: 0.3,
  },
  rockyIcy: {
    // Two-point fit to Triton and Europa. Valid range: ~0.002–0.020 M_Earth.
    // Returns null outside this range — model collapses to unphysical densities beyond it.
    label: "Rocky-icy body (Europa/Triton-like, rock core + ice shell)",
    scale: 0.58315,
    exponent: 0.1799,
  },
  carbonia: {
    label: "Carbon planet (SiC/diamond interior)",
    scale: 1.0357,
    exponent: 0.27,
  },
  miniNeptune: {
    // Exponent 0.60 calibrated to K2-18b (8.63 M_E → 2.37 R_E) and
    // GJ 436b (21.36 M_E → 4.22 R_E). Anchored at 5 M_E = 1.7 R_E.
    label: "Mini-Neptune (volatile H/He envelope, sub-Neptune)",
    scale: 1.7,
    exponent: 0.6,
  },
  iceGiant: {
    label: "Ice giant (Uranus/Neptune-like)",
    // Checked against the Müller et al. (2024) volatile-rich relation, R = 0.56 M^0.67.
    // It gives Uranus 16% low and Neptune 3% low, so the fit below stays. Uranus and
    // Neptune do not follow one mass-radius trend, because Uranus is lighter and larger.
    // Power law R = scale * M^exponent.
    // Exponent 0.20 is an empirical least-squares fit to the Lopez & Fortney (2014)
    // cold theoretical grid at 10% H/He envelope fraction across 10–30 M_E (anchor
    // points below) — NOT a first-principles degeneracy-pressure derivation.
    // Note: a fully electron-degenerate interior (Γ=5/3 polytrope, the white-dwarf
    // limit) actually gives R ∝ M^(-1/3) — radius SHRINKING with mass — the opposite
    // sign from what's used here. That regime only sets in around Jupiter-to-brown-
    // dwarf masses; at 10–30 M_E the interior is merely partially compressed, so radius
    // still grows with mass, just more slowly (~0.20) than a classical, less-compressed
    // rocky/icy body (~0.27-0.30).
    // Scale 2.2715 is the geometric mean of the Uranus and Neptune fits (exponent fixed at 0.20),
    // so both land within about 3%. The old scale 2.2441 fitted the grid points below better.
    // Grid anchors for reference:
    //   [10, 3.50], Uranus (14.54, 4.007), Neptune (17.15, 3.883), [20, 4.05],
    //   [25, 4.25], [30, 4.45]  — theoretical values from Lopez & Fortney 2014.
    // Uranus/Neptune reproduced to within ~3% — unavoidable since they are
    // non-monotonic (Neptune denser despite higher mass), likely due to differing
    // rock/ice ratios rather than a smooth mass-radius trend.
    // Valid range: 10–30 M_E. Below 10 M_E use Mini-Neptune; above 30 M_E use Gas giant.
    scale: 2.2715,
    exponent: 0.2,
  },
  gasGiant: {
    label: "Gas giant (cold, Saturn/Jupiter-like, up to ~30 M_Jupiter)",
    scale: R_JUP_RE, // Jupiter equatorial; sub-Jupiter exponent is GAS_EXP_SUB
  },
  hotJupiter: {
    // No simple scale/exponent — handled by dedicated flow (mode 1)
    // and cold-baseline inversion (mode 2).
    label: "Hot Jupiter (irradiation-inflated gas giant)",
  },
  chthonian: {
    // Stripped gas/ice giant cores are predominantly iron+silicate and therefore
    // DENSER than rocky planets of the same mass, not less dense.
    // Calibrated intermediate between iron (scale 0.80) and rocky (scale 1.00):
    //   At  5 M_Earth: R ≈ 1.43 R_E, ρ ≈  9.4 g/cm³
    //   At 15 M_Earth: R ≈ 1.97 R_E, ρ ≈ 10.7 g/cm³
    //   At 50 M_Earth: R ≈ 2.73 R_E, ρ ≈ 13.5 g/cm³
    // Reference: CoRoT-7b (~7 M_E, ~1.58 R_E, ρ ~8.5 g/cm³)
    label: "Chthonian planet (stripped gas/ice giant core)",
    scale: 0.95,
    exponent: 0.27,
  },
  youngGiant: {
    // Two-segment power-law contraction calibrated against Baraffe et al. (2003)
    // non-irradiated cooling tracks. Typical error vs. tabulated values: ~3-5%.
    //
    // R(M,t) uses three anchor radii per mass (all in R_Jupiter):
    //   R0: t=0.001 Gyr (1 Myr, rapid contraction phase)
    //   R1: t=0.100 Gyr (transition to slow cooling)
    //   R2: t=5.0   Gyr (cold equilibrium floor)
    //
    // Baraffe 2003 anchor points:
    //   1 MJ:  1.30 → 1.12 → 1.00  (at 1, 100, 5000 Myr)
    //   13 MJ: 1.70 → 1.38 → 1.20
    //
    // Extended range 13–30 MJ (super-Jovian / sub-brown-dwarf):
    //   Log-linear interpolation from 13 MJ anchors to 30 MJ anchors.
    //   30 MJ cold floor R2=0.87 RJ reflects electron degeneracy shrinking the radius
    //   in the brown-dwarf transition regime. Calibrated against:
    //   GJ 504 b (Baburaj et al. 2026): ~25 MJ, ~3 Gyr → R=0.92 RJ (model: ~0.99 RJ, ~8% high).
    //   Note: the deuterium-burning limit (~13 MJ) does not preclude planet-like formation —
    //   GJ 504 b at 25 MJ shows super-stellar metallicity consistent with core accretion.
    //
    // Sub-Jupiter (<1 MJ): linear blend, 0.1→1.0 MJ.
    // Saturn (0.299 MJ, 0.843 RJ at 4.6 Gyr) reproduced to ~7% — linear blend limitation.
    label:
      "Young gas giant (Kelvin-Helmholtz contraction, 0.1–30 M_Jupiter, age in Gyr)",
  },
  rockyAsteroid: {
    // Constant bulk density model: R = (3M / 4πρ)^(1/3) = scale * M^(1/3)
    // scale = (3*ME / (4π * ρ_kg/m³))^(1/3) / RE
    //
    // Target density: 2.0 g/cm³ — a broad average for rocky/stony small bodies,
    // between porous rubble piles (~1.2–1.9, e.g. Bennu 1.26, Ryugu 1.19)
    // and consolidated/differentiated bodies (Eros 2.67, Vesta 3.46).
    // Constant density is appropriate because gravity compression is negligible
    // at small-body scales. Real densities vary enormously (0.5–3.5 g/cm³) —
    // treat outputs as order-of-magnitude estimates.
    //
    // Calibration anchors (real measured values):
    //   Itokawa: 3.51e10 kg → ~0.16 km  (model: 0.16 km, err ~1%)
    //   Eros:    6.69e15 kg → ~8.4  km  (model: 9.3  km, err ~10%)
    //   Ceres:   9.39e20 kg → ~470  km  (model: 482  km, err ~3%)
    // Valid range: ~1e9 kg to ~0.001 M_Earth (roughly pebble to dwarf-planet scale).
    label: "Rocky asteroid/comet (silicate/metallic, ~2.0 g/cm³)",
    scale: 1.400591, // (3*ME/(4π*2000 kg/m³))^(1/3) / 6378.137 km
    exponent: 1 / 3,
    densityGcm3: 2.0,
  },
  icyAsteroid: {
    // Constant bulk density model: same form as rockyAsteroid.
    // Target density: 0.55 g/cm³ — calibrated to 67P/Churyumov-Gerasimenko
    // (measured 0.533 g/cm³, Pätzold et al. 2016) and consistent with
    // Tempel 1 (~0.62) and Halley (~0.60). Highly porous (72–74% void space).
    //
    // Calibration anchors:
    //   67P:    9.98e12 kg → ~2.0 km  (model: 1.6 km, err ~-18%)
    //   Halley: 2.2e14  kg → ~5.5 km  (model: 4.6 km, err ~-17%)
    //   Chiron: 1.9e18  kg → ~90  km  (model: 94  km, err ~4%)
    // Larger errors at small sizes reflect real variability in cometary porosity.
    // Valid range: ~1e9 kg to ~0.001 M_Earth.
    label: "Icy asteroid/comet (cometary nucleus, ~0.55 g/cm³)",
    scale: 2.153776, // (3*ME/(4π*550 kg/m³))^(1/3) / 6378.137 km
    exponent: 1 / 3,
    densityGcm3: 0.55,
  },
  megaEarth: {
    // Seager et al. (2007) fit for cold solid planets. Handled in seagerRadius(),
    // the composition comes from MEGA_COMPS.
    label: "Mega-Earth (solid planet above 10 M_Earth, Seager et al. 2007)",
  },
  empiricalRocky: {
    // Source chosen at run time, see EMP_SOURCES and setEmpiricalSource().
    label: "Empirical rocky",
    scale: 1.03,
    exponent: 0.29,
  },
  empiricalSubNeptune: {
    label: "Empirical sub-Neptune",
    scale: 0.7,
    exponent: 0.63,
  },
  custom: {
    // No fitted model. You type the bulk density and the radius follows from it.
    // Handled by askCustomInputs().
    label: "Custom (user-set bulk density)",
  },
};

const TYPE_KEYS = [
  "iron",
  "rocky",
  "water",
  "icyBody",
  "predIcy",
  "rockyIcy",
  "carbonia",
  "miniNeptune",
  "iceGiant",
  "gasGiant",
  "hotJupiter",
  "chthonian",
  "youngGiant",
  "rockyAsteroid",
  "icyAsteroid",
  "custom", // keeps its number, new options go after it
  "empiricalRocky",
  "empiricalSubNeptune",
  "megaEarth",
];

// Empirical mass-radius relations, R = scale * M^exponent (R_Earth, M_Earth).
// Otegi et al. (2020) split planets by density at 3.3 g/cm³ (M < 120 M_E).
// Müller et al. (2024) split by mass: small planets below 4.37 M_E, volatile-rich
// planets from 4.37 to 127 M_E, giants above (R = 18.6 M^-0.06, use Gas giant).
// Neither paper publishes an intrinsic scatter. Both only say the rocky group
// scatters less than the volatile-rich group.
const EMP_SOURCES = {
  otegi: {
    name: "Otegi et al. 2020",
    overlap: true,
    rocky: { scale: 1.03, exponent: 0.29, range: [0, 25] },
    sub: { scale: 0.7, exponent: 0.63, range: [5, 120] },
  },
  muller: {
    name: "Müller et al. 2024",
    overlap: false,
    rocky: { scale: 1.02, exponent: 0.27, range: [0, 4.37] },
    sub: { scale: 0.56, exponent: 0.67, range: [4.37, 127] },
  },
};

// Mass range of each empirical fit in M_Earth, set by setEmpiricalSource()
const EMPIRICAL_RANGE = {};
let empSource = "otegi";

function setEmpiricalSource(id) {
  const src = EMP_SOURCES[id];
  if (!src) return false;
  empSource = id;
  const pairs = [
    ["empiricalRocky", src.rocky, "Empirical rocky"],
    ["empiricalSubNeptune", src.sub, "Empirical sub-Neptune"],
  ];
  for (const [key, fit, name] of pairs) {
    COMPOSITIONS[key].scale = fit.scale;
    COMPOSITIONS[key].exponent = fit.exponent;
    COMPOSITIONS[key].label =
      `${name} (${src.name}, R = ${fit.scale} M^${fit.exponent})`;
    EMPIRICAL_RANGE[key] = fit.range;
  }
  return true;
}
setEmpiricalSource("otegi");

// Otegi fits overlap between 5 and 25 M_E, and density decides which one applies
function empiricalNote(key, mass) {
  const [lo, hi] = EMPIRICAL_RANGE[key];
  if (mass >= lo && mass <= hi) {
    return EMP_SOURCES[empSource].overlap && mass >= 5 && mass <= 25
      ? `Note: rocky and sub-Neptune planets overlap at 5–25 M_Earth. Rocky applies above 3.3 g/cm³, sub-Neptune below.`
      : null;
  }
  return `Warning: ${mass} M_Earth is outside the fitted range (${lo}–${hi} M_Earth). Result is an extrapolation.`;
}

// ---------------------------------------------------------------------------
// MEGA-EARTH: Seager et al. (2007), cold solid planets
// log10(R/r1) = k1 + (1/3) log10(M/m1) - k2 (M/m1)^k3
// Table 4 of the paper. The generic k values for differentiated planets fit to 1%
// for M/m1 < 4, so up to about 26 M_Earth for the iron-silicate mixtures.
// The paper's table prints the iron fractions the wrong way round relative to its
// text. The text sets the Earth-like planet at 32.5% iron and the Mercury-like one
// at about 70%. The r1 values below follow the physics: more iron gives a smaller r1.
// The Earth-like fit gives 0.97 R_Earth at 1 M_Earth (the paper says within 3%).
// Check against Kepler-145b (37.1 M_E, 2.65 R_E): the Earth-like fit gives 2.44 R_E.
// ---------------------------------------------------------------------------
const SEAGER_GENERIC = [-0.20945, 0.0804, 0.394];
const MEGA_COMPS = {
  earthlike: {
    name: "Earth-like (32.5% iron core, silicate mantle)",
    k: SEAGER_GENERIC,
    m1: 6.41,
    r1: 3.19,
  },
  ironrich: {
    name: "Iron-rich (about 70% iron, Mercury-like)",
    k: SEAGER_GENERIC,
    m1: 6.41,
    r1: 2.84,
  },
  silicate: {
    name: "Pure silicate (MgSiO3, no core)",
    k: [-0.209594, 0.0799, 0.413],
    m1: 10.55,
    r1: 3.9,
  },
};
// Fourth choice: solid planets around B and O stars. Seager et al. (2007) proposed
// planets of hundreds to thousands of M_Earth there, where UV and stellar winds strip
// the gas disk and leave the solids. They modelled up to 4000 M_Earth (13 M_Jup).
// None are known, and no disk is seen around an O star (Williams & Cieza 2011).
// The analytic fit stops near 40 M_Earth, so this choice integrates hydrostatic
// structure with the paper's modified polytrope, rho = rho0 + c P^n (Table 3):
//   Fe:     rho0 8300 kg/m³, c 0.00349, n 0.528
//   MgSiO3: rho0 4100 kg/m³, c 0.00161, n 0.541   (P in Pa)
// Two layers, an iron core under a silicate mantle. Radius rises to about 500 M_Earth,
// then falls as electron degeneracy takes over, so a radius can match two masses.
MEGA_COMPS.massive = {
  name: "Massive-star solid planet (B/O star disk, up to 4000 M_Earth)",
  massive: true,
};
const MEGA_IDS = ["earthlike", "ironrich", "silicate", "massive"];
let megaComp = MEGA_COMPS.earthlike;
let massiveCmf = 0.325; // Earth's iron core mass fraction

const EOS_FE = { rho0: 8300, c: 0.00349, n: 0.528 };
const EOS_SI = { rho0: 4100, c: 0.00161, n: 0.541 };
const G_SI = 6.6743e-11;

function eosRho(eos, P) {
  return eos.rho0 + eos.c * Math.pow(Math.max(P, 0), eos.n);
}

// Integrate outward from the centre at pressure Pc until P reaches zero.
// The core ends when the enclosed mass reaches coreKg. Returns total mass and radius.
function integrateStructure(Pc, coreKg) {
  let eos = coreKg > 0 ? EOS_FE : EOS_SI;
  let inCore = coreKg > 0;
  let r = 1000;
  let P = Pc;
  let m = (4 / 3) * Math.PI * r * r * r * eosRho(eos, P);
  const f = (rr, mm, PP, e) => {
    const rho = eosRho(e, PP);
    return [4 * Math.PI * rr * rr * rho, (-G_SI * mm * rho) / (rr * rr)];
  };
  for (let i = 0; i < 200000; i++) {
    let h = 0.004 * r + 200; // RK4 keeps the error under 0.1% at this step
    let hitCore = false;
    if (inCore) {
      const dm = f(r, m, P, eos)[0];
      if (m + dm * h >= coreKg) {
        h = (coreKg - m) / dm;
        hitCore = true;
      }
    }
    const [k1m, k1P] = f(r, m, P, eos);
    const [k2m, k2P] = f(r + h / 2, m + (h / 2) * k1m, P + (h / 2) * k1P, eos);
    const [k3m, k3P] = f(r + h / 2, m + (h / 2) * k2m, P + (h / 2) * k2P, eos);
    const [k4m, k4P] = f(r + h, m + h * k3m, P + h * k3P, eos);
    const mNew = m + (h / 6) * (k1m + 2 * k2m + 2 * k3m + k4m);
    const PNew = P + (h / 6) * (k1P + 2 * k2P + 2 * k3P + k4P);
    if (PNew <= 0) {
      const t = P / (P - PNew); // surface lies inside this step
      return { mass: m + t * (mNew - m), radius: r + t * h };
    }
    r += h;
    m = mNew;
    P = PNew;
    if (hitCore) {
      inCore = false;
      eos = EOS_SI;
    }
  }
  return { mass: m, radius: r };
}

// Planet of a given mass: solve the central pressure, bisecting in log pressure
function massiveRadius(massEarth, cmf = massiveCmf) {
  const target = massEarth * KG_PER_EARTH_MASS;
  let lo = 8;
  let hi = 18;
  let out = null;
  for (let i = 0; i < 34; i++) {
    const mid = (lo + hi) / 2;
    out = integrateStructure(Math.pow(10, mid), cmf * target);
    if (out.mass < target) lo = mid;
    else hi = mid;
  }
  return out.radius / (EARTH_MEAN_RADIUS_KM * 1000);
}

// Radius peaks near 500 M_Earth. Returns the mass on the rising side, plus the
// mass on the falling side when the radius is also reached there.
function massiveMass(radiusEarth, cmf = massiveCmf) {
  const grid = [];
  for (let i = 0; i <= 24; i++) grid.push(0.1 * Math.pow(10, i * (5 / 24)));
  const rad = grid.map((m) => massiveRadius(m, cmf));
  let pk = 0;
  rad.forEach((r, i) => {
    if (r > rad[pk]) pk = i;
  });
  const peak = { mass: grid[pk], radius: rad[pk] };
  const solve = (lo, hi, rising) => {
    for (let i = 0; i < 24; i++) {
      const mid = Math.sqrt(lo * hi);
      const below = massiveRadius(mid, cmf) < radiusEarth;
      if (below === rising) lo = mid;
      else hi = mid;
    }
    return Math.sqrt(lo * hi);
  };
  if (radiusEarth > peak.radius) return { peak, low: null, high: null };
  const low = radiusEarth < rad[0] ? null : solve(grid[0], grid[pk], true);
  const high =
    pk < grid.length - 1 && radiusEarth > rad[grid.length - 1]
      ? solve(grid[pk], grid[grid.length - 1], false)
      : null;
  return { peak, low, high };
}

function seagerRadius(mass, c = megaComp) {
  const ms = mass / c.m1;
  const logRs = c.k[0] + Math.log10(ms) / 3 - c.k[1] * Math.pow(ms, c.k[2]);
  return c.r1 * Math.pow(10, logRs);
}

// Radius rises with mass to about 300 M_Earth, so bisection finds the mass
function seagerMass(radiusEarth, c = megaComp) {
  let lo = 0.01;
  let hi = 250;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (seagerRadius(mid, c) < radiusEarth) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function megaNote(mass) {
  if (megaComp.massive) {
    if (mass < 10) {
      return `Warning: ${mass} M_Earth is below the Mega-Earth range (10 M_Earth and up). Rocky covers Earth-size and super-Earth planets.`;
    }
    if (mass > 4000) {
      return `Warning: ${mass} M_Earth is above the 4000 M_Earth (13 M_Jupiter) limit of the Seager models and the IAU working limit for planets.`;
    }
    return mass > 500
      ? `Note: above about 500 M_Earth the radius falls as mass rises, because electron degeneracy takes over.`
      : null;
  }
  const ms = mass / megaComp.m1;
  if (mass < 10) {
    return `Warning: ${mass} M_Earth is below the Mega-Earth range (10 M_Earth and up). Rocky covers Earth-size and super-Earth planets.`;
  }
  if (mass > 40) {
    return `Warning: ${mass} M_Earth is above the Seager fit range (about 17–40 M_Earth depending on composition). Result is an extrapolation.`;
  }
  if (ms > 4) {
    return `Note: above M/m1 = 4 (${megaComp.m1 * 4} M_Earth) the fit loses its 1% accuracy.`;
  }
  return null;
}

const MASSIVE_NOTE =
  "Note: Seager et al. 2007 proposed solid planets of hundreds to thousands of M_Earth around B and O stars\n" +
  "      (5–120 solar masses), where UV and winds strip the gas disk. None are known. No disk is seen around an O star.";

function megaFooter() {
  return megaComp.massive ? MASSIVE_NOTE : MEGA_RISK_NOTE;
}

const MEGA_RISK_NOTE =
  "Note: this assumes a fully solid planet. Kepler-10c shows the risk. Dumusque 2014 gave 17.2 M_Earth\n" +
  "      and 7.1 g/cm³, Weiss 2016 gave 14.0 M_Earth, and Rajpaul 2017 gave 7.4 M_Earth and 3.1 g/cm³,\n" +
  "      which points to a volatile-rich planet. Check the mass before you call a planet a Mega-Earth.";

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

// ---------------------------------------------------------------------------
// HOT JUPITER INFLATION HELPERS
// Based on Thorngren & Fortney (2018) and Sestovic et al. (2018)
// ---------------------------------------------------------------------------

function calcFluxFromL(L_solar, a_AU) {
  return (L_solar * L_SUN) / (4 * Math.PI * Math.pow(a_AU * AU_M, 2));
}

function calcFluxFromTR(T_eff_K, R_star_Rsun, a_AU) {
  return (
    SIGMA *
    Math.pow(T_eff_K, 4) *
    Math.pow((R_star_Rsun * R_SUN) / (a_AU * AU_M), 2)
  );
}

function calcLFromTR(T_eff_K, R_star_Rsun) {
  return (
    (4 *
      Math.PI *
      Math.pow(R_star_Rsun * R_SUN, 2) *
      SIGMA *
      Math.pow(T_eff_K, 4)) /
    L_SUN
  );
}

// T_eq = (L*(1-A) / (16π σ a²))^0.25
function calcTeq(L_solar, a_AU, albedo) {
  const L = L_solar * L_SUN;
  const a = a_AU * AU_M;
  return Math.pow((L * (1 - albedo)) / (16 * Math.PI * SIGMA * a * a), 0.25);
}

// Heating efficiency ε(Teq) — Gaussian peaked at 1500 K, with smooth logistic onset at 1000 K.
// Calibrated to Thorngren & Fortney (2018): peak ε ≈ 2.5% at Teq ≈ 1500 K.
// Hard floor at 800 K: Ohmic dissipation is negligible this cool.
function heatingEfficiency(Teq) {
  if (Teq < 800) return 0;
  const peak = 1500; // K — Gaussian centre
  const sigmaG = 800; // K — Gaussian width
  // Logistic onset centred at 1000 K (half-width ~120 K):
  //   avoids the hard step discontinuity while keeping inflation near-zero below 1000 K
  const onset = 1 / (1 + Math.exp(-(Teq - 1000) / 120));
  return (
    0.025 * onset * Math.exp(-Math.pow(Teq - peak, 2) / (2 * sigmaG * sigmaG))
  );
}

// Mass-suppression factor — heavier planets inflate less (Sestovic et al. 2018)
// Smooth logistic ramp from 0.5 (sub-Saturn, partial inflation) to 1.0 (sweet-spot,
// full inflation) centred at 0.37 Mj — replaces a former hard step at that mass,
// which was inconsistent with the smoothed onset used in heatingEfficiency() below.
function massSuppression(massEarth) {
  const mj = massEarth / M_JUP;
  if (mj > 0.98) return Math.max(0.1, 1.0 - 0.25 * Math.log10(mj)); // gradual suppression above ~1 Mj
  const onset = 1 / (1 + Math.exp(-(mj - 0.37) / 0.08));
  return 0.5 + 0.5 * onset;
}

// Uninflated (cold) gas giant radius — two-segment power law
function coldGasGiantRadius(massEarth) {
  if (massEarth <= M_JUP) {
    return R_JUP_RE * Math.pow(massEarth / M_JUP, GAS_EXP_SUB);
  }
  return Math.min(R_JUP_RE * Math.pow(massEarth / M_JUP, -0.0347), 15.0);
}

// ---------------------------------------------------------------------------
// FORWARD: mass (M_Earth) → radius (R_Earth)
// Returns null for out-of-range inputs.
// ---------------------------------------------------------------------------
function massToRadius(key, mass) {
  const comp = COMPOSITIONS[key];
  let r;

  switch (key) {
    case "predIcy":
      r =
        mass <= 0.002
          ? comp.scale * Math.pow(mass, comp.exponent)
          : comp.scaleExt * Math.pow(mass, comp.exponentExt);
      break;

    case "rockyIcy":
      // Hard bounds: calibrated range is approximately 0.002–0.020 M_Earth.
      // Below 0.002 M_E density collapses unphysically (<1 g/cm³ at 0.0001 M_E).
      if (mass > 0.02) return null;
      if (mass < 0.002) return null;
      r = comp.scale * Math.pow(mass, comp.exponent);
      break;

    case "miniNeptune":
      r = comp.scale * Math.pow(mass / 5.0, comp.exponent);
      r = Math.max(1.7, Math.min(4.5, r));
      break;

    case "iceGiant":
      // Hard bounds: model only valid 10–30 M_Earth (Lopez & Fortney 2014 ice giant grid).
      // Below 10 M_E densities become unrealistically low; above 30 M_E use Gas giant.
      if (mass < 10 || mass > 30) return null;
      r = comp.scale * Math.pow(mass, comp.exponent);
      break;

    case "gasGiant":
      if (mass <= M_JUP) {
        // Sub-Jupiter: exponent solved from Saturn + Jupiter volumetric mean radii
        r = comp.scale * Math.pow(mass / M_JUP, GAS_EXP_SUB);
      } else {
        // Super-Jupiter: gravity wins, radius shrinks with mass.
        // Exponent from Jupiter (1 MJ, 11.209 R_E equatorial) and HAT-P-2b (8.45 MJ, ~10.19 R_E).
        // Extended to ~30 MJ: at 25 MJ gives ~9.81 R_E (GJ 504 b actual: ~10.09 R_E, ~3% low).
        // Note: beyond ~13 MJ objects cross the deuterium-burning limit into sub-brown-dwarf
        // territory, but planet-like formation remains possible (e.g. GJ 504 b, Baburaj et al. 2026).
        r = comp.scale * Math.pow(mass / M_JUP, -0.0347);
      }
      r = Math.max(7.5, Math.min(15.0, r));
      break;

    case "megaEarth":
      r = megaComp.massive ? massiveRadius(mass) : seagerRadius(mass);
      break;

    case "rockyAsteroid":
    case "icyAsteroid":
      // Constant-density sphere: R = scale * M^(1/3). No gravity compression.
      r = comp.scale * Math.pow(mass, comp.exponent);
      break;

    default:
      r = comp.scale * Math.pow(mass, comp.exponent);
  }

  return r;
}

// ---------------------------------------------------------------------------
// INVERSE: radius (R_Earth) → mass (M_Earth)
// ---------------------------------------------------------------------------
function radiusToMass(key, radiusEarth) {
  const comp = COMPOSITIONS[key];
  let mass;
  let warning = null;

  switch (key) {
    case "miniNeptune": {
      if (radiusEarth < 1.7 || radiusEarth > 4.5) {
        warning = `Warning: ${radiusEarth} R_Earth is outside the Mini-Neptune range (1.7–4.5 R_Earth). Result is an extrapolation.`;
      }
      mass = 5.0 * Math.pow(radiusEarth / comp.scale, 1 / comp.exponent);
      break;
    }

    case "iceGiant": {
      // Invert R = scale * M^exp  →  M = (R / scale)^(1/exp)
      mass = Math.pow(radiusEarth / comp.scale, 1 / comp.exponent);
      if (mass < 10 || mass > 30) {
        warning =
          `Warning: computed mass ${formatMass(mass)} M_Earth is outside the valid range (10–30 M_Earth). ` +
          (mass < 10
            ? `Consider Mini-Neptune instead for this radius.`
            : `Consider Gas giant instead for this radius.`);
      }
      break;
    }

    case "gasGiant": {
      if (radiusEarth < 7.5 || radiusEarth > 15.0) {
        warning = `Warning: ${radiusEarth} R_Earth is outside the Gas giant range (7.5–15.0 R_Earth). Result is an extrapolation.`;
      }
      // Uses sub-Jupiter branch only. Note: gas giant R-M is non-monotonic near 1 MJ —
      // the same radius can correspond to a sub-Jupiter OR a super-Jupiter mass.
      // This formula returns the sub-Jupiter (lower-mass) solution.
      // If the planet is suspected to be >1 MJ, treat result as a lower-mass bound.
      mass = M_JUP * Math.pow(radiusEarth / comp.scale, 1 / GAS_EXP_SUB);
      if (radiusEarth < R_JUP_RE && radiusEarth >= 7.5) {
        warning =
          (warning ? warning + "\n" : "") +
          `Note: at ${radiusEarth} R_Earth a second (super-Jupiter) solution also exists. ` +
          `This result gives the sub-Jupiter mass; if the planet is massive, the true mass is higher.`;
      }
      break;
    }

    case "rockyIcy": {
      // Calibrated range: ~0.002–0.020 M_Earth (Triton/Europa scale)
      const rLower = comp.scale * Math.pow(0.002, comp.exponent); // ~0.1906 R_Earth
      const rUpper = comp.scale * Math.pow(0.02, comp.exponent); // ~0.2885 R_Earth
      mass = Math.pow(radiusEarth / comp.scale, 1 / comp.exponent);
      if (radiusEarth < rLower) {
        warning =
          `Warning: ${radiusEarth} R_Earth is below the calibrated range ` +
          `(${rLower}–${rUpper} R_Earth). Model is not valid below Triton/Europa scale. ` +
          `Consider predIcy or icyBody for small icy bodies.`;
      } else if (radiusEarth > rUpper) {
        warning =
          `Warning: ${radiusEarth} R_Earth is above the calibrated range ` +
          `(${rLower}–${rUpper} R_Earth). Consider Water/ocean or Icy body instead.`;
      }
      break;
    }

    case "megaEarth": {
      if (megaComp.massive) {
        const sol = massiveMass(radiusEarth);
        if (sol.low === null) {
          mass = sol.peak.mass;
          warning =
            radiusEarth > sol.peak.radius
              ? `Warning: ${radiusEarth} R_Earth is larger than any solid planet reaches in this model (peak ${sol.peak.radius} R_Earth near ${sol.peak.mass} M_Earth). It needs a volatile envelope, so try Mini-Neptune.`
              : `Warning: ${radiusEarth} R_Earth is below the model's radius at 0.1 M_Earth. Use Rocky or Iron.`;
        } else {
          mass = sol.low;
          warning = sol.high
            ? `Note: radius also fits ${sol.high} M_Earth on the falling side of the curve (above the peak near ${sol.peak.mass} M_Earth).`
            : megaNote(mass);
        }
        break;
      }
      mass = seagerMass(radiusEarth);
      warning =
        radiusEarth > seagerRadius(249)
          ? `Warning: ${radiusEarth} R_Earth is larger than a solid planet of 250 M_Earth reaches. It needs a volatile envelope, so try Mini-Neptune.`
          : megaNote(mass);
      break;
    }

    case "empiricalRocky":
    case "empiricalSubNeptune": {
      mass = Math.pow(radiusEarth / comp.scale, 1 / comp.exponent);
      warning = empiricalNote(key, mass);
      break;
    }

    case "predIcy": {
      // rBoundary is the EXTENDED segment's radius at the 0.002 M_Earth crossover.
      // R ≤ rBoundary → small segment (masses up to ~0.002 M_Earth)
      // R > rBoundary → extended segment (masses above 0.002 M_Earth)
      // There is a ~174 km model gap between the two segments at the boundary mass.
      const rBoundSmall = comp.scale * Math.pow(0.002, comp.exponent); // ~0.1911
      const rBoundLarge = comp.scaleExt * Math.pow(0.002, comp.exponentExt); // ~0.2183
      if (radiusEarth <= rBoundLarge) {
        mass = Math.pow(radiusEarth / comp.scale, 1 / comp.exponent);
        if (radiusEarth > rBoundSmall) {
          warning =
            `Note: ${radiusEarth} R_Earth falls in the predIcy model transition gap ` +
            `(${rBoundSmall}–${rBoundLarge} R_Earth). ` +
            `Mass estimate is approximate — the two sub-models don't connect smoothly here.`;
        }
      } else {
        mass = Math.pow(radiusEarth / comp.scaleExt, 1 / comp.exponentExt);
      }
      break;
    }

    default:
      mass = Math.pow(radiusEarth / comp.scale, 1 / comp.exponent);
  }

  return { mass, warning };
}

// ---------------------------------------------------------------------------
// Density: ρ = ρ_Earth × (M/M_Earth) / (R/R_Earth)³
// Reference: Earth at (1 M_E, 1 R_E) = 5.5136 g/cm³ using equatorial radius 6378.137 km.
// ---------------------------------------------------------------------------
function fmtFlux(w) {
  return w >= 1e6 ? `${w / 1e6} MW/m²` : `${w} W/m²`;
}

function volFactor(key, massEarth) {
  if (key === "gasGiant") {
    // Saturn is flatter than Jupiter, so blend between them by log mass
    const lo = Math.log(95.16);
    const t = (Math.log(massEarth) - lo) / (Math.log(M_JUP) - lo);
    return SAT_VOL + Math.max(0, Math.min(1, t)) * (JUP_VOL - SAT_VOL);
  }
  return VOL_FACTOR[key] ?? 1;
}

function calcDensity(massEarth, radiusEarth, key = "rocky") {
  const meanKm = radiusEarth * EARTH_RADIUS_KM * volFactor(key, massEarth);
  return EARTH_DENSITY * massEarth * Math.pow(EARTH_MEAN_RADIUS_KM / meanKm, 3);
}

// ---------------------------------------------------------------------------
// Random radius variation
// Per-type 1σ fractional spread reflecting real planet-to-planet scatter at
// fixed mass (composition variation, age uncertainty, model scatter).
// ---------------------------------------------------------------------------
const VARIATION_SIGMA = {
  iron: 0.03,
  rocky: 0.04,
  water: 0.07,
  icyBody: 0.07,
  rockyIcy: 0.06,
  carbonia: 0.05,
  empiricalRocky: 0.05, // estimates, neither paper publishes an intrinsic scatter
  empiricalSubNeptune: 0.1,
  megaEarth: 0.06, // radius spread between the Earth-like and iron-rich fits
  predIcy: 0.07,
  miniNeptune: 0.1,
  iceGiant: 0.11,
  gasGiant: 0.12,
  hotJupiter: 0.13,
  chthonian: 0.04,
  youngGiant: 0.12,
  rockyAsteroid: 0.2,
  icyAsteroid: 0.22,
};

// Box-Muller: one standard normal sample
function randNormal() {
  let u, v;
  do {
    u = Math.random();
  } while (u === 0);
  do {
    v = Math.random();
  } while (v === 0);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Prompt to optionally apply Gaussian random variation to a nominal radius.
// onDone(variedRE, variedKm) is called with either the original or varied values.
function applyVariation(key, nominalRE, massEarth, onDone, sigmaOverride) {
  const sigma = sigmaOverride ?? VARIATION_SIGMA[key] ?? 0.08;
  const pct = (sigma * 100).toFixed(0);
  rl.question(
    `\nApply random variation? (±${pct}% 1σ — Enter to skip, y to apply): `,
    (ans) => {
      if (ans.trim().toLowerCase() !== "y") {
        return onDone(nominalRE, nominalRE * EARTH_RADIUS_KM);
      }
      const z = randNormal();
      const variedRE = nominalRE * (1 + z * sigma);
      const variedKm = variedRE * EARTH_RADIUS_KM;
      const variedDensity = calcDensity(massEarth, variedRE, key);
      const sign = z >= 0 ? "+" : "";
      console.log(`\nVaried result  [${sign}${z * sigma * 100}%  z = ${z}σ]:`);
      console.log(`Estimated radius: ${variedKm} km`);
      console.log(`In Earth radii:   ${variedRE} R_Earth`);
      console.log(`Mean density:     ${variedDensity} g/cm³`);
      onDone(variedRE, variedKm);
    },
  );
}

// ---------------------------------------------------------------------------
// Young gas giant internal luminosity
// L = L_JUP_INT * (M / M_Jup)^1.97 * (t / 4.56 Gyr)^-1.3
// Anchors:
//   Jupiter, 4.56 Gyr: internal flux 7.485 W/m² (Li et al. 2018), over the 1-bar
//     surface of 69911 km. Gives 1.2e-9 L_Sun and Tint 106 K.
//   Time exponent 1.3: Linder et al. (2019) post-formation luminosity of a Jupiter
//     at 3 Myr is 1.378e4 times Jupiter's, which fixes the slope at 1.30.
//   beta Pic b, 12.7 M_Jup, 23 Myr: log L = -3.78 (Morzinski et al. 2015). Model -3.76.
//   GJ 504 b, 25 M_Jup, 4.5 Gyr: log L = -6.13 (Skemer et al. 2016). Model -6.16.
// The mass exponent 1.97 is the best fit to the two imaged planets. Luminosity is good
// to about 15%, so Tint is good to about 4%. Saturn comes out 3 times too dim because
// the model has no helium rain heating. Below about 5 Myr the law no longer holds.
// The earlier fit ran 600 times too bright for a 4.6 Gyr Jupiter (500 K instead of 106 K).
// ---------------------------------------------------------------------------
const L_JUP_INT = (7.485 * 4 * Math.PI * Math.pow(6.9911e7, 2)) / L_SUN;

function internalLuminosity(massJupiter, ageGyr) {
  const M = Math.max(massJupiter, 0.1);
  const t = Math.max(ageGyr, 0.003);
  return L_JUP_INT * Math.pow(M, 1.97) * Math.pow(t / 4.56, -1.3); // L_Sun
}

// SE EndogenousHeating: T = (L / (4π R² σ))^(1/4)
function endogenousTemp(L_Lsun, radiusEarth) {
  const L_W = L_Lsun * L_SUN;
  const R_m = radiusEarth * EARTH_RADIUS_KM * 1e3;
  return Math.pow(L_W / (4 * Math.PI * R_m * R_m * SIGMA), 0.25);
}

// ---------------------------------------------------------------------------
// Young gas giant radius (Kelvin-Helmholtz contraction)
// ---------------------------------------------------------------------------
function youngGiantRadius(massJupiter, ageGyr) {
  const M = massJupiter;
  const t = Math.max(ageGyr, 0.001);

  let R0, R1, R2;
  if (M >= 1.0 && M <= 13.0) {
    const lnScale = Math.log(M) / Math.log(13);
    R0 = 1.3 + 0.4 * lnScale; // 1.30 at 1 MJ → 1.70 at 13 MJ
    R1 = 1.12 + 0.26 * lnScale; // 1.12 at 1 MJ → 1.38 at 13 MJ
    R2 = 1.0 + 0.2 * lnScale; // 1.00 at 1 MJ → 1.20 at 13 MJ
  } else if (M > 13.0) {
    // Super-Jovian extension (13–30 MJ): log-linear from 13 MJ anchors.
    // R2 drops toward 0.87 RJ at 30 MJ — electron degeneracy shrinks the cold radius
    // in the brown-dwarf transition regime. Calibrated to GJ 504 b (Baburaj et al. 2026).
    const lnFrac =
      (Math.log(Math.min(M, 30)) - Math.log(13)) /
      (Math.log(30) - Math.log(13));
    R0 = 1.7 + 0.2 * lnFrac; // 1.70 at 13 MJ → 1.90 at 30 MJ
    R1 = 1.38 + 0.02 * lnFrac; // 1.38 at 13 MJ → 1.40 at 30 MJ (nearly flat)
    R2 = 1.2 - 0.33 * lnFrac; // 1.20 at 13 MJ → 0.87 at 30 MJ
  } else {
    const f = Math.max(M - 0.1, 0) / 0.9;
    R0 = 1.0 + 0.3 * f;
    R1 = 0.82 + 0.3 * f;
    R2 = 0.72 + 0.28 * f;
  }

  const a1 = Math.log(R0 / R1) / Math.log(100);
  const a2 = Math.log(R1 / R2) / Math.log(50);

  let R =
    t <= 0.1 ? R0 * Math.pow(t / 0.001, -a1) : R1 * Math.pow(t / 0.1, -a2);

  R = Math.max(R, R2); // floor at equilibrium
  return R * R_JUP_RE; // R_Jupiter → R_Earth
}

// ---------------------------------------------------------------------------
// Mass formatter: full precision, exponent form only for tiny values
// ---------------------------------------------------------------------------
function formatMass(mass) {
  if (mass === 0) return "0";
  if (mass <= 5e-7) return mass.toExponential();
  return String(mass);
}

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------
function printMenu() {
  console.log("\nChoose planet/moon type:");
  console.log("1)  Iron           (Mercury-like, large iron core)");
  console.log("2)  Rocky          (Earth-like, silicate mantle)");
  console.log("3)  Water/ocean    (ice-rich, volatile-heavy)");
  console.log("4)  Icy body       (Titan/Ganymede-like, ice-dominated)");
  console.log(
    "5)  Predominantly icy  (Tethys/Dione/Rhea, extended to super-Earths)",
  );
  console.log("6)  Rocky-icy      (Europa/Triton-like, rock core + ice shell)");
  console.log("7)  Carbonia       (carbon-rich, SiC/diamond interior)");
  console.log("8)  Mini-Neptune   (volatile H/He envelope, sub-Neptune)");
  console.log("9)  Ice giant      (Uranus/Neptune-like)");
  console.log("10) Gas giant      (Saturn/Jupiter-like, up to ~30 M_Jupiter)");
  console.log("11) Hot Jupiter    (irradiation-inflated, close-orbiting)");
  console.log("12) Chthonian      (exposed core of stripped gas/ice giant)");
  console.log(
    "13) Young giant    (Kelvin-Helmholtz contraction, 0.1–30 MJ, needs age)",
  );
  console.log("14) Rocky asteroid (silicate/metallic body, ~2.0 g/cm³)");
  console.log("15) Icy asteroid   (cometary nucleus, ~0.55 g/cm³)");
  console.log("16) Custom         (you enter the bulk density, g/cm³)");
  console.log(
    "17) Empirical rocky      (Otegi 2020 or Müller 2024, fitted to exoplanets)",
  );
  console.log(
    "18) Empirical sub-Neptune (Otegi 2020 or Müller 2024, fitted to exoplanets)",
  );
  console.log(
    "19) Mega-Earth    (solid planet above 10 M_Earth, or B/O star planet to 4000 M_Earth, Seager 2007)",
  );
}

function askRepeat() {
  rl.question(
    "\nWould you like to calculate another planet? (y/n): ",
    (ans) => {
      if (ans.trim().toLowerCase().startsWith("y")) {
        startCalculation();
      } else {
        console.log("Goodbye!");
        rl.close();
      }
    },
  );
}

// ---------------------------------------------------------------------------
// Chthonian input flow
// ---------------------------------------------------------------------------
function askChthonianInputs() {
  console.log(
    "\nChthonian planets are exposed cores of stripped gas/ice giants.",
  );
  console.log("Expected mass range: ~5–150 M_Earth.");
  console.log(
    "Density typically 9–14 g/cm³ (iron-rich core, denser than rocky planets).",
  );

  rl.question("Enter planet mass (in Earth masses): ", (massInput) => {
    const mass = parseFloat(massInput);
    if (isNaN(mass) || mass <= 0) {
      console.log("Invalid mass.");
      return askRepeat();
    }
    if (mass < 5 || mass > 150) {
      console.log(
        "\nNote: " +
          mass +
          " M_Earth is outside the typical chthonian range (5–150 M_Earth).",
      );
    }

    const comp = COMPOSITIONS["chthonian"];
    const radiusEarth = comp.scale * Math.pow(mass, comp.exponent);
    const radiusKm = radiusEarth * EARTH_RADIUS_KM;
    const dens = calcDensity(mass, radiusEarth, "chthonian");

    rl.question(
      "\nEnter stellar luminosity for irradiation context (L_Sun, or Enter to skip): ",
      (lumInput) => {
        if (lumInput.trim() === "") {
          printChthonianResult(mass, radiusEarth, radiusKm, dens, null);
        } else {
          const L_solar = parseFloat(lumInput);
          rl.question("Enter orbital distance (AU): ", (aInput) => {
            const a_AU = parseFloat(aInput);
            if (isNaN(L_solar) || isNaN(a_AU) || L_solar <= 0 || a_AU <= 0) {
              console.log("Invalid stellar inputs — skipping irradiation.");
              printChthonianResult(mass, radiusEarth, radiusKm, dens, null);
            } else {
              const flux = calcFluxFromL(L_solar, a_AU);
              const Teq = calcTeq(L_solar, a_AU, 0.1);
              printChthonianResult(mass, radiusEarth, radiusKm, dens, {
                flux,
                Teq,
                L_solar,
                a_AU,
              });
            }
          });
        }
      },
    );
  });
}

function printChthonianResult(mass, radiusEarth, radiusKm, dens, stellar) {
  console.log(
    "\nType:             Chthonian planet (stripped gas/ice giant core)",
  );
  console.log("Estimated radius: " + radiusKm + " km");
  console.log("In Earth radii:   " + radiusEarth + " R_Earth");
  console.log("Mean density:     " + dens + " g/cm³");
  console.log(
    "Note: density typically 9–14 g/cm³ for this mass range —" +
      " iron-rich core, denser than rocky due to original compression inside the parent giant.",
  );
  if (stellar) {
    console.log("\nStellar irradiation context:");
    console.log(
      "  Incident flux:    " +
        fmtFlux(stellar.flux) +
        "  (" +
        stellar.flux / S_EARTH +
        " S_Earth)",
    );
    console.log("  Equilibrium temp: " + stellar.Teq + " K");
    if (stellar.Teq > 2000) {
      console.log("  Surface likely molten (magma ocean conditions).");
    } else if (stellar.Teq > 1000) {
      console.log(
        "  Extreme irradiation — bare rock surface, no atmosphere expected.",
      );
    }
  }
  applyVariation("chthonian", radiusEarth, mass, () => askRepeat());
}

// ---------------------------------------------------------------------------
// Hot Jupiter forward input flow
// ---------------------------------------------------------------------------
function askHotJupiterInputs() {
  rl.question("Enter planet mass (in Earth masses): ", (massInput) => {
    const mass = parseFloat(massInput);
    if (isNaN(mass) || mass <= 0) {
      console.log("Invalid mass.");
      return askRepeat();
    }

    const massJup = mass / M_JUP;
    if (massJup < 0.1 || massJup > 13) {
      console.log(
        `\n⚠️  ${massJup} M_Jupiter is outside the hot Jupiter range (0.1–13 MJ).`,
      );
      return askRepeat();
    }

    rl.question(
      "Stellar input mode:\n  1) Luminosity (L_Sun)\n  2) T_eff (K) + Radius (R_Sun)\nEnter mode: ",
      (stellarMode) => {
        function proceedWithL(L_solar) {
          rl.question(
            "Enter orbital semi-major axis (in AU, e.g. 0.05): ",
            (aInput) => {
              const a_AU = parseFloat(aInput);
              if (isNaN(a_AU) || a_AU <= 0) {
                console.log("Invalid semi-major axis.");
                return askRepeat();
              }
              rl.question(
                "Enter Bond albedo (0.0–1.0, Enter for default 0.10): ",
                (albInput) => {
                  const A =
                    albInput.trim() === "" || isNaN(parseFloat(albInput))
                      ? 0.1
                      : Math.max(0, Math.min(0.99, parseFloat(albInput)));
                  computeAndPrintHotJupiter(mass, L_solar, a_AU, A);
                },
              );
            },
          );
        }

        if (stellarMode.trim() === "2") {
          rl.question("Enter stellar T_eff (K, e.g. 5778): ", (tInput) => {
            const T_eff = parseFloat(tInput);
            rl.question(
              "Enter stellar radius (R_Sun, e.g. 1.0): ",
              (rInput) => {
                const R_star = parseFloat(rInput);
                if (
                  isNaN(T_eff) ||
                  isNaN(R_star) ||
                  T_eff <= 0 ||
                  R_star <= 0
                ) {
                  console.log("Invalid stellar parameters.");
                  return askRepeat();
                }
                const L_solar = calcLFromTR(T_eff, R_star);
                console.log("  -> Derived luminosity: " + L_solar + " L_Sun");
                proceedWithL(L_solar);
              },
            );
          });
        } else {
          rl.question(
            "Enter stellar luminosity (in L_Sun, e.g. 1.0): ",
            (lumInput) => {
              const L_solar = parseFloat(lumInput);
              if (isNaN(L_solar) || L_solar <= 0) {
                console.log("Invalid luminosity.");
                return askRepeat();
              }
              proceedWithL(L_solar);
            },
          );
        }
      },
    );
  });
}

function computeAndPrintHotJupiter(mass, L_solar, a_AU, A) {
  const Teq = calcTeq(L_solar, a_AU, A);
  const epsilon = heatingEfficiency(Teq);
  const mf = massSuppression(mass);
  const rBase = coldGasGiantRadius(mass);
  const inflationFraction = epsilon * mf * 18;
  const rInflatedRaw = rBase * (1 + inflationFraction);
  const rFinal = Math.min(rInflatedRaw, MAX_R_EARTH);
  const radiusKm = rFinal * EARTH_RADIUS_KM;
  const density = calcDensity(mass, rFinal, "hotJupiter");
  const inflPct = inflationFraction * 100;
  const incidentFlux = calcFluxFromL(L_solar, a_AU);

  console.log(
    `\nType:             Hot Jupiter (irradiation-inflated gas giant)`,
  );
  console.log(`Stellar luminosity: ${L_solar} L_Sun`);
  console.log(`Orbital distance:   ${a_AU} AU`);
  console.log(`Bond albedo:        ${A}`);
  console.log(`Equilibrium temp:   ${Teq} K`);
  console.log(
    `Incident flux:      ${fmtFlux(incidentFlux)}` +
      `  (${incidentFlux / S_EARTH} S_Earth)`,
  );

  if (Teq < 1000) {
    console.log(
      `\n⚠️  Teq = ${Teq} K is below the significant inflation threshold (~1000 K).`,
    );
    console.log(`   Radius inflation is minimal at this temperature.`);
    console.log(
      `   Consider using the Gas giant type for a non-inflated model.`,
    );
  } else {
    console.log(
      `Inflation applied:  ${inflPct}% radius increase over cold baseline`,
    );
  }

  if (rInflatedRaw > MAX_R_EARTH) {
    console.log(
      `\nNote: raw inflation gave ${rInflatedRaw * EARTH_RADIUS_KM} km` +
        ` — capped at 2.0 RJ physical limit.`,
    );
  }

  console.log(
    `\nCold baseline:    ${rBase * EARTH_RADIUS_KM} km` +
      `  /  ${rBase} R_Earth`,
  );
  console.log(`Inflated radius:  ${radiusKm} km`);
  console.log(`In Earth radii:   ${rFinal} R_Earth`);
  console.log(`In Jupiter radii: ${rFinal / R_JUP_RE} R_Jupiter`);
  console.log(`Mean density:     ${density} g/cm³`);

  applyVariation("hotJupiter", rFinal, mass, () => askRepeat());
}

// ---------------------------------------------------------------------------
// Hot Jupiter inverse (mode 2) — cold baseline inversion with caveats
// ---------------------------------------------------------------------------
function askHotJupiterInverse() {
  console.log("\n⚠️  Hot Jupiter radius → mass inversion note:");
  console.log(
    "   Irradiation inflation cannot be removed without stellar parameters,",
  );
  console.log(
    "   so the same radius can map to different masses depending on the star.",
  );
  console.log(
    "   Using the cold (uninflated) gas giant baseline — this gives an",
  );
  console.log(
    "   upper bound on mass; the true mass may be lower if the planet is inflated.",
  );

  rl.question(
    "\nEnter planet radius — in km or R_Earth?\n  1) km\n  2) R_Earth\nEnter unit: ",
    (unitInput) => {
      const unit = unitInput.trim();
      if (unit !== "1" && unit !== "2") {
        console.log("Invalid unit.");
        return askRepeat();
      }

      const unitLabel = unit === "1" ? "km" : "R_Earth";
      rl.question(`Enter planet radius (in ${unitLabel}): `, (input) => {
        const rawRadius = parseFloat(input);
        if (isNaN(rawRadius) || rawRadius <= 0) {
          console.log("Invalid radius.");
          return askRepeat();
        }

        const radiusEarth =
          unit === "1" ? rawRadius / EARTH_RADIUS_KM : rawRadius;
        const radiusJup = radiusEarth / R_JUP_RE;

        if (radiusEarth < 7.5 || radiusEarth > MAX_R_EARTH) {
          console.log(
            `\n⚠️  ${radiusJup} RJ (${radiusEarth} R_E) is outside` +
              ` the hot Jupiter range (7.5–${MAX_R_EARTH} R_Earth).`,
          );
        }

        // Invert using sub-Jupiter cold baseline: R = R_JUP_RE * (M/M_JUP)^GAS_EXP_SUB
        const mass = M_JUP * Math.pow(radiusEarth / R_JUP_RE, 1 / GAS_EXP_SUB);
        const density = calcDensity(mass, radiusEarth, "hotJupiter");

        console.log(
          `\nType:              Hot Jupiter (cold baseline inversion)`,
        );
        console.log(
          `Input radius:      ${radiusEarth * EARTH_RADIUS_KM} km` +
            `  /  ${radiusEarth} R_Earth  /  ${radiusJup} R_Jupiter`,
        );
        console.log(
          `Est. mass (cold):  ${mass} M_Earth  (${mass / M_JUP} M_Jupiter)`,
        );
        console.log(`Mean density:      ${density} g/cm³`);
        console.log(
          `\nNote: true mass is likely lower — inflation increases radius without changing mass.` +
            `\n      Use forward mode (mode 1) with stellar parameters for a self-consistent model.`,
        );

        askRepeat();
      });
    },
  );
}

// ---------------------------------------------------------------------------
// Young gas giant input flow
// ---------------------------------------------------------------------------
function askYoungGiantInputs(mode) {
  if (mode === "1") {
    // Forward: mass + age → radius
    console.log(
      "\nYoung gas giant model (radius from Baraffe et al. 2003 tracks, luminosity fitted to Jupiter, beta Pic b and GJ 504 b, non-irradiated).",
    );
    console.log("Valid range: 0.1–30 M_Jupiter, 0.001–13 Gyr.");

    rl.question("Enter planet mass (in Jupiter masses): ", (massInput) => {
      const massJup = parseFloat(massInput);
      if (isNaN(massJup) || massJup <= 0) {
        console.log("Invalid mass.");
        return askRepeat();
      }
      if (massJup < 0.1 || massJup > 30) {
        console.log(
          `\n⚠️  ${massJup} M_Jupiter is outside the valid range (0.1–30 M_Jupiter).`,
        );
        return askRepeat();
      }

      rl.question("Enter age (in Gyr, e.g. 0.01 = 10 Myr): ", (ageInput) => {
        const age = parseFloat(ageInput);
        if (isNaN(age) || age <= 0) {
          console.log("Invalid age.");
          return askRepeat();
        }
        if (age > 13) {
          console.log(
            "\nNote: Age > 13 Gyr is unusual; model extrapolates beyond calibration.",
          );
        }

        rl.question(
          "\nStellar input (for Teq/flux) — Enter to skip, or choose:\n" +
            "  1) Luminosity (L_Sun) + distance (AU)\n" +
            "  2) T_eff (K) + radius (R_Sun) + distance (AU)\n" +
            "Enter mode or press Enter to skip: ",
          (stellarMode) => {
            function computeAndPrint(L_solar, a_AU) {
              const radiusEarth = youngGiantRadius(massJup, age);
              const radiusKm = radiusEarth * EARTH_RADIUS_KM;
              const radiusJup = radiusEarth / R_JUP_RE;
              const massEarth = massJup * M_JUP;
              const density = calcDensity(massEarth, radiusEarth, "youngGiant");
              const L_int_Lsun = internalLuminosity(massJup, age);
              const L_int_W = L_int_Lsun * L_SUN;
              const R_m = radiusEarth * EARTH_RADIUS_KM * 1e3;
              const L_int_surf = L_int_W / (4 * Math.PI * R_m * R_m);

              console.log(`\nType:             Young gas giant`);
              console.log(
                `Mass:             ${massJup} M_Jupiter  (${massEarth} M_Earth)`,
              );
              console.log(`Age:              ${age} Gyr`);
              console.log(`Estimated radius: ${radiusKm} km`);
              console.log(`In Jupiter radii: ${radiusJup} R_Jupiter`);
              console.log(`In Earth radii:   ${radiusEarth} R_Earth`);
              console.log(`Mean density:     ${density} g/cm³`);

              const T_endo = endogenousTemp(L_int_Lsun, radiusEarth);
              console.log(
                `\nEndogenousHeating: ${T_endo} K  (for SE .sc file)`,
              );
              console.log(`  Internal luminosity: ${L_int_Lsun} L_Sun`);
              console.log(
                `  Internal flux:       ${L_int_surf} W/m² at surface`,
              );

              if (L_solar !== null && a_AU !== null) {
                const flux = calcFluxFromL(L_solar, a_AU);
                const Teq = calcTeq(L_solar, a_AU, 0.1);
                const ratio = L_int_surf / (flux / 4);
                console.log(`\nStellar irradiation:`);
                console.log(
                  `  Incident flux:      ${fmtFlux(flux)}` +
                    `  (${flux / S_EARTH} S_Earth)`,
                );
                console.log(`  Equilibrium temp:   ${Teq} K`);
                console.log(
                  `  Endogenous/stellar: ${ratio.toExponential()}  (internal vs absorbed flux ratio)`,
                );
                if (ratio > 0.1) {
                  console.log(
                    `  Note: endogenous heating is significant relative to stellar input.`,
                  );
                }
              }

              const coldR = youngGiantRadius(massJup, 5.0);
              const coldRJup = coldR / R_JUP_RE;
              if (age < 1.0) {
                console.log(
                  `\nStill contracting — cold equilibrium radius ~${coldRJup} R_Jupiter at 5 Gyr.`,
                );
              }

              applyVariation("youngGiant", radiusEarth, massEarth, () =>
                askRepeat(),
              );
            }

            const sm = stellarMode.trim();
            if (sm === "") {
              computeAndPrint(null, null);
            } else if (sm === "1") {
              rl.question("Enter stellar luminosity (L_Sun): ", (lInput) => {
                const L_solar = parseFloat(lInput);
                rl.question("Enter orbital distance (AU): ", (aInput) => {
                  const a_AU = parseFloat(aInput);
                  if (
                    isNaN(L_solar) ||
                    isNaN(a_AU) ||
                    L_solar <= 0 ||
                    a_AU <= 0
                  ) {
                    console.log(
                      "Invalid stellar inputs — skipping irradiation.",
                    );
                    computeAndPrint(null, null);
                  } else {
                    computeAndPrint(L_solar, a_AU);
                  }
                });
              });
            } else if (sm === "2") {
              rl.question("Enter stellar T_eff (K): ", (tInput) => {
                const T_eff = parseFloat(tInput);
                rl.question("Enter stellar radius (R_Sun): ", (rInput) => {
                  const R_star = parseFloat(rInput);
                  rl.question("Enter orbital distance (AU): ", (aInput) => {
                    const a_AU = parseFloat(aInput);
                    if (
                      isNaN(T_eff) ||
                      isNaN(R_star) ||
                      isNaN(a_AU) ||
                      T_eff <= 0 ||
                      R_star <= 0 ||
                      a_AU <= 0
                    ) {
                      console.log(
                        "Invalid stellar inputs — skipping irradiation.",
                      );
                      computeAndPrint(null, null);
                    } else {
                      computeAndPrint(calcLFromTR(T_eff, R_star), a_AU);
                    }
                  });
                });
              });
            } else {
              console.log("Unrecognised mode — skipping stellar parameters.");
              computeAndPrint(null, null);
            }
          },
        );
      });
    });
  } else {
    // Inverse: radius + age → mass (bisection search)
    // youngGiantRadius is monotonically INCREASING with mass at fixed age,
    // so bisection: rMid < target → lo = mid (need larger mass), and vice-versa.
    console.log(
      "\nYoung gas giant inverse: provide radius and age to estimate mass.",
    );
    console.log("Valid range: 0.1–30 M_Jupiter, 0.001–13 Gyr.");

    rl.question(
      "Radius unit:\n  1) Kilometres\n  2) Earth radii\nEnter unit: ",
      (unitInput) => {
        const unit = unitInput.trim();
        rl.question(
          unit === "1" ? "Enter radius (km): " : "Enter radius (R_Earth): ",
          (rInput) => {
            const rawRadius = parseFloat(rInput);
            if (isNaN(rawRadius) || rawRadius <= 0) {
              console.log("Invalid radius.");
              return askRepeat();
            }
            const radiusEarth =
              unit === "1" ? rawRadius / EARTH_RADIUS_KM : rawRadius;

            rl.question("Enter age (in Gyr): ", (ageInput) => {
              const age = parseFloat(ageInput);
              if (isNaN(age) || age <= 0) {
                console.log("Invalid age.");
                return askRepeat();
              }

              // youngGiantRadius is monotonically increasing for M ≤ 13 MJ at all ages.
              // For M > 13 MJ the cold floor R2 decreases with mass (electron degeneracy),
              // so at older ages that segment produces SMALLER radii for LARGER masses.
              // This creates an ambiguous overlap: radii between rAt30 and rAt13 can map
              // to both a M ≤ 13 solution and a M > 13 solution.
              // Default: always return the lower-mass (M ≤ 13) solution and warn about
              // the super-Jovian alternative when it exists.

              const rAt0p1 = youngGiantRadius(0.1, age);
              const rAt13 = youngGiantRadius(13.0, age);
              const rAt30 = youngGiantRadius(30.0, age);

              if (radiusEarth < rAt30 || radiusEarth > rAt0p1) {
                console.log(
                  `\n⚠️  Radius ${radiusEarth / R_JUP_RE} R_Jupiter is outside the` +
                    ` model range at ${age} Gyr`,
                );
                console.log(
                  `   (valid: ${rAt30 / R_JUP_RE}–${rAt0p1 / R_JUP_RE}` +
                    ` R_Jupiter for 0.1–30 M_Jupiter at this age).`,
                );
              }

              // Always bisect in the M ≤ 13 segment first (monotone increasing).
              // Clamp target to the reachable range of this segment to avoid runaway.
              const rTargetClamped = Math.max(
                rAt0p1,
                Math.min(rAt13, radiusEarth),
              );
              let lo2 = 0.1,
                hi2 = 13.0,
                mid = 0;
              for (let i = 0; i < 60; i++) {
                mid = (lo2 + hi2) / 2;
                const rMid = youngGiantRadius(mid, age);
                if (rMid < rTargetClamped) {
                  lo2 = mid;
                } else {
                  hi2 = mid;
                }
              }

              // If the target is also reachable from the M > 13 segment, note the ambiguity.
              if (radiusEarth >= rAt30 && radiusEarth <= rAt13) {
                // Find the super-Jovian solution too (bisect in decreasing direction)
                let loS = 13.0,
                  hiS = 30.0,
                  midS = 0;
                for (let i = 0; i < 60; i++) {
                  midS = (loS + hiS) / 2;
                  const rMid = youngGiantRadius(midS, age);
                  if (rMid > radiusEarth) {
                    loS = midS;
                  } else {
                    hiS = midS;
                  }
                }
                console.log(
                  `\nNote: this radius is ambiguous at ${age} Gyr. Two solutions exist:` +
                    `\n  Sub-13 MJ solution (returned): ~${mid} M_Jupiter` +
                    `\n  Super-Jovian solution:          ~${midS} M_Jupiter` +
                    `\n  Choose based on what you know about the object.`,
                );
              }

              const massJup = mid;
              const massEarth = massJup * M_JUP;
              const radiusKm = radiusEarth * EARTH_RADIUS_KM;
              const radiusJup = radiusEarth / R_JUP_RE;
              const density = calcDensity(massEarth, radiusEarth, "youngGiant");

              console.log(`\nType:             Young gas giant`);
              console.log(`Age:              ${age} Gyr`);
              console.log(
                `Input radius:     ${radiusKm} km` +
                  `  /  ${radiusJup} R_Jupiter` +
                  `  /  ${radiusEarth} R_Earth`,
              );
              console.log(
                `Estimated mass:   ${massJup} M_Jupiter` +
                  `  (${massEarth} M_Earth)`,
              );
              console.log(`Mean density:     ${density} g/cm³`);

              askRepeat();
            });
          },
        );
      },
    );
  }
}

// ---------------------------------------------------------------------------
// Asteroid / comet input flow
// Accepts mass in kg or M_Earth; radius in km or R_Earth.
// ---------------------------------------------------------------------------
const KG_PER_EARTH_MASS = EARTH_MASS_KG;

// Bulk densities from Carry (2012), Table 3, estimates better than 20%.
// sigma is the density spread as a fraction of the density. The radius spread at fixed
// mass is a third of that, so the variation option uses sigma / 3.
const ASTEROID_CLASSES = {
  rockyAsteroid: [
    {
      name: "Generic rocky (2.0 g/cm³, earlier default)",
      rho: 2.0,
      sigma: 0.6,
      estimate: true,
    },
    {
      name: "C-type, carbonaceous (1.33 g/cm³)",
      rho: 1.33,
      sigma: 0.58 / 1.33,
    },
    { name: "S-type, stony (2.72 g/cm³)", rho: 2.72, sigma: 0.54 / 2.72 },
    { name: "Xk-type, metal-rich (4.22 g/cm³)", rho: 4.22, sigma: 0.65 / 4.22 },
  ],
  icyAsteroid: [
    { name: "Comet nucleus (0.54 g/cm³)", rho: 0.54, sigma: 0.09 / 0.54 },
    {
      name: "Transneptunian object or Centaur (1.06 g/cm³)",
      rho: 1.06,
      sigma: 0.75 / 1.06,
    },
  ],
};

// Constant-density sphere: R = (3M / 4πρ)^(1/3), in R_Earth per M_Earth^(1/3)
function asteroidScale(rho) {
  return (
    Math.cbrt((3 * KG_PER_EARTH_MASS) / (4 * Math.PI * rho * 1000)) /
    (EARTH_RADIUS_KM * 1000)
  );
}

function askAsteroidInputs(key, mode) {
  const classes = ASTEROID_CLASSES[key];
  rl.question(
    "\nDensity class:\n" +
      classes.map((c, i) => `  ${i + 1}) ${c.name}`).join("\n") +
      "\nEnter class (Enter for 1): ",
    (clsInput) => {
      const cls = classes[(parseInt(clsInput) || 1) - 1];
      if (!cls) {
        console.log("Invalid class.");
        return askRepeat();
      }
      askAsteroidValues(key, mode, cls);
    },
  );
}

function askAsteroidValues(key, mode, cls) {
  const comp = {
    ...COMPOSITIONS[key],
    label: `${COMPOSITIONS[key].label.split(" (")[0]} (${cls.name})`,
    scale: asteroidScale(cls.rho),
    densityGcm3: cls.rho,
  };
  const spread = cls.estimate
    ? "The spread is an estimate."
    : `Carry (2012) finds a spread of ±${Math.round(cls.sigma * 100)}% in density within this class.`;

  if (mode === "1") {
    rl.question(
      "\nMass unit:\n  1) Kilograms (kg)\n  2) Earth masses (M_Earth)\nEnter unit: ",
      (unitInput) => {
        const unit = unitInput.trim();
        if (unit !== "1" && unit !== "2") {
          console.log("Invalid unit.");
          return askRepeat();
        }

        const unitLabel = unit === "1" ? "kg" : "M_Earth";
        rl.question(`Enter mass (in ${unitLabel}): `, (massInput) => {
          const rawMass = parseFloat(massInput);
          if (isNaN(rawMass) || rawMass <= 0) {
            console.log("Invalid mass.");
            return askRepeat();
          }

          const massEarth =
            unit === "1" ? rawMass / KG_PER_EARTH_MASS : rawMass;
          const massKg = massEarth * KG_PER_EARTH_MASS;

          if (massEarth > 0.001) {
            console.log(
              `\n⚠️  ${massEarth.toExponential()} M_Earth exceeds the small-body range (~0.001 M_Earth).` +
                `\n   At this scale gravity compression matters — consider Icy body or Water/ocean world instead.`,
            );
          }

          const radiusEarth = comp.scale * Math.pow(massEarth, comp.exponent);
          const radiusKm = radiusEarth * EARTH_RADIUS_KM;
          const density = calcDensity(massEarth, radiusEarth, key);

          console.log(`\nType:             ${comp.label}`);
          console.log(
            `Mass:             ${massKg.toExponential()} kg  (${massEarth.toExponential()} M_Earth)`,
          );
          console.log(`Estimated radius: ${radiusKm} km`);
          console.log(`In Earth radii:   ${radiusEarth} R_Earth`);
          console.log(`Mean density:     ${density} g/cm³`);
          console.log(
            `\nNote: assumes uniform bulk density of ${comp.densityGcm3} g/cm³. ${spread}` +
              `\n      The Predominantly icy option uses a different model (power law fit to` +
              `\n      Tethys/Dione/Rhea) and will give a different radius for the same mass — both are valid` +
              `\n      for different physical assumptions (constant porosity vs. moon-calibrated scaling).`,
          );
          applyVariation(
            key,
            radiusEarth,
            massEarth,
            () => askRepeat(),
            cls.sigma / 3,
          );
        });
      },
    );
  } else {
    rl.question(
      "\nRadius unit:\n  1) Kilometres (km)\n  2) Earth radii (R_Earth)\nEnter unit: ",
      (unitInput) => {
        const unit = unitInput.trim();
        if (unit !== "1" && unit !== "2") {
          console.log("Invalid unit.");
          return askRepeat();
        }

        const unitLabel = unit === "1" ? "km" : "R_Earth";
        rl.question(`Enter radius (in ${unitLabel}): `, (rInput) => {
          const rawRadius = parseFloat(rInput);
          if (isNaN(rawRadius) || rawRadius <= 0) {
            console.log("Invalid radius.");
            return askRepeat();
          }

          const radiusEarth =
            unit === "1" ? rawRadius / EARTH_RADIUS_KM : rawRadius;
          const radiusKm = radiusEarth * EARTH_RADIUS_KM;
          const massEarth = Math.pow(radiusEarth / comp.scale, 3);
          const massKg = massEarth * KG_PER_EARTH_MASS;
          const density = calcDensity(massEarth, radiusEarth, key);

          if (massEarth > 0.001) {
            console.log(
              `\n⚠️  Result exceeds the small-body range (~0.001 M_Earth).` +
                `\n   At this scale gravity compression matters — consider Icy body or Water/ocean world instead.`,
            );
          }

          console.log(`\nType:             ${comp.label}`);
          console.log(
            `Input radius:     ${radiusKm} km  (${radiusEarth} R_Earth)`,
          );
          console.log(
            `Estimated mass:   ${massKg.toExponential()} kg  (${massEarth.toExponential()} M_Earth)`,
          );
          console.log(`Mean density:     ${density} g/cm³`);
          console.log(
            `\nNote: assumes uniform bulk density of ${comp.densityGcm3} g/cm³. ${spread}`,
          );
          askRepeat();
        });
      },
    );
  }
}

// ---------------------------------------------------------------------------
// Custom density flow
// Constant bulk density: R = (ρ_Earth * M / ρ)^(1/3). No compression model,
// so the density you type is the density you get back. Random variation is
// skipped because it would change that density.
// ---------------------------------------------------------------------------
function askCustomInputs(mode) {
  const comp = COMPOSITIONS.custom;

  rl.question("\nEnter bulk density (in g/cm³): ", (densInput) => {
    const dens = parseFloat(densInput);
    if (isNaN(dens) || dens <= 0) {
      console.log("Invalid density.");
      return askRepeat();
    }
    if (dens < 0.1 || dens > 25) {
      console.log(
        `\n⚠️  ${dens} g/cm³ is outside the usual range for solid bodies (0.1–25 g/cm³).`,
      );
    }

    if (mode === "1") {
      rl.question("Enter planet mass (in Earth masses): ", (input) => {
        const mass = parseFloat(input);
        if (isNaN(mass) || mass <= 0) {
          console.log("Invalid mass.");
          return askRepeat();
        }

        const radiusEarth = Math.cbrt((EARTH_DENSITY * mass) / dens);

        console.log(`\nType:             ${comp.label}`);
        console.log(`Estimated radius: ${radiusEarth * EARTH_RADIUS_KM} km`);
        console.log(`In Earth radii:   ${radiusEarth} R_Earth`);
        console.log(`Mean density:     ${dens} g/cm³`);
        askRepeat();
      });
    } else {
      rl.question(
        "Enter planet radius — in km or R_Earth?\n  1) km\n  2) R_Earth\nEnter unit: ",
        (unitInput) => {
          const unit = unitInput.trim();
          if (unit !== "1" && unit !== "2") {
            console.log("Invalid unit.");
            return askRepeat();
          }

          const unitLabel = unit === "1" ? "km" : "R_Earth";
          rl.question(`Enter planet radius (in ${unitLabel}): `, (input) => {
            const rawRadius = parseFloat(input);
            if (isNaN(rawRadius) || rawRadius <= 0) {
              console.log("Invalid radius.");
              return askRepeat();
            }

            const radiusEarth =
              unit === "1" ? rawRadius / EARTH_RADIUS_KM : rawRadius;
            const mass = (dens * Math.pow(radiusEarth, 3)) / EARTH_DENSITY;

            console.log(`\nType:             ${comp.label}`);
            console.log(
              `Input radius:     ${radiusEarth * EARTH_RADIUS_KM} km` +
                `  /  ${radiusEarth} R_Earth`,
            );
            console.log(`Estimated mass:   ${formatMass(mass)} M_Earth`);
            if (mass >= 1 / M_JUP) {
              console.log(`                  ${mass / M_JUP} M_Jupiter`);
            }
            console.log(`Mean density:     ${dens} g/cm³`);
            askRepeat();
          });
        },
      );
    }
  });
}

// ---------------------------------------------------------------------------
// Main flow
// ---------------------------------------------------------------------------
function startCalculation() {
  rl.question(
    "\nCalculate:\n  1) Radius from mass\n  2) Mass from radius\n\nEnter mode: ",
    (modeInput) => {
      const mode = modeInput.trim();
      if (mode !== "1" && mode !== "2") {
        console.log("Invalid mode.");
        return askRepeat();
      }

      printMenu();

      rl.question("\nEnter option number: ", (compInput) => {
        const compIndex = parseInt(compInput) - 1;
        if (
          isNaN(compIndex) ||
          compIndex < 0 ||
          compIndex >= TYPE_KEYS.length
        ) {
          console.log("Invalid choice.");
          return askRepeat();
        }

        const key = TYPE_KEYS[compIndex];

        if (key === "empiricalRocky" || key === "empiricalSubNeptune") {
          return rl.question(
            "\nSource:\n  1) Otegi et al. 2020 (rocky above 3.3 g/cm³, volatile-rich below)" +
              "\n  2) Müller et al. 2024 (small planets below 4.37 M_Earth, volatile-rich above)" +
              "\nEnter source (Enter for 1): ",
            (srcInput) => {
              const id = { "": "otegi", 1: "otegi", 2: "muller" }[
                srcInput.trim()
              ];
              if (!setEmpiricalSource(id)) {
                console.log("Invalid source.");
                return askRepeat();
              }
              runType(key, mode);
            },
          );
        }

        if (key === "megaEarth") {
          return rl.question(
            "\nComposition:\n" +
              MEGA_IDS.map(
                (id, i) => `  ${i + 1}) ${MEGA_COMPS[id].name}`,
              ).join("\n") +
              "\nEnter composition (Enter for 1): ",
            (cInput) => {
              const id = MEGA_IDS[(parseInt(cInput) || 1) - 1];
              if (!id) {
                console.log("Invalid composition.");
                return askRepeat();
              }
              megaComp = MEGA_COMPS[id];
              if (!megaComp.massive) return runType(key, mode);
              rl.question(
                "Iron core mass fraction, 0 to 1 (Enter for 0.325, Earth's): ",
                (fInput) => {
                  const cmf = fInput.trim() === "" ? 0.325 : parseFloat(fInput);
                  if (isNaN(cmf) || cmf < 0 || cmf > 1) {
                    console.log("Invalid core fraction.");
                    return askRepeat();
                  }
                  massiveCmf = cmf;
                  megaComp = {
                    ...MEGA_COMPS.massive,
                    name: `${MEGA_COMPS.massive.name}, ${cmf * 100}% iron core`,
                  };
                  runType(key, mode);
                },
              );
              return;
            },
          );
        }

        runType(key, mode);
      });
    },
  );
}

function runType(key, mode) {
  const comp = COMPOSITIONS[key];

  // Dedicated multi-step flows
  if (key === "hotJupiter" && mode === "1") return askHotJupiterInputs();
  if (key === "hotJupiter" && mode === "2") return askHotJupiterInverse();
  if (key === "chthonian" && mode === "1") return askChthonianInputs();
  if (key === "youngGiant") return askYoungGiantInputs(mode);
  if (key === "rockyAsteroid" || key === "icyAsteroid")
    return askAsteroidInputs(key, mode);
  if (key === "custom") return askCustomInputs(mode);

  if (mode === "1") {
    // --- Forward: mass → radius ---
    rl.question("Enter planet mass (in Earth masses): ", (input) => {
      const mass = parseFloat(input);
      if (isNaN(mass) || mass <= 0) {
        console.log("Invalid mass.");
        return askRepeat();
      }

      const radiusEarth = massToRadius(key, mass);

      if (radiusEarth === null) {
        if (key === "rockyIcy") {
          console.log(
            `\n⚠️  Mass ${mass} M_Earth is outside the valid range for Rocky-icy`,
          );
          console.log(
            `   (calibrated range: 0.002–0.020 M_Earth, i.e. Triton to Europa scale).`,
          );
          console.log(
            `   For larger rock+ice bodies consider Water/ocean or Icy body instead.`,
          );
          console.log(`   For smaller icy moons consider Predominantly icy.`);
        } else if (key === "iceGiant") {
          if (mass < 10) {
            console.log(
              `\n⚠️  ${mass} M_Earth is below the Ice giant range (10–30 M_Earth).`,
            );
            console.log(
              `   Consider using Mini-Neptune instead for planets in this mass range.`,
            );
          } else {
            console.log(
              `\n⚠️  ${mass} M_Earth is above the Ice giant range (10–30 M_Earth).`,
            );
            console.log(
              `   Consider using Gas giant instead for planets in this mass range.`,
            );
          }
        } else {
          console.log(
            `\n⚠️  Mass ${mass} M_Earth is out of range for ${comp.label}.`,
          );
        }
        return askRepeat();
      }

      const radiusKm = radiusEarth * EARTH_RADIUS_KM;
      const density = calcDensity(mass, radiusEarth, key);

      console.log(`\nType:             ${comp.label}`);
      if (key === "megaEarth") {
        console.log(`Composition:      ${megaComp.name}`);
      }
      console.log(`Estimated radius: ${radiusKm} km`);
      console.log(`In Earth radii:   ${radiusEarth} R_Earth`);
      console.log(`Mean density:     ${density} g/cm³`);

      if (key === "predIcy" && mass > 0.002) {
        console.log(
          `\nNote: extended model active (mass > 0.002 M_Earth). Density ~1.3–2.5 g/cm³,` +
            `\n      lower than the Water/ocean world model — suitable for high-ice-fraction bodies.`,
        );
      }
      if (key === "predIcy" && mass < 0.0001) {
        console.log(
          `\n⚠️  ${mass} M_Earth is below the predIcy calibration range (~0.0001 M_Earth = Tethys scale).` +
            `\n   At this mass the model extrapolates — consider Rocky-icy (rockyIcy) instead.`,
        );
      }

      if (key === "empiricalRocky" || key === "empiricalSubNeptune") {
        const note = empiricalNote(key, mass);
        if (note) console.log(`\n${note}`);
      }

      if (key === "megaEarth") {
        const note = megaNote(mass);
        if (note) console.log(`\n${note}`);
        console.log(`\n${megaFooter()}`);
      }

      if (key === "gasGiant" && (mass < 50 || mass > M_JUP * 30)) {
        console.log(
          `\n⚠️  Note: ${mass} M_Earth is outside the calibrated Gas giant range` +
            ` (~50–${M_JUP * 30} M_Earth, i.e. below Saturn or above ~30 M_Jupiter).` +
            `\n   The radius has been clamped — treat this as a rough bound, not a fit.`,
        );
      }

      if (key === "miniNeptune" && (mass < 2 || mass > 30)) {
        console.log(
          `\n⚠️  Note: ${mass} M_Earth is outside the calibrated Mini-Neptune range` +
            ` (~2–30 M_Earth, K2-18b to GJ 436b scale).` +
            `\n   The radius has been clamped to ${radiusEarth} R_Earth — result is an extrapolation.`,
        );
      }

      applyVariation(key, radiusEarth, mass, () => askRepeat());
    });
  } else {
    // --- Inverse: radius → mass ---
    rl.question(
      "Enter planet radius — in km or R_Earth?\n  1) km\n  2) R_Earth\nEnter unit: ",
      (unitInput) => {
        const unit = unitInput.trim();
        if (unit !== "1" && unit !== "2") {
          console.log("Invalid unit.");
          return askRepeat();
        }

        const unitLabel = unit === "1" ? "km" : "R_Earth";
        rl.question(`Enter planet radius (in ${unitLabel}): `, (input) => {
          const rawRadius = parseFloat(input);
          if (isNaN(rawRadius) || rawRadius <= 0) {
            console.log("Invalid radius.");
            return askRepeat();
          }

          const radiusEarth =
            unit === "1" ? rawRadius / EARTH_RADIUS_KM : rawRadius;
          const { mass, warning } = radiusToMass(key, radiusEarth);
          const density = calcDensity(mass, radiusEarth, key);

          console.log(`\nType:             ${comp.label}`);
          if (key === "megaEarth") {
            console.log(`Composition:      ${megaComp.name}`);
          }
          console.log(
            `Input radius:     ${radiusEarth * EARTH_RADIUS_KM} km` +
              `  /  ${radiusEarth} R_Earth`,
          );
          console.log(`Estimated mass:   ${formatMass(mass)} M_Earth`);
          if (mass >= 1 / M_JUP) {
            console.log(`                  ${mass / M_JUP} M_Jupiter`);
          }
          console.log(`Mean density:     ${density} g/cm³`);
          if (warning) console.log(`\n${warning}`);
          if (key === "megaEarth") console.log(`\n${megaFooter()}`);

          askRepeat();
        });
      },
    );
  }
}

if (require.main === module) startCalculation();
