// alloc.js as a target backend would compile it (methods inlined, shapes known), with four
// memory-management strategies:
// STRAT 1: idealized RC (80-byte leaf struct, 16-byte values, inline slots, free-list pop).
// STRAT 2: tracing (8-byte values, 4 MB bump nursery copying survivors in keep[] to old space).
// STRAT 3: calibrated SilkJS 176-byte ObjectData cell layout (HeapHeader + ObjectData + ThinList
//          pointing to slotsOverPayload + 8 inline 16-byte slots, shape refcount on alloc/drop,
//          census counter bump, and tested rc==0 && mark==0 drop for objects live across alloc).
// EA=1:    escape analysis: `d.scale(t)` is never allocated; `o.add(...)` is allocated only on
//          the path that stores it (partial escape analysis).
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#ifndef STRAT
#define STRAT 1
#endif
#ifndef EA
#define EA 0
#endif
#define NOINLINE __attribute__((noinline))
#define LIKELY(x) __builtin_expect(!!(x), 1)
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1e3 + t.tv_nsec / 1e6; }
typedef struct Shape { int32_t rc; uint32_t pad; uint64_t version; } Shape;
static Shape S_VEC = {1, 0, 77};

#if STRAT == 1
enum { T_OBJECT = 6, T_F64 = 8, T_UNDEF = 10 };
typedef struct { uint64_t tag; uint64_t pay; } Val;
typedef struct Obj {
  int32_t rc; uint8_t mark, kind, owner, young;
  uint32_t flagsclass, weak;
  Shape *shape;
  struct Obj *next;  // free-list link (the GC list links of a real cell)
  Val slot[3];
} Obj;
static Obj *freelist;
NOINLINE static Obj *refill(void) {
  Obj *block = malloc(sizeof(Obj) * 4096);
  for (int i = 0; i < 4095; i++) block[i].next = &block[i + 1];
  block[4095].next = NULL;
  return block;
}
static inline Obj *alloc(void) {
  Obj *o = freelist;
  if (!LIKELY(o != NULL)) o = refill();
  freelist = o->next;
  o->rc = 0; o->mark = 0; o->kind = 1; o->flagsclass = 1; o->shape = &S_VEC;
  return o;
}
static inline void freeobj(Obj *o) { o->next = freelist; freelist = o; }
static inline void dropIfDead(Obj *o) { if (o->rc == 0) freeobj(o); }  // last use of an uncounted temporary
static inline Obj *vec(double x, double y, double z) {
  Obj *o = alloc();
  o->slot[0].tag = T_F64; memcpy(&o->slot[0].pay, &x, 8);
  o->slot[1].tag = T_F64; memcpy(&o->slot[1].pay, &y, 8);
  o->slot[2].tag = T_F64; memcpy(&o->slot[2].pay, &z, 8);
  return o;
}
static inline double f(Obj *o, int i) { double d; if (!LIKELY((uint8_t)o->slot[i].tag == T_F64)) abort(); memcpy(&d, &o->slot[i].pay, 8); return d; }
static Val keep[1024];
static inline void store(int k, Obj *p) {
  Val old = keep[k];
  p->rc++; keep[k].tag = T_OBJECT; keep[k].pay = (uint64_t)p;
  if ((uint8_t)old.tag == T_OBJECT) { Obj *q = (Obj *)old.pay; if (--q->rc == 0) freeobj(q); }
}
#elif STRAT == 2
typedef uint64_t Val;
#define DOFF (1ull << 49)
typedef struct Obj { Shape *shape; uint64_t hash; Val slot[3]; } Obj;  // 40 bytes
#define NURSERY (4u << 20)
static char *nursery, *top, *limit;
static char *old, *oldtop;
static Val keep[1024];
static long minors, copied;
NOINLINE static void minor(void) {
  // copy what keep[] holds out of the nursery (the only roots here), then reset the nursery
  minors++;
  for (int k = 0; k < 1024; k++) {
    Obj *o = (Obj *)keep[k];
    if (o && (char *)o >= nursery && (char *)o < limit) {
      Obj *c = (Obj *)oldtop; oldtop += sizeof(Obj);
      *c = *o; keep[k] = (Val)c; copied++;
      if (oldtop > old + (64u << 20)) oldtop = old;  // old space recycled (the major collector's job)
    }
  }
  top = nursery;
}
static inline Obj *alloc(void) {
  if (!LIKELY(top + sizeof(Obj) <= limit)) minor();
  Obj *o = (Obj *)top; top += sizeof(Obj);
  o->shape = &S_VEC; o->hash = 0;
  return o;
}
static inline Val dbl(double d) { Val v; memcpy(&v, &d, 8); return v + DOFF; }
static inline double f(Obj *o, int i) { Val v = o->slot[i]; if (!LIKELY(v - DOFF < 0xfffe000000000000ull - DOFF)) abort(); v -= DOFF; double d; memcpy(&d, &v, 8); return d; }
static inline Obj *vec(double x, double y, double z) { Obj *o = alloc(); o->slot[0] = dbl(x); o->slot[1] = dbl(y); o->slot[2] = dbl(z); return o; }
static uint8_t barrier;
static inline void store(int k, Obj *p) { keep[k] = (Val)p; if (barrier) abort(); }
static inline void dropIfDead(Obj *o) { (void)o; }
#elif STRAT == 3
enum { T_OBJECT = 6, T_F64 = 8, T_UNDEF = 10 };
typedef struct { uint64_t tag; uint64_t pay; } Val;
// Real SilkJS plain-object 176-byte cell layout (HeapHeader 8 + ObjectData header 40 + 8 inline 16B slots = 176 B).
typedef struct Obj {
  int32_t rc; uint8_t mark, kind, owner, young;   // +0x00 HeapHeader (8 B)
  uint32_t flagsclass, weak;                      // +0x08 (8 B)
  Shape *shape;                                   // +0x10 (8 B)
  Val *slotData; uint32_t slotCount, slotMeta;    // +0x18 ThinList (16 B)
  uint64_t payloadTag;                            // +0x28 PAYLOAD_TAG_BYTES (8 B)
  Val slot[8];                                    // +0x30 slotsOverPayload (128 B)
} Obj;
_Static_assert(sizeof(Obj) == 176, "STRAT=3 must match 176-byte SilkJS Vector cell");
static Obj *freelist;
static uint64_t census_objects_allocated;
NOINLINE static Obj *refill(void) {
  Obj *block = malloc(sizeof(Obj) * 4096);
  for (int i = 0; i < 4095; i++) *(Obj **)&block[i] = &block[i + 1];
  *(Obj **)&block[4095] = NULL;
  return block;
}
static inline Obj *alloc(void) {
  Obj *o = freelist;
  if (!LIKELY(o != NULL)) o = refill();
  freelist = *(Obj **)o;
  o->rc = 0; o->mark = 0; o->kind = 1; o->owner = 2; o->young = 1;
  o->flagsclass = 1; o->weak = 0;
  o->shape = &S_VEC; S_VEC.rc++;
  o->slotData = o->slot; o->slotCount = 3; o->slotMeta = 8;
  o->payloadTag = 0;
  census_objects_allocated++;
  return o;
}
static inline void freeobj(Obj *o) {
  S_VEC.rc--;
  *(Obj **)o = freelist;
  freelist = o;
}
static inline void dropIfDead(Obj *o) {
  if (o->rc == 0 && o->mark == 0) freeobj(o);
}
static inline Obj *vec(double x, double y, double z) {
  Obj *o = alloc();
  o->slot[0].tag = T_F64; memcpy(&o->slot[0].pay, &x, 8);
  o->slot[1].tag = T_F64; memcpy(&o->slot[1].pay, &y, 8);
  o->slot[2].tag = T_F64; memcpy(&o->slot[2].pay, &z, 8);
  return o;
}
static inline double f(Obj *o, int i) { double d; if (!LIKELY((uint8_t)o->slot[i].tag == T_F64)) abort(); memcpy(&d, &o->slot[i].pay, 8); return d; }
static Val keep[1024];
static inline void store(int k, Obj *p) {
  Val old = keep[k];
  p->rc++; keep[k].tag = T_OBJECT; keep[k].pay = (uint64_t)p;
  if ((uint8_t)old.tag == T_OBJECT) { Obj *q = (Obj *)old.pay; if (--q->rc == 0 && q->mark == 0) freeobj(q); }
}
#else
#error "Unknown STRAT: expected 1 (RC 80B), 2 (tracing), or 3 (SilkJS 176B RC)"
#endif

