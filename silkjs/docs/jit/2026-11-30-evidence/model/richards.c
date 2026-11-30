// Richards, hand-compiled the way a target optimizing JIT would compile it, over a chosen heap
// layout. Every property access is a dynamic access: a guard on the object's shape (once per
// object per inlined method body, as check elimination inside one body would leave it), a
// guard on the value's type where the field is not known, and a load from the object's slots.
// Polymorphic calls (task.run) are a guarded chain over the receiver's shape with each target
// inlined, as V8 and our optimizer do. Small methods are inlined; deopt paths are never taken.
//
// LAYOUT 1: today's engine. 16-byte values {tag word, payload}. Objects: HeapHeader, ObjectData
//   with a shape pointer and an out-of-line slot list. Guard: shape->version == immediate.
//   Counts: a store into the heap retains the new value and releases the old one (deferred RC:
//   locals and registers hold no count). INLINE=1 puts the slots inside the object.
// LAYOUT 2: target. 8-byte JSC-style boxed values (pointer raw, int32 with a high tag), inline
//   slots, guard: shape pointer == immediate, a generational write barrier on pointer stores.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef LAYOUT
#define LAYOUT 1
#endif
#ifndef INLINE
#define INLINE 0
#endif
#ifndef SHAPEPTR
#define SHAPEPTR 0
#endif

#define NOINLINE __attribute__((noinline))
#define LIKELY(x) __builtin_expect(!!(x), 1)
NOINLINE static void deopt(int site) { fprintf(stderr, "deopt %d\n", site); exit(3); }

enum { ID_IDLE, ID_WORKER, ID_HANDLER_A, ID_HANDLER_B, ID_DEVICE_A, ID_DEVICE_B, NUMBER_OF_IDS };
enum { KIND_DEVICE, KIND_WORK };
#define STATE_RUNNING 0
#define STATE_RUNNABLE 1
#define STATE_SUSPENDED 2
#define STATE_HELD 4
#define STATE_SUSPENDED_RUNNABLE 3
#define STATE_NOT_HELD (~4)
#define DATA_SIZE 4
#define COUNT 1000

typedef struct Shape {
  int32_t rc; uint8_t mark, kind, owner, young;
  uint64_t pad[7];
  uint64_t version;
} Shape;

// shape versions (immediates in the code)
enum { V_SCHED = 101, V_TCB, V_IDLE, V_DEVICE, V_WORKER, V_HANDLER, V_PACKET, V_ARRAY };
static Shape S_SCHED = {.version = V_SCHED}, S_TCB = {.version = V_TCB}, S_IDLE = {.version = V_IDLE},
  S_DEVICE = {.version = V_DEVICE}, S_WORKER = {.version = V_WORKER}, S_HANDLER = {.version = V_HANDLER},
  S_PACKET = {.version = V_PACKET}, S_ARRAY = {.version = V_ARRAY};

