import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const repository = 'Ryan-AI-Studios/ledgerful-web';
const repoId = 1280786427;
const workflowPath = '.github/workflows/vercel-preview-reviewed.yml';
const hex = (s, n) => typeof s === 'string' && s.length === n && /^[0-9a-f]+$/.test(s);
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const decimal = (s) => typeof s === 'string' && /^[1-9][0-9]*$/.test(s) && positive(Number(s)) && String(Number(s)) === s;
const object = (v, keys) => v !== null && typeof v === 'object' && !Array.isArray(v) &&
  Object.getPrototypeOf(v) === Object.prototype && isDeepStrictEqual(Object.keys(v).sort(), [...keys].sort());
const fail = () => { throw new Error('Invalid or unbound reviewed Preview seal'); };
const ref = (s) => typeof s === 'string' && /^refs\/heads\/[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(s) &&
  s !== 'refs/heads/HEAD' && !s.endsWith('/') && !s.endsWith('.') && !s.includes('..') && !s.includes('//') &&
  s.slice(11).split('/').every((p) => p && !p.startsWith('.') && !p.endsWith('.lock'));

// JSON.parse alone silently accepts duplicate object keys. Walk the original
// bounded text first; decode each key before checking for duplicate spellings.
function rejectDuplicateKeys(text) {
  let i = 0;
  const ws = () => { while (/[\x20\x09\x0a\x0d]/.test(text[i] ?? '!')) i++; };
  function string() {
    const start = i++;
    while (i < text.length) {
      if (text[i] === '\\') { i += 2; continue; }
      if (text[i++] === '"') return JSON.parse(text.slice(start, i));
    }
    fail();
  }
  function value(depth) {
    if (depth > 32) fail();
    ws();
    if (text[i] === '"') { string(); return; }
    if (text[i] === '{') {
      i++; ws(); const keys = new Set();
      if (text[i] === '}') { i++; return; }
      while (true) {
        ws(); if (text[i] !== '"') fail();
        const key = string(); if (keys.has(key)) fail(); keys.add(key);
        ws(); if (text[i++] !== ':') fail(); value(depth + 1); ws();
        const c = text[i++]; if (c === '}') return; if (c !== ',') fail();
      }
    }
    if (text[i] === '[') {
      i++; ws(); if (text[i] === ']') { i++; return; }
      while (true) { value(depth + 1); ws(); const c = text[i++]; if (c === ']') return; if (c !== ',') fail(); }
    }
    const match = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i));
    if (!match) fail(); i += match[0].length;
  }
  value(0); ws(); if (i !== text.length) fail();
}

/** Validate externally attested raw subject digests and fresh recomputation.
 * All expectations and evidence must come from independently authenticated
 * authority; this function itself authenticates no identity or archive bytes.
 */
