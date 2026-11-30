// Shared runtime of the Step 0.5 layout spike models (splay.c, eb.c): heap values, cell layouts,
// reference counting and two allocators, compiled the way a target JIT would emit them inline.
//
// Compile-time variants:
//   VW=16   16-byte values {tag, payload} (SilkJS today)            VW=8  8-byte NaN-boxed values
//   HDR=0   SilkJS cell headers: 8-byte HeapHeader + 40-byte ObjectData (flags, weak count, shape,
//           ThinList, payload tag), shape counted, census bumped; arrays keep their elements in a
//           separate block; Splay nodes take an 8-slot inline tail (176 bytes at VW=16)
//   HDR=1   slim headers: 8-byte count/kind word + shape pointer (16 bytes), exact slot counts,
//           array elements inline after a 24-byte array header
//   MM=1    reference counts, inline allocation from size-class free lists ("runs") over 16 KiB
//           arenas of one class each, freed cells pushed back (LIFO) and reused
//   MM=2    tracing, non-moving Immix: 32 KiB blocks of 128-byte lines, bump allocation into free
//           lines, full-heap mark at a safepoint when the bytes allocated since the last mark exceed
//           (GROW/10 - 1) x the live bytes the last mark found (floor MINHEAP), exact line marks,
//           sweep by line-mark scan; no counts, no barrier
//   MM=3    reference counts with Immix bump allocation (RC Immix): per-line live-object counts,
//           a freed cell decrements its lines, blocks with free lines are queued for reuse
//   DRC=0   locals counted (every local assignment of a reference counts, as frames do today)
//   DRC=1   deferred counts: locals uncounted (stack maps hold them); a heap decrement that reaches
//           zero queues the cell on the zero-count table, drained at the next safepoint; a fresh
//           cell that never escaped is freed inline at its last use (rc == 0 && mark == 0)
#pragma once
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <sys/mman.h>

#ifndef VW
#define VW 16
#endif
#ifndef HDR
#define HDR 0
#endif
#ifndef MM
#define MM 1
#endif
#ifndef DRC
#define DRC 1
#endif
#ifndef GROW
#define GROW 20
#endif
#ifndef MINHEAP
#define MINHEAP (8u << 20)
#endif
#if MM == 2
#undef DRC
#define DRC 1  // no counts at all; the macros below compile to nothing
#define RC 0
#else
#define RC 1
#endif

#define NOINLINE __attribute__((noinline))
#define INLINE static inline __attribute__((always_inline))
#define LIKELY(x) __builtin_expect(!!(x), 1)
#define UNLIKELY(x) __builtin_expect(!!(x), 0)

static double now_ms(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1e3 + t.tv_nsec / 1e6; }
NOINLINE static void deopt(int s) { fprintf(stderr, "deopt %d\n", s); exit(3); }

// ---------------------------------------------------------------------------------------------
// Cells
enum { K_OBJ = 1, K_ARR = 2, K_STR = 3, K_ELEM = 4 };
typedef struct Shape { int32_t rc; uint32_t has; struct Shape *add[3]; } Shape;  // has: bit per optional field

typedef struct Cell {
  int32_t rc; uint8_t mark, kind, nslots, young;   // HeapHeader (8 B)
#if HDR == 0
  uint32_t flagsclass, weak;                       // ObjectData flags, class, weak count
  Shape *shape;                                    // +0x10
  void *slotData; uint32_t slotCount, slotMeta;    // ThinList (arrays: elements block, length, capacity)
  uint64_t payloadTag;                             // +0x28
#else
  Shape *shape;                                    // +0x08
#endif
} Cell;
#if HDR == 0
_Static_assert(sizeof(Cell) == 48, "SilkJS object header is 48 bytes");
#define ARRHDR 0   // the array keeps its elements block pointer, length and capacity in the ThinList
#else
_Static_assert(sizeof(Cell) == 16, "slim header is 16 bytes");
#endif

