import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const rootDir = path.resolve(import.meta.dirname, '..');
const extDir = path.join(rootDir, 'extension');

function loadAppWithTabs(tabs = []) {
  const code = fs.readFileSync(path.join(extDir, 'app.js'), 'utf8');
  const elements = {
    openTabsSection: { style: {} },
    openTabsMissions: { innerHTML: '', querySelectorAll() { return []; } },
    openTabsSectionCount: { innerHTML: '', textContent: '' },
    openTabsSectionTitle: { textContent: '' },
    statTabs: { textContent: '' },
  };
  const listeners = { click: [], input: [], storageChanged: [] };
  const context = {
    console,
    Date,
    URL,
    Set,
    Map,
    Array,
    Math,
    Number,
    setTimeout,
    clearTimeout,
    localStorage: { getItem() { return null; }, setItem() {} },
    document: {
      documentElement: { dataset: {} },
      getElementById(id) { return elements[id] || null; },
      querySelectorAll() { return []; },
      addEventListener(type, fn) { if (listeners[type]) listeners[type].push(fn); },
    },
    chrome: {
      runtime: { id: 'test-ext-id' },
      tabs: { async query() { return tabs; } },
      storage: {
        local: { async get() { return {}; }, async set() {} },
        onChanged: { addListener(fn) { listeners.storageChanged.push(fn); } },
      },
    },
  };
  vm.runInNewContext(code, context);
  return { context, elements };
}

test('style.css defines .chip-age, .chip-age.cooling, and .chip-age.stale rules', () => {
  const css = fs.readFileSync(path.join(extDir, 'style.css'), 'utf8');
  assert.match(css, /\.chip-age\s*\{[^}]*color:\s*var\(--muted\)/);
  assert.match(css, /\.chip-age\.cooling\s*\{[^}]*var\(--status-cooling\)/);
  assert.match(css, /\.chip-age\.stale\s*\{[^}]*var\(--status-abandoned\)/);
});

test('formatTabAge formats units, freshness tiers, and handles missing/invalid/future timestamps', () => {
  const { context } = loadAppWithTabs();
  const now = 1_700_000_000_000;
  const min = 60_000;
  const hr = 3_600_000;
  const day = 86_400_000;

  const norm = v => (v ? { ...v } : v);

  assert.equal(context.formatTabAge(undefined, now), null);
  assert.equal(context.formatTabAge(null, now), null);
  assert.equal(context.formatTabAge(0, now), null);
  assert.equal(context.formatTabAge(Number.NaN, now), null);

  assert.deepEqual(norm(context.formatTabAge(now + 5000, now)), {
    label: 'now',
    tier: 'recent',
    tooltip: 'Last viewed just now',
  });
  assert.deepEqual(norm(context.formatTabAge(now - 5 * min, now)), {
    label: '5m',
    tier: 'recent',
    tooltip: 'Last viewed 5 mins ago',
  });
  assert.deepEqual(norm(context.formatTabAge(now - 3 * hr, now)), {
    label: '3h',
    tier: 'recent',
    tooltip: 'Last viewed 3 hrs ago',
  });
  assert.deepEqual(norm(context.formatTabAge(now - 2 * day, now)), {
    label: '2d',
    tier: 'recent',
    tooltip: 'Last viewed 2 days ago',
  });
  assert.deepEqual(norm(context.formatTabAge(now - 3 * day, now)), {
    label: '3d',
    tier: 'cooling',
    tooltip: 'Last viewed 3 days ago',
  });
  assert.deepEqual(norm(context.formatTabAge(now - 14 * day, now)), {
    label: '2w',
    tier: 'stale',
    tooltip: 'Last viewed 14 days ago',
  });
  assert.deepEqual(norm(context.formatTabAge(now - 45 * day, now)), {
    label: '1mo',
    tier: 'stale',
    tooltip: 'Last viewed 45 days ago',
  });
});

test('renderStaticDashboard renders .chip-age for visible and overflow tabs and uses freshest duplicate lastAccessed', async () => {
  const now = Date.now();
  const day = 86_400_000;
  const tabs = [
    { id: 1, url: 'https://example.com/dup', title: 'Dup Old', windowId: 1, active: false, lastAccessed: now - 10 * day },
    { id: 2, url: 'https://example.com/dup', title: 'Dup Fresh', windowId: 1, active: false, lastAccessed: now - 2 * 3_600_000 },
    { id: 3, url: 'https://example.com/cooling', title: 'Cooling Tab', windowId: 1, active: false, lastAccessed: now - 4 * day },
    { id: 4, url: 'https://example.com/no-ts', title: 'No Timestamp', windowId: 1, active: false },
  ];
  for (let i = 5; i <= 11; i++) {
    tabs.push({ id: i, url: `https://example.com/p${i}`, title: `Page ${i}`, windowId: 1, active: false, lastAccessed: now - 9 * day });
  }

  const { context, elements } = loadAppWithTabs(tabs);
  await context.renderStaticDashboard();
  const html = elements.openTabsMissions.innerHTML;

  // Duplicate collapsed row should use freshest timestamp (2h), not 1w
  assert.match(html, /Dup Old[\s\S]*?<span class="chip-age" title="Last viewed 2 hrs ago">2h<\/span>/);
  // Cooling tab (4d) gets cooling class
  assert.match(html, /Cooling Tab[\s\S]*?<span class="chip-age cooling" title="Last viewed 4 days ago">4d<\/span>/);
  // Missing lastAccessed omits .chip-age cleanly
  const noTsBlock = html.match(/No Timestamp[\s\S]*?<div class="chip-actions">/);
  assert.ok(noTsBlock, 'No Timestamp row missing');
  assert.doesNotMatch(noTsBlock[0], /class="chip-age/);
  // Overflow chips (>8 unique tabs) also get .chip-age stale (1w)
  assert.match(html, /page-chips-overflow[\s\S]*?<span class="chip-age stale" title="Last viewed 9 days ago">1w<\/span>/);
});
