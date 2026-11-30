import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gfxRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(gfxRoot, '../..');
const webRoot = __dirname;
const webgpuBrowserRoot = path.join(repoRoot, 'lib/native/modules/gpu/webgpu/browser');
const distRoot = path.join(repoRoot, 'build/web');
const amiriFontPath = path.join(repoRoot, 'silk-ui/modules/text/tests/fonts/Amiri-Regular.subset.ttf');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.ts': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.ttf': 'font/ttf',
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
        if (urlPath === '/fonts/Amiri-Regular.subset.ttf') {
          filePath = amiriFontPath;
        } else if (urlPath.startsWith('/web/')) {
          filePath = safeResolve(webRoot, urlPath.slice('/web/'.length));
        } else if (urlPath.startsWith('/webgpu/')) {
          filePath = safeResolve(webgpuBrowserRoot, urlPath.slice('/webgpu/'.length));
        } else if (urlPath.startsWith('/dist/')) {
          filePath = safeResolve(distRoot, urlPath.slice('/dist/'.length));
        } else if (urlPath === '/') {
          filePath = path.join(webRoot, 'test-page.html');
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'silk-gfx-chrome-'));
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
    let expectedValidationWindow = false;

    const unsubscribe = client.onEvent(msg => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Runtime.exceptionThrown') {
        const details = msg.params?.exceptionDetails;
        const text = details?.exception?.description ?? details?.text ?? 'Unknown exception';
        exceptions.push(text);
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        const args = (msg.params?.args ?? []).map(a => a.value ?? a.description ?? '').join(' ');
        if (args.includes('__GFX_BEGIN_EXPECTED_VALIDATION__')) {
          expectedValidationWindow = true;
          return;
        }
        if (args.includes('__GFX_END_EXPECTED_VALIDATION__')) {
          expectedValidationWindow = false;
          return;
        }
        if (msg.params?.type === 'error' && !expectedValidationWindow) {
          unexpectedConsoleErrors.push(args);
        }
      } else if (msg.method === 'Log.entryAdded') {
        const entry = msg.params?.entry;
        if (entry?.level === 'error' && !expectedValidationWindow) {
          unexpectedConsoleErrors.push(`${entry.source ?? 'log'}: ${entry.text} (${entry.url ?? 'no-url'})`);
        }
      }
    });

    try {
      await client.send('Page.navigate', { url: pageUrl }, sessionId);

      // Wait for module script to register window.runGfxM1bSuite.
      const waitDeadline = Date.now() + 20000;
      let loaded = false;
      while (Date.now() < waitDeadline) {
        const probe = await client.send('Runtime.evaluate', {
          expression: `document.readyState === 'complete' && typeof window.runGfxM1bSuite === 'function'`,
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

      // Probe WebGPU adapter availability before running suite so fallback flags can trigger cleanly.
      const hasAdapter = await client.send('Runtime.evaluate', {
        expression: `(async () => { if (!navigator.gpu) return false; const a = await navigator.gpu.requestAdapter(); return Boolean(a); })()`,
        awaitPromise: true,
        returnByValue: true,
      }, sessionId);
      if (hasAdapter.result?.value !== true) {
        return { adapterUnavailable: true };
      }

      const evalRes = await client.send('Runtime.evaluate', {
        expression: 'window.runGfxM1bSuite()',
        awaitPromise: true,
        returnByValue: true,
      }, sessionId);

      if (evalRes.exceptionDetails) {
        const desc = evalRes.exceptionDetails.exception?.description ?? evalRes.exceptionDetails.text;
        throw new Error(`window.runGfxM1bSuite() threw: ${desc}`);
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

function inspectArtifacts() {
  const corePath = path.join(distRoot, 'gfx-core.wasm');
  const motionPath = path.join(distRoot, 'gfx-motion.wasm');
  assert.ok(fs.existsSync(corePath), `Missing ${corePath}`);
  assert.ok(fs.existsSync(motionPath), `Missing ${motionPath}`);

  const coreBuf = fs.readFileSync(corePath);
  const motionBuf = fs.readFileSync(motionPath);
  const coreGzip = zlib.gzipSync(coreBuf);
  const motionGzip = zlib.gzipSync(motionBuf);

  assert.ok(
    coreBuf.byteLength < motionBuf.byteLength,
    `Expected gfx-core.wasm raw (${coreBuf.byteLength}) < gfx-motion.wasm raw (${motionBuf.byteLength})`,
  );
  assert.ok(
    coreGzip.byteLength < motionGzip.byteLength,
    `Expected gfx-core.wasm gzip (${coreGzip.byteLength}) < gfx-motion.wasm gzip (${motionGzip.byteLength})`,
  );

  const coreImports = WebAssembly.Module.imports(new WebAssembly.Module(coreBuf));
  const motionImports = WebAssembly.Module.imports(new WebAssembly.Module(motionBuf));
  const badCoreImports = coreImports.filter(i => i.module !== 'webgpu');
  assert.equal(
    badCoreImports.length,
    0,
    `gfx-core.wasm has unexpected imports outside webgpu: ${JSON.stringify(badCoreImports)}`,
  );
  const badMotionImports = motionImports.filter(i => i.module !== 'webgpu' && i.module !== 'math');
  assert.equal(
    badMotionImports.length,
    0,
    `gfx-motion.wasm has unexpected imports: ${JSON.stringify(badMotionImports)}`,
  );

  return {
    coreRawBytes: coreBuf.byteLength,
    coreGzipBytes: coreGzip.byteLength,
    motionRawBytes: motionBuf.byteLength,
    motionGzipBytes: motionGzip.byteLength,
    coreImportCount: coreImports.length,
    motionImportCount: motionImports.length,
  };
}

async function main() {
  const artifacts = inspectArtifacts();
  const chromePath = findChromeExecutable();
  const { server, port } = await startStaticServer();
  const pageUrl = `http://127.0.0.1:${port}/web/test-page.html`;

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
    assert.ok(res && res.ok === true, 'Browser M1b suite did not return ok: true');
    assert.ok(res.gates?.b1Core?.passed, 'Gate B1a failed');
    assert.ok(res.gates?.b1LossRecreate?.passed, 'Gate B1b failed');
    assert.ok(res.gates?.b2Motion?.passed, 'Gate B2 failed');
    assert.ok(res.gates?.b3WebGl2Sdr?.passed, 'Gate B3 (WebGL2 SDR) failed');

    const budgets = JSON.parse(fs.readFileSync(path.join(webRoot, 'budgets.json'), 'utf8'));
    const modeBudgets = budgets[mode];
    const violations = [];
    const checkMax = (label, actual, maxAllowed) => {
      if (!(actual <= maxAllowed)) {
        violations.push(`${label}: ${actual} > budget max ${maxAllowed}`);
      }
    };
    checkMax('artifacts.coreRawBytes', artifacts.coreRawBytes, budgets.artifacts.coreRawBytesMax);
    checkMax('artifacts.coreGzipBytes', artifacts.coreGzipBytes, budgets.artifacts.coreGzipBytesMax);
    checkMax('artifacts.motionRawBytes', artifacts.motionRawBytes, budgets.artifacts.motionRawBytesMax);
    checkMax('artifacts.motionGzipBytes', artifacts.motionGzipBytes, budgets.artifacts.motionGzipBytesMax);

    const coreTel = res.telemetry.core;
    const motionTel = res.telemetry.motion;
    checkMax('core.avgSteadyCallsPerFrame', coreTel.avgSteadyCallsPerFrame, budgets.core.steadyCallsPerFrameMax);
    checkMax('core.maxSteadyCallsPerFrame', Math.max(...coreTel.steadyCallsPerFrame), budgets.core.steadyCallsPerFrameMax);
    checkMax('core.avgSteadyUploadBytesPerFrame', coreTel.avgSteadyUploadBytesPerFrame, budgets.core.steadyUploadBytesPerFrameMax);
    checkMax('core.maxSteadyUploadBytesPerFrame', Math.max(...coreTel.steadyUploadBytesPerFrame), budgets.core.steadyUploadBytesPerFrameMax);
    checkMax(`${mode}.coreCompileMs`, coreTel.compileMs, modeBudgets.coreCompileMsMax);
    checkMax(`${mode}.coreInstantiateMs`, coreTel.instantiateMs, modeBudgets.coreInstantiateMsMax);
    checkMax(`${mode}.coreFirstFrameMs`, coreTel.firstFrameMs, modeBudgets.coreFirstFrameMsMax);
    checkMax(`${mode}.coreSteadyAvgFrameMs`, coreTel.avgSteadyFrameMs, modeBudgets.coreSteadyAvgFrameMsMax);
    checkMax(`${mode}.motionCompileMs`, motionTel.compileMs, modeBudgets.motionCompileMsMax);
    checkMax(`${mode}.motionFirstFrameMs`, motionTel.firstFrameMs, modeBudgets.motionFirstFrameMsMax);

    if (violations.length > 0) {
      throw new Error(`Telemetry budget gate failed (${mode}):\n${violations.join('\n')}`);
    }

    console.log('PASS silk-gfx M1b/M2 Browser Suite');
    console.log(JSON.stringify({
      chromePath,
      adapterMode: mode,
      adapterInfo: res.adapterInfo,
      artifacts,
      gates: res.gates,
      telemetry: res.telemetry,
      budgetsPassed: true,
    }, null, 2));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

await main();
