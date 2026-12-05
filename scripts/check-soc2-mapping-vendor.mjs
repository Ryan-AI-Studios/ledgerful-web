import { readFileSync } from "node:fs";
import path from "node:path";

const VENDOR_MAPPINGS_PATH = path.join(process.cwd(), "src", "lib", "content", "soc2-mapping.toml");
// Portable instead of a Windows-only absolute path: the sibling engine checkout
// by default, overridable for CI or a non-standard layout. Only an absent file
// soft-passes below; an explicit override that cannot be read fails the gate.
const ENGINE_MAPPINGS_OVERRIDE = process.env.LEDGERFUL_ENGINE_MAPPINGS?.trim();
const ENGINE_MAPPINGS_PATH =
  ENGINE_MAPPINGS_OVERRIDE ||
  path.resolve(process.cwd(), "..", "ledgerful", "mappings", "soc2.toml");

let engineRaw;
try {
  engineRaw = readFileSync(ENGINE_MAPPINGS_PATH);
} catch (error) {
  if (ENGINE_MAPPINGS_OVERRIDE || error?.code !== "ENOENT") {
    console.error(
      `Failed to read engine SOC 2 mapping at ${ENGINE_MAPPINGS_PATH}: ${error?.message ?? error}`,
    );
    process.exit(1);
  }
  console.log("Vendored soc2-mapping.toml is the source of truth (engine source not available).");
  process.exit(0);
}

const vendorRaw = readFileSync(VENDOR_MAPPINGS_PATH);
if (Buffer.compare(engineRaw, vendorRaw) !== 0) {
  console.error(
    `Vendored soc2-mapping.toml differs from engine source ${ENGINE_MAPPINGS_PATH} — re-vendor it.`,
  );
  process.exit(1);
}

console.log("Vendored soc2-mapping.toml matches engine source.");
