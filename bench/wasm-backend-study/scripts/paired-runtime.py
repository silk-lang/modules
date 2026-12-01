"""Paired WASI command trials. Use the same workload definition for each arm."""
import argparse
import contextlib
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path
import platform
import random
import re
import statistics
import subprocess
import tempfile


def observation(output, spec):
    if re.search(r'DIGEST DIFFERS|against a full restyle: [1-9]\d* differences', output):
        raise ValueError('guest reported a correctness failure')
    matches = re.findall(spec['checksum'], output, re.MULTILINE)
    if matches != [spec['expected']]:
        raise ValueError(f"expected {spec['expected']!r}, found {matches!r}")
    times = re.findall(r'\bcompute_ns ([0-9]+)$', output, re.MULTILINE)
    if len(times) != 1 or int(times[0]) <= 0:
        raise ValueError(f'expected one positive guest compute_ns, found {times}')
    return int(times[0])


def estimate(pairs, seed, statistic=statistics.mean):
    logs = [math.log(p['candidate'] / p['baseline']) for p in pairs]
    return interval(logs, seed, statistic)


def interval(logs, seed, statistic=statistics.mean):
    rng = random.Random(seed)
    samples = sorted(statistic(rng.choices(logs, k=len(logs))) for _ in range(10_000))
    return dict(ratio=math.exp(statistic(logs)), lower025=math.exp(samples[249]),
                upper975=math.exp(samples[9749]), upper95=math.exp(samples[9499]))


