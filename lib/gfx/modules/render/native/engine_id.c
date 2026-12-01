#include <stdint.h>

#ifdef _WIN32
#include <windows.h>
uint64_t silk_gfx_next_engine_id(void) {
  static volatile LONG64 next_id = 0;
  return (uint64_t)InterlockedIncrement64(&next_id);
}
#else
#include <stdatomic.h>
uint64_t silk_gfx_next_engine_id(void) {
  static _Atomic uint64_t next_id = 1;
  return atomic_fetch_add_explicit(&next_id, 1, memory_order_relaxed);
}
#endif