#if LAYOUT == 1
// ---------------------------------------------------------------- 16-byte values
enum { T_OBJECT = 6, T_INT = 7, T_NULL = 9, T_UNDEF = 10 };  // tags: heap tags <= 6
typedef struct { uint64_t tag; uint64_t pay; } Val;
typedef struct Obj {
  int32_t rc; uint8_t mark, kind, owner, young;  // HeapHeader
  uint32_t flagsclass; uint32_t weak;            // +8
  Shape *shape;                                  // +0x10
  Val *slots;                                    // +0x18 (out of line)
  uint64_t slotcount;                            // +0x20
  uint64_t pad;                                  // +0x28
  Val *values;                                   // +0x30 array elements
  uint32_t count;                                // +0x38
#if INLINE
  Val inl[8];
#endif
} Obj;
#if INLINE
#define SLOTS(o) ((o)->inl)
#else
#define SLOTS(o) ((o)->slots)
#endif
#if SHAPEPTR
#define CHECK(o, S, site) do { if (!LIKELY((o)->shape == &S)) deopt(site); } while (0)
#else
#define CHECK(o, S, site) do { if (!LIKELY((o)->shape->version == V_##S)) deopt(site); } while (0)
#endif
#define V_S_SCHED V_SCHED
#define V_S_TCB V_TCB
#define V_S_IDLE V_IDLE
#define V_S_DEVICE V_DEVICE
#define V_S_WORKER V_WORKER
#define V_S_HANDLER V_HANDLER
#define V_S_PACKET V_PACKET
#define V_S_ARRAY V_ARRAY
// a field known to hold an int (guard the tag, take the payload)
static inline int32_t gint(Obj *o, int i, int site) { Val *v = &SLOTS(o)[i]; if (!LIKELY((uint8_t)v->tag == T_INT)) deopt(site); return (int32_t)v->pay; }
// a field that holds an object or null
static inline Obj *gobj(Obj *o, int i, int site) {
  Val *v = &SLOTS(o)[i]; uint8_t t = (uint8_t)v->tag;
  if (t == T_OBJECT) return (Obj *)v->pay;
  if (!LIKELY(t == T_NULL)) deopt(site);
  return NULL;
}
#ifndef NORC
#define NORC 0
#endif
static inline void retainv(Val v) { if ((uint8_t)v.tag <= 6) ((Obj *)v.pay)->rc++; }
NOINLINE static void lastRelease(Obj *o) { o->rc = 0; /* would queue for the drain */ }
static inline void releasev(Val v) { if (NORC) return; if ((uint8_t)v.tag <= 6) { if (--((Obj *)v.pay)->rc <= 0) lastRelease((Obj *)v.pay); } }
// stores: an int replaces the old value (which may be a heap reference: release it)
static inline void sint(Obj *o, int i, int32_t x) { Val *v = &SLOTS(o)[i]; Val old = *v; v->tag = T_INT; v->pay = (uint32_t)x; releasev(old); }
static inline void sobj(Obj *o, int i, Obj *p) {
  Val *v = &SLOTS(o)[i]; Val old = *v;
  if (p) { if (!NORC) p->rc++; v->tag = T_OBJECT; v->pay = (uint64_t)p; } else { v->tag = T_NULL; v->pay = 0; }
  releasev(old);
}
static inline Obj *elemobj(Obj *a, uint32_t i, int site) {
  if (!LIKELY((a->flagsclass & 0xffff0010) == 0x20010)) deopt(site);
  if (!LIKELY(i < a->count)) deopt(site);
  Val *v = &a->values[i]; uint8_t t = (uint8_t)v->tag;
  if (t == T_OBJECT) return (Obj *)v->pay;
  if (!LIKELY(t == T_NULL || t == T_UNDEF)) deopt(site);
  return NULL;
}
static inline int32_t elemint(Obj *a, uint32_t i, int site) {
  if (!LIKELY((a->flagsclass & 0xffff0010) == 0x20010)) deopt(site);
  if (!LIKELY(i < a->count)) deopt(site);
  Val *v = &a->values[i]; if (!LIKELY((uint8_t)v->tag == T_INT)) deopt(site);
  return (int32_t)v->pay;
}
static inline void setelemint(Obj *a, uint32_t i, int32_t x, int site) {
  if (!LIKELY((a->flagsclass & 0xffff0010) == 0x20010)) deopt(site);
  if (!LIKELY(i < a->count)) deopt(site);
  Val *v = &a->values[i]; Val old = *v; v->tag = T_INT; v->pay = (uint32_t)x; releasev(old);
}
static inline void setelemobj(Obj *a, uint32_t i, Obj *p, int site) {
  if (!LIKELY((a->flagsclass & 0xffff0010) == 0x20010)) deopt(site);
  if (!LIKELY(i < a->count)) deopt(site);
  Val *v = &a->values[i]; Val old = *v; if (!NORC) p->rc++; v->tag = T_OBJECT; v->pay = (uint64_t)p; releasev(old);
}
static Obj *newobj(Shape *s, int n) {
  Obj *o = calloc(1, sizeof(Obj)); o->rc = 1; o->shape = s; o->flagsclass = 1;
  o->slots = calloc(n, sizeof(Val)); o->slotcount = n;
  for (int i = 0; i < n; i++) { SLOTS(o)[i].tag = T_UNDEF; }
  return o;
}
static Obj *newarr(int n) {
  Obj *o = calloc(1, sizeof(Obj)); o->rc = 1; o->shape = &S_ARRAY; o->flagsclass = 0x20010;
  o->values = calloc(n, sizeof(Val)); o->count = n;
  for (int i = 0; i < n; i++) o->values[i].tag = T_UNDEF;
  return o;
}
#else
// ---------------------------------------------------------------- 8-byte boxed values
// JSC style: a pointer is itself (high 16 bits zero), an int32 is TAG_INT | (uint32)x, null is 2.
typedef uint64_t Val;
#define TAG_INT 0xfffe000000000000ull
#define V_NULL 2ull
#define V_UNDEF 10ull
typedef struct Obj {
  Shape *shape;
  uint32_t flagsclass; uint32_t length;  // arrays: elements kind / length
  Val *elems;
  Val inl[8];
} Obj;
#define SLOTS(o) ((o)->inl)
#define CHECK(o, S, site) do { if (!LIKELY((o)->shape == &S)) deopt(site); } while (0)
static uint8_t page_flags;  // the barrier's flag (never set: no old->young store is slow here)
static inline int32_t gint(Obj *o, int i, int site) { Val v = SLOTS(o)[i]; if (!LIKELY(v >= TAG_INT)) deopt(site); return (int32_t)v; }
static inline Obj *gobj(Obj *o, int i, int site) {
  Val v = SLOTS(o)[i];
  if (v == V_NULL) return NULL;
  if (!LIKELY((v & 0xffff000000000003ull) == 0)) deopt(site);
  return (Obj *)v;
}
static inline void sint(Obj *o, int i, int32_t x) { SLOTS(o)[i] = TAG_INT | (uint32_t)x; }
NOINLINE static void barrierSlow(Obj *o) { (void)o; }
static inline void sobj(Obj *o, int i, Obj *p) {
  SLOTS(o)[i] = p ? (Val)p : V_NULL;
  if (p && page_flags) barrierSlow(o);
}
static inline Obj *elemobj(Obj *a, uint32_t i, int site) {
  if (!LIKELY(i < a->length)) deopt(site);
  Val v = a->elems[i];
  if (v == V_NULL || v == V_UNDEF) return NULL;
  if (!LIKELY((v & 0xffff000000000003ull) == 0)) deopt(site);
  return (Obj *)v;
}
static inline int32_t elemint(Obj *a, uint32_t i, int site) {
  if (!LIKELY(i < a->length)) deopt(site);
  Val v = a->elems[i]; if (!LIKELY(v >= TAG_INT)) deopt(site); return (int32_t)v;
}
static inline void setelemint(Obj *a, uint32_t i, int32_t x, int site) { if (!LIKELY(i < a->length)) deopt(site); a->elems[i] = TAG_INT | (uint32_t)x; }
static inline void setelemobj(Obj *a, uint32_t i, Obj *p, int site) { if (!LIKELY(i < a->length)) deopt(site); a->elems[i] = (Val)p; if (page_flags) barrierSlow(a); }
static Obj *newobj(Shape *s, int n) { Obj *o = calloc(1, sizeof(Obj)); o->shape = s; for (int i = 0; i < n; i++) o->inl[i] = V_UNDEF; return o; }
static Obj *newarr(int n) { Obj *o = calloc(1, sizeof(Obj)); o->shape = &S_ARRAY; o->length = n; o->elems = calloc(n, sizeof(Val)); for (int i = 0; i < n; i++) o->elems[i] = V_UNDEF; return o; }
#endif

