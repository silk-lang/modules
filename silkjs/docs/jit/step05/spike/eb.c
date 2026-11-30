// EarleyBoyer-style allocation: Boyer's term rewriting (modules/jit/prof/bench/fixed/x20-earley-boyer.js,
// nboyer) as a target JIT would compile it, over the memory-management variants of mm.h. Synthetic:
// it does not rewrite real lemmas, it reproduces what nboyer does to the heap, measured on node 22
// (sc_Pair counted, heap read after each run with --expose-gc):
//   - 256,604 sc_Pair cells (two fields, car and cdr) per run, 40 runs, nothing kept across runs;
//   - terms are lists (f a b ...) whose heads are long-lived symbols shared by every term;
//   - each rewrite step builds a candidate term and a unification alist; the alist and the rejected
//     candidates die at once, the accepted ones join the run's result, which shares subterms with
//     earlier ones, is walked by tautologyp at the end and then dies as a whole (a cascade);
//   - the run's peak live set is about 100,000 pairs (V8's scavenges keep 2 to 2.5 MB of 20-byte
//     pairs), so at Octane's size EarleyBoyer fits in a few MB.
// Earley's own allocation (8,703 pairs and 106 vectors per run) is not modelled.
//
//   ./eb KEEP [RUNS]   KEEP results of earlier runs stay alive in a ring (Octane: 1), which grows the
//                      live heap without changing the work per run: 8 is about 70 MB at VW=16 HDR=0,
//                      48 is about 420 MB, beyond the 260 MiB L3.
#include "mm.h"

static Shape S_PAIR = {1, 0, {0, 0, 0}}, S_SYM = {1, 0, {0, 0, 0}};
#define NSYM 64
static Cell *syms[NSYM];
static Cell *ring;          // results of the last KEEP runs (an old array)
static Cell *memo;          // 32 recently accepted terms, the sharing source (an old array)
static Val kept;            // the run's result so far (a local the collector must see)
static int KEEP;
static uint64_t rs = 88172645463325252ull;
INLINE uint32_t rnd(void) { rs ^= rs << 13; rs ^= rs >> 7; rs ^= rs << 17; return (uint32_t)(rs >> 11); }
static uint64_t pairsMade;

INLINE Val pair(Val car, Val cdr) {  // new sc_Pair(car, cdr): car and cdr are owned by the caller
  Cell *p = newObject(&S_PAIR, 2, 2);
  initSlot(&slots(p)[0], car);
  initSlot(&slots(p)[1], cdr);
  pairsMade++;
  return vobj(p);
}
INLINE Cell *obj(Val v) { if (!LIKELY(isobj(v))) deopt(2); return cell(v); }

// A candidate term of the given depth: (f a1 .. an), n in 1..3, args are terms, symbols, small
// ints, or (one in four) subterms shared from the memo. The result is owned by the caller.
static Val mkterm(int depth) {
  uint32_t r = rnd();
  if (depth == 0 || (r & 7) < 2) { Val v = vnull(); LSET(v, (r & 8) ? vobj(syms[(r >> 4) % NSYM]) : vint((int32_t)(r >> 4) & 1023)); return v; }
  int nargs = 1 + (int)((r >> 4) % 3);
  Val lst = vnull();
  for (int i = 0; i < nargs; i++) {
    Val a;
    uint32_t q = rnd();
    if ((q & 3) == 0) { a = vnull(); LSET(a, elems(memo)[(q >> 2) & 31]); if (isnull(a)) { LEND(a); a = mkterm(depth - 1); } }
    else a = mkterm(depth - 1);
    Val p = pair(a, lst);
    LEND(a); LEND(lst);  // the pair holds them now
    lst = p;
  }
  Val head = vobj(syms[(r >> 6) % NSYM]);
  Val t = pair(head, lst);
  LEND(lst);
  return t;
}

// one_way_unify's alist: ((v1 . s1) (v2 . s2)), bindings to subterms of t; dies at once.
static void unify(Val t) {
  Cell *tc = obj(t);
  Val args = slots(tc)[1];
  Val s1 = isnull(args) ? vnull() : slots(obj(args))[0];
  Val b1 = pair(vobj(syms[1]), s1);
  Val b2 = pair(vobj(syms[2]), slots(tc)[0]);
  Val tail = pair(b2, vnull()); FRESH_END(b2);
  Val alist = pair(b1, tail); FRESH_END(b1); FRESH_END(tail);
  // lookup: walk the alist (assq)
  for (Val c = alist; !isnull(c); c = slots(obj(c))[1]) { Val b = slots(obj(c))[0]; if (same(slots(obj(b))[0], vobj(syms[3]))) break; }
  FRESH_END(alist);
}