NOINLINE static double kernel(long n) {
  Obj *o = vec(1.5, 2.5, 3.5), *d = vec(0.25, -0.5, 0.75), *nrm = vec(0.1, 0.2, 0.3);
#if STRAT == 2
  { Obj *c = (Obj *)malloc(3 * sizeof(Obj)); c[0] = *o; c[1] = *d; c[2] = *nrm; o = &c[0]; d = &c[1]; nrm = &c[2]; }  // the loop's roots, already old
#endif
#if STRAT == 1 || STRAT == 3
  o->rc = d->rc = nrm->rc = 1;
#endif
  double acc = 0;
  for (long i = 0; i < n; i++) {
    double t = i * 0.001;
    // shapes of o, d, nrm are checked once before the loop (they are loop invariant)
#if EA
    double sx = f(d, 0) * t, sy = f(d, 1) * t, sz = f(d, 2) * t;
    double px = f(o, 0) + sx, py = f(o, 1) + sy, pz = f(o, 2) + sz;
    acc += px * f(nrm, 0) + py * f(nrm, 1) + pz * f(nrm, 2);
    if ((i & 7) == 0) store((i >> 3) & 1023, vec(px, py, pz));
#else
    Obj *s = vec(f(d, 0) * t, f(d, 1) * t, f(d, 2) * t);
    Obj *p = vec(f(o, 0) + f(s, 0), f(o, 1) + f(s, 1), f(o, 2) + f(s, 2));
    dropIfDead(s);
    acc += f(p, 0) * f(nrm, 0) + f(p, 1) * f(nrm, 1) + f(p, 2) * f(nrm, 2);
    if ((i & 7) == 0) store((i >> 3) & 1023, p);
    dropIfDead(p);
#endif
  }
  return acc;
}
int main(void) {
#if STRAT == 2
  nursery = top = malloc(NURSERY); limit = nursery + NURSERY; old = oldtop = malloc(64u << 20);
  memset(nursery, 0, NURSERY); memset(old, 0, 64u << 20);
#endif
  kernel(100000);
  double best = 1e9, r = 0;
  for (int round = 0; round < 5; round++) {
    double s = now(); r = kernel(2000000); double e = now() - s; if (e < best) best = e;
  }
  printf("alloc %.3f ns/iteration (result %.17g)\n", best * 1e6 / 2000000, r);
#if STRAT == 2
  fprintf(stderr, "minors %ld copied %ld\n", minors, copied);
#endif
  return 0;
}
