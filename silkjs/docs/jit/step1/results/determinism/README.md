# Instruction-count determinism and the field cache's slots

2 December 2026, lane C (remote machine), for Julia. Asked by the coordinator after the R5a
verification, which read x20-regexp 322M (about 2%) above R5a on its own shell (`e14ce92`), all
of it in the engine's field cache (`refillFieldCached`, `readFieldCachedNoting`,
`baselineGetField2`), and the same count as R5a with `GLIBC_TUNABLES=glibc.malloc.tcache_count=0`.
It put the jump down to the field cache picking its slot by address (`fieldCacheIndex(site) =
site & 4095`, the bytecode operand's address), so that a long-lived allocation elsewhere moves
which sites share a slot.

## Measured

Whole-process callgrind of x20-regexp, `--jit-opt=20 --jit-threshold=20`, as G3 runs it:

| shell | run | instructions |
| --- | --- | ---: |
| R5b (`7351f97`) | default | 15,104,516,961 |
| R5b | `tcache_count=0` | 15,105,539,947 |
| R5b | `tcache_count=3` | 15,103,901,341 |
| R5b | `arena_max=1:top_pad=65536` | 15,105,402,726 |
| R5b | the script with a leading comment of 0, 8, 40, 200, 1,000 and 3,000 bytes | 15,103,557,468 to 15,105,011,124 |
| `e14ce92` (the verification's) | default, from lane C's directory | 15,149,308,532 |
| `e14ce92` | `tcache_count=0` | 15,151,186,736 |
| `e14ce92` | from directories of 15, 30, 55 (the verification's path) and 70 characters | 15,149,260,581 to 15,149,756,628 |

Across these 14 layouts the count moves by at most 0.01%. The 322M jump does not come back
with the verification's commit built here, under either malloc setting or from its path.

## Decision

No change to the field cache. Making its slots independent of addresses means indexing by
something stable, such as the function's creation number and the operand's offset, which adds
at least a load to every field access the interpreter makes, and the same in the baseline
templates and the optimizer's FieldLayout probes, which all compute `site & 4095` today. That
is a cost on the interpreter's hottest path, measured against the 0.5% budget, for a variance
this machine shows as 0.01%. If a jump like the verification's comes back, the way to find it
is a slot histogram of the run (which sites share a slot) against a run without the jump; the
fix it points to may be the spare slot's placement rather than the index.
