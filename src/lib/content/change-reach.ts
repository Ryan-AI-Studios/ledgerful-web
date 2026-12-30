/**
 * The facts of the home page animation "how far one line reaches" (0848).
 * Every name is taken from the recorded sample change. tests/change-reach.test.mjs
 * compares them with the fixture source, public/evidence/scan-impact.txt and
 * public/evidence/verify-executed.json, so a new capture that differs fails.
 */
export const changeReach = {
  edited: {
    path: "src/invoice.ts",
    name: "invoiceTotal",
    before: ["    tax += taxFor(amount, line.band);", "  }"],
    added: "  const discount = discountFor(net, discountPercent);",
    after: "  return {",
  },
  callers: [
    { name: "createInvoice", path: "src/server.ts" },
    { name: "monthlyReport", path: "src/report.ts" },
  ],
  tests: {
    names: ["testDiscountApplied", "testTotalsSimpleInvoice", "testZeroRatedBand"],
    path: "tests/invoice.test.ts",
  },
  route: "POST /invoices",
  check: "npm run test:ci",
} as const;
