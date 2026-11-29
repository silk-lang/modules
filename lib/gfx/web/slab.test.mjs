import assert from 'node:assert/strict';
import { GuardedStagingSlab } from './slab.ts';

const memory = new WebAssembly.Memory({ initial: 2, maximum: 16 });
let ptr = 4096;
let cap = 4096;
let gen = 1n;

const slab = new GuardedStagingSlab({
  memory,
  getPtr: () => ptr,
  getCap: () => cap,
  getGen: () => gen,
  reserve(minBytes) {
    if (minBytes <= cap) return gen;
    let nextCap = Math.max(4096, cap);
    while (nextCap < minBytes) nextCap *= 2;
    // Grow linear memory if relocated slab needs new pages, detaching old ArrayBuffer.
    const nextPtr = ptr + cap;
    const neededBytes = nextPtr + nextCap;
    const currentBytes = memory.buffer.byteLength;
    if (neededBytes > currentBytes) {
      const pages = Math.ceil((neededBytes - currentBytes) / 65536);
      memory.grow(pages);
    }
    const oldData = new Uint8Array(memory.buffer, ptr, cap);
    const relocated = new Uint8Array(memory.buffer, nextPtr, nextCap);
    relocated.set(oldData);
    ptr = nextPtr;
    cap = nextCap;
    gen += 1n;
    return gen;
  },
});

const sampleA = new Uint8Array(256);
for (let i = 0; i < sampleA.length; i += 1) sampleA[i] = (i * 7 + 3) & 0xff;

const w0 = slab.write(sampleA, 0);
assert.equal(w0.byteLength, 256);
assert.equal(slab.reacquisitions, 0);
assert.deepEqual(slab.read(256, 0), sampleA);

// Simulate an unrelated allocation growing WebAssembly.Memory (detaching ArrayBuffer).
const prevBuffer = slab.cachedBuffer;
memory.grow(2);
assert.notEqual(memory.buffer, prevBuffer);
assert.deepEqual(slab.read(256, 0), sampleA);
assert.equal(slab.reacquisitions, 1);

// Grow slab beyond current capacity, triggering relocation + generation bump + memory grow.
const big = new Uint8Array(65536);
for (let i = 0; i < big.length; i += 1) big[i] = (i * 13 + 1) & 0xff;
const w1 = slab.write(big, 0);
assert.equal(w1.gen, 2n);
assert.ok(slab.reacquisitions >= 2);
assert.deepEqual(slab.read(65536, 0), big);

// Fitting write keeps same view and does not bump reacquisitions.
const beforeReacq = slab.reacquisitions;
const tail = new Uint8Array([11, 22, 33, 44]);
slab.write(tail, 1024);
assert.equal(slab.reacquisitions, beforeReacq);
assert.deepEqual(slab.read(4, 1024), tail);

console.log('PASS slab.test.mjs: detached ArrayBuffer re-acquisition and relocation guards verified');