// ---------------------------------------------------------------------------------------------
// Values
#if VW == 16
enum { T_UNDEF = 0, T_NULL = 1, T_STR = 4, T_OBJ = 5, T_INT = 7, T_F64 = 8 };
typedef struct { uint64_t tag; uint64_t pay; } Val;
INLINE Val vnull(void) { Val v = {T_NULL, 0}; return v; }
INLINE Val vundef(void) { Val v = {T_UNDEF, 0}; return v; }
INLINE Val vint(int32_t i) { Val v = {T_INT, (uint32_t)i}; return v; }
INLINE Val vdbl(double d) { Val v; v.tag = T_F64; memcpy(&v.pay, &d, 8); return v; }
INLINE Val vobj(Cell *c) { Val v = {T_OBJ, (uint64_t)c}; return v; }
INLINE Val vstr(Cell *c) { Val v = {T_STR, (uint64_t)c}; return v; }
INLINE int isref(Val v) { return (uint8_t)(v.tag - T_STR) < 2; }
INLINE int isobj(Val v) { return (uint8_t)v.tag == T_OBJ; }
INLINE int isnull(Val v) { return (uint8_t)v.tag == T_NULL; }
INLINE Cell *cell(Val v) { return (Cell *)v.pay; }
INLINE double num(Val v) { double d; if (!LIKELY((uint8_t)v.tag == T_F64)) deopt(1); memcpy(&d, &v.pay, 8); return d; }
INLINE int same(Val a, Val b) { return a.tag == b.tag && a.pay == b.pay; }
#else
typedef uint64_t Val;
#define TAG_INT 0xfffe000000000000ull
#define DOFF (1ull << 49)
#define VNULL 0x2ull
INLINE Val vnull(void) { return VNULL; }
INLINE Val vundef(void) { return 0xaull; }
INLINE Val vint(int32_t i) { return TAG_INT | (uint32_t)i; }
INLINE Val vdbl(double d) { Val v; memcpy(&v, &d, 8); return v + DOFF; }
INLINE Val vobj(Cell *c) { return (Val)c; }
INLINE Val vstr(Cell *c) { return (Val)c; }
INLINE int isref(Val v) { return v != 0 && (v & 0xffff000000000002ull) == 0; }
INLINE int isobj(Val v) { return isref(v) && ((Cell *)v)->kind != K_STR; }
INLINE int isnull(Val v) { return v == VNULL; }
INLINE Cell *cell(Val v) { return (Cell *)v; }
INLINE double num(Val v) { if (!LIKELY(v - DOFF < TAG_INT - DOFF)) deopt(1); v -= DOFF; double d; memcpy(&d, &v, 8); return d; }
INLINE int same(Val a, Val b) { return a == b; }
#endif

INLINE Val *slots(Cell *c) { return (Val *)(c + 1); }
#if HDR == 0
INLINE Val *elems(Cell *a) { return (Val *)((char *)a->slotData + 16); }
INLINE uint32_t alen(Cell *a) { return a->slotCount; }
#else
typedef struct { Cell c; uint32_t len, cap; } ArrCell;  // 24 B, elements follow
INLINE Val *elems(Cell *a) { return (Val *)((ArrCell *)a + 1); }
INLINE uint32_t alen(Cell *a) { return ((ArrCell *)a)->len; }
#endif

// ---------------------------------------------------------------------------------------------
// Statistics
static struct {
  uint64_t allocs, allocBytes, frees, freeBytes, incs, decs, zctPush, zctDrained;
  uint64_t gcs, marked, markedBytes, refills, blocksUsed, blockHigh, arenaBytes;
  double gcMs, gcMaxMs;
} st;
static uint64_t census_objects_allocated;
static uint64_t liveBytes() { return st.allocBytes - st.freeBytes; }

