// Octane Splay (modules/jit/prof/bench/fixed/x20-splay.js) as a target JIT would compile it, over the
// memory-management variants of mm.h. Same operation mix and the same keys as the x20 runner:
// Setup inserts N nodes (Octane: 8,000), then 80 runs of 80 modifications (insert a fresh key,
// findGreatestLessThan, remove), then TearDown (exportKeys, drop the tree). Every insert builds
// GeneratePayloadTree(5, String(key)): 31 inner {left, right} objects, 32 leaves {array, string},
// each leaf a 10-element int array and a 46-character string; every splay_ allocates a dummy node.
//
// Compiled-code assumptions (the target of Steps 1 to 4): splay_, insert, remove, find and the
// payload recursion inlined or called natively; values in registers; every field access guarded
// on the node's shape (key and value always present; left and right in the order they were
// added, so their slot comes from the shape, as a polymorphic inline cache does); every loaded
// key tested for a double; String(key) formatted by a shortest-digits loop.
//
//   ./splay N [RUNS]      prints one MODEL line
#include "mm.h"

typedef struct NShape { Shape base; int8_t li, ri; struct NShape *addL, *addR; } NShape;
static NShape S_KV, S_KVL, S_KVR, S_KVLR, S_KVRL;
static Shape S_INNER = {1, 0, {0, 0, 0}}, S_LEAF = {1, 0, {0, 0, 0}}, S_TREE = {1, 0, {0, 0, 0}};
static void shapesInit(void) {
  S_KV = (NShape){{1, 0, {0}}, -1, -1, &S_KVL, &S_KVR};
  S_KVL = (NShape){{1, 1, {0}}, 2, -1, NULL, &S_KVLR};
  S_KVR = (NShape){{1, 2, {0}}, -1, 2, &S_KVRL, NULL};
  S_KVLR = (NShape){{1, 3, {0}}, 2, 3, NULL, NULL};
  S_KVRL = (NShape){{1, 3, {0}}, 3, 2, NULL, NULL};
}
enum { L = 0, R = 1 };

static Cell *tree;  // the SplayTree object; slot 0 is root_
#define ROOT (slots(tree)[0])

INLINE Val getField(Cell *o, int which) {
  NShape *sh = (NShape *)o->shape;
  int idx = which == L ? sh->li : sh->ri;
  return idx >= 0 ? slots(o)[idx] : vnull();  // absent: Node.prototype.left / right is null
}
INLINE void setField(Cell *o, int which, Val v) {
  NShape *sh = (NShape *)o->shape;
  int idx = which == L ? sh->li : sh->ri;
  if (UNLIKELY(idx < 0)) {  // add the property: shape transition, the slot held nothing
    NShape *n = which == L ? sh->addL : sh->addR;
#if HDR == 0
    sh->base.rc--; n->base.rc++;
    o->slotCount++;
#endif
    o->shape = &n->base;
    idx = which == L ? n->li : n->ri;
    initSlot(&slots(o)[idx], v);
    return;
  }
  store(&slots(o)[idx], v);
}
INLINE Cell *obj(Val v) { if (!LIKELY(isobj(v))) deopt(2); return cell(v); }
INLINE double keyOf(Val v) { return num(slots(obj(v))[0]); }

INLINE Val newNode(Val key, Val value) {
  Cell *o = newObject(&S_KV.base, 2, NODE_CAP);
  initSlot(&slots(o)[0], key);
  initSlot(&slots(o)[1], value);
  return vobj(o);
}

// SplayTree.prototype.splay_ (top-down splay with a dummy node)
static void splay(double key) {
  if (isnull(ROOT)) return;
  Val dummy = newNode(vnull(), vnull());
  Val left = vnull(), right = vnull(), current = vnull(), tmp = vnull();
  LSET(left, dummy); LSET(right, dummy);
  LSET(current, ROOT);
  for (;;) {
    double ck = keyOf(current);
    if (key < ck) {
      Val cl = getField(obj(current), L);
      if (isnull(cl)) break;
      if (key < keyOf(cl)) {  // rotate right
        LSET(tmp, cl);
        setField(obj(current), L, getField(obj(tmp), R));
        setField(obj(tmp), R, current);
        LSET(current, tmp);
        if (isnull(getField(obj(current), L))) break;
      }
      setField(obj(right), L, current);  // link right
      LSET(right, current);
      LSET(current, getField(obj(current), L));
    } else if (key > ck) {
      Val cr = getField(obj(current), R);
      if (isnull(cr)) break;
      if (key > keyOf(cr)) {  // rotate left
        LSET(tmp, cr);
        setField(obj(current), R, getField(obj(tmp), L));
        setField(obj(tmp), L, current);
        LSET(current, tmp);
        if (isnull(getField(obj(current), R))) break;
      }
      setField(obj(left), R, current);  // link left
      LSET(left, current);
      LSET(current, getField(obj(current), R));
    } else break;
  }
  setField(obj(left), R, getField(obj(current), L));  // assemble
  setField(obj(right), L, getField(obj(current), R));
  setField(obj(current), L, getField(obj(dummy), R));
  setField(obj(current), R, getField(obj(dummy), L));
  store(&ROOT, current);
  LEND(left); LEND(right); LEND(current); LEND(tmp);
  FRESH_END(dummy);
}

