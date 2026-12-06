/**
 * One-shot full-page screenshots of every benchmark tab.
 *
 * Starts the Vite dev server, launches Edge/Chrome headless with a remote
 * debugging port, attaches to a PAGE target (not the browser target), clicks
 * each tab, captures the full scroll height, then stops both processes.
 *
 *   node scripts/capture-shots.mjs
 *
 * Output: %TEMP%\foleyard-bench-shots-v2\NN-<benchmark>.png
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.resolve(scriptDir, '..');
const port = 5188;
const debugPort = 9333;
const baseUrl = `http://127.0.0.1:${port}/`;
const outDir = path.join(process.env.TEMP ?? os.tmpdir(), 'foleyard-bench-shots-v2');

const TABS = [
  { id: 'discover', label: 'discover' },
  { id: 'metadata', label: 'metadata' },
  { id: 'peaks', label: 'peaks' },
  { id: 'ingest', label: 'ingest' },
  { id: 'browse', label: 'browse' },
  { id: 'duration-fallback', label: 'duration' },
  { id: 'rescan-100k', label: 'rescan' },
  { id: 'audio-ai-batch', label: 'clap batch' },
  { id: 'watch-incremental', label: 'watch' },
  { id: 'search-typeahead', label: 'search' },
  { id: 'find-similar', label: 'similar' },
  { id: 'collection-counts', label: 'collections' },
];

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function browserCandidates() {
  const candidates = [];
  if (process.env.FOLEYARD_BENCH_BROWSER) candidates.push(process.env.FOLEYARD_BENCH_BROWSER);
  candidates.push(
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  );
  return candidates.filter((candidate) => existsSync(candidate));
}

async function waitFor(check, label, timeoutMs = 60_000) {
  const started = Date.now();
  for (;;) {
    try {
      const value = await check();
      if (value) return value;
    } catch {
      // Retry until the timeout; the server/browser may still be starting.
    }
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
    await delay(200);
  }
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${url} -> HTTP ${response.status}`);
  return response.json();
}

async function waitForServer() {
  await waitFor(async () => {
    const response = await fetch(baseUrl);
    return response.ok;
  }, 'Vite dev server');
}

async function waitForPageTarget() {
  return waitFor(async () => {
    const targets = await fetchJson(`http://127.0.0.1:${debugPort}/json/list`);
    return targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl) ?? null;
  }, 'a page target');
}

class Cdp {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id === undefined) return;
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? 'evaluate failed');
    }
    return result.result?.value;
  }
}

async function connectPage() {
  const target = await waitForPageTarget();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  return new Cdp(socket);
}

async function capture(cdp, tab, index) {
  const clicked = await cdp.evaluate(`(() => {
    const label = ${JSON.stringify(tab.label)};
    const option = [...document.querySelectorAll('.dl-segmented__option')]
      .find((node) => node.textContent.trim() === label);
    if (!option) return false;
    option.click();
    return true;
  })()`);
  if (!clicked) throw new Error(`Could not find tab ${tab.label}`);

  await waitFor(
    () => cdp.evaluate(`(() => {
      const option = [...document.querySelectorAll('.dl-segmented__option')]
        .find((node) => node.getAttribute('aria-checked') === 'true');
      return option?.textContent.trim() === ${JSON.stringify(tab.label)};
    })()`),
    `tab ${tab.label} to become active`,
  );
  await delay(450);

  const state = await cdp.evaluate(`(() => ({
    page: document.querySelector('.bench-page') !== null,
    candidateRows: document.querySelectorAll('.candidate-row').length,
    languageRows: document.querySelectorAll('.bench-lang').length,
    missingRows: document.querySelectorAll('.missing-row').length,
    text: document.body.innerText.slice(0, 4000),
    source: [...document.querySelectorAll('.dl-badge')].map((node) => node.textContent.trim()),
  }))()`);
  if (!state.page) throw new Error(`${tab.id}: app did not render`);
  const candidate = ['duration-fallback', 'rescan-100k', 'audio-ai-batch', 'watch-incremental', 'search-typeahead', 'find-similar', 'collection-counts'].includes(tab.id);
  if (candidate && state.candidateRows < 2) {
    throw new Error(`${tab.id}: no candidate rows (${JSON.stringify(state.text.slice(0, 300))})`);
  }
  if (!candidate && state.languageRows === 0) {
    throw new Error(`${tab.id}: no language rows`);
  }

  const metrics = await cdp.send('Page.getLayoutMetrics');
  const content = metrics.cssContentSize ?? metrics.contentSize;
  const clip = {
    x: 0,
    y: 0,
    width: Math.max(1280, Math.ceil(content.width)),
    height: Math.max(900, Math.ceil(content.height)),
    scale: 1,
  };
  const shot = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: true,
    clip,
  });
  const file = path.join(outDir, `${String(index + 1).padStart(2, '0')}-${tab.id}.png`);
  await writeFile(file, Buffer.from(shot.data, 'base64'));
  console.log(`${file} (${clip.width}x${clip.height}, rows=${candidate ? state.candidateRows - 1 : state.languageRows})`);
  return file;
}

async function main() {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  const browsers = browserCandidates();
  if (browsers.length === 0) throw new Error('No Edge or Chrome executable found');
  const browser = browsers[0];

  const viteBin = path.join(uiDir, 'node_modules', 'vite', 'bin', 'vite.js');
  const server = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(port)], {
    cwd: uiDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  server.stdout.on('data', (chunk) => process.stdout.write(String(chunk)));
  server.stderr.on('data', (chunk) => process.stderr.write(String(chunk)));

  const profile = path.join(os.tmpdir(), `foleyard-bench-chrome-${process.pid}`);
  await rm(profile, { recursive: true, force: true });
  await mkdir(profile, { recursive: true });
  const chrome = spawn(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true },
  );

  let cdp;
  try {
    await waitForServer();
    cdp = await connectPage();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Page.navigate', { url: baseUrl });
    await waitFor(
      () => cdp.evaluate(`document.querySelectorAll('.dl-segmented__option').length >= ${TABS.length}`),
      'all benchmark tabs',
    );
    await delay(700);

    const files = [];
    for (const [index, tab] of TABS.entries()) files.push(await capture(cdp, tab, index));
    console.log(`\nCaptured ${files.length} screenshots in ${outDir}`);
  } finally {
    try {
      cdp?.socket.close();
    } catch {}
    for (const child of [chrome, server]) {
      try {
        if (process.platform === 'win32' && child.pid) {
          spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
            stdio: 'ignore',
            windowsHide: true,
          });
        } else {
          child.kill();
        }
      } catch {}
    }
    await rm(profile, { recursive: true, force: true }).catch(() => {});
    await delay(800);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