// One reserved region for every arena or block, so footprint is its high-water mark.
static char *region, *regionTop, *regionEnd;
static void regionInit(void) {
  size_t sz = 16ull << 30;
  region = mmap(NULL, sz, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
  if (region == MAP_FAILED) { perror("mmap"); exit(2); }
  regionTop = (char *)(((uintptr_t)region + (1u << 20) - 1) & ~(uintptr_t)((1u << 20) - 1));
  regionEnd = region + sz;
}
static char *regionTake(size_t bytes, size_t align) {
  char *p = (char *)(((uintptr_t)regionTop + align - 1) & ~(uintptr_t)(align - 1));
  regionTop = p + bytes;
  if (regionTop > regionEnd) { fprintf(stderr, "region exhausted\n"); exit(2); }
  return p;
}

// ---------------------------------------------------------------------------------------------
// Allocation
#if HDR == 0
#define GRANULE 16
#else
#define GRANULE (VW == 16 ? 16 : 8)
#endif
INLINE size_t roundup(size_t n) { return (n + GRANULE - 1) & ~(size_t)(GRANULE - 1); }

#if MM == 1
#define ARENA (16u << 10)
#define NCLASS (1024 / GRANULE)
static Cell *freelist[NCLASS + 1];
static char *bumpCur[NCLASS + 1], *bumpEnd[NCLASS + 1];
NOINLINE static Cell *refill(unsigned cls, size_t size) {
  st.refills++;
  char *a = regionTake(ARENA, ARENA);
  st.arenaBytes += ARENA;
  bumpCur[cls] = a + size; bumpEnd[cls] = a + ARENA - ARENA % size;
  return (Cell *)a;
}
INLINE Cell *rawAlloc(size_t size) {
  unsigned cls = (unsigned)(size / GRANULE);
  Cell *c = freelist[cls];
  if (LIKELY(c != NULL)) { freelist[cls] = *(Cell **)c; return c; }
  char *p = bumpCur[cls];
  if (LIKELY(p != NULL && p < bumpEnd[cls])) { bumpCur[cls] = p + size; return (Cell *)p; }
  return refill(cls, size);
}
INLINE void rawFree(Cell *c, size_t size) { unsigned cls = (unsigned)(size / GRANULE); *(Cell **)c = freelist[cls]; freelist[cls] = c; }
#else
// Immix: 32 KiB blocks of 256 lines of 128 bytes. Block metadata lives in a side table.
#define BLOCK (32u << 10)
#define LINE 128u
#define LINES (BLOCK / LINE)
typedef struct Block { uint8_t line[LINES]; struct Block *next; char *mem; uint32_t queued, freeLines; } Block;
static Block *blocks; static uint32_t nblocks, maxblocks;
static char *blockBase;
static uint8_t epoch = 1;  // MM=2: a line or cell is marked when it holds the current epoch
static Block *recyclable, *freeBlocks;
static char *cursor, *limit;          // current hole
static Block *curBlock;
static char *ovCursor, *ovLimit;      // overflow allocator for medium cells that miss the hole
static Block *ovBlock;
INLINE Block *blockOf(void *p) { return &blocks[((char *)p - blockBase) / BLOCK]; }
static Block *newBlock(void) {
  if (freeBlocks) { Block *b = freeBlocks; freeBlocks = b->next; b->queued = 0; return b; }
  if (nblocks == maxblocks) { fprintf(stderr, "out of blocks\n"); exit(2); }
  Block *b = &blocks[nblocks++];
  b->mem = regionTake(BLOCK, BLOCK);
  if (nblocks == 1) blockBase = b->mem;
  memset(b->line, 0, LINES);
  st.blocksUsed++; if (st.blocksUsed > st.blockHigh) st.blockHigh = st.blocksUsed;
  return b;
}
INLINE int lineFree(Block *b, unsigned l) {
#if MM == 2
  return b->line[l] != epoch;
#else
  return b->line[l] == 0;
#endif
}
// Finds the next hole of free lines in curBlock at or after line `from`; 0 when none is left.
static int nextHole(unsigned from) {
  Block *b = curBlock;
  unsigned l = from;
  while (l < LINES && !lineFree(b, l)) l++;
  if (l >= LINES) return 0;
  unsigned e = l;
  while (e < LINES && lineFree(b, e)) e++;
  cursor = b->mem + l * LINE; limit = b->mem + e * LINE;
  return 1;
}
NOINLINE static char *allocSlow(size_t size) {
  st.refills++;
  if (size > LINE) {  // medium: overflow allocation into a fresh block rather than skipping the hole
    if (ovBlock == NULL || ovCursor + size > ovLimit) { ovBlock = newBlock(); ovCursor = ovBlock->mem; ovLimit = ovCursor + BLOCK; }
    char *p = ovCursor; ovCursor += size; return p;
  }
  for (;;) {
    if (curBlock && nextHole((unsigned)((limit - curBlock->mem) / LINE))) {
      if (cursor + size <= limit) { char *p = cursor; cursor += size; return p; }
      continue;
    }
    if (recyclable) { curBlock = recyclable; recyclable = recyclable->next; curBlock->queued = 0; limit = curBlock->mem; continue; }
    curBlock = newBlock(); cursor = curBlock->mem; limit = cursor + BLOCK;
    char *p = cursor; cursor += size; return p;
  }
}
INLINE Cell *rawAlloc(size_t size) {
  char *p = cursor;
  if (UNLIKELY(p + size > limit)) p = allocSlow(size); else cursor = p + size;
#if MM == 3
  Block *b = blockOf(p);
  unsigned l0 = (unsigned)((p - b->mem) / LINE), l1 = (unsigned)((p + size - 1 - b->mem) / LINE);
  for (unsigned l = l0; l <= l1; l++) b->line[l]++;
#endif
  return (Cell *)p;
}
#if MM == 3
INLINE void rawFree(Cell *c, size_t size) {
  Block *b = blockOf(c);
  unsigned l0 = (unsigned)(((char *)c - b->mem) / LINE), l1 = (unsigned)(((char *)c + size - 1 - b->mem) / LINE);
  int freed = 0;
  for (unsigned l = l0; l <= l1; l++) freed |= (--b->line[l] == 0);
  if (freed && !b->queued && b != curBlock && b != ovBlock) { b->queued = 1; b->next = recyclable; recyclable = b; }
}
#endif
#endif

// Cell sizes of each kind
#if HDR == 0
#define NODE_CAP 8   // planInline: 8 inline slots
#else
#define NODE_CAP 4
#endif
INLINE size_t objBytes(unsigned nslots) { return roundup(sizeof(Cell) + (size_t)nslots * VW); }
INLINE size_t arrBytes(unsigned n) {
#if HDR == 0
  (void)n; return roundup(sizeof(Cell) + 16);  // 64: header plus the FastArray payload
#else
  return roundup(sizeof(ArrCell) + (size_t)n * VW);
#endif
}
INLINE size_t elemBytes(unsigned n) { return roundup(16 + (size_t)n * VW); }
INLINE size_t strBytes(unsigned len) {
#if HDR == 0
  return roundup(8 + 24 + len);  // HeapHeader + FlatString + Latin-1 text
#else
  return roundup(16 + len);
#endif
}
INLINE size_t cellBytes(Cell *c) {
  switch (c->kind) {
  case K_OBJ: return objBytes(c->nslots);
#if HDR == 0
  case K_ARR: return arrBytes(0);
  case K_ELEM: return elemBytes(c->nslots);
#else
  case K_ARR: return arrBytes(((ArrCell *)c)->cap);
#endif
  default: return strBytes(c->nslots * 8u + c->young);  // strings keep len / 8 in nslots, len % 8 in young
  }
}

INLINE Cell *allocCell(size_t size, uint8_t kind) {
  if (UNLIKELY(size > 1024)) deopt(9);  // the models stay within the pooled classes
  Cell *c = rawAlloc(size);
  st.allocs++; st.allocBytes += size;
#if MM == 2
  c->mark = (uint8_t)(epoch - 1);   // allocated unmarked; the next mark sets the epoch
#else
  c->mark = 0;
#endif
  c->rc = (RC && !DRC) ? 1 : 0;     // counted locals: the frame's temporary holds the first count
  c->kind = kind;
  return c;
}

static Shape S_PLAIN = {1, 0, {0, 0, 0}};
INLINE Cell *newObject(Shape *shape, unsigned nslots, unsigned cap) {
  Cell *o = allocCell(objBytes(cap), K_OBJ);
  o->nslots = (uint8_t)cap;
#if HDR == 0
  o->young = 1; o->flagsclass = 1; o->weak = 0;
  o->slotData = slots(o); o->slotCount = nslots; o->slotMeta = cap;
  o->payloadTag = 0;
  shape->rc++;
  census_objects_allocated++;
#else
  o->young = 0;
  for (unsigned i = nslots; i < cap; i++) slots(o)[i] = vundef();  // slack slots read as undefined
#endif
  o->shape = shape;
  return o;
}
INLINE Cell *newArray(unsigned n) {
#if HDR == 0
  Cell *a = allocCell(arrBytes(n), K_ARR);
  Cell *e = allocCell(elemBytes(n), K_ELEM);
  e->nslots = (uint8_t)n;
  a->nslots = 0; a->young = 1; a->flagsclass = 2; a->weak = 0; a->shape = &S_PLAIN; S_PLAIN.rc++;
  a->slotData = e; a->slotCount = n; a->slotMeta = n; a->payloadTag = 3;
  census_objects_allocated++;
#else
  Cell *a = allocCell(arrBytes(n), K_ARR);
  a->shape = &S_PLAIN; ((ArrCell *)a)->len = n; ((ArrCell *)a)->cap = n;
#endif
  return a;
}
INLINE Cell *newString(const char *a, unsigned na, const char *b, unsigned nb, const char *c, unsigned nc) {
  unsigned len = na + nb + nc;
  Cell *s = allocCell(strBytes(len), K_STR);
  s->nslots = (uint8_t)(len / 8); s->young = (uint8_t)(len % 8);
  char *t = (char *)s + (HDR == 0 ? 32 : 16);
#if HDR == 0
  memset((char *)s + 8, 0, 24);
#else
  s->shape = NULL;
#endif
  memcpy(t, a, na); memcpy(t + na, b, nb); memcpy(t + na + nb, c, nc);
  return s;
}

// ---------------------------------------------------------------------------------------------
// Reference counting
#if RC
static Cell **zct; static size_t zctN, zctCap;
static Cell **work; static size_t workN, workCap;
INLINE void inc(Val v) { if (isref(v)) { cell(v)->rc++; st.incs++; } }
static void freeCell(Cell *c);
INLINE void zctPush(Cell *c) {
  if (c->mark) return;            // already queued
  c->mark = 1; st.zctPush++;
  if (UNLIKELY(zctN == zctCap)) { zctCap = zctCap ? zctCap * 2 : 4096; zct = realloc(zct, zctCap * sizeof *zct); }
  zct[zctN++] = c;
}
// A heap reference goes away. With counted locals the cell dies now; with deferred counts a
// local may still hold it, so it waits on the zero-count table for the next safepoint.
INLINE void dec(Val v) {
  if (!isref(v)) return;
  Cell *c = cell(v); st.decs++;
  if (--c->rc == 0) {
#if DRC
    zctPush(c);
#else
    freeCell(c);
#endif
  }
}
INLINE void pushWork(Cell *c) {
  if (UNLIKELY(workN == workCap)) { workCap = workCap ? workCap * 2 : 4096; work = realloc(work, workCap * sizeof *work); }
  work[workN++] = c;
}
static int inlineFree;  // a deferred-count inline free: a local may name a child, so it waits
INLINE void childGone(Val v) {
  if (!isref(v)) return;
  Cell *c = cell(v); st.decs++;
  if (--c->rc == 0) {
#if DRC
    if (inlineFree) { zctPush(c); return; }
#endif
    if (!c->mark) pushWork(c);  // a queued cell is the drain's to free
  }
}
// Frees c and, iteratively, every cell whose count its release takes to zero (the cascade).
// Runs only where no uncounted local can name a cell of the cascade: at a safepoint (deferred)
// or anywhere (counted locals).
NOINLINE static void freeCell(Cell *c) {
  pushWork(c);
  while (workN) {
    Cell *x = work[--workN];
    size_t sz = cellBytes(x);
    if (x->kind == K_OBJ) {
      Val *s = slots(x);
#if HDR == 0
      unsigned n = x->slotCount;
      x->shape->rc--;
#else
      unsigned n = x->nslots;
#endif
      for (unsigned i = 0; i < n; i++) childGone(s[i]);
    } else if (x->kind == K_ARR) {
      Val *e = elems(x); unsigned n = alen(x);
      for (unsigned i = 0; i < n; i++) childGone(e[i]);
#if HDR == 0
      x->shape->rc--;
      Cell *eb = (Cell *)x->slotData; size_t esz = elemBytes(eb->nslots);
      st.frees++; st.freeBytes += esz; rawFree(eb, esz);
#endif
    }
    st.frees++; st.freeBytes += sz;
    rawFree(x, sz);
  }
}
// The safepoint drain of the zero-count table: every queued cell still at zero dies.
static void drainZct(void) {
  while (zctN) {
    Cell *c = zct[--zctN];
    c->mark = 0; st.zctDrained++;
    if (c->rc == 0) freeCell(c);
  }
}
// Last use of a local that holds a fresh or borrowed cell.
INLINE void dropLocal(Val v) {
#if DRC
  // Step 3 rule F2: a fresh cell with count 0 and mark 0 never escaped and dies inline.
  if (isref(v)) { Cell *c = cell(v); if (c->rc == 0 && c->mark == 0) { inlineFree = 1; freeCell(c); inlineFree = 0; } }
#else
  dec(v);
#endif
}
#else
INLINE void inc(Val v) { (void)v; }
INLINE void dec(Val v) { (void)v; }
INLINE void dropLocal(Val v) { (void)v; }
static void drainZct(void) {}
#endif

// Heap stores. initSlot writes a slot that held nothing; store replaces a value.
INLINE void initSlot(Val *slot, Val v) { inc(v); *slot = v; }
INLINE void store(Val *slot, Val v) { Val old = *slot; inc(v); *slot = v; dec(old); }

// Locals: counted (DRC=0) or not (DRC=1, MM=2).
#if RC && !DRC
#define LSET(x, v) do { Val _n = (v); inc(_n); Val _o = (x); (x) = _n; dec(_o); } while (0)
#define LTAKE(x, v) do { Val _o = (x); (x) = (v); dec(_o); } while (0)   /* v already owns a count */
#define LEND(x) dec(x)
#else
#define LSET(x, v) ((x) = (v))
#define LTAKE(x, v) ((x) = (v))
#define LEND(x) ((void)0)
#endif
// Last use of a local that holds a fresh cell (its count is the frame's, DRC=0, or zero, DRC=1).
#define FRESH_END(x) dropLocal(x)

// ---------------------------------------------------------------------------------------------
// Tracing (MM=2): full-heap mark from the model's roots, then a line sweep.
#if MM == 2
static Cell **mstack; static size_t mN, mCap;
INLINE void markCell(Cell *c) {
  if (c->mark == epoch) return;
  c->mark = epoch;
  size_t sz = cellBytes(c);
  Block *b = blockOf(c);
  unsigned l0 = (unsigned)(((char *)c - b->mem) / LINE), l1 = (unsigned)(((char *)c + sz - 1 - b->mem) / LINE);
  b->line[l0] = epoch; b->line[l1] = epoch;
  for (unsigned l = l0 + 1; l < l1; l++) b->line[l] = epoch;
  st.marked++; st.markedBytes += sz;
  if (c->kind == K_OBJ || c->kind == K_ARR) {
    if (UNLIKELY(mN == mCap)) { mCap = mCap ? mCap * 2 : 65536; mstack = realloc(mstack, mCap * sizeof *mstack); }
    mstack[mN++] = c;
  }
}
INLINE void markVal(Val v) { if (isref(v)) markCell(cell(v)); }
static void markRoots(void);  // provided by the model
static uint64_t gcThreshold = MINHEAP, sinceGc;
static void collect(void) {
  double t0 = now_ms();
  st.gcs++;
  epoch = (uint8_t)(epoch + 1);
  if (epoch == 0) { fprintf(stderr, "mark epoch wrapped\n"); exit(2); }  // the models stay far below
  st.markedBytes = 0;
  markRoots();
  while (mN) {
    Cell *c = mstack[--mN];
    if (c->kind == K_OBJ) {
#if HDR == 0
      Val *s = slots(c); unsigned n = c->slotCount;  // slots past slotCount were never written
#else
      Val *s = slots(c); unsigned n = c->nslots;
#endif
      for (unsigned i = 0; i < n; i++) markVal(s[i]);
    } else {
#if HDR == 0
      markCell((Cell *)c->slotData);
#endif
      Val *e = elems(c); unsigned n = alen(c);
      for (unsigned i = 0; i < n; i++) markVal(e[i]);
    }
  }
  // sweep: blocks with no marked line are free, blocks with free lines are recyclable
  recyclable = NULL; freeBlocks = NULL; st.blocksUsed = 0;
  for (uint32_t i = 0; i < nblocks; i++) {
    Block *b = &blocks[i];
    unsigned used = 0;
    for (unsigned l = 0; l < LINES; l++) used += (b->line[l] == epoch);
    b->freeLines = LINES - used;
    if (used == 0) { b->next = freeBlocks; freeBlocks = b; }
    else { st.blocksUsed++; if (used < LINES) { b->next = recyclable; recyclable = b; b->queued = 1; } }
  }
  curBlock = NULL; cursor = limit = NULL; ovBlock = NULL; ovCursor = ovLimit = NULL;
  st.freeBytes = st.allocBytes - st.markedBytes;  // what the mark did not reach is dead
  sinceGc = 0;
  uint64_t next = (uint64_t)(st.markedBytes * (GROW - 10) / 10);
  gcThreshold = next > MINHEAP ? next : MINHEAP;
  double ms = now_ms() - t0;
  st.gcMs += ms; if (ms > st.gcMaxMs) st.gcMaxMs = ms;
}
#endif

// A safepoint between the model's top-level operations: no uncounted local names a heap cell.
static uint64_t lastAllocBytes;
INLINE void safepoint(void) {
#if MM == 2
  sinceGc += st.allocBytes - lastAllocBytes; lastAllocBytes = st.allocBytes;
  if (UNLIKELY(sinceGc > gcThreshold)) collect();
#else
  if (zctN) drainZct();
#endif
}

static void mmInit(void) {
  regionInit();
#if MM != 1
  maxblocks = (uint32_t)((12ull << 30) / BLOCK);
  blocks = calloc(maxblocks, sizeof(Block));
#endif
}
static uint64_t footprint(void) {
#if MM == 1
  return st.arenaBytes;
#else
  return (uint64_t)st.blockHigh * BLOCK;
#endif
}
static const char *variantName(void) {
  static char b[64];
  snprintf(b, sizeof b, "VW%d-HDR%d-MM%d-DRC%d", VW, HDR, MM, MM == 2 ? 0 : DRC);
  return b;
}
