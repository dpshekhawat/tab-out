import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const rootDir = path.resolve(import.meta.dirname, '..');
const extDir = path.join(rootDir, 'extension');

function runThemeInit(storageValue, shouldThrow = false, initialDataset = {}) {
  const code = fs.readFileSync(path.join(extDir, 'theme-init.js'), 'utf8');
  const dataset = { ...initialDataset };
  const context = {
    document: { documentElement: { dataset } },
    localStorage: {
      getItem() {
        if (shouldThrow) throw new Error('blocked');
        return storageValue;
      },
    },
  };
  vm.runInNewContext(code, context);
  return dataset;
}

test('theme-init defaults to dark (no data-theme) for null, dark, invalid, or throwing storage and clears stale theme', () => {
  assert.equal(runThemeInit(null).theme, undefined);
  assert.equal(runThemeInit('dark', false, { theme: 'light' }).theme, undefined);
  assert.equal(runThemeInit('auto', false, { theme: 'auto' }).theme, undefined);
  assert.equal(runThemeInit(null, true, { theme: 'light' }).theme, undefined);
});

test('theme-init sets data-theme="light" when localStorage stores "light"', () => {
  assert.equal(runThemeInit('light').theme, 'light');
});

test('index.html loads theme-init.js before style.css without inline scripts and includes #themeToggle', () => {
  const html = fs.readFileSync(path.join(extDir, 'index.html'), 'utf8');
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, 'MV3 CSP forbids inline scripts');
  const initPos = html.indexOf('src="theme-init.js"');
  const cssPos = html.indexOf('href="style.css"');
  assert.ok(initPos !== -1 && cssPos !== -1 && initPos < cssPos, 'theme-init.js must load before style.css');
  assert.match(html, /<header>[\s\S]*id="themeToggle"[\s\S]*data-action="toggle-theme"[\s\S]*<\/header>/);
});

