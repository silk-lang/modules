import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createDemoServer, listenWithFallback } from '../serve-demo.mjs';

const screenshotOutDir =
  process.env.DEMO_SCREENSHOT_DIR || path.join(os.tmpdir(), 'silk-gfx-demo-screenshots');
fs.mkdirSync(screenshotOutDir, { recursive: true });

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_BIN,
    process.env.CHROMIUM_EXECUTABLE,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Could not locate Chrome executable (set CHROME_BIN to override)');
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
        else entry.resolve(msg.result);
        return;
      }
      for (const fn of this.listeners) fn(msg);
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

async function launchChrome() {
  const chromePath = findChromeExecutable();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'silk-gfx-demos-'));
  const proc = spawn(
    chromePath,
    [
      '--headless=new',
      '--enable-unsafe-webgpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-extensions',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => {
      try { proc.kill('SIGKILL'); } catch {}
      reject(new Error(`Chrome startup timeout.\n${stderr}`));
    }, 15000);
    const onChunk = (chunk) => {
      stderr += chunk.toString('utf8');
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    };
    proc.stderr.on('data', onChunk);
    proc.stdout.on('data', onChunk);
  });

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  const cdp = new CdpClient(ws);
  return {
    cdp,
    async stop() {
      cdp.close();
      try { proc.kill('SIGTERM'); } catch {}
      await new Promise((r) => setTimeout(r, 250));
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    },
  };
}

async function waitFor(fn, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fn();
    if (res) return res;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('Timed out waiting for condition');
}

async function evalJs(cdp, sessionId, expression) {
  const res = await cdp.send(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    sessionId,
  );
  if (res.exceptionDetails) {
    throw new Error(`Page JS error: ${res.exceptionDetails.text ?? JSON.stringify(res.exceptionDetails)}`);
  }
  return res.result?.value;
}

const server = createDemoServer();
const port = await listenWithFallback(server, 0);
const baseUrl = `http://127.0.0.1:${port}`;
const browser = await launchChrome();

