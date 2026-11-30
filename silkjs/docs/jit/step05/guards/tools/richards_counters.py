#!/usr/bin/env python3
"""richards_counters.py RICHARDS_C OUT_C : model/richards.c with counters on the schedule loop, the
guarded chain, and every field, element and shape operation (what results/richards-model-A.txt
reports per run of 400). Build with the model's flags and run with 400."""
import sys
s = open(sys.argv[1]).read()
def rep(a, b):
    global s
    assert a in s, a
    s = s.replace(a, b, 1)
rep('#define NOINLINE', 'long CNT[32];\n#define NOINLINE')
rep('#define CHECK(o, S, site) do { if (!LIKELY((o)->shape->version == V_##S)) deopt(site); } while (0)',
    '#define CHECK(o, S, site) do { CNT[7]++; if (!LIKELY((o)->shape->version == V_##S)) deopt(site); } while (0)')
rep('static inline int32_t gint(Obj *o, int i, int site) { Val *v', 'static inline int32_t gint(Obj *o, int i, int site) { CNT[8]++; Val *v')
rep('static inline Obj *gobj(Obj *o, int i, int site) {\n  Val *v = &SLOTS(o)[i]; uint8_t t = (uint8_t)v->tag;\n  if (t == T_OBJECT) return (Obj *)v->pay;',
    'static inline Obj *gobj(Obj *o, int i, int site) {\n  CNT[9]++; Val *v = &SLOTS(o)[i]; uint8_t t = (uint8_t)v->tag;\n  if (t == T_OBJECT) return (Obj *)v->pay; CNT[16]++;')
rep('static inline Obj *elemobj(Obj *a, uint32_t i, int site) {', 'static inline Obj *elemobj(Obj *a, uint32_t i, int site) { CNT[10]++;')
rep('static inline int32_t elemint(Obj *a, uint32_t i, int site) {', 'static inline int32_t elemint(Obj *a, uint32_t i, int site) { CNT[11]++;')
rep('static inline void setelemint(Obj *a, uint32_t i, int32_t x, int site) {', 'static inline void setelemint(Obj *a, uint32_t i, int32_t x, int site) { CNT[12]++;')
rep('static inline void sint(Obj *o, int i, int32_t x) {', 'static inline void sint(Obj *o, int i, int32_t x) { CNT[13]++;')
rep('static inline void sobj(Obj *o, int i, Obj *p) {', 'static inline void sobj(Obj *o, int i, Obj *p) { CNT[14]++; if (p) CNT[17]++;')
rep('static inline void releasev(Val v) { if (NORC) return; if ((uint8_t)v.tag <= 6) {', 'static inline void releasev(Val v) { if (NORC) return; if ((uint8_t)v.tag <= 6) { CNT[18]++;')
rep('    CHECK(s, S_SCHED, 132);', '    CNT[0]++;\n    CHECK(s, S_SCHED, 132);')
rep('      sobj(s, SC_CURRENTTCB, gobj(cur, T_LINK, 136));', '      CNT[1]++; sobj(s, SC_CURRENTTCB, gobj(cur, T_LINK, 136));')
rep('  if (v == V_WORKER) return workerRun', '  CNT[2]++; CNT[3] += v == V_WORKER; CNT[4] += v == V_HANDLER; CNT[5] += v == V_DEVICE; CNT[6] += v == V_IDLE;\n  if (v == V_WORKER) return workerRun')
rep('  printf("Richards done', '  fprintf(stderr, "iters %ld skip %ld run %ld worker %ld handler %ld device %ld idle %ld\\n", CNT[0], CNT[1], CNT[2], CNT[3], CNT[4], CNT[5], CNT[6]);\n'
    '  fprintf(stderr, "CHECK %ld gint %ld gobj %ld (null %ld) elemobj %ld elemint %ld setelemint %ld sint %ld sobj %ld (nonnull %ld) release-heap %ld\\n", CNT[7], CNT[8], CNT[9], CNT[16], CNT[10], CNT[11], CNT[12], CNT[13], CNT[14], CNT[17], CNT[18]);\n  printf("Richards done')
open(sys.argv[2], "w").write(s)
