// resonanceRatio.js
// Interactive orbital resonance calculator using readline.
// Takes orbital periods in years. Run with: node resonanceRatio.js

const readline = require("readline");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function ask(question) {
  return new Promise((resolve) => rl.question(question, resolve));
}

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

function makeCandidate(p, q, rawRatio) {
  const ratio = p / q;
  return {
    p,
    q,
    ratio,
    order: p - q,
    deviation: (Math.abs(rawRatio - ratio) / ratio) * 100,
  };
}

// Only low order ratios count. Some fraction with a big denominator always sits
// close to any ratio, so a search without an order limit returns a near miss
// like 23:11 and 40:1 that cannot hold a real lock
function findCandidates(rawRatio, maxN, maxOrder) {
  // 1:1 covers co-orbital pairs like a Trojan and its planet
  const candidates = [makeCandidate(1, 1, rawRatio)];
  for (let q = 1; q <= maxN; q++) {
    for (let p = q + 1; p <= q + maxOrder; p++) {
      if (gcd(p, q) !== 1) continue;
      candidates.push(makeCandidate(p, q, rawRatio));
    }
  }
  return candidates;
}

// The closest fraction at any order, shown for reference only
function findClosestAnyOrder(rawRatio, maxN) {
  let best = null;
  for (let q = 1; q <= maxN; q++) {
    const p = Math.round(rawRatio * q);
    if (p <= q || gcd(p, q) !== 1) continue;
    const candidate = makeCandidate(p, q, rawRatio);
    if (best === null || candidate.deviation < best.deviation) best = candidate;
  }
  return best;
}

function printResults(t1, t2, maxN, maxOrder, tolerance) {
  const tInner = Math.min(t1, t2);
  const tOuter = Math.max(t1, t2);
  // Periods give the ratio directly, no Kepler conversion needed
  const rawRatio = tOuter / tInner;
  const candidates = findCandidates(rawRatio, maxN, maxOrder);

  // Lowest order inside the tolerance wins, since a lower order is a stronger resonance
  const inside = candidates.filter((c) => c.deviation <= tolerance);
  inside.sort((a, b) => a.order - b.order || a.deviation - b.deviation);
  const byDeviation = [...candidates].sort((a, b) => a.deviation - b.deviation);
  const top5 = byDeviation.slice(0, 5);

  console.log("");
  console.log("─────────────────────────────────────────");
  console.log("  Orbital Resonance Calculator");
  console.log("─────────────────────────────────────────");
  console.log(`  Inner planet:       ${tInner} years`);
  console.log(`  Outer planet:       ${tOuter} years`);
  console.log(`  Raw period ratio:   ${rawRatio.toFixed(8)}`);
  console.log(
    `  Search limits:      order ${maxOrder} or lower, denominator up to ${maxN}`,
  );
  console.log("");

  if (inside.length > 0) {
    const best = inside[0];
    console.log(
      `  Best resonance:     ${best.p}:${best.q}  (${best.ratio.toFixed(6)}), order ${best.order}`,
    );
    console.log(`  Deviation:          ${best.deviation.toFixed(4)}%`);
    console.log(`  ✓ Within ${tolerance}% tolerance, a candidate resonance`);
  } else if (rawRatio > 1 + maxOrder) {
    // A nearest candidate here would sit hundreds of percent away and mean nothing
    console.log(
      `  No resonance of order ${maxOrder} or lower reaches a ratio this wide`,
    );
    console.log(`  ✗ Not resonant`);
  } else if (top5.length > 0) {
    const nearest = top5[0];
    console.log(
      `  No resonance of order ${maxOrder} or lower within ${tolerance}%`,
    );
    console.log(
      `  Nearest candidate:  ${nearest.p}:${nearest.q}  (${nearest.ratio.toFixed(6)}), order ${nearest.order}`,
    );
    console.log(`  Deviation:          ${nearest.deviation.toFixed(4)}%`);
    console.log(`  ✗ Outside tolerance, not cleanly resonant`);
  }

  const anyOrder = findClosestAnyOrder(rawRatio, maxN);
  if (anyOrder && anyOrder.order > maxOrder) {
    console.log("");
    console.log(
      `  Closest fraction at any order: ${anyOrder.p}:${anyOrder.q} (order ${anyOrder.order}, dev ${anyOrder.deviation.toFixed(4)}%)`,
    );
    console.log("  Not used, an order this high is too weak to hold a lock");
  }

  if (rawRatio <= 1 + maxOrder) {
    console.log("");
    console.log("  Top 5 closest resonances:");
    console.log("  ─────────────────────────");
    top5.forEach((r, i) => {
      const marker = i === 0 ? " ◀ closest" : "";
      console.log(
        `  ${String(i + 1).padStart(2)}. ${r.p}:${r.q}  →  ratio ${r.ratio.toFixed(6)}  |  order ${r.order}  |  dev ${r.deviation.toFixed(4)}%${marker}`,
      );
    });
  }

  console.log("");
  console.log(
    "  A period ratio only finds candidates. Fast apsidal precession can",
  );
  console.log(
    "  lock a pair several percent off its ratio, and a pair under 1% off",
  );
  console.log(
    "  can still circulate. Check the resonant angle to confirm a lock.",
  );
  console.log("─────────────────────────────────────────");
}

async function promptFloat(prompt, fallback = null) {
  while (true) {
    const raw = (await ask(prompt)).trim();
    if (raw === "" && fallback !== null) return fallback;
    const val = parseFloat(raw);
    if (!isNaN(val) && val > 0) return val;
    console.log("  Invalid input. Enter a positive number.");
  }
}

async function promptInt(prompt, fallback, min = 2) {
  while (true) {
    const raw = (await ask(prompt)).trim();
    if (raw === "") return fallback;
    const val = parseInt(raw);
    if (!isNaN(val) && val >= min) return val;
    console.log(`  Invalid input. Enter an integer of ${min} or more.`);
  }
}

async function main() {
  console.log("");
  console.log("═════════════════════════════════════════");
  console.log("    Orbital Resonance Calculator");
  console.log("═════════════════════════════════════════");
  console.log("  Enter orbital periods in years.");
  console.log("  Order does not matter. Inner and outer");
  console.log("  are set automatically.");
  console.log("─────────────────────────────────────────");
  console.log("");

  while (true) {
    const t1 = await promptFloat("  Planet 1 orbital period (years): ");
    const t2 = await promptFloat("  Planet 2 orbital period (years): ");
    const maxN = await promptInt("  Max resonance integer [default 20]: ", 20);
    const maxOrder = await promptInt(
      "  Max resonance order, p minus q [default 5]: ",
      5,
      1,
    );
    const tolerance = await promptFloat("  Tolerance % [default 1.0]: ", 1.0);

    printResults(t1, t2, maxN, maxOrder, tolerance);

    console.log("");
    const again = (await ask("  Run again? (y/n) [default y]: "))
      .trim()
      .toLowerCase();
    if (again === "n") break;
    console.log("");
  }

  console.log("");
  console.log("  Goodbye.");
  rl.close();
}

main();
