import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gfxRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(gfxRoot, '../..');
const webRoot = __dirname;
const webgpuBrowserRoot = path.join(repoRoot, 'lib/native/modules/gpu/webgpu/browser');
const distRoot = path.join(repoRoot, 'build/web');
const amiriFontPath = path.join(repoRoot, 'silk-ui/modules/text/tests/fonts/Amiri-Regular.subset.ttf');
const robotoFlexFontPath = path.join(repoRoot, 'silk-ui/modules/text/tests/fonts/RobotoFlex.subset.ttf');
const goldenRoot = path.join(gfxRoot, 'fixtures/golden');
const exportTestRoot = path.join(repoRoot, 'build/export-test');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.ts': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
};

function safeResolve(baseDir, relPath) {
  const cleanRel = decodeURIComponent(relPath.split('?')[0]).replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, cleanRel);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function createDemoServer() {
  return http.createServer((req, res) => {
    try {
      const urlPath = (req.url ?? '/').split('?')[0];
      if (urlPath === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }

      let filePath = null;
      if (urlPath === '/' || urlPath === '/demo.html') {
        filePath = path.join(webRoot, 'demo.html');
      } else if (urlPath === '/showcase.html') {
        filePath = path.join(webRoot, 'showcase.html');
      } else if (urlPath === '/test-page.html') {
        filePath = path.join(webRoot, 'test-page.html');
      } else if (urlPath === '/fonts/Amiri-Regular.subset.ttf') {
        filePath = amiriFontPath;
      } else if (urlPath === '/fonts/RobotoFlex.subset.ttf') {
        filePath = robotoFlexFontPath;
      } else if (urlPath.startsWith('/web/')) {
        filePath = safeResolve(webRoot, urlPath.slice('/web/'.length));
      } else if (urlPath.startsWith('/webgpu/')) {
        filePath = safeResolve(webgpuBrowserRoot, urlPath.slice('/webgpu/'.length));
      } else if (urlPath.startsWith('/dist/')) {
        filePath = safeResolve(distRoot, urlPath.slice('/dist/'.length));
      } else if (urlPath.startsWith('/golden/')) {
        filePath = safeResolve(goldenRoot, urlPath.slice('/golden/'.length));
      } else if (urlPath.startsWith('/export-test/')) {
        filePath = safeResolve(exportTestRoot, urlPath.slice('/export-test/'.length));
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
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(String(err));
    }
  });
}

function listenWithFallback(server, preferredPort) {
  return new Promise((resolve, reject) => {
    const onError = err => {
      if (err?.code === 'EADDRINUSE' && preferredPort !== 0) {
        server.removeListener('error', onError);
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve(server.address().port));
        return;
      }
      reject(err);
    };
    server.once('error', onError);
    server.listen(preferredPort, '127.0.0.1', () => {
      server.removeListener('error', onError);
      resolve(server.address().port);
    });
  });
}

const server = createDemoServer();
const preferredPort = Number(process.env.PORT ?? 4173);
const actualPort = await listenWithFallback(server, Number.isFinite(preferredPort) ? preferredPort : 4173);
console.log(`silk-gfx demo server listening at http://127.0.0.1:${actualPort}/`);
