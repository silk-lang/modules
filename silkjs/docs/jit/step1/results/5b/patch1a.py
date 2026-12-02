#!/usr/bin/env python3
"""The 1a measurement build (step1 plan 5.3): the counted pipeline's SSA lowered by x64_opt,
its counts kept as `count` instructions (temporary templates), owned reads counted, call
results not adopted, returns transferring their count. Applied on m/step1-1a only."""
import sys, os
src = sys.argv[1]

def edit(name, pairs):
    p = os.path.join(src, name)
    s = open(p).read()
    for old, new in pairs:
        if s.count(old) != 1:
            raise SystemExit(f"{name}: {s.count(old)} matches for {old[:70]!r}")
        s = s.replace(old, new)
    open(p, 'w').write(s)

edit("ssa.silk", [
 ("""  CheckDeps,
  /// Deleted by a pass; `compact` drops it.
  Removed,""", """  CheckDeps,
  /// `count a, k` (the 1a measurement build of step 1 only, never merged): the count the
  /// counted form keeps on `a` here: +1 (k 1) or -1 (k -1).
  Count,
  /// Deleted by a pass; `compact` drops it.
  Removed,"""),
 ("""    else if op == Op.CheckDeps { run text(&mut out, b"check.deps") }""",
  """    else if op == Op.CheckDeps { run text(&mut out, b"check.deps") }
    else if op == Op.Count { run text(&mut out, b"count ") run operand(&mut out, inst.a) run text(&mut out, b", ") run signed(&mut out, inst.k) }"""),
])
edit("ssa_verify.silk", [
 ("""    || op == Op.ToRef || op == Op.ToOptRef || op == Op.NonNullRef || op == Op.IsNull || op == Op.BoxRef || op == Op.BoxOptRef || op == Op.CheckArray
}""", """    || op == Op.ToRef || op == Op.ToOptRef || op == Op.NonNullRef || op == Op.IsNull || op == Op.BoxRef || op == Op.BoxOptRef || op == Op.CheckArray
    || op == Op.Count
}"""),
 ("""  else if op == Op.CheckDeps { ok = inst.result == NONE && f.dependencies.length() != 0 }""",
  """  else if op == Op.CheckDeps { ok = inst.result == NONE && f.dependencies.length() != 0 }
  else if op == Op.Count { ok = inst.result == NONE && (inst.k == 1 || inst.k == -1) }"""),
])
for name in ("ssa_simplify.silk", "ssa_shapes.silk"):
    p = os.path.join(src, name); s = open(p).read()
    old = "    || op == Op.CheckDeps\n}"
    assert s.count(old) == 1, name
    s = s.replace(old, "    || op == Op.CheckDeps || op == Op.Count\n}")
    open(p, 'w').write(s)
