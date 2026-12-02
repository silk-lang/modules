import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gfxRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(gfxRoot, '../..');
const webRoot = __dirname;
const webgpuBrowserRoot = path.join(repoRoot, 'lib/native/modules/gpu/webgpu/browser');
const distRoot = path.join(repoRoot, 'build/web');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.ts': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
};

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_BIN,
    process.env.CHROMIUM_EXECUTABLE,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'google-chrome',
    'chromium',
    'chromium-browser',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (candidate.startsWith('/')) {
      if (fs.existsSync(candidate)) return candidate;
      continue;
    }
    const pathDirs = (process.env.PATH ?? '').split(path.delimiter);
    for (const dir of pathDirs) {
      const full = path.join(dir, candidate);
      if (fs.existsSync(full)) return full;
    }
  }
  throw new Error('Could not locate Chrome/Chromium executable (set CHROME_BIN to override)');
}

function safeResolve(baseDir, relPath) {
  const cleanRel = decodeURIComponent(relPath.split('?')[0]).replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, cleanRel);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const urlPath = (req.url ?? '/').split('?')[0];
        if (urlPath === '/favicon.ico') {
          res.writeHead(204);
          res.end();
          return;
        }
        let filePath = null;
        if (urlPath.startsWith('/web/')) {
          filePath = safeResolve(webRoot, urlPath.slice('/web/'.length));
        } else if (urlPath.startsWith('/webgpu/')) {
          filePath = safeResolve(webgpuBrowserRoot, urlPath.slice('/webgpu/'.length));
        } else if (urlPath.startsWith('/dist/')) {
          filePath = safeResolve(distRoot, urlPath.slice('/dist/'.length));
        } else if (urlPath === '/') {
          filePath = path.join(webRoot, 'gfx-smoke.html');
        }

        if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(`Not found: ${urlPath}`);
          return;
        }

        const ext = path.extname(filePath);
        const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
        });
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(String(err));
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();

    ws.addEventListener('message', event => {
      const msg = JSON.parse(String(event.data));
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) {
          entry.reject(new Error(`CDP ${entry.method} error ${msg.error.code}: ${msg.error.message}`));
        } else {
          entry.resolve(msg.result);
        }
        return;
      }
      for (const fn of this.listeners) fn(msg);
    });

    ws.addEventListener('close', () => {
      for (const entry of this.pending.values()) {
        entry.reject(new Error('CDP WebSocket closed unexpectedly'));
      }
      this.pending.clear();
    });
  }

  onEvent(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { method, resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

async function startLinuxXvfb() {
  if (process.platform !== 'linux' || !fs.existsSync('/usr/bin/Xvfb')) {
    return null;
  }
  const xvfb = spawn(
    '/usr/bin/Xvfb',
    ['-displayfd', '1', '-screen', '0', '1280x800x24', '-nolisten', 'tcp', '-ac'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const displayNum = await new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try { xvfb.kill('SIGKILL'); } catch {}
      reject(new Error(`Xvfb did not publish display number within 10s.\nStderr:\n${err}`));
    }, 10000);
    xvfb.stdout.on('data', chunk => {
      out += chunk.toString('utf8');
      const nl = out.indexOf('\n');
      if (nl >= 0) {
        clearTimeout(timer);
        resolve(out.slice(0, nl).trim());
      }
    });
    xvfb.stderr.on('data', chunk => { err += chunk.toString('utf8'); });
    xvfb.once('exit', (code, signal) => {
      clearTimeout(timer);
      reject(new Error(`Xvfb exited early (${code ?? signal}).\nStderr:\n${err}`));
    });
  });
  const env = { ...process.env, DISPLAY: `:${displayNum}` };
  delete env.XAUTHORITY;
  return {
    env,
    stop() {
      if (!xvfb.killed) {
        try { xvfb.kill('SIGTERM'); } catch {}
      }
    },
  };
}

async function launchChrome(chromePath, extraFlags, options = {}) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'silk-gfx-smoke-chrome-'));
  const headless = options.headless ?? true;
  const args = [
    ...(headless ? ['--headless=new'] : []),
    '--enable-unsafe-webgpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-extensions',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    ...extraFlags,
    'about:blank',
  ];

  const proc = spawn(chromePath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: options.env ?? process.env,
  });

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timeout = setTimeout(() => {
      try { proc.kill('SIGKILL'); } catch {}
      reject(new Error(`Chrome failed to emit DevTools URL within 15s.\nStderr:\n${stderr}`));
    }, 15000);

    const onChunk = chunk => {
      const text = chunk.toString('utf8');
      stderr += text;
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timeout);
        resolve(match[1]);
      }
    };

    proc.stderr.on('data', onChunk);
    proc.stdout.on('data', onChunk);
    proc.once('exit', (code, signal) => {
      clearTimeout(timeout);
      reject(new Error(`Chrome exited early (${code ?? signal}).\nStderr:\n${stderr}`));
    });
  });

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP WebSocket open timeout')), 10000);
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(); });
    ws.addEventListener('error', err => { clearTimeout(timer); reject(err); });
  });

  const client = new CdpClient(ws);
  const cleanup = async () => {
    client.close();
    if (!proc.killed) {
      proc.kill('SIGTERM');
      await new Promise(resolve => {
        const timer = setTimeout(() => {
          try { proc.kill('SIGKILL'); } catch {}
          resolve();
        }, 2000);
        proc.once('exit', () => { clearTimeout(timer); resolve(); });
      });
    }
    fs.rmSync(userDataDir, { recursive: true, force: true });
  };

  return { client, cleanup };
}