try {
  const { targetId } = await browser.cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.cdp.send('Target.attachToTarget', {
    targetId,
    flatten: true,
  });
  await browser.cdp.send('Page.enable', {}, sessionId);
  await browser.cdp.send('Runtime.enable', {}, sessionId);
  await browser.cdp.send('Log.enable', {}, sessionId);
  await browser.cdp.send(
    'Emulation.setDeviceMetricsOverride',
    { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false },
    sessionId,
  );

  const pageErrors = [];
  const pageLogs = [];
  browser.cdp.onEvent((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.exceptionThrown') {
      const exc = msg.params.exceptionDetails;
      pageErrors.push(`Exception: ${exc.exception?.description ?? exc.text}`);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const text = msg.params.args.map((a) => a.value ?? a.description).join(' ');
      if (msg.params.type === 'error') pageErrors.push(`console.error: ${text}`);
      else pageLogs.push(`[${msg.params.type}] ${text}`);
    }
  });

  const capturePng = async (shotName) => {
    const { data } = await browser.cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
    const pngBuf = Buffer.from(data, 'base64');
    assert(pngBuf.byteLength > 10000, `Screenshot ${shotName} unusually small (${pngBuf.byteLength} bytes)`);
    const outPath = path.join(screenshotOutDir, shotName);
    fs.writeFileSync(outPath, pngBuf);
    console.log(`  captured ${outPath} (${pngBuf.byteLength} bytes)`);
    return outPath;
  };

  const visitAndCapture = async (urlPath, shotName, checkFn) => {
    const startErrCount = pageErrors.length;
    await browser.cdp.send('Page.navigate', { url: `${baseUrl}${urlPath}` }, sessionId);
    if (urlPath === '/demos/') {
      await waitFor(async () => evalJs(browser.cdp, sessionId, 'document.readyState === "complete"'));
    } else {
      try {
        await waitFor(async () => evalJs(browser.cdp, sessionId, 'Boolean(window.__DEMO_READY__)'));
      } catch (waitErr) {
        const bannerText = await evalJs(
          browser.cdp,
          sessionId,
          'document.getElementById("error-banner")?.textContent || ""',
        ).catch(() => '');
        throw new Error(
          `Timeout waiting for __DEMO_READY__ on ${urlPath}. Banner="${bannerText}". Errors=${JSON.stringify(pageErrors.slice(startErrCount, startErrCount + 4))}. ${waitErr.message}`,
        );
      }
    }
    if (checkFn) await checkFn();
    if (shotName) await capturePng(shotName);
    const newErrors = pageErrors.slice(startErrCount);
    assert.deepStrictEqual(newErrors, [], `${urlPath} produced console/runtime errors`);
    console.log(`PASS ${urlPath}`);
  };

  // 0. Gallery Hub
  await visitAndCapture('/demos/', '00-gallery.png');

  // 1. Browser-Grade Spatial App (Mode 2 + Mode 3 @ DPR=2)
  await visitAndCapture('/demos/spatial-ui-studio.html', '01-spatial-ui-studio.png', async () => {
    const m1 = await waitFor(async () => {
      const v = await evalJs(browser.cdp, sessionId, 'window.__DEMO_METRICS__');
      return v && v.frames >= 8 ? v : null;
    });
    assert.strictEqual(m1.dpr, 2, 'Expected Retina dpr=2 in Spatial Studio');
    assert.strictEqual(m1.uiHitAtCanvasCenter, 200, 'Expected CSS-px hitTest at canvas center to hit CanvasNode #200');
    assert(m1.canvasBox.maxX - m1.canvasBox.minX > 600, `Expected wide center CanvasNode, got ${JSON.stringify(m1.canvasBox)}`);
    // Trigger interactive Silk UI click action (select Gold finish & Solar mood) then reset to Cyber for shot
    await evalJs(browser.cdp, sessionId, 'window.__DEMO_ACTIONS__.selectMood("solar"); window.__DEMO_ACTIONS__.selectFinish("gold");');
    const m2 = await waitFor(async () => {
      const v = await evalJs(browser.cdp, sessionId, 'window.__DEMO_METRICS__');
      return v && v.mood === 'solar' && v.finish === 'gold' ? v : null;
    });
    assert.strictEqual(m2.mood, 'solar');
    await evalJs(browser.cdp, sessionId, 'window.__DEMO_ACTIONS__.selectMood("cyber");');
    await waitFor(async () => {
      const v = await evalJs(browser.cdp, sessionId, 'window.__DEMO_METRICS__');
      return v && v.mood === 'cyber' && v.frames >= m2.frames + 3 ? v : null;
    });
    console.log('  spatial metrics:', JSON.stringify(m1));
  });

  // 2. Editorial Multi-Script & Variable Typography Studio (Cover Obsidian+Ivory, Closeup Gold, Vertical Navy+Gold, DropCap Paper+Ink, BiDi Obsidian+Ivory)
  await visitAndCapture('/demos/typography-extrusion.html', null, async () => {
    const m1 = await waitFor(async () => {
      const v = await evalJs(browser.cdp, sessionId, 'window.__DEMO_METRICS__');
      return v && v.preset === 'cover' && v.backdrop === 'obsidian' && v.finish === 'ivory' && v.frames >= 8 && v.triangleCount >= 400 ? v : null;
    });
    assert(m1.glyphCount >= 20, `Expected cover glyphs >= 20, got ${m1.glyphCount}`);
    console.log('  typography cover metrics:', JSON.stringify(m1));
    await capturePng('02-typography-extrusion.png');

    await evalJs(browser.cdp, sessionId, 'window.__SET_PRESET__("bgpu"); window.__SET_CAMERA__("closeup"); window.__SET_FINISH__("gold");');
    const mClose = await waitFor(async () => {
      const v = await evalJs(browser.cdp, sessionId, 'window.__DEMO_METRICS__');
      return v && v.preset === 'bgpu' && v.cameraMode === 'closeup' && v.finish === 'gold' && v.triangleCount >= 400 && v.frames >= m1.frames + 4 ? v : null;
    });
    console.log('  typography closeup metrics:', JSON.stringify(mClose));
    await capturePng('02b-typography-closeup.png');

    await evalJs(browser.cdp, sessionId, 'window.__SET_CAMERA__("hero"); window.__SET_PRESET__("vertical"); window.__SET_BACKDROP__("navy"); window.__SET_FINISH__("gold");');
    const mVert = await waitFor(async () => {
      const v = await evalJs(browser.cdp, sessionId, 'window.__DEMO_METRICS__');
      return v && v.preset === 'vertical' && v.cameraMode === 'hero' && v.backdrop === 'navy' && v.finish === 'gold' && v.frames >= mClose.frames + 4 ? v : null;
    });
    assert(mVert.glyphCount >= 15, `Expected vertical glyphs >= 15, got ${mVert.glyphCount}`);
    console.log('  typography vertical metrics:', JSON.stringify(mVert));
    await capturePng('02c-typography-vertical.png');

    await evalJs(browser.cdp, sessionId, 'window.__SET_PRESET__("dropcap"); window.__SET_CAMERA__("hero"); window.__SET_BACKDROP__("paper"); window.__SET_FINISH__("ink");');
    const mDrop = await waitFor(async () => {
      const v = await evalJs(browser.cdp, sessionId, 'window.__DEMO_METRICS__');
      return v && v.preset === 'dropcap' && v.cameraMode === 'hero' && v.backdrop === 'paper' && v.finish === 'ink' && v.frames >= mVert.frames + 4 ? v : null;
    });
    assert(mDrop.lineCount >= 3 && mDrop.glyphCount >= 40, `Expected dropcap lines >= 3 & glyphs >= 40, got lines=${mDrop.lineCount} glyphs=${mDrop.glyphCount}`);
    console.log('  typography dropcap metrics:', JSON.stringify(mDrop));
    await capturePng('02d-typography-dropcap-float.png');

    await evalJs(browser.cdp, sessionId, 'window.__SET_PRESET__("bidi"); window.__SET_CAMERA__("hero"); window.__SET_BACKDROP__("obsidian"); window.__SET_FINISH__("ivory");');
    const mBidi = await waitFor(async () => {
      const v = await evalJs(browser.cdp, sessionId, 'window.__DEMO_METRICS__');
      return v && v.preset === 'bidi' && v.cameraMode === 'hero' && v.backdrop === 'obsidian' && v.finish === 'ivory' && v.frames >= mDrop.frames + 4 ? v : null;
    });
    assert(mBidi.lineCount >= 2 && mBidi.glyphCount >= 25, `Expected bidi lines >= 2 & glyphs >= 25, got lines=${mBidi.lineCount} glyphs=${mBidi.glyphCount}`);
    console.log('  typography bidi metrics:', JSON.stringify(mBidi));
    await capturePng('02e-typography-bidi-columns.png');

    await evalJs(browser.cdp, sessionId, 'window.__SET_CAMERA__("hero"); window.__SET_PRESET__("cover"); window.__SET_BACKDROP__("obsidian"); window.__SET_FINISH__("ivory");');
    await new Promise((r) => setTimeout(r, 150));
  });

  // 3. Complex SVG 2 Studio + Fallback Quad Verification
  await visitAndCapture('/demos/svg-prism-workshop.html', null, async () => {
    const m = await waitFor(async () => {
      const v = await evalJs(browser.cdp, sessionId, 'window.__DEMO_METRICS__');
      return v && v.frames >= 10 && v.triangleCount >= 300 ? v : null;
    });
    assert.strictEqual(m.svgHitCenter?.hit, true, 'Expected svgHitTest on schematic center to hit');
    console.log('  svg workshop metrics:', JSON.stringify(m));
    await capturePng('03-svg-prism-workshop.png');

    await evalJs(browser.cdp, sessionId, 'document.querySelector("[data-art=schematic]").click();');
    const mFb = await waitFor(async () => {
      const v = await evalJs(browser.cdp, sessionId, 'window.__DEMO_METRICS__');
      return v && v.artwork === 'schematic' && v.fellBackToPlane === true && v.frames >= m.frames + 4 ? v : null;
    });
    assert.strictEqual(mFb.fellBackToPlane, true, 'Expected Propulsion SVG-2 extrusion to fall back cleanly to textured quad');
    console.log('  svg fallback slab metrics:', JSON.stringify(mFb));
    await capturePng('03b-svg-fallback-slab.png');
  });

  // 4. Worker Swarm (Retina DPR=2 + Zero-RTT Hit Mirror)
  await visitAndCapture('/demos/worker-swarm.html', '04-worker-swarm.png', async () => {
    const m1 = await waitFor(async () => {
      const v = await evalJs(browser.cdp, sessionId, 'window.__DEMO_METRICS__');
      return v && v.frames >= 8 && v.mirrorRev >= 1 ? v : null;
    });
    assert.strictEqual(m1.crossOriginIsolated, true);
    assert.strictEqual(m1.overlapHit?.kind, 'hit');
    assert.strictEqual(m1.overlapHit?.nodeId, 20);

    await evalJs(browser.cdp, sessionId, 'window.__DEMO_ACTIONS__.swapZ()');
    const m2 = await waitFor(async () => {
      const v = await evalJs(browser.cdp, sessionId, 'window.__DEMO_METRICS__');
      return v && v.workerRev === v.mirrorRev && v.overlapHit?.nodeId === 10 ? v : null;
    });
    const revBefore3d = m2.workerRev;
    const framesBefore3d = m2.frames;
    const m3 = await waitFor(async () => {
      const v = await evalJs(browser.cdp, sessionId, 'window.__DEMO_METRICS__');
      return v && v.frames >= framesBefore3d + 6 ? v : null;
    });
    assert.strictEqual(m3.workerRev, revBefore3d, '3D frames must not bump hit snapshot rev');
    console.log('  worker swarm metrics:', JSON.stringify(m3));
  });

  console.log('ALL DEMOS VERIFIED AT DPR=2 SUCCESSFULLY');
} catch (err) {
  console.error('VERIFICATION FAILED:', err);
  process.exitCode = 1;
} finally {
  await browser.stop();
  await new Promise((resolve) => server.close(resolve));
}
