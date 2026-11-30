import { readFileSync } from "node:fs";

const read = (p) => {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
};

const isPopulated = (m) =>
  m !== null && typeof m === "object" && !Array.isArray(m) && Object.keys(m).length > 0;

const union = (m) => new Set(Object.values(m).flat()).size;

const a = read("repro/layer1-csp.json");
const b = read("repro/layer2-csp.json");

// A missing or empty layer is not a verdict. Fail loudly instead of reporting
// a match, because the "no difference" answer is the dangerous one here.
if (!isPopulated(a) || !isPopulated(b)) {
  console.error(
    `inconclusive: layer1 ${isPopulated(a) ? "ok" : "missing/empty"}, layer2 ${isPopulated(b) ? "ok" : "missing/empty"}`,
  );
  process.exit(1);
}

console.log(`layer1 union=${union(a)} layer2 union=${union(b)}`);

const routes = new Set([...Object.keys(a), ...Object.keys(b)]);
let drifted = 0;
for (const route of routes) {
  const left = JSON.stringify((a[route] ?? []).slice().sort());
  const right = JSON.stringify((b[route] ?? []).slice().sort());
  if (left !== right) {
    drifted += 1;
    if (drifted <= 20) console.log(`  drift ${route}`);
  }
}

console.log(`drifted routes: ${drifted}`);
console.log(
  drifted === 0
    ? "RESULT: pulled environment does NOT change the hashes"
    : "RESULT: pulled environment CHANGES the hashes - identify the variables before deciding the manifest policy",
);
