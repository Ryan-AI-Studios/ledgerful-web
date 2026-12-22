import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/app/api/waitlist/route.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const NEXT_IMPORT = /^import .* from "next\/server";$/m;
assert.match(outputText, NEXT_IMPORT);
const { POST } = await import(
  `data:text/javascript;base64,${Buffer.from(
    outputText.replace(NEXT_IMPORT, "const NextResponse = Response;"),
  ).toString("base64")}`
);

test("a sign-up that the mail provider accepts gets the confirmation text", async (t) => {
  const before = { KIT_API_KEY: process.env.KIT_API_KEY, KIT_FORM_ID: process.env.KIT_FORM_ID };
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  process.env.KIT_API_KEY = "test-key";
  process.env.KIT_FORM_ID = "1";
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(new URL(url).pathname);
    return Response.json({});
  });
  const response = await POST(
    new Request("https://site.example/api/waitlist", {
      method: "POST",
      body: JSON.stringify({ email: "reader@example.com" }),
    }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    message: "Thanks. Check your email to confirm your subscription to product updates.",
  });
  assert.deepEqual(calls, ["/v4/subscribers", "/v4/forms/1/subscribers"]);
});