test('style.css defines dark-first :root tokens, light theme override, and theme-toggle rules', () => {
  const css = fs.readFileSync(path.join(extDir, 'style.css'), 'utf8');
  const rootMatch = css.match(/:root\s*\{([\s\S]*?)\}/);
  const lightMatch = css.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\}/);
  assert.ok(rootMatch, ':root block missing');
  assert.ok(lightMatch, ':root[data-theme="light"] block missing');

  const rootBody = rootMatch[1];
  const lightBody = lightMatch[1];

  assert.match(rootBody, /color-scheme:\s*dark/);
  assert.match(rootBody, /--paper:\s*#161412/);
  assert.match(rootBody, /--card-bg:\s*#1e1b18/);
  assert.match(rootBody, /--ink:\s*#ede7df/);
  assert.match(rootBody, /--warm-gray:\s*#302b26/);
  assert.match(rootBody, /--toast-bg:/);
  assert.match(rootBody, /--toast-ink:/);
  assert.match(rootBody, /--hover-subtle:/);
  assert.match(rootBody, /--on-accent:/);

  assert.match(lightBody, /color-scheme:\s*light/);
  assert.match(lightBody, /--paper:\s*#f8f5f0/);
  assert.match(lightBody, /--card-bg:\s*#fffdf9/);
  assert.match(lightBody, /--ink:\s*#1a1613/);
  assert.match(lightBody, /--warm-gray:\s*#e8e2da/);
  assert.match(lightBody, /--muted:\s*#9a918a/);

  const toastMatch = css.match(/\.toast\s*\{([\s\S]*?)\}/);
  assert.ok(toastMatch, '.toast rule missing');
  assert.match(toastMatch[1], /background:\s*var\(--toast-bg\)/);
  assert.match(toastMatch[1], /color:\s*var\(--toast-ink\)/);

  const primaryBtnMatch = css.match(/\.action-btn\.primary\s*\{([\s\S]*?)\}/);
  assert.ok(primaryBtnMatch, '.action-btn.primary rule missing');
  assert.doesNotMatch(primaryBtnMatch[1], /var\(--ink\)/);
  assert.doesNotMatch(primaryBtnMatch[1], /var\(--paper\)/);
  assert.match(primaryBtnMatch[1], /background:\s*var\(--toast-bg\)/);
  assert.match(primaryBtnMatch[1], /color:\s*var\(--toast-ink\)/);

  assert.match(css, /\.deferred-checkbox:checked::after\s*\{[^}]*var\(--on-accent\)/);
  assert.match(css, /\.update-banner-dismiss:hover\s*\{[^}]*var\(--hover-subtle\)/);
  assert.match(css, /\.tab-cleanup-btn\s*\{[^}]*var\(--on-accent\)/);
  assert.match(css, /\.update-banner-btn\s*\{[^}]*var\(--on-accent\)/);
  assert.match(css, /\.theme-toggle\s*\{/);
  assert.match(css, /:root\[data-theme="light"\]\s+\.theme-toggle\s+\.theme-icon-moon/);
});

function loadAppInVm({ localTheme = null, chromeTheme = undefined, localStorageThrows = false, initialDataset = undefined } = {}) {
  const code = fs.readFileSync(path.join(extDir, 'app.js'), 'utf8');
  const dataset = initialDataset ? { ...initialDataset } : {};
  if (!initialDataset && localTheme === 'light') dataset.theme = 'light';

  const localStore = new Map();
  if (localTheme !== null) localStore.set('tab-out-theme', localTheme);

  const chromeStore = {};
  if (chromeTheme !== undefined) chromeStore.theme = chromeTheme;

  const listeners = { click: [], input: [], storageChanged: [] };
  const toggleBtn = {
    id: 'themeToggle',
    dataset: { action: 'toggle-theme' },
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k]; },
    closest(sel) { return sel === '[data-action]' ? this : null; },
  };

  const chromeSetCalls = [];
  const context = {
    console,
    Date,
    URL,
    Set,
    Map,
    setTimeout,
    clearTimeout,
    localStorage: {
      getItem(k) {
        if (localStorageThrows) throw new Error('blocked');
        return localStore.has(k) ? localStore.get(k) : null;
      },
      setItem(k, v) {
        if (localStorageThrows) throw new Error('blocked');
        localStore.set(k, String(v));
      },
    },
    document: {
      documentElement: { dataset },
      getElementById(id) { return id === 'themeToggle' ? toggleBtn : null; },
      querySelectorAll() { return []; },
      addEventListener(type, fn) { if (listeners[type]) listeners[type].push(fn); },
    },
    chrome: {
      runtime: { id: 'test-ext-id' },
      tabs: { async query() { return []; } },
      storage: {
        local: {
          async get(key) {
            if (typeof key === 'string') return key in chromeStore ? { [key]: chromeStore[key] } : {};
            return { ...chromeStore };
          },
          async set(obj) {
            chromeSetCalls.push(obj);
            Object.assign(chromeStore, obj);
          },
        },
        onChanged: {
          addListener(fn) { listeners.storageChanged.push(fn); },
        },
      },
    },
  };
  vm.runInNewContext(code, context);
  return { context, dataset, localStore, chromeStore, chromeSetCalls, listeners, toggleBtn };
}

test('initTheme defaults to dark and updates toggle accessibility attributes', async () => {
  const env = loadAppInVm();
  await env.context.initTheme();
  assert.equal(env.dataset.theme, undefined);
  assert.equal(env.toggleBtn.getAttribute('aria-label'), 'Switch to light mode');
  assert.equal(env.toggleBtn.getAttribute('aria-pressed'), 'false');
});

test('initTheme reconciles chrome.storage.local light theme when localStorage is empty', async () => {
  const env = loadAppInVm({ localTheme: null, chromeTheme: 'light' });
  await env.context.initTheme();
  assert.equal(env.dataset.theme, 'light');
  assert.equal(env.localStore.get('tab-out-theme'), 'light');
  assert.equal(env.toggleBtn.getAttribute('aria-label'), 'Switch to dark mode');
  assert.equal(env.toggleBtn.getAttribute('aria-pressed'), 'true');
});

test('clicking theme toggle flips dark -> light -> dark, updates ARIA, and persists to both storages', async () => {
  const env = loadAppInVm();
  await env.context.initTheme();
  for (const fn of env.listeners.click) {
    await fn({ target: env.toggleBtn });
  }
  assert.equal(env.dataset.theme, 'light');
  assert.equal(env.localStore.get('tab-out-theme'), 'light');
  assert.equal(env.chromeStore.theme, 'light');
  assert.equal(env.toggleBtn.getAttribute('aria-label'), 'Switch to dark mode');
  assert.equal(env.toggleBtn.getAttribute('title'), 'Switch to dark mode');
  assert.equal(env.toggleBtn.getAttribute('aria-pressed'), 'true');

  for (const fn of env.listeners.click) {
    await fn({ target: env.toggleBtn });
  }
  assert.equal(env.dataset.theme, undefined);
  assert.equal(env.localStore.get('tab-out-theme'), 'dark');
  assert.equal(env.chromeStore.theme, 'dark');
  assert.equal(env.toggleBtn.getAttribute('aria-label'), 'Switch to light mode');
  assert.equal(env.toggleBtn.getAttribute('title'), 'Switch to light mode');
  assert.equal(env.toggleBtn.getAttribute('aria-pressed'), 'false');
});

test('chrome.storage.onChanged updates theme and ARIA across open tabs, handles dark/undefined, and filters non-local/unrelated changes', async () => {
  const env = loadAppInVm();
  await env.context.initTheme();
  const callsBefore = env.chromeSetCalls.length;
  for (const fn of env.listeners.storageChanged) {
    fn({ theme: { newValue: 'light' } }, 'sync');
    fn({ deferred: { newValue: [] } }, 'local');
  }
  assert.equal(env.dataset.theme, undefined);

  for (const fn of env.listeners.storageChanged) {
    fn({ theme: { newValue: 'light' } }, 'local');
  }
  assert.equal(env.dataset.theme, 'light');
  assert.equal(env.localStore.get('tab-out-theme'), 'light');
  assert.equal(env.toggleBtn.getAttribute('aria-label'), 'Switch to dark mode');
  assert.equal(env.toggleBtn.getAttribute('title'), 'Switch to dark mode');
  assert.equal(env.toggleBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(env.chromeSetCalls.length, callsBefore);

  for (const fn of env.listeners.storageChanged) {
    fn({ theme: { newValue: undefined } }, 'local');
  }
  assert.equal(env.dataset.theme, undefined);
  assert.equal(env.localStore.get('tab-out-theme'), 'dark');
  assert.equal(env.toggleBtn.getAttribute('aria-label'), 'Switch to light mode');
  assert.equal(env.toggleBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(env.chromeSetCalls.length, callsBefore);
});

test('initTheme and toggleTheme handle throwing localStorage, invalid values, and stale dataset.theme', async () => {
  const invalidEnv = loadAppInVm({ localTheme: 'auto', chromeTheme: 'auto', initialDataset: { theme: 'auto' } });
  await invalidEnv.context.initTheme();
  assert.equal(invalidEnv.dataset.theme, undefined);
  assert.equal(invalidEnv.localStore.get('tab-out-theme'), 'dark');

  const throwingEnv = loadAppInVm({ localStorageThrows: true, initialDataset: { theme: 'light' } });
  await throwingEnv.context.initTheme();
  assert.equal(throwingEnv.dataset.theme, undefined);
  await throwingEnv.context.toggleTheme();
  assert.equal(throwingEnv.dataset.theme, 'light');
  assert.equal(throwingEnv.chromeStore.theme, 'light');
});
