// am3 and lin_solve as a target backend would compile them over three element layouts.
// ELEM 1: today's arrays: 16-byte values {tag, payload}, tag tested on every read, stores write
//         tag and payload (the old value is an int or double: no count to drop when the kind
//         is known; KINDCHK=1 tests the old tag instead, as a generic store must).
// ELEM 2: 8-byte boxed values (JSC style): ints tagged in the high bits, doubles offset by 2^49.
// ELEM 3: raw elements kinds: int32 elements / unboxed double elements (V8's PACKED_DOUBLE).
// The array object, its shape, class and bounds are tested once per call (hoisted), as V8 does.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#ifndef ELEM
#define ELEM 1
#endif
#ifndef KINDCHK
#define KINDCHK 0
#endif
#define NOINLINE __attribute__((noinline))
#define LIKELY(x) __builtin_expect(!!(x), 1)
NOINLINE static void deopt(int s) { fprintf(stderr, "deopt %d\n", s); exit(3); }
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1e3 + t.tv_nsec / 1e6; }

#if ELEM == 1
enum { T_INT = 7, T_F64 = 8 };
typedef struct { uint64_t tag; uint64_t pay; } Val;
static inline int32_t rdi(Val *a, int i) { if (!LIKELY((uint8_t)a[i].tag == T_INT)) deopt(1); return (int32_t)a[i].pay; }
static inline void wri(Val *a, int i, int32_t x) { if (KINDCHK && (uint8_t)a[i].tag <= 6) deopt(2); a[i].tag = T_INT; a[i].pay = (uint32_t)x; }
static inline double rdd(Val *a, int i) {
  uint8_t t = (uint8_t)a[i].tag; double d;
  if (LIKELY(t == T_F64)) { memcpy(&d, &a[i].pay, 8); return d; }
  if (t == T_INT) return (double)(int32_t)a[i].pay;
  deopt(3); return 0;
}
static inline void wrd(Val *a, int i, double d) { if (KINDCHK && (uint8_t)a[i].tag <= 6) deopt(4); a[i].tag = T_F64; memcpy(&a[i].pay, &d, 8); }
#elif ELEM == 2
typedef uint64_t Val;
#define TAG_INT 0xfffe000000000000ull
#define DOFF (1ull << 49)
static inline int32_t rdi(Val *a, int i) { Val v = a[i]; if (!LIKELY(v >= TAG_INT)) deopt(1); return (int32_t)v; }
static inline void wri(Val *a, int i, int32_t x) { a[i] = TAG_INT | (uint32_t)x; }
static inline double rdd(Val *a, int i) {
  Val v = a[i]; double d;
  if (LIKELY(v - DOFF < TAG_INT - DOFF)) { v -= DOFF; memcpy(&d, &v, 8); return d; }
  if (v >= TAG_INT) return (double)(int32_t)v;
  deopt(3); return 0;
}
static inline void wrd(Val *a, int i, double d) { Val v; memcpy(&v, &d, 8); a[i] = v + DOFF; }
#else
typedef union { int32_t i; double d; } Val;
#endif

#if ELEM == 3
typedef int32_t IE; typedef double DE;
#define RDI(a, i) ((a)[i])
#define WRI(a, i, x) ((a)[i] = (x))
#define RDD(a, i) ((a)[i])
#define WRD(a, i, x) ((a)[i] = (x))
#define INIT_I(a, i, x) ((a)[i] = (x))
#define INIT_D(a, i, x) ((a)[i] = (x))
#else
typedef Val IE; typedef Val DE;
#define RDI(a, i) rdi(a, i)
#define WRI(a, i, x) wri(a, i, x)
#define RDD(a, i) rdd(a, i)
#define WRD(a, i, x) wrd(a, i, x)
#if ELEM == 1
static inline void init_i(Val *a, int i, int32_t x) { a[i].tag = T_INT; a[i].pay = (uint32_t)x; }
static inline void init_d(Val *a, int i, double d) { a[i].tag = T_F64; memcpy(&a[i].pay, &d, 8); }
#define INIT_I(a, i, x) init_i(a, i, x)
#define INIT_D(a, i, x) init_d(a, i, x)
#else
#define INIT_I(a, i, x) wri(a, i, x)
#define INIT_D(a, i, x) wrd(a, i, x)
#endif
#endif