// slot numbers
enum { SC_QUEUECOUNT, SC_HOLDCOUNT, SC_BLOCKS, SC_LIST, SC_CURRENTTCB, SC_CURRENTID };
enum { T_LINK, T_ID, T_PRIORITY, T_QUEUE, T_TASK, T_STATE };
enum { TK_SCHEDULER, TK_V1, TK_V2 };  // IdleTask: scheduler, v1, count (count at TK_V2)
enum { P_LINK, P_ID, P_KIND, P_A1, P_A2 };

static Obj *newPacket(Obj *link, int id, int kind) {
  Obj *p = newobj(&S_PACKET, 5);
  sobj(p, P_LINK, link); sint(p, P_ID, id); sint(p, P_KIND, kind); sint(p, P_A1, 0);
  sobj(p, P_A2, newarr(DATA_SIZE));
  return p;
}
static void addTask(Obj *s, int id, int priority, Obj *queue, Obj *task) {
  Obj *t = newobj(&S_TCB, 6);
  sobj(t, T_LINK, gobj(s, SC_LIST, 1)); sint(t, T_ID, id); sint(t, T_PRIORITY, priority);
  sobj(t, T_QUEUE, queue); sobj(t, T_TASK, task);
  sint(t, T_STATE, queue == NULL ? STATE_SUSPENDED : STATE_SUSPENDED_RUNNABLE);
  sobj(s, SC_CURRENTTCB, t); sobj(s, SC_LIST, t);
  setelemobj(gobj(s, SC_BLOCKS, 2), id, t, 3);
}
static Obj *newTask(Shape *S, Obj *sched, int n) { Obj *t = newobj(S, n); sobj(t, TK_SCHEDULER, sched); return t; }

