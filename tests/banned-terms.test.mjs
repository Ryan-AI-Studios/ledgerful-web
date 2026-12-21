import assert from "node:assert/strict";
import test from "node:test";
import {
  checkBannedTermsInText,
  WHOLE_FILE_BANNED_TERMS,
} from "../scripts/check-banned-terms.mjs";

function flaggedTerms(source) {
  return checkBannedTermsInText(source).map((violation) => violation.term);
}

test("0668 regression phrases are caught when wrapped over lines or joined in JSX and strings", () => {
  const cases = [
    ["bypass-\nproof", "bypass-proof"],
    ['bypass{" "}proof', "bypass-proof"],
    ['"bypass-" +\n  "proof"', "bypass-proof"],
    ["honesty\nfence", "honesty fence"],
    ['honesty{" "}fence', "honesty fence"],
    ['"honest " +\n  "fence"', "honesty fence"],
    ["every ledger entry is\nEd25519-signed", "Every ledger entry is Ed25519-signed"],
    ['"every ledger entry is " +\n  "Ed25519-signed"', "Every ledger entry is Ed25519-signed"],
    ["each ledger entry is\nEd25519-signed", "Every ledger entry is Ed25519-signed"],
    ["every entry carries\na real Ed25519 signature", "Every entry carries a real Ed25519 signature"],
    ["each entry carries a real\nEd25519 signature", "Every entry carries a real Ed25519 signature"],
    ['"every entry carries a real " +\n  "Ed25519 signature"', "Every entry carries a real Ed25519 signature"],
  ];

  for (const [source, expectedTerm] of cases) {
    assert.ok(
      flaggedTerms(source).includes(expectedTerm),
      `${JSON.stringify(source)} should flag ${expectedTerm}`,
    );
  }
});

test("each and every forms of the signing claims are both covered", () => {
  const phrases = [
    "Every ledger entry is Ed25519-signed.",
    "Each ledger entry is Ed25519-signed.",
    "Every entry carries a real Ed25519 signature.",
    "Each entry carries a real Ed25519 signature.",
  ];
  for (const phrase of phrases) {
    assert.ok(flaggedTerms(phrase).length > 0, `${phrase} should be flagged`);
  }
  assert.equal(WHOLE_FILE_BANNED_TERMS.length, 4);
});

test("the honesty fence label is flagged even inside a negated clause", () => {
  const violations = checkBannedTermsInText(
    "Ledgerful does not use an honesty fence, and never mentions an honest fence.",
  );
  const fenceTerms = violations.filter((violation) => violation.term === "honesty fence");
  assert.ok(fenceTerms.length > 0, "negation must not exempt the internal label");
});

test("the permitted default-signing explanation passes", () => {
  const permittedCopy = [
    "Entries are signed with Ed25519 by default.",
    "If signing fails and signing is not required, the entry is recorded without a signature.",
    "ledgerful verify --signatures marks an entry without a signature as UNSIGNED.",
    "An entry without a signature is not verified.",
  ].join(" ");
  assert.deepEqual(checkBannedTermsInText(permittedCopy), []);
});

test("ordinary negated compliance terms remain exempt", () => {
  assert.deepEqual(
    checkBannedTermsInText("Ledgerful is not SOC 2 certified and is not compliant."),
    [],
  );
  assert.ok(
    flaggedTerms("Ledgerful is certified.").includes("certified"),
    "affirmative compliance claims must still be flagged",
  );
});
