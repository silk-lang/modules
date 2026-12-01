"""Sample the unmodified WASI command using wasmtime-py 45's guest profiler, or count its fuel."""
import argparse
import ctypes as c
import json
import threading
from pathlib import Path
import wasmtime as wt
from wasmtime import _ffi as ffi
from wasmtime import _bindings as from_bindings


def run(args):
    spec = json.loads(args.invocation.read_text())
    config = wt.Config()
    ffi.wasmtime_config_async_stack_size_set(config.ptr(), 16 << 20)
    config.max_wasm_stack = 8 << 20
    config.consume_fuel = args.fuel
    config.epoch_interruption = not args.fuel
    with wt.Engine(config) as engine, wt.Module(engine, args.module.read_bytes()) as module, wt.Linker(engine) as linker, wt.Store(engine) as store:
        linker.define_wasi()
        wasi = wt.WasiConfig()
        wasi.argv = ['bench', *spec['args']]
        wasi.env = list(spec.get('env', {}).items())
        for guest, host in spec.get('preopens', {}).items():
            wasi.preopen_dir(host, guest)
        wasi.stdout_file = str(args.output) + '.stdout'
        wasi.stderr_file = str(args.output) + '.stderr'
        store.set_wasi(wasi)
        stop = threading.Event()
        allowance = 1 << 60
        if args.fuel:
            store.set_fuel(allowance)
        else:
            name = ffi.str_to_capi(args.module.name)
            modules = ffi.wasmtime_guestprofiler_modules_t(c.pointer(name), module.ptr())
            interval_ns = 500_000
            profile = ffi.wasmtime_guestprofiler_new(engine.ptr(), c.byref(name), interval_ns, c.byref(modules), 1)
            ffi.wasm_byte_vec_delete(c.byref(name))
            signature = from_bindings._wasmtime_store_epoch_deadline_callback.argtypes

            @signature[1]
            def sample(context, data, next_tick, kind):
                ffi.wasmtime_guestprofiler_sample(profile, store.ptr(), 0)
                next_tick[0] = 1
                kind[0] = 0
                return 0

            ffi.wasmtime_store_epoch_deadline_callback(store.ptr(), sample, None, signature[3]())
            store.set_epoch_deadline(1)

            def tick():
                while not stop.wait(interval_ns / 1e9):
                    engine.increment_epoch()
            thread = threading.Thread(target=tick)
            thread.start()
        code = 0
        try:
            linker.instantiate(store, module).exports(store)['_start'](store)
        except wt.ExitTrap as exc:
            code = exc.code
        finally:
            if not args.fuel:
                stop.set()
                thread.join()
                buf = ffi.wasm_byte_vec_t()
                error = ffi.wasmtime_guestprofiler_finish(profile, c.byref(buf))
                if error:
                    raise wt.WasmtimeError._from_ptr(error)
                args.output.write_bytes(ffi.to_bytes(buf))
                ffi.wasm_byte_vec_delete(c.byref(buf))
        if args.fuel:
            args.output.write_text(json.dumps({'fuel': allowance - store.get_fuel()}) + '\n')
        if code != spec.get('exit', 0):
            raise SystemExit(f'guest exit {code}, expected {spec.get("exit", 0)}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ['module', 'invocation', 'output']:
        parser.add_argument(key, type=Path)
    parser.add_argument('--fuel', action='store_true')
    run(parser.parse_args())
