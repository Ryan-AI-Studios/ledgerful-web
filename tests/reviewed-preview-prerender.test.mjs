import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { verifyOutputFunctions } from '../scripts/lib/reviewed-preview-package.mjs';

const reviewedRoutes = { indexableRoutes: [], excludedRoutes: ["/architecture", "/api/waitlist", "/ledger/[txId]",
  "/robots.txt", "/sitemap.xml", "/changelog/feed.xml", "/icon.svg", "/apple-icon"] };

const requestHeaders = [
  'host', 'x-matched-path', 'x-prerender-revalidate', 'x-prerender-revalidate-if-generated',
  'x-next-revalidated-tags', 'x-next-revalidate-tag-token',
];
const bypass = [
  { type: 'header', key: 'next-action' },
  { type: 'header', key: 'content-type', value: 'multipart/form-data;.*' },
];
const bodyRoutes = [
  ['robots.txt', 'text/plain', 'public, max-age=0, must-revalidate'],
  ['sitemap.xml', 'application/xml', 'public, max-age=0, must-revalidate'],
  ['changelog/feed.xml', 'application/atom+xml; charset=utf-8', 'public, max-age=3600'],
  ['apple-icon', 'image/png', 'public, max-age=86400'],
  ['icon.svg', 'image/svg+xml', 'public, max-age=0, must-revalidate'],
];

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'prerender-layout-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  async function put(name, data) {
    const file = path.join(root, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, typeof data === 'string' ? data : JSON.stringify(data));
  }

  async function add(stem, role, contentType, cacheControl) {
    const ext = role === 'body' ? 'body' : role === 'html' ? 'html' : 'rsc';
    const fallback = `${path.posix.basename(stem)}.prerender-fallback.${ext}`;
    const config = {
      type: 'Prerender', expiration: false, isDynamicRoute: false,
      group: 1, bypassToken: 'a'.repeat(32),
      ...(role === 'segment' ? {} : { experimentalBypassFor: bypass }),
      fallback: {
        type: 'FileFsRef', mode: 33188, fsPath: fallback,
        ...(role === 'body' ? { contentType } : {}),
      },
      initialHeaders: {
        ...(contentType ? { 'content-type': contentType } : {}),
        ...(role === 'body' ? { 'cache-control': cacheControl } : {}),
        ...(role === 'segment' ? { 'x-nextjs-postponed': '2' } : {}),
      },
      allowQuery: [], allowHeader: requestHeaders,
    };
    await put(`${stem}.prerender-config.json`, config);
    await put(`${stem}.prerender-fallback.${ext}`, 'inert');
    await put(`${stem}.func/.vc-config.json`, {
      runtime: 'nodejs24.x', launcherType: 'Nodejs', handler: '___next_launcher.cjs',
      operationType: role === 'body' ? 'API' : 'ISR', environment: {},
    });
    return config;
  }
  return { root, put, add };
}

test('accepts observed classic body, paired HTML, RSC and segment shapes', async (t) => {
  const currentFixture = await fixture(t);
  const { root, add } = currentFixture;
  for (const [stem, contentType, cacheControl] of bodyRoutes) {
    await add(stem, 'body', contentType, cacheControl);
  }
  await add('architecture', 'html');
  const rsc = await add('architecture.rsc', 'rsc', 'text/x-component');
  await currentFixture.put('architecture.rsc.prerender-config.json', {
    ...rsc,
    initialHeaders: {
      ...rsc.initialHeaders,
      vary: 'rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch',
      'x-nextjs-prerender': '1',
      'x-nextjs-stale-time': '300',
    },
  });
  await add('architecture.segments/_index.segment.rsc', 'segment', 'text/x-component');
  await verifyOutputFunctions(root, reviewedRoutes);
});

test('refuses mismatched body fallback and orphan configs and fallback files', async (t) => {
  const { root, put, add } = await fixture(t);
  const config = await add('robots.txt', 'body', 'text/plain', bodyRoutes[0][2]);
  await put('robots.txt.prerender-config.json', {
    ...config, fallback: { ...config.fallback, fsPath: 'different.body' },
  });
  await assert.rejects(verifyOutputFunctions(root, reviewedRoutes), /fallback/);
  await put('robots.txt.prerender-config.json', config);
  await put('unpaired.prerender-fallback.body', 'inert');
  await assert.rejects(verifyOutputFunctions(root, reviewedRoutes), /Unpaired/);
  await rm(path.join(root, 'unpaired.prerender-fallback.body'));
  await put('orphan.prerender-config.json', config);
  await assert.rejects(verifyOutputFunctions(root, reviewedRoutes), /fallback/);
});

test('refuses RSC or segment records without their matching parent', async (t) => {
  const { root, add } = await fixture(t);
  await add('architecture.rsc', 'rsc', 'text/x-component');
  await assert.rejects(verifyOutputFunctions(root, reviewedRoutes), /Unpaired prerender RSC/);
  await add('architecture', 'html');
  await add('other.segments/_index.segment.rsc', 'segment', 'text/x-component');
  await assert.rejects(verifyOutputFunctions(root, reviewedRoutes), /unpaired prerender segment/i);
});

test('refuses wrong body metadata, cache policy and function role', async (t) => {
  const { root, put, add } = await fixture(t);
  const config = await add('robots.txt', 'body', 'text/plain', bodyRoutes[0][2]);
  const invalid = [
    { ...config, initialHeaders: { ...config.initialHeaders, 'content-type': 'application/xml' } },
    { ...config, fallback: { ...config.fallback, contentType: 'application/xml' } },
    { ...config, initialHeaders: { ...config.initialHeaders, 'x-other': 'unexpected' } },
    { ...config, initialHeaders: { ...config.initialHeaders, 'cache-control': 'public, max-age=60' } },
    { ...config, expiration: 30 },
  ];
  for (const changed of invalid) {
    await put('robots.txt.prerender-config.json', changed);
    await assert.rejects(verifyOutputFunctions(root, reviewedRoutes));
  }
  await put('robots.txt.prerender-config.json', config);
  await put('robots.txt.func/.vc-config.json', {
    runtime: 'nodejs24.x', launcherType: 'Nodejs', handler: '___next_launcher.cjs',
    operationType: 'ISR', environment: {},
  });
  await assert.rejects(verifyOutputFunctions(root, reviewedRoutes), /runtime operation/);
});

test('refuses non-HTML adapter layouts without provider evidence', async (t) => {
  const { root, put, add } = await fixture(t);
  const config = await add('robots.txt', 'body', 'text/plain', bodyRoutes[0][2]);
  const { type, isDynamicRoute, ...rest } = config;
  await put('robots.txt.prerender-config.json', {
    ...rest, fallback: 'robots.txt.prerender-fallback.body', passQuery: true,
  });
  await assert.rejects(verifyOutputFunctions(root, reviewedRoutes), /runtime operation/);
});
