import { verifyDocumentCsp } from "./deployment-document.mjs";

const errorRoutes = new Set(["/_not-found", "/_global-error"]);

function verifyPolicy(route, policy, document, additionalHashes) {
  try {
    verifyDocumentCsp({ policies: [policy], reportOnly: [], document, additionalHashes, styleMode: "strict" });
  } catch (error) {
    throw new Error(`${route} frozen artifact CSP: ${error.message}`, { cause: error });
  }
}

export function verifyReviewedPreviewDocuments(documents, verifier, routing, manifest) {
  const notFound = documents.get("/_not-found");
  const globalError = documents.get("/_global-error");
  if (!notFound || !globalError) throw new Error("Frozen Preview is missing its canonical error documents");
  const fallbackHashes = [...notFound.inlineHashes, ...globalError.inlineHashes];

  for (const [route, document] of documents) {
    const hashes = new Set(document.inlineHashes);
    const declared = manifest[route];
    if (!hashes.size || !Array.isArray(declared) || new Set(declared).size !== declared.length ||
        declared.length !== hashes.size || !declared.every((hash) => hashes.has(hash))) {
      throw new Error(`${route} frozen artifact CSP manifest does not match the emitted document`);
    }
    if (errorRoutes.has(route)) {
      verifyPolicy(route, routing.fallback, document, fallbackHashes);
    } else {
      verifyPolicy(route, routing.policies.get(route), document, globalError.inlineHashes);
    }
  }
  verifyPolicy("/ledger/verifier.html", routing.fallback, verifier, fallbackHashes);
}