export function validateSealReceipt({ receiptBytes, expected, subjects, recomputed }) {
  if (!Buffer.isBuffer(receiptBytes) || receiptBytes.length === 0 || receiptBytes.length > 1024 * 1024 ||
      !object(subjects, ['receiptSha256', 'archiveSha256']) || !hex(subjects.receiptSha256, 64) ||
      !hex(subjects.archiveSha256, 64) || createHash('sha256').update(receiptBytes).digest('hex') !== subjects.receiptSha256) fail();
  let receipt;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(receiptBytes);
    rejectDuplicateKeys(text); receipt = JSON.parse(text);
  } catch { fail(); }
  if (!object(expected, ['workflow', 'source', 'input']) ||
      !object(receipt, ['schema', 'target', 'repository', 'repositoryId', 'source', 'workflow', 'input', 'archive', 'inventory', 'indexing', 'csp']) ||
      receipt.schema !== 'ledgerful-reviewed-preview-seal-v1' || receipt.target !== 'preview' ||
      receipt.repository !== repository || receipt.repositoryId !== repoId) fail();
  const { workflow: w, source: s, input: inp, archive: a, inventory: inv, indexing: ix, csp } = receipt;
  if (!object(w, ['path', 'ref', 'sha', 'runId', 'attempt']) || w.path !== workflowPath || w.ref !== 'refs/heads/main' ||
      !hex(w.sha, 40) || !decimal(w.runId) || !decimal(w.attempt) || !isDeepStrictEqual(w, expected.workflow) ||
      !object(s, ['pull', 'sha', 'ref', 'reviewStatusId']) || !positive(s.pull) || !positive(s.reviewStatusId) ||
      !hex(s.sha, 40) || !ref(s.ref) || !isDeepStrictEqual(s, expected.source) ||
      !object(inp, ['artifactId', 'artifactBytes', 'artifactSha256', 'jobId']) || !decimal(inp.artifactId) ||
      !positive(inp.artifactBytes) || inp.artifactBytes > 2 ** 30 + 2 ** 20 || !hex(inp.artifactSha256, 64) ||
      !positive(inp.jobId) || !isDeepStrictEqual(inp, expected.input)) fail();
  if (!object(a, ['name', 'bytes', 'sha256']) || a.name !== 'site.tgz' || !positive(a.bytes) || a.bytes > 2 ** 30 ||
      !hex(a.sha256, 64) || a.sha256 !== subjects.archiveSha256 ||
      !object(inv, ['fileCount', 'sha256']) || !positive(inv.fileCount) || !hex(inv.sha256, 64) ||
      !object(csp, ['styleMode', 'manifestSha256']) || csp.styleMode !== 'strict' || !hex(csp.manifestSha256, 64) ||
      !object(ix, ['verdict', 'target', 'expected', 'buildContext', 'artifact', 'checkedAt', 'failures']) ||
      ix.verdict !== 'pass' || ix.target !== 'preview' || ix.buildContext !== null ||
      !Array.isArray(ix.failures) || ix.failures.length !== 0 ||
      !object(ix.expected, ['target', 'allowed', 'reason']) || ix.expected.target !== 'preview' ||
      ix.expected.allowed !== false || ix.expected.reason !== 'Preview and non-Production deployments must stay noindex (0027-WebLaunchGate fail-safe default)' ||
      !object(ix.artifact, ['archiveSha256', 'robots', 'sitemap', 'pages', 'staticPages', 'blockedHeaders']) ||
      !object(ix.artifact.pages, ['count', 'sha256']) || !Number.isSafeInteger(ix.artifact.pages.count) ||
      ix.artifact.pages.count < 0 || !hex(ix.artifact.pages.sha256, 64) ||
      !Array.isArray(ix.artifact.staticPages) || !ix.artifact.staticPages.every((v) => typeof v === 'string') ||
      !Array.isArray(ix.artifact.blockedHeaders) || !ix.artifact.blockedHeaders.every((v) => typeof v === 'string') ||
      !object(ix.artifact.robots, ['path', 'sha256', 'allowsRoot', 'blocksRoot', 'groups']) ||
      typeof ix.artifact.robots.path !== 'string' || !hex(ix.artifact.robots.sha256, 64) ||
      typeof ix.artifact.robots.allowsRoot !== 'boolean' || typeof ix.artifact.robots.blocksRoot !== 'boolean' ||
      !Number.isSafeInteger(ix.artifact.robots.groups) || ix.artifact.robots.groups < 0 ||
      !(ix.artifact.sitemap === null || (object(ix.artifact.sitemap, ['path', 'sha256', 'routes', 'origin']) &&
        typeof ix.artifact.sitemap.path === 'string' && hex(ix.artifact.sitemap.sha256, 64) &&
        Number.isSafeInteger(ix.artifact.sitemap.routes) && ix.artifact.sitemap.routes >= 0 &&
        (ix.artifact.sitemap.origin === null || typeof ix.artifact.sitemap.origin === 'string'))) ||
      typeof ix.checkedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(ix.checkedAt) ||
      !Number.isFinite(Date.parse(ix.checkedAt)) || new Date(ix.checkedAt).toISOString() !== ix.checkedAt ||
      ix.artifact?.archiveSha256 !== a.sha256) fail();
  if (!object(recomputed, ['archive', 'inventory', 'csp', 'indexing']) ||
      !object(recomputed.indexing, ['verdict', 'target', 'expected', 'artifact', 'failures']) ||
      !isDeepStrictEqual(a, recomputed.archive) || !isDeepStrictEqual(inv, recomputed.inventory) ||
      !isDeepStrictEqual(csp, recomputed.csp) || !isDeepStrictEqual(
        { verdict: ix.verdict, target: ix.target, expected: ix.expected, artifact: ix.artifact, failures: ix.failures },
        recomputed.indexing)) fail();
  return { archive: { ...a }, source: { ...s }, workflow: { ...w } };
}