// int32 arithmetic with the overflow checks the JIT keeps (V8 keeps them too)
static inline int32_t mul(int32_t a, int32_t b) { int32_t r; if (__builtin_mul_overflow(a, b, &r)) deopt(10); return r; }
static inline int32_t add(int32_t a, int32_t b) { int32_t r; if (__builtin_add_overflow(a, b, &r)) deopt(11); return r; }

NOINLINE static int32_t am3(IE *this_array, int i, int32_t x, IE *w_array, int j, int32_t c, int n, int tlen, int wlen) {
  // hoisted: the arrays' bounds for the whole loop (i + n <= tlen, j + n <= wlen)
  if (!LIKELY(i >= 0 && i + n <= tlen && j >= 0 && j + n <= wlen)) deopt(20);
  int32_t xl = x & 0x3fff, xh = x >> 14;
  while (--n >= 0) {
    int32_t l = RDI(this_array, i) & 0x3fff;
    int32_t h = RDI(this_array, i) >> 14; i++;
    int32_t m = add(mul(xh, l), mul(h, xl));
    l = add(add(add(mul(xl, l), (m & 0x3fff) << 14), RDI(w_array, j)), c);
    c = add(add(l >> 28, m >> 14), mul(xh, h));
    WRI(w_array, j, l & 0xfffffff); j++;
  }
  return c;
}
#define W 128
#define H 128
#define RS (W + 2)
NOINLINE static void lin_solve(DE *x, DE *x0, double a, double c, int size) {
  if (!LIKELY(size >= (H + 2) * RS)) deopt(30);  // hoisted bounds
  double invC = 1 / c;
  for (int k = 0; k < 20; k++)
    for (int j = 1; j <= H; j++) {
      int lastRow = (j - 1) * RS, currentRow = j * RS, nextRow = (j + 1) * RS;
      double lastX = RDD(x, currentRow);
      ++currentRow;
      for (int i = 1; i <= W; i++) {
        double v = (RDD(x0, currentRow) + a * (lastX + RDD(x, currentRow + 1) + RDD(x, lastRow + 1) + RDD(x, nextRow + 1))) * invC;
        WRD(x, currentRow, v); lastX = v;
        ++currentRow; ++lastRow; ++nextRow;
      }
    }
}
int main(void) {
  IE *t = calloc(37, sizeof(IE)), *w = calloc(74, sizeof(IE));
  for (int i = 0; i < 37; i++) INIT_I(t, i, (i * 7919 + 13) & 0xfffffff);
  for (int i = 0; i < 74; i++) INIT_I(w, i, (i * 7919 + 13) & 0xfffffff);
  int reps = 20000; double best = 1e9; int32_t c = 0;
  for (int round = 0; round < 5; round++) {
    double s = now();
    for (int r = 0; r < reps; r++) for (int i = 0; i < 37; i++) c = am3(t, 0, RDI(t, i), w, i, c & 0xfffffff, 37, 37, 74) & 0xffff;
    double e = now() - s; if (e < best) best = e;
  }
  printf("am3 %.3f ns/inner-iteration (result %d)\n", best * 1e6 / (reps * 37.0 * 37), c);
  int size = (W + 2) * (H + 2);
  DE *x = calloc(size, sizeof(DE)), *x0 = calloc(size, sizeof(DE));
  for (int i = 0; i < size; i++) { INIT_D(x, i, 0.5 + i * 1e-4); INIT_D(x0, i, 0.25 + i * 2e-4); }
  best = 1e9; reps = 40;
  for (int round = 0; round < 5; round++) {
    double s = now();
    for (int r = 0; r < reps; r++) lin_solve(x, x0, 0.1, 1.4, size);
    double e = now() - s; if (e < best) best = e;
  }
  printf("lin_solve %.3f ns/inner-iteration (result %.16g)\n", best * 1e6 / (reps * 20.0 * W * H), RDD(x, size >> 1));
  return 0;
}
