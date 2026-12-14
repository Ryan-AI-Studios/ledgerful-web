import { readFile } from "node:fs/promises";
import path from "node:path";

const routes = [
  ["home", "/", "home"],
  ["trust", "/trust", "trust"],
  ["pricing", "/editions", "pricing"],
  ["install", "/install", "install"],
  ["architecture", "/architecture", "architecture"],
];

export async function readInvoiceCardContent(root, receipt) {
  const navigationPath = "src/lib/content/navigation.ts";
  const navigation = await readFile(path.join(root, navigationPath), "utf8");
  const descriptions = navigation.split("export const pageDescriptions = {")[1];
  const cards = await Promise.all(routes.map(async ([slug, route, descriptionKey]) => {
    const pagePath = `src/app${route === "/" ? "" : route}/page.tsx`;
    const page = await readFile(path.join(root, pagePath), "utf8");
    const isHome = route === "/";
    const metadata = page.split("export const metadata: Metadata = {")[1];
    const title = isHome
      ? page.match(/<h1>\s*([^<]+?)\s*<\/h1>/)?.[1].replace(/\s+/g, " ")
      : metadata?.match(/^  title:\s*(?:\{\s*absolute:\s*)?"([^"]+)"/m)?.[1];
    const description = descriptions?.match(new RegExp(String.raw`^  ${descriptionKey}:\s*"([^"]+)"`, "m"))?.[1];
    if (!title || !description) throw new Error(`Missing literal card title or description for ${route}`);
    return {
      filename: `${slug}.png`,
      route,
      title,
      titleSource: `${pagePath} ${isHome ? "<h1>" : "metadata.title"}`,
      description,
      descriptionSource: `${navigationPath} pageDescriptions.${descriptionKey}`,
    };
  }));
  const { command, args } = receipt.commands["child-package"];
  return {
    command: [command, ...args].join(" "),
    commandLabel: `Invoice fixture · ${receipt.parentTest.observedTotalCents}¢ ${receipt.parentTest.status} · ${receipt.childTest.observedTotalCents}¢ ${receipt.childTest.status}`,
    commandSource: "commands.child-package, parentTest and childTest in the capture receipt",
    evidenceCaption: "Synthetic invoice · Change Evidence",
    releaseTag: receipt.release.tag,
    cards,
  };
}
