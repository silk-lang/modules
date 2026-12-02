// Orbit camera + pointer drag / wheel helper for @silkui/gfx browser demos.
export function attachOrbit(canvas, initial = {}) {
  let yaw = initial.yaw ?? 0.35;
  let pitch = initial.pitch ?? 0.24;
  let dist = initial.dist ?? 6.2;
  let target = {
    x: initial.target?.x ?? 0,
    y: initial.target?.y ?? 0.3,
    z: initial.target?.z ?? 0,
  };
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let userMoved = false;
  const minDist = initial.minDist ?? 1.1;
  const maxDist = initial.maxDist ?? 18;
  const canStartDrag = initial.canStartDrag ?? (() => true);

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !canStartDrag(e)) return;
    dragging = true;
    userMoved = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  });

  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    yaw -= dx * 0.0065;
    pitch = Math.max(-1.2, Math.min(1.25, pitch + dy * 0.0055));
  });

  window.addEventListener('pointerup', () => {
    dragging = false;
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!canStartDrag(e)) return;
      e.preventDefault();
      userMoved = true;
      dist = Math.max(minDist, Math.min(maxDist, dist * (1 + Math.sign(e.deltaY) * 0.08)));
    },
    { passive: false },
  );

  return {
    camera(autoSpin = 0) {
      const a = userMoved ? yaw : yaw + autoSpin;
      const cosPitch = Math.cos(pitch);
      return {
        eye: {
          x: target.x + Math.sin(a) * cosPitch * dist,
          y: target.y + Math.sin(pitch) * dist,
          z: target.z + Math.cos(a) * cosPitch * dist,
        },
        target,
        up: { x: 0, y: 1, z: 0 },
        fovYRad: Math.PI / 3.4,
        near: 0.1,
        far: 120,
      };
    },
    setPreset(nextYaw, nextPitch, nextDist, nextTarget) {
      yaw = nextYaw;
      pitch = nextPitch;
      dist = nextDist;
      if (nextTarget) target = { ...nextTarget };
      userMoved = false;
    },
  };
}

export function composeModelMatrix(px, py, pz, rx, ry, rz, sx, sy = sx, sz = sx) {
  const cx = Math.cos(rx);
  const sinx = Math.sin(rx);
  const cy = Math.cos(ry);
  const siny = Math.sin(ry);
  const cz = Math.cos(rz);
  const sinz = Math.sin(rz);

  // R = Ry * Rx * Rz (matches Silk Transform column-major order)
  const m00 = (cy * cz + siny * sinx * sinz) * sx;
  const m01 = (cx * sinz) * sx;
  const m02 = (-siny * cz + cy * sinx * sinz) * sx;

  const m10 = (-cy * sinz + siny * sinx * cz) * sy;
  const m11 = (cx * cz) * sy;
  const m12 = (siny * sinz + cy * sinx * cz) * sy;

  const m20 = (siny * cx) * sz;
  const m21 = -sinx * sz;
  const m22 = (cy * cx) * sz;

  return [
    m00, m01, m02, 0,
    m10, m11, m12, 0,
    m20, m21, m22, 0,
    px, py, pz, 1,
  ];
}

export function createFpsMeter(windowMs = 400, warmupFrames = 4) {
  let lastSampleMs = 0;
  let lastSampleFrames = 0;
  let fps = 0;
  let ms = 0;
  let text = '--';
  return {
    sample(nowMs, frames) {
      if (frames < warmupFrames) {
        return { fps, ms, text };
      }
      if (lastSampleMs === 0) {
        lastSampleMs = nowMs;
        lastSampleFrames = frames;
        return { fps, ms, text };
      }
      const dt = nowMs - lastSampleMs;
      const df = frames - lastSampleFrames;
      if (df > 0 && (dt >= windowMs || (fps === 0 && df >= 4 && dt >= 120))) {
        fps = (df * 1000) / dt;
        ms = dt / df;
        text = `${fps.toFixed(1)} (${ms.toFixed(1)}ms)`;
        lastSampleMs = nowMs;
        lastSampleFrames = frames;
      }
      return { fps, ms, text };
    },
  };
}

export async function fetchFontBytes(urls) {
  return Promise.all(
    urls.map(async (url) => {
      const res = await fetch(url);
      if (!res.ok) {
        const hint = res.status === 404 ? ' (restart node lib/gfx/web/serve-demo.mjs if running an older server)' : '';
        throw new Error(`Failed to fetch font ${url}: ${res.status}${hint}`);
      }
      return new Uint8Array(await res.arrayBuffer());
    }),
  );
}

export function showDemoError(err) {
  const banner = document.getElementById('error-banner');
  if (!banner) return;
  banner.style.display = 'block';
  banner.textContent = err instanceof Error ? err.message : String(err);
}
