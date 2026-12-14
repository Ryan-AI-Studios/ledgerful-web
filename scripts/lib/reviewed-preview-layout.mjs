import { lstat, readdir } from "node:fs/promises";
import path from "node:path";

const maxProviderMetadataBytes = 32 * 1024 * 1024;
const diagnosticsFiles = [
  "build-diagnostics.json", "cli_traces.json", "deploy-manifest.json", "framework.json",
  "project-manifest.json", "trace", "trace-build",
];

async function roster(directory, required, optional = {}) {
  if (!(await lstat(directory)).isDirectory()) throw new Error(`Expected a real frozen directory: ${directory}`);
  const expected = new Map([...Object.entries(required), ...Object.entries(optional)]);
  const seen = new Set();
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = entry.name;
    const type = expected.get(name);
    if (type === undefined || !(type === "directory" ? entry.isDirectory() : entry.isFile())) {
      throw new Error(`Unexpected frozen Preview layout entry: ${path.join(directory, name)}`);
    }
    if (type === "metadata" && (await lstat(path.join(directory, name))).size > maxProviderMetadataBytes) {
      throw new Error(`Frozen Preview provider metadata exceeds the byte limit: ${name}`);
    }
    seen.add(name);
  }
  for (const name of Object.keys(required)) {
    if (!seen.has(name)) throw new Error(`Missing frozen Preview layout entry: ${path.join(directory, name)}`);
  }
  return seen;
}

export async function verifyReviewedPreviewLayout(root) {
  await roster(root, { ".csp": "directory", ".vercel": "directory", "_mapped": "directory" });
  const vercel = path.join(root, ".vercel");
  await roster(vercel, { output: "directory" });
  const output = path.join(vercel, "output");
  const entries = await roster(output, { "config.json": "file", functions: "directory", static: "directory" },
    { "builds.json": "metadata", diagnostics: "directory" });
  // The pinned provider may retain these inert diagnostics alongside output.
  if (entries.has("diagnostics")) {
    await roster(path.join(output, "diagnostics"), {},
      Object.fromEntries(diagnosticsFiles.map((name) => [name, "metadata"])));
  }
  return output;
}