class V8:
    def __init__(self, mode, paths):
        flags = ['--no-warnings', '--stack-size=3000']
        if mode == 'v8-opt':
            flags.extend(['--no-liftoff', '--no-wasm-lazy-compilation'])
        self.proc = subprocess.Popen(['node', *flags, str(Path(__file__).with_name('paired-v8.mjs'))],
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        try:
            self.info = self.request(dict(paths=paths))
        except BaseException:
            self.close()
            raise

    def request(self, request):
        self.proc.stdin.write(json.dumps(request) + '\n')
        self.proc.stdin.flush()
        reply = json.loads(self.proc.stdout.readline())
        if 'error' in reply:
            raise ValueError(reply['error'])
        return reply

    def run(self, request):
        return self.request(request)['code']

    def close(self):
        self.proc.stdin.close()
        self.proc.wait()
        self.proc.stdout.close()


class Wasmtime:
    def __init__(self, paths):
        import wasmtime as wt
        from wasmtime import _bindings
        self.wt = wt
        config = wt.Config()
        # wasmtime-py 45 exposes the fiber stack setter through its generated C bindings.
        _bindings.wasmtime_config_async_stack_size_set(config.ptr(), 16 << 20)
        config.max_wasm_stack = 8388608
        self.engine = wt.Engine(config)
        self.linker = wt.Linker(self.engine)
        self.linker.define_wasi()
        self.modules = {}
        self.info = dict(wasmtime=importlib.metadata.version('wasmtime'), maxWasmStack=8388608, hashes={})
        for arm, path in paths.items():
            data = Path(path).read_bytes()
            self.info['hashes'][arm] = hashlib.sha256(data).hexdigest()
            self.modules[arm] = wt.Module(self.engine, data)

    def run(self, request):
        with self.wt.Store(self.engine) as store:
            wasi = self.wt.WasiConfig()
            wasi.argv = ['bench', *request['args']]
            wasi.env = list(request['env'].items())
            for guest, host in request['preopens'].items():
                wasi.preopen_dir(host, guest)
            wasi.stdout_file = request['stdout']
            wasi.stderr_file = request['stderr']
            store.set_wasi(wasi)
            try:
                instance = self.linker.instantiate(store, self.modules[request['arm']])
                instance.exports(store)['_start'](store)
            except self.wt.ExitTrap as error:
                return error.code
            return 0

    def close(self):
        self.linker.close()
        for module in self.modules.values():
            module.close()
        self.engine.close()


def workload_inputs(spec, baseline, candidate):
    if 'workloads' not in spec:
        return [dict(spec, id='workload', project='project', module='command')], {
            'baseline/command': baseline, 'candidate/command': candidate}
    workloads = spec['workloads']
    if not workloads or len({w['id'] for w in workloads}) != len(workloads):
        raise ValueError('the suite needs distinct workload IDs')
    paths = {}
    for work in workloads:
        module = work['module']
        if Path(module).name != module or not module.endswith('.wasm') or not work['project']:
            raise ValueError('expected a .wasm filename and a project for each workload')
        for arm, directory in [('baseline', baseline), ('candidate', candidate)]:
            paths[f'{arm}/{module}'] = str(Path(directory, module))
    return workloads, paths


def suite_estimates(workloads, trials, seed, statistic=statistics.mean):
    by_project = {}
    workload_results = {}
    for work in workloads:
        name = work['id']
        workload_results[name] = estimate([trial[name] for trial in trials], seed, statistic)
        by_project.setdefault(work['project'], []).append(name)
    # Collapse within each trial before bootstrapping. Every draw keeps both arms
    # and all workloads in a block together; each project has equal suite weight.
    def project_logs(trial, names):
        return statistics.mean(math.log(trial[n]['candidate'] / trial[n]['baseline']) for n in names)
    project_blocks = {p: [project_logs(t, names) for t in trials] for p, names in by_project.items()}
    projects = {p: interval(logs, seed, statistic) for p, logs in project_blocks.items()}
    suite = interval([statistics.mean(values) for values in zip(*project_blocks.values())], seed, statistic)
    return dict(workloads=workload_results, projects=projects, suite=suite)


def sample(engine, paths, key, startup, request, work):
    if engine is None:
        # A separate process per observation avoids sharing V8's compiled-code cache.
        with contextlib.closing(V8('v8-tier-up', {key: paths[key]})) as fresh:
            if not startup:
                startup.update(fresh.info, hashes={})
            h = fresh.info['hashes'][key]
            if startup['hashes'].setdefault(key, h) != h:
                raise ValueError(f'{key} changed during the run')
            code = fresh.run(request)
    else:
        code = engine.run(request)
    out = '\n'.join(Path(request[stream]).read_text() for stream in ('stdout', 'stderr'))
    if code != 0:
        raise ValueError(f"{key} {work['id']} exited {code}\n{out[-2000:]}")
    return observation(out, work)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('engine', choices=['wasmtime', 'v8-opt', 'v8-warmed', 'v8-tier-up'])
    parser.add_argument('workload', type=Path)
    parser.add_argument('baseline')
    parser.add_argument('candidate')
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--pairs', type=int, choices=range(15, 31))
    mode.add_argument('--check-only', action='store_true', help='validate both arms once and suppress timings')
    parser.add_argument('--stage1-confirmation', action='store_true',
                        help='30 counterbalanced pairs and a bootstrap median of paired log-ratios')
    parser.add_argument('--seed', type=int, required=True)
    parser.add_argument('--warmups', type=int, default=3)
    parser.add_argument('--preopen', metavar='GUEST=HOST', action='append', default=[])
    args = parser.parse_args()
    if args.stage1_confirmation and args.pairs != 30:
        parser.error('Stage 1 confirmation requires --pairs 30')
    statistic = statistics.median if args.stage1_confirmation else statistics.mean
    cold = args.engine == 'v8-tier-up'
    if args.warmups < 1 and not cold:
        parser.error('warmed measurements require at least one warmup pair')
    preopens = {}
    for value in args.preopen:
        guest, separator, host = value.partition('=')
        if not separator or not guest or not host or not Path(host).is_dir():
            parser.error(f'invalid preopen: {value}')
        preopens[guest] = str(Path(host).resolve())
    spec = json.loads(args.workload.read_text())
    for guest_path, expected in spec.get('fixtures', {}).items():
        guest_dir, filename = guest_path.rsplit('/', 1)
        host_dir = preopens.get(guest_dir)
        if host_dir is None:
            parser.error(f'missing --preopen for {guest_dir}')
        if hashlib.sha256(Path(host_dir, filename).read_bytes()).hexdigest() != expected:
            parser.error(f'fixture hash mismatch for {guest_path}')
    workloads, paths = workload_inputs(spec, args.baseline, args.candidate)
    count = 1 if args.check_only else args.pairs
    rng = random.Random(args.seed)
    orders = {}
    for w in workloads:
        if re.compile(w['checksum']).groups != 1 or not isinstance(w['expected'], str):
            parser.error('checksum needs one capture group and expected needs a string')
        order = ['baseline', 'candidate'] * (count // 2)
        if count % 2:
            order.append(rng.choice(['baseline', 'candidate']))
        if args.stage1_confirmation:
            for i in range(0, count - 1, 2):
                if rng.randrange(2):
                    order[i], order[i+1] = order[i+1], order[i]
        else:
            rng.shuffle(order)
        orders[w['id']] = order
    startup = {}
    trials = []
    warmups = 0 if cold or args.check_only else args.warmups
    with tempfile.TemporaryDirectory() as scratch, contextlib.ExitStack() as resources:
        engine = None
        if not cold:
            engine = Wasmtime(paths) if args.engine == 'wasmtime' else V8(args.engine, paths)
            resources.callback(engine.close)
            startup = engine.info
        streams = dict(stdout=str(Path(scratch, 'out')), stderr=str(Path(scratch, 'err')))
        for index in range(-warmups, count):
            block = {}
            for work in rng.sample(workloads, k=len(workloads)):
                name = work['id']
                first = orders[name][index] if index >= 0 else rng.choice(['baseline', 'candidate'])
                pair = dict(first=first)
                for arm in [first, 'candidate' if first == 'baseline' else 'baseline']:
                    key = f"{arm}/{work['module']}"
                    request = dict(streams, arm=key, args=work['args'], env=work.get('env', {}),
                                   preopens={**work.get('preopens', {}), **preopens})
                    pair[arm] = sample(engine, paths, key, startup, request, work)
                block[name] = pair
            if index >= 0:
                trials.append(block)
    if args.check_only:
        print(json.dumps(dict(engine=args.engine, runtime=startup, verified=[w['id'] for w in workloads])))
        return
    if 'workloads' in spec:
        results = dict(trials=trials, estimates=suite_estimates(workloads, trials, args.seed, statistic))
    else:
        pairs = [t['workload'] for t in trials]
        results = dict(pairs=pairs, estimate=estimate(pairs, args.seed, statistic))
    print(json.dumps(dict(engine=args.engine, runtime=startup, platform=platform.platform(), machine=platform.machine(),
                          nodeOptions=os.environ.get('NODE_OPTIONS', ''), workload=spec, seed=args.seed,
                          preopens=preopens, warmups=warmups, estimator=statistic.__name__+' of paired log-ratios', unit='guest ns', **results), indent=2))


if __name__ == '__main__':
    main()
