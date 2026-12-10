import { globSync, readFileSync } from "node:fs";
import ts from "typescript";

const files = globSync("src/**/*.{jsx,tsx}").sort();
if (!files.length) throw new Error("No JSX or TSX files found in src");

const locations = [];
for (const file of files) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
  function visit(node) {
    if (ts.isJsxAttribute(node) && node.name.getText(source) === "style") {
      const position = source.getLineAndCharacterOfPosition(node.getStart(source));
      locations.push(`${file}:${position.line + 1}:${position.character + 1}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

if (locations.length) {
  console.error("Move authored JSX style attributes to stylesheets:\n" + locations.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Checked ${files.length} JSX and TSX files for inline style attributes`);
}
