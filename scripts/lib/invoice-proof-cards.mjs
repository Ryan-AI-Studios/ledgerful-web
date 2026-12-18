import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  deriveScanImpactSummary,
  receiptCommand,
  textLines,
} from "./capture-evidence.mjs";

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
      ? page.match(/<h1\b[^>]*>\s*([^<]+?)\s*<\/h1>/)?.[1].replace(/\s+/g, " ")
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

  const scanImpactText = await readFile(path.join(root, "public/evidence/scan-impact.txt"), "utf8");
  const doctorText = await readFile(path.join(root, "public/evidence/doctor.txt"), "utf8");
  const summary = deriveScanImpactSummary(scanImpactText);
  const doctorFirstLine = textLines(doctorText)[0];
  if (!doctorFirstLine) throw new Error("doctor.txt: missing first line for the install card");
  const command = receiptCommand(receipt, "scan-impact");
  const commandSource = "commands.scan-impact in invoice-capture.json and scan-impact.txt";
  const cardList = cards.map((card) =>
    card.route === "/install"
      ? {
          ...card,
          command: receiptCommand(receipt, "doctor"),
          commandLabel: doctorFirstLine,
          commandSource: "commands.doctor in invoice-capture.json and first line of doctor.txt",
        }
      : {
          ...card,
          command,
          commandLabel: summary.label,
          commandSource,
        },
  );
  const content = {
    command,
    commandLabel: summary.label,
    commandSource,
    evidenceCaption: "Sample invoice-service repo",
    releaseTag: receipt.release.tag,
    cards: cardList,
  };
  const textual = [
    content.command,
    content.commandLabel,
    content.commandSource,
    content.evidenceCaption,
    ...cardList.flatMap((card) => [
      card.title,
      card.description,
      card.command ?? "",
      card.commandLabel ?? "",
      card.commandSource ?? "",
    ]),
  ];
  if (textual.some((value) => /cargo/i.test(value))) {
    throw new Error("Social card copy must not mention cargo");
  }
  return content;
}