static uint32_t seed;
static double rnd(void) {  // base.js's deterministic Math.random (Robert Jenkins' 32-bit hash)
  seed = (seed + 0x7ed55d16u) + (seed << 12);
  seed = (seed ^ 0xc761c23cu) ^ (seed >> 19);
  seed = (seed + 0x165667b1u) + (seed << 5);
  seed = (seed + 0xd3a2646cu) ^ (seed << 9);
  seed = (seed + 0xfd7046c5u) + (seed << 3);
  seed = (seed ^ 0xb55a4f09u) ^ (seed >> 16);
  return (double)(seed & 0xfffffff) / 0x10000000;
}

static int find(double key) {
  if (isnull(ROOT)) return 0;
  splay(key);
  Val r = vnull(); LSET(r, ROOT);
  int hit = keyOf(r) == key;
  LEND(r);
  return hit;
}

static Val generatePayloadTree(int depth, Val tag) {
  if (depth == 0) {
    Cell *o = newObject(&S_LEAF, 2, 2);
    Val ov = vobj(o);
    Cell *a = newArray(10);
    Val *e = elems(a);
    for (int i = 0; i < 10; i++) initSlot(&e[i], vint(i));
    Val av = vobj(a);
    initSlot(&slots(o)[0], av); FRESH_END(av);
    Cell *t = cell(tag);
    Val sv = vstr(newString("String for key ", 15, (char *)t + (HDR == 0 ? 32 : 16), t->nslots * 8u + t->young, " in leaf node", 13));
    initSlot(&slots(o)[1], sv); FRESH_END(sv);
    return ov;
  }
  Cell *o = newObject(&S_INNER, 2, 2);
  Val ov = vobj(o);
  Val l = generatePayloadTree(depth - 1, tag);
  initSlot(&slots(o)[0], l); FRESH_END(l);
  Val r = generatePayloadTree(depth - 1, tag);
  initSlot(&slots(o)[1], r); FRESH_END(r);
  return ov;
}

// String(key): "0." and the shortest decimal digits of a 28-bit binary fraction (at most 18 here)
static Val keyString(double key) {
  char buf[32]; int n = 0;
  buf[n++] = '0'; buf[n++] = '.';
  uint64_t f = (uint64_t)(key * 1e16 + 0.5);
  char d[16];
  for (int i = 15; i >= 0; i--) { d[i] = (char)('0' + f % 10); f /= 10; }
  int last = 15; while (last > 0 && d[last] == '0') last--;
  for (int i = 0; i <= last; i++) buf[n++] = d[i];
  return vstr(newString(buf, (unsigned)n, "", 0, "", 0));
}

static void insert(double key, Val value) {
  if (isnull(ROOT)) { Val n = newNode(vdbl(key), value); store(&ROOT, n); FRESH_END(n); return; }
  splay(key);
  Val root = vnull(); LSET(root, ROOT);
  if (keyOf(root) == key) { LEND(root); return; }
  Val node = newNode(vdbl(key), value);
  if (key > keyOf(root)) {
    setField(obj(node), L, root);
    setField(obj(node), R, getField(obj(root), R));
    setField(obj(root), R, vnull());
  } else {
    setField(obj(node), R, root);
    setField(obj(node), L, getField(obj(root), L));
    setField(obj(root), L, vnull());
  }
  store(&ROOT, node);
  FRESH_END(node);
  LEND(root);
}

static double insertNewNode(void) {
  double key;
  do { key = rnd(); } while (find(key));
  Val tag = keyString(key);
  Val payload = generatePayloadTree(5, tag);
  FRESH_END(tag);
  insert(key, payload);
  FRESH_END(payload);
  return key;
}

// remove returns the removed node; SplayRun drops it, so its payload dies with it.
static void removeKey(double key) {
  splay(key);
  if (keyOf(ROOT) != key) { fprintf(stderr, "Key not found\n"); exit(4); }
  Val removed = vnull(); LSET(removed, ROOT);
  if (isnull(getField(obj(removed), L))) {
    store(&ROOT, getField(obj(removed), R));
  } else {
    Val right = vnull(); LSET(right, getField(obj(removed), R));
    store(&ROOT, getField(obj(removed), L));
    splay(key);
    setField(obj(ROOT), R, right);
    LEND(right);
  }
  LEND(removed);
}