// ---- inlined scheduler methods (bodies check `this` once)
static inline Obj *packetAddTo(Obj *p, Obj *queue) {
  CHECK(p, S_PACKET, 10);
  sobj(p, P_LINK, NULL);
  if (queue == NULL) return p;
  Obj *next = queue, *peek;
  for (;;) { CHECK(next, S_PACKET, 11); peek = gobj(next, P_LINK, 12); if (peek == NULL) break; next = peek; }
  sobj(next, P_LINK, p);
  return queue;
}
static inline Obj *schedRelease(Obj *s, int id) {
  CHECK(s, S_SCHED, 20);
  Obj *tcb = elemobj(gobj(s, SC_BLOCKS, 21), id, 22);
  if (tcb == NULL) return tcb;
  CHECK(tcb, S_TCB, 23);
  sint(tcb, T_STATE, gint(tcb, T_STATE, 24) & STATE_NOT_HELD);
  Obj *cur = gobj(s, SC_CURRENTTCB, 25); CHECK(cur, S_TCB, 26);
  if (gint(tcb, T_PRIORITY, 27) > gint(cur, T_PRIORITY, 28)) return tcb;
  return cur;
}
static inline Obj *schedHoldCurrent(Obj *s) {
  CHECK(s, S_SCHED, 30);
  sint(s, SC_HOLDCOUNT, gint(s, SC_HOLDCOUNT, 31) + 1);
  Obj *cur = gobj(s, SC_CURRENTTCB, 32); CHECK(cur, S_TCB, 33);
  sint(cur, T_STATE, gint(cur, T_STATE, 34) | STATE_HELD);
  return gobj(cur, T_LINK, 35);
}
static inline Obj *schedSuspendCurrent(Obj *s) {
  CHECK(s, S_SCHED, 40);
  Obj *cur = gobj(s, SC_CURRENTTCB, 41); CHECK(cur, S_TCB, 42);
  sint(cur, T_STATE, gint(cur, T_STATE, 43) | STATE_SUSPENDED);
  return cur;
}
static inline Obj *checkPriorityAdd(Obj *t, Obj *task, Obj *packet) {
  CHECK(t, S_TCB, 50);
  if (gobj(t, T_QUEUE, 51) == NULL) {
    sobj(t, T_QUEUE, packet);
    sint(t, T_STATE, gint(t, T_STATE, 52) | STATE_RUNNABLE);
    CHECK(task, S_TCB, 53);
    if (gint(t, T_PRIORITY, 54) > gint(task, T_PRIORITY, 55)) return t;
  } else {
    sobj(t, T_QUEUE, packetAddTo(packet, gobj(t, T_QUEUE, 56)));
  }
  return task;
}
static inline Obj *schedQueue(Obj *s, Obj *packet) {
  CHECK(s, S_SCHED, 60); CHECK(packet, S_PACKET, 61);
  Obj *t = elemobj(gobj(s, SC_BLOCKS, 62), gint(packet, P_ID, 63), 64);
  if (t == NULL) return t;
  sint(s, SC_QUEUECOUNT, gint(s, SC_QUEUECOUNT, 65) + 1);
  sobj(packet, P_LINK, NULL);
  sint(packet, P_ID, gint(s, SC_CURRENTID, 66));
  return checkPriorityAdd(t, gobj(s, SC_CURRENTTCB, 67), packet);
}