async function runSuiteInSession(chromePath, pageUrl, extraFlags, launchOptions = {}) {
  const { client, cleanup } = await launchChrome(chromePath, extraFlags, launchOptions);
  try {
    const targets = await client.send('Target.getTargets');
    let pageTarget = targets.targetInfos.find(t => t.type === 'page');
    if (!pageTarget) {
      const created = await client.send('Target.createTarget', { url: 'about:blank' });
      pageTarget = { targetId: created.targetId };
    }
    const attached = await client.send('Target.attachToTarget', {
      targetId: pageTarget.targetId,
      flatten: true,
    });
    const sessionId = attached.sessionId;

    await client.send('Page.enable', {}, sessionId);
    await client.send('Runtime.enable', {}, sessionId);
    await client.send('Log.enable', {}, sessionId);

    const exceptions = [];
    const unexpectedConsoleErrors = [];

    const unsubscribe = client.onEvent(msg => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Runtime.exceptionThrown') {
        const details = msg.params?.exceptionDetails;
        const text = details?.exception?.description ?? details?.text ?? 'Unknown exception';
        exceptions.push(text);
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        if (msg.params?.type === 'error') {
          const args = (msg.params?.args ?? []).map(a => a.value ?? a.description ?? '').join(' ');
          unexpectedConsoleErrors.push(args);
        }
      } else if (msg.method === 'Log.entryAdded') {
        const entry = msg.params?.entry;
        if (entry?.level === 'error') {
          unexpectedConsoleErrors.push(`${entry.source ?? 'log'}: ${entry.text} (${entry.url ?? 'no-url'})`);
        }
      }
    });

    try {
      await client.send('Page.navigate', { url: pageUrl }, sessionId);

      const waitDeadline = Date.now() + 20000;
      let loaded = false;
      while (Date.now() < waitDeadline) {
        const probe = await client.send('Runtime.evaluate', {
          expression: `document.readyState === 'complete' && typeof window.runGfxSmokeSuite === 'function'`,
          returnByValue: true,
        }, sessionId);
        if (probe.result?.value === true) {
          loaded = true;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      if (!loaded) {
        throw new Error(`Timed out waiting for ${pageUrl} module script load; exceptions: ${exceptions.join('; ')}`);
      }

      const hasAdapter = await client.send('Runtime.evaluate', {
        expression: `(async () => { if (!navigator.gpu) return false; const a = await navigator.gpu.requestAdapter(); return Boolean(a); })()`,
        awaitPromise: true,
        returnByValue: true,
      }, sessionId);
      if (hasAdapter.result?.value !== true) {
        return { adapterUnavailable: true };
      }

      const evalRes = await client.send('Runtime.evaluate', {
        expression: 'window.runGfxSmokeSuite()',
        awaitPromise: true,
        returnByValue: true,
      }, sessionId);

      if (evalRes.exceptionDetails) {
        const desc = evalRes.exceptionDetails.exception?.description ?? evalRes.exceptionDetails.text;
        throw new Error(`window.runGfxSmokeSuite() threw: ${desc}`);
      }
      if (exceptions.length > 0) {
        throw new Error(`Uncaught browser exceptions:\n${exceptions.join('\n')}`);
      }
      if (unexpectedConsoleErrors.length > 0) {
        throw new Error(`Unexpected browser console errors:\n${unexpectedConsoleErrors.join('\n')}`);
      }

      return { adapterUnavailable: false, result: evalRes.result?.value };
    } finally {
      unsubscribe();
    }
  } finally {
    await cleanup();
  }
}

async function main() {
  const smokePath = path.join(distRoot, 'gfx-smoke.wasm');
  assert.ok(fs.existsSync(smokePath), `Missing ${smokePath}`);
  const smokeBytes = fs.readFileSync(smokePath).byteLength;

  const chromePath = findChromeExecutable();
  const { server, port } = await startStaticServer();
  const pageUrl = `http://127.0.0.1:${port}/web/gfx-smoke.html`;

  const swiftshaderFlags = [
    '--use-angle=swiftshader',
    '--enable-features=Vulkan,CDPScreenshotNewSurface',
    '--disable-vulkan-surface',
    '--enable-unsafe-swiftshader',
    ...(process.platform === 'linux' ? ['--use-vulkan=swiftshader'] : []),
  ];

  try {
    let run;
    let mode;
    if (process.platform === 'linux') {
      mode = 'swiftshader';
      const xvfb = await startLinuxXvfb();
      try {
        run = await runSuiteInSession(chromePath, pageUrl, swiftshaderFlags, {
          headless: xvfb === null,
          env: xvfb ? xvfb.env : process.env,
        });
      } finally {
        xvfb?.stop();
      }
      if (run.adapterUnavailable) {
        throw new Error('navigator.gpu.requestAdapter() returned null under Linux SwiftShader flags');
      }
    } else {
      mode = 'hardware';
      run = await runSuiteInSession(chromePath, pageUrl, []);
      if (run.adapterUnavailable) {
        mode = 'swiftshader';
        run = await runSuiteInSession(chromePath, pageUrl, swiftshaderFlags);
        if (run.adapterUnavailable) {
          throw new Error('navigator.gpu.requestAdapter() returned null under both default and SwiftShader flags');
        }
      }
    }

    const res = run.result;
    assert.ok(res && res.ok === true, 'Browser gfx-smoke suite did not return ok: true');
    assert.equal(res.framesRendered, 2, 'Expected 2 frames rendered');
    assert.equal(res.disposeStatus, 0, 'Expected gfx_smoke_dispose status 0 (no handle leaks)');

    console.log('PASS silk-gfx WASM32 Smoke Suite');
    console.log(JSON.stringify({
      chromePath,
      adapterMode: mode,
      smokeWasmBytes: smokeBytes,
      result: res,
    }, null, 2));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

await main();