static uint64_t walked;
static void tautology(Val t, int depth) {  // tautologyp's walk of the result, four levels deep
  while (isobj(t) && cell(t)->shape == &S_PAIR) {
    Cell *c = cell(t);
    Val a = slots(c)[0];
    if (depth < 4 && isobj(a) && cell(a)->shape == &S_PAIR) tautology(a, depth + 1);
    walked++;
    t = slots(c)[1];
  }
}

#define STEPS 23250
static void run(int k) {
  kept = vnull();
  for (int s = 0; s < STEPS; s++) {
    Val t = mkterm(3);
    if (isobj(t) && cell(t)->shape == &S_PAIR) {
      unify(t);
      uint32_t r = rnd();
      if ((r & 1) == 0) {  // accepted: joins the result and becomes shareable
        store(&elems(memo)[(r >> 1) & 31], t);
        Val k2 = pair(t, kept);
        LEND(kept);
        kept = k2;
      }
    }
    FRESH_END(t);
    safepoint();
  }
  tautology(kept, 0);
  for (int i = 0; i < 32; i++) store(&elems(memo)[i], vnull());  // sharing stays within a run
  store(&elems(ring)[k % KEEP], kept);  // the result of KEEP runs ago dies here (cascade)
  FRESH_END(kept);
  kept = vnull();
  safepoint();
}

#if MM == 2
static void markRoots(void) {
  for (int i = 0; i < NSYM; i++) markCell(syms[i]);
  markCell(ring); markCell(memo); markVal(kept);
}
#endif

int main(int argc, char **argv) {
  KEEP = argc > 1 ? atoi(argv[1]) : 1;
  int RUNS = argc > 2 ? atoi(argv[2]) : 40;
  mmInit();
  for (int i = 0; i < NSYM; i++) {
    syms[i] = newObject(&S_SYM, 2, 2); syms[i]->rc = 1;
    initSlot(&slots(syms[i])[0], vint(i)); initSlot(&slots(syms[i])[1], vnull());
  }
  ring = newArray((unsigned)KEEP); ring->rc = 1;
  for (int i = 0; i < KEEP; i++) initSlot(&elems(ring)[i], vnull());
  memo = newArray(32); memo->rc = 1;
  for (int i = 0; i < 32; i++) initSlot(&elems(memo)[i], vnull());

  // fill the ring first so every timed run keeps KEEP results alive
  for (int k = 0; k < KEEP - 1; k++) run(k);
  uint64_t pairs0 = pairsMade;
  double chunk[256]; int nch = 0;
  double t0 = now_ms();
  for (int k = 0; k < RUNS; k++) { double c0 = now_ms(); run(KEEP - 1 + k); chunk[nch++] = now_ms() - c0; }
  double tRuns = now_ms() - t0;
  double s[256]; int h = nch / 2, m = nch - h;
  for (int i = 0; i < m; i++) s[i] = chunk[h + i];
  for (int i = 0; i < m; i++) for (int j = i + 1; j < m; j++) if (s[j] < s[i]) { double x = s[i]; s[i] = s[j]; s[j] = x; }
  double steady = (s[(m - 1) / 2] + s[m / 2]) / 2 * nch;
  double maxRun = 0; for (int i = 0; i < nch; i++) if (chunk[i] > maxRun) maxRun = chunk[i];
  printf("MODEL eb %s keep %d runs %d total %.3f steady %.3f max_run %.3f pairs_per_run %.0f walked %lu gcs %lu gc_ms %.3f gc_max %.3f "
         "allocs %lu frees %lu incs %lu decs %lu zct %lu footprint_mb %.1f live_end_mb %.1f\n",
         variantName(), KEEP, RUNS, tRuns, steady, maxRun, (double)(pairsMade - pairs0) / RUNS, (unsigned long)walked,
         (unsigned long)st.gcs, st.gcMs, st.gcMaxMs, (unsigned long)st.allocs, (unsigned long)st.frees,
         (unsigned long)st.incs, (unsigned long)st.decs, (unsigned long)st.zctPush, footprint() / 1048576.0, liveBytes() / 1048576.0);
  return 0;
}