// ---- the four task bodies, inlined behind the guarded chain
static inline Obj *idleRun(Obj *t, Obj *packet) {
  (void)packet;
  int c = gint(t, TK_V2, 70) - 1; sint(t, TK_V2, c);
  Obj *s = gobj(t, TK_SCHEDULER, 71);
  if (c == 0) return schedHoldCurrent(s);
  int v1 = gint(t, TK_V1, 72);
  if ((v1 & 1) == 0) { sint(t, TK_V1, v1 >> 1); return schedRelease(s, ID_DEVICE_A); }
  sint(t, TK_V1, (v1 >> 1) ^ 0xD008); return schedRelease(s, ID_DEVICE_B);
}
static inline Obj *deviceRun(Obj *t, Obj *packet) {
  Obj *s = gobj(t, TK_SCHEDULER, 80);
  if (packet == NULL) {
    Obj *v = gobj(t, TK_V1, 81);
    if (v == NULL) return schedSuspendCurrent(s);
    sobj(t, TK_V1, NULL);
    return schedQueue(s, v);
  }
  sobj(t, TK_V1, packet);
  return schedHoldCurrent(s);
}
static inline Obj *workerRun(Obj *t, Obj *packet) {
  Obj *s = gobj(t, TK_SCHEDULER, 90);
  if (packet == NULL) return schedSuspendCurrent(s);
  int v1 = gint(t, TK_V1, 91) == ID_HANDLER_A ? ID_HANDLER_B : ID_HANDLER_A;
  sint(t, TK_V1, v1);
  CHECK(packet, S_PACKET, 92);
  sint(packet, P_ID, v1); sint(packet, P_A1, 0);
  Obj *a2 = gobj(packet, P_A2, 93);
  for (int i = 0; i < DATA_SIZE; i++) {
    int v2 = gint(t, TK_V2, 94) + 1;
    if (v2 > 26) v2 = 1;
    sint(t, TK_V2, v2);
    setelemint(a2, i, v2, 95);
  }
  return schedQueue(s, packet);
}
static inline Obj *handlerRun(Obj *t, Obj *packet) {
  Obj *s = gobj(t, TK_SCHEDULER, 100);
  if (packet != NULL) {
    CHECK(packet, S_PACKET, 101);
    if (gint(packet, P_KIND, 102) == KIND_WORK) sobj(t, TK_V1, packetAddTo(packet, gobj(t, TK_V1, 103)));
    else sobj(t, TK_V2, packetAddTo(packet, gobj(t, TK_V2, 104)));
  }
  Obj *v1 = gobj(t, TK_V1, 105);
  if (v1 != NULL) {
    CHECK(v1, S_PACKET, 106);
    int count = gint(v1, P_A1, 107);
    if (count < DATA_SIZE) {
      Obj *v2 = gobj(t, TK_V2, 108);
      if (v2 != NULL) {
        CHECK(v2, S_PACKET, 109);
        sobj(t, TK_V2, gobj(v2, P_LINK, 110));
        sint(v2, P_A1, elemint(gobj(v1, P_A2, 111), count, 112));
        sint(v1, P_A1, count + 1);
        return schedQueue(s, v2);
      }
    } else {
      sobj(t, TK_V1, gobj(v1, P_LINK, 113));
      return schedQueue(s, v1);
    }
  }
  return schedSuspendCurrent(s);
}
static inline Obj *tcbRun(Obj *tcb) {
  CHECK(tcb, S_TCB, 120);
  Obj *packet;
  if (gint(tcb, T_STATE, 121) == STATE_SUSPENDED_RUNNABLE) {
    packet = gobj(tcb, T_QUEUE, 122);
    CHECK(packet, S_PACKET, 123);
    Obj *q = gobj(packet, P_LINK, 124);
    sobj(tcb, T_QUEUE, q);
    sint(tcb, T_STATE, q == NULL ? STATE_RUNNING : STATE_RUNNABLE);
  } else packet = NULL;
  Obj *task = gobj(tcb, T_TASK, 125);
  // guarded chain over the receiver's shape, each target inlined
#if LAYOUT == 1 && !SHAPEPTR
  uint64_t v = task->shape->version;
  if (v == V_WORKER) return workerRun(task, packet);
  if (v == V_HANDLER) return handlerRun(task, packet);
  if (v == V_DEVICE) return deviceRun(task, packet);
  if (v == V_IDLE) return idleRun(task, packet);
#else
  Shape *sh = task->shape;
  if (sh == &S_WORKER) return workerRun(task, packet);
  if (sh == &S_HANDLER) return handlerRun(task, packet);
  if (sh == &S_DEVICE) return deviceRun(task, packet);
  if (sh == &S_IDLE) return idleRun(task, packet);
#endif
  deopt(126); return NULL;
}
NOINLINE static void schedule(Obj *s) {
  CHECK(s, S_SCHED, 130);
  sobj(s, SC_CURRENTTCB, gobj(s, SC_LIST, 131));
  for (;;) {
    CHECK(s, S_SCHED, 132);  // after the inlined bodies' stores the shape is still known; kept as a re-check
    Obj *cur = gobj(s, SC_CURRENTTCB, 133);
    if (cur == NULL) break;
    CHECK(cur, S_TCB, 134);
    int st = gint(cur, T_STATE, 135);
    if ((st & STATE_HELD) != 0 || st == STATE_SUSPENDED) {
      sobj(s, SC_CURRENTTCB, gobj(cur, T_LINK, 136));
    } else {
      sint(s, SC_CURRENTID, gint(cur, T_ID, 137));
      sobj(s, SC_CURRENTTCB, tcbRun(cur));
    }
  }
}
NOINLINE static void runRichards(void) {
  Obj *s = newobj(&S_SCHED, 6);
  sint(s, SC_QUEUECOUNT, 0); sint(s, SC_HOLDCOUNT, 0); sobj(s, SC_BLOCKS, newarr(NUMBER_OF_IDS));
  sobj(s, SC_LIST, NULL); sobj(s, SC_CURRENTTCB, NULL); sint(s, SC_CURRENTID, 0);
  Obj *idle = newTask(&S_IDLE, s, 3); sint(idle, TK_V1, 1); sint(idle, TK_V2, COUNT);
  addTask(s, ID_IDLE, 0, NULL, idle);
  sint(gobj(s, SC_CURRENTTCB, 0), T_STATE, STATE_RUNNING);
  Obj *q = newPacket(NULL, ID_WORKER, KIND_WORK); q = newPacket(q, ID_WORKER, KIND_WORK);
  Obj *w = newTask(&S_WORKER, s, 3); sint(w, TK_V1, ID_HANDLER_A); sint(w, TK_V2, 0);
  addTask(s, ID_WORKER, 1000, q, w);
  q = newPacket(NULL, ID_DEVICE_A, KIND_DEVICE); q = newPacket(q, ID_DEVICE_A, KIND_DEVICE); q = newPacket(q, ID_DEVICE_A, KIND_DEVICE);
  Obj *h = newTask(&S_HANDLER, s, 3); sobj(h, TK_V1, NULL); sobj(h, TK_V2, NULL);
  addTask(s, ID_HANDLER_A, 2000, q, h);
  q = newPacket(NULL, ID_DEVICE_B, KIND_DEVICE); q = newPacket(q, ID_DEVICE_B, KIND_DEVICE); q = newPacket(q, ID_DEVICE_B, KIND_DEVICE);
  h = newTask(&S_HANDLER, s, 3); sobj(h, TK_V1, NULL); sobj(h, TK_V2, NULL);
  addTask(s, ID_HANDLER_B, 3000, q, h);
  Obj *d = newTask(&S_DEVICE, s, 2); sobj(d, TK_V1, NULL); addTask(s, ID_DEVICE_A, 4000, NULL, d);
  d = newTask(&S_DEVICE, s, 2); sobj(d, TK_V1, NULL); addTask(s, ID_DEVICE_B, 5000, NULL, d);
  schedule(s);
  if (gint(s, SC_QUEUECOUNT, 0) != 2322 || gint(s, SC_HOLDCOUNT, 0) != 928) { fprintf(stderr, "wrong %d %d\n", gint(s, SC_QUEUECOUNT, 0), gint(s, SC_HOLDCOUNT, 0)); exit(2); }
}
#include <time.h>
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1e3 + t.tv_nsec / 1e6; }
int main(int argc, char **argv) {
  int runs = argc > 1 ? atoi(argv[1]) : 400;
  double t0 = now();
  for (int k = 0; k < runs; k++) runRichards();
  double t1 = now();
  printf("Richards done %.2f ms for %d runs (%.4f ms/run)\n", t1 - t0, runs, (t1 - t0) / runs);
  return 0;
}
