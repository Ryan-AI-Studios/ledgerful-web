import { readFileSync } from "node:fs";

const read = (p) => {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
};

const union = (m) => (m ? new Set(Object.values(m).flat()).size : null);

const a = read("repro/layer1-csp.json");
const b = read("repro/layer2-csp.json");
const ua = union(a);
const ub = union(b);

console.log(`layer1 union=${ua} layer2 union=${ub}`);

if (!a || !b) {
  console.log("RESULT: comparison unavailable - one layer produced no manifest");
  process.exit(0);
}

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