edit("ssa_repr.silk", [
 ("""  return op == Op.PutVar || op == Op.PutScope || op == Op.CallArg || op == Op.Call || op == Op.Return || op == Op.GetKey""",
  """  return op == Op.PutVar || op == Op.PutScope || op == Op.CallArg || op == Op.Call || op == Op.Return || op == Op.GetKey || op == Op.Count"""),
])
edit("ssa_uncount.silk", [
 ("""/// Rewrites the counted function `f` (compacted) into the uncounted form, compacted.
pub effect fn uncount(f: &mut Function) -> () ! OutOfMemoryError ? &mut Allocator {
  let mut forward = run Forward.make(&f.*)
  let mut i: usize = 0
  while i < f.insts.length() {
    let mut inst = f.insts.get(i)
    if inst.op == Op.Retain { run forward.replace(inst.result, inst.a) removeInst(&mut f, i) }
    else if inst.op == Op.Release { removeInst(&mut f, i) }
    else if inst.op == Op.PutField && inst.k == 0 { inst.k = 1 f.insts.set(i, inst) }
    i = i + 1
  }
  forward.apply(&mut f)""",
 """/// Rewrites the counted function `f` (compacted) into the uncounted form, compacted. With
/// `counted` (the 1a measurement build), every count the counted form keeps stays as a
/// `count` instruction: a retain's +1, a release's -1, an owned read's +1 after the read.
pub effect fn uncount(f: &mut Function, counted: bool) -> () ! OutOfMemoryError ? &mut Allocator {
  let mut forward = run Forward.make(&f.*)
  let mut reads = List<u32>.make()
  let count = f.insts.length()
  let mut i: usize = 0
  while i < count {
    let mut inst = f.insts.get(i)
    if inst.op == Op.Retain {
      run forward.replace(inst.result, inst.a)
      if counted { inst.op = Op.Count inst.result = NONE inst.k = 1 f.insts.set(i, inst) } else { removeInst(&mut f, i) }
    }
    else if inst.op == Op.Release {
      if counted { inst.op = Op.Count inst.k = -1 f.insts.set(i, inst) } else { removeInst(&mut f, i) }
    }
    else if inst.op == Op.PutField && inst.k == 0 { inst.k = 1 f.insts.set(i, inst) }
    if counted && inst.result != NONE && inst.op != Op.Count && inst.op != Op.Call && inst.op != Op.CallResult && inst.op != Op.AtomValue
      && f.value(inst.result).own == Own.Owned { run reads.append(usize.toU32(i)) }
    i = i + 1
  }
  let mut r: usize = 0
  while r < reads.length() {
    let at = reads.get(r)
    let read = f.inst(at)
    drop run f.insertBefore(at + 1, Op.Count, false, Type.Value, Own.Held, read.result, NONE, 1)
    r = r + 1
  }
  forward.apply(&mut f)"""),
 ("""import silk.num.usize
""", """import silk.num.usize
import silk.collections.list { List }
"""),
])
edit("ssa_opt.silk", [
 ("""pub effect fn pipelineUncounted(f: &mut Function, input: &FunctionInput, passes: u32, sites: &List<u32>) -> () ! OutOfMemoryError ? &mut Allocator {
  run ssa_uncount.uncount(&mut f)""",
 """pub effect fn pipelineUncounted(f: &mut Function, input: &FunctionInput, passes: u32, sites: &List<u32>) -> () ! OutOfMemoryError ? &mut Allocator {
  // The 1a measurement build: the counted pipeline's ownership and borrow passes first, then
  // its counts kept as `count` instructions.
  run ssa_ownership.optimize(&mut f)
  if u32.bitAnd(passes, PASS_BORROW) != 0 {
    if run borrow.borrowReads(&mut f) { run f.compact() if run ssa_ownership.borrowFields(&mut f) { run f.compact() } }
  }
  run ssa_uncount.uncount(&mut f, true)"""),
])
edit("x64_opt.silk", [
 ("""    || op == Op.Poll || op == Op.CheckDeps || numbers.templatedF64(op)""",
  """    || op == Op.Poll || op == Op.CheckDeps || op == Op.Count || numbers.templatedF64(op)"""),
 ("""      if op == Op.PutField || op == Op.PutElem || op == Op.AtomValue || op == Op.CallResult { leaf = true }""",
  """      if op == Op.PutField || op == Op.PutElem || op == Op.AtomValue || op == Op.CallResult || op == Op.Count { leaf = true }"""),
 ("""    if op == Op.Return { run self.ret(&function, inst) return () }""",
  """    if op == Op.Return { run self.ret(&function, inst) return () }
    if op == Op.Count { run self.count(&function, inst) return () }"""),
 ("""  effect fn ret(self: &mut Self, function: &Function, inst: Inst) -> () ! OutOfMemoryError ? &mut Allocator {
    let value = self.place(&function, inst.a)
    let mut moves = List<Move>.make()
    run moves.append(Move { from: value.w0, to: Word.gpr(Reg.Rax) })
    run moves.append(Move { from: value.w1, to: Word.gpr(Reg.Rdx) })
    run self.parallel(&moves)
    if value.tag == TAG_UNKNOWN || value.tag < 0 {
      let skip = run self.a.label()
      if value.tag == TAG_UNKNOWN { run self.heapTest(Reg.Rax, skip) }
      run self.a.aluStoreImm(Alu.Add, Width.W32, Mem.at(Reg.Rdx, 0), 1)
      self.a.bind(skip)
    }
    run x64_frame.leave(&mut self.a, &self.fr)
  }""",
 """  effect fn ret(self: &mut Self, function: &Function, inst: Inst) -> () ! OutOfMemoryError ? &mut Allocator {
    let value = self.place(&function, inst.a)
    let mut moves = List<Move>.make()
    run moves.append(Move { from: value.w0, to: Word.gpr(Reg.Rax) })
    run moves.append(Move { from: value.w1, to: Word.gpr(Reg.Rdx) })
    run self.parallel(&moves)
    // 1a: the counted form's return hands over the count the frame holds.
    run x64_frame.leave(&mut self.a, &self.fr)
  }
  /// `count a, k` (1a): +1 or -1 on `a` when it is a heap reference; a count that reaches
  /// zero goes to jitDisplaced.
  effect fn count(self: &mut Self, function: &Function, inst: Inst) -> () ! OutOfMemoryError ? &mut Allocator {
    let layout = self.settings.layout
    let ty = function.value(inst.a).ty
    if ty == Type.I32 || ty == Type.Bool || ty == Type.F64 { return () }
    let place = self.place(&function, inst.a)
    let skip = run self.a.label()
    let mut tag = place.w0
    let mut payload = place.w1
    if ty == Type.Ref || ty == Type.OptRef {
      if place.w0.kind == WORD_CONST { return () }
      tag = Word.constant(layout.tagWord(layout.object()))
      payload = place.w0
    } else if place.tag != TAG_UNKNOWN {
      let field = layout.tagOf(place.tag)
      if field < layout.heapLowest || field > layout.heapHighest { return () }
    } else {
      run objects.load64(&mut self, Reg.R11, place.w0)
      run self.heapTest(Reg.R11, skip)
    }
    let pointer = run objects.refIn(&mut self, payload, Reg.R11)
    if ty == Type.OptRef { run self.a.test(Width.W64, pointer, pointer) run self.a.jcc(Cond.Equal, skip) }
    if inst.k == 1 { run self.a.aluStoreImm(Alu.Add, Width.W32, Mem.at(pointer, 0), 1) }
    else {
      run self.a.aluStoreImm(Alu.Sub, Width.W32, Mem.at(pointer, 0), 1)
      run self.a.jcc(Cond.NotEqual, skip)
      let index = self.cursor
      run self.displaced(index, tag, payload)
    }
    self.a.bind(skip)
  }"""),
])
edit("x64_opt_calls.silk", [
 ("""effect fn adopt(o: &mut Opt) -> () ! OutOfMemoryError ? &mut Allocator {
  let kept = run o.a.label()""", """effect fn adopt(o: &mut Opt) -> () ! OutOfMemoryError ? &mut Allocator {
  // 1a: the frame keeps the result's count; the counted form's release drops it.
  if true { return () }
  let kept = run o.a.label()"""),
 ("""  if !out { return () }
  // The first value, owned, adopted (design 3.1).
  let kept = run o.a.label()""", """  if !out { return () }
  // 1a: the first value keeps its count.
  if true { run objects.loadValue(&mut o, inst.result, Reg.Rsp, objects.CELL_OUT) return () }
  let kept = run o.a.label()"""),
 ("""  let cell = o.fr.plan.operandAt(depth - calls.countOf(call) + i32.wrappingToU32(inst.k))
  let kept = run o.a.label()""", """  let cell = o.fr.plan.operandAt(depth - calls.countOf(call) + i32.wrappingToU32(inst.k))
  // 1a: the value keeps its count.
  if true { run objects.loadValue(&mut o, inst.result, Reg.Rbp, cell) return () }
  let kept = run o.a.label()"""),
])
edit("x64_opt_objects.silk", [
 ("""  if piece.what == LATER_ATOM {""", """  if piece.what == LATER_ATOM && false {"""),
])
print("1a patch applied")