static int findGreatestLessThan(double key, double *out) {
  if (isnull(ROOT)) return 0;
  splay(key);
  Val r = ROOT;
  if (keyOf(r) < key) { *out = keyOf(r); return 1; }
  Val c = getField(obj(r), L);
  if (isnull(c)) return 0;
  for (Val n; !isnull(n = getField(obj(c), R)); ) c = n;  // findMax(root_.left)
  *out = keyOf(c);
  return 1;
}

static double sampleStart, sumSq; static int samples;
static void updateStats(void) { double t = now_ms(), p = t - sampleStart; sampleStart = t; samples++; sumSq += p * p; }

static double *keysOut; static int nkeys;
static void traverse(Val n) {
  while (!isnull(n)) {
    Val l = getField(obj(n), L);
    if (!isnull(l)) traverse(l);
    keysOut[nkeys++] = keyOf(n);
    n = getField(obj(n), R);
  }
}

#if MM == 2
static void markRoots(void) { markCell(tree); }
#endif

int main(int argc, char **argv) {
  int N = argc > 1 ? atoi(argv[1]) : 8000, RUNS = argc > 2 ? atoi(argv[2]) : 80;
  mmInit(); shapesInit();
  seed = 49734321;
  tree = newObject(&S_TREE, 1, 1);
  tree->rc = 1;  // a global holds it
  initSlot(&ROOT, vnull());

  double t0 = now_ms();
  sampleStart = t0;
  for (int i = 0; i < N; i++) {
    insertNewNode(); safepoint();
    if ((i + 1) % 20 == 19) updateStats();
  }
  double tSetup = now_ms() - t0;
  uint64_t liveAfterSetup = liveBytes();

  double chunk[64]; int nch = 0;
  double t1 = now_ms();
  for (int k = 0; k < RUNS; k += 4) {
    double c0 = now_ms();
    for (int j = 0; j < 4 && k + j < RUNS; j++) {
      for (int m = 0; m < 80; m++) {  // SplayRun: kSplayTreeModifications
        double key = insertNewNode(); safepoint();
        double g;
        int has = findGreatestLessThan(key, &g); safepoint();
        removeKey(has ? g : key); safepoint();
      }
      updateStats();
    }
    chunk[nch++] = now_ms() - c0;
  }
  double tRuns = now_ms() - t1;
  double steady = 0;
  if (nch >= 2) {
    double s[64]; int h = nch / 2, m = nch - h;
    for (int i = 0; i < m; i++) s[i] = chunk[h + i];
    for (int i = 0; i < m; i++) for (int j = i + 1; j < m; j++) if (s[j] < s[i]) { double x = s[i]; s[i] = s[j]; s[j] = x; }
    steady = (s[(m - 1) / 2] + s[m / 2]) / 2 * nch;
  }

  double t2 = now_ms();
  keysOut = malloc(sizeof(double) * (size_t)N); nkeys = 0;
  traverse(ROOT);
  store(&ROOT, vnull()); safepoint();  // splayTree = null
  for (int i = 0; i + 1 < nkeys; i++) if (keysOut[i] >= keysOut[i + 1]) { fprintf(stderr, "not sorted\n"); return 5; }
  if (nkeys != N) { fprintf(stderr, "wrong size %d\n", nkeys); return 5; }
  double tDown = now_ms() - t2;

  double rmsPause = 0; { double m = sumSq / samples; double x = m > 0 ? m : 0; double r = x; for (int i = 0; i < 40 && r > 0; i++) r = 0.5 * (r + x / r); rmsPause = r; }
  printf("MODEL splay %s n %d setup %.3f runs %.3f steady %.3f teardown %.3f rms %.4f gcs %lu gc_ms %.3f gc_max %.3f "
         "allocs %lu frees %lu incs %lu decs %lu zct %lu footprint_mb %.1f live_setup_mb %.1f live_end_mb %.1f\n",
         variantName(), N, tSetup, tRuns, steady, tDown, rmsPause, (unsigned long)st.gcs, st.gcMs, st.gcMaxMs,
         (unsigned long)st.allocs, (unsigned long)st.frees, (unsigned long)st.incs, (unsigned long)st.decs,
         (unsigned long)st.zctPush, footprint() / 1048576.0, liveAfterSetup / 1048576.0, liveBytes() / 1048576.0);
#if RC
  if (liveBytes() != objBytes(1)) { fprintf(stderr, "leak: %lu live bytes after teardown\n", (unsigned long)liveBytes()); return 6; }
#endif
  return 0;
}
