"""Run all methods on identical inputs and report comparisons in separate processes."""
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile
from time import perf_counter


def peak_memory():
    if sys.platform == 'win32':
        import ctypes
        from ctypes import wintypes

        class Counters(ctypes.Structure):
            _fields_ = [('cb', wintypes.DWORD), ('page_faults', wintypes.DWORD)] + [
                (name, ctypes.c_size_t) for name in
                ('peak', 'rss', 'paged_peak', 'paged', 'nonpaged_peak', 'nonpaged', 'pagefile', 'peak_pagefile')]

        counters = Counters()
        counters.cb = ctypes.sizeof(counters)
        current_process = ctypes.windll.kernel32.GetCurrentProcess
        current_process.restype = wintypes.HANDLE
        get_info = ctypes.windll.psapi.GetProcessMemoryInfo
        get_info.argtypes = [wintypes.HANDLE, ctypes.POINTER(Counters), wintypes.DWORD]
        if not get_info(current_process(), ctypes.byref(counters), counters.cb):
            raise OSError('Unable to measure peak process working set.')
        return round(counters.peak / 2**20, 2)
    import resource
    raw = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return round(raw / (2**20 if sys.platform == 'darwin' else 1024), 2)


def cp_sat(input_path):
    from check_cp_sat import reference

    batches = json.loads(Path(input_path).read_text(encoding='utf-8'))
    times, results = [], []
    for batch in batches:
        start = perf_counter()
        results.append([reference(batch['roster'], action) for action in batch['actions']])
        times.append((perf_counter() - start) * 1000)
    print(json.dumps({'method': 'cp-sat', 'results': results, 'durations': times, 'milliseconds': quantiles(times), 'peakMiB': peak_memory()}))


def quantiles(values):
    ordered = sorted(values)
    return [round(ordered[math.ceil(p * len(ordered)) - 1], 3) for p in (.5, .95)]


def main():
    root = Path(__file__).resolve().parent.parent
    node = ['node', 'research/residual-benchmark.ts']
    data = subprocess.check_output(node + ['prepare'], cwd=root, encoding='utf-8')
    batches = json.loads(data)
    methods = []
    with tempfile.TemporaryDirectory(prefix='rosterdelta-comparison-') as directory:
        incoming = Path(directory) / 'input.json'
        proofs = Path(directory) / 'proofs.ndjson'
        incoming.write_text(data, encoding='utf-8')
        for name in ('residual', 'fresh', 'verify', 'greedy'):
            methods.append(json.loads(subprocess.check_output(node + [name, incoming, proofs], cwd=root, encoding='utf-8')))
        methods.append(json.loads(subprocess.check_output([sys.executable, __file__, '--cp-sat', incoming], cwd=root, encoding='utf-8')))
    known = methods[0]['results']
    count = sum(len(batch['actions']) for batch in batches)
    suites = sorted({batch['suite'] for batch in batches})
    for method in methods:
        durations = method.pop('durations')
        # Each duration covers one roster's whole batch of conditions, measured after the base solve.
        method['bySuite'] = {suite: {'batchMs': quantiles([d for d, b in zip(durations, batches) if b['suite'] == suite]),
                                     'totalMs': round(sum(d for d, b in zip(durations, batches) if b['suite'] == suite), 1)}
                             for suite in suites}
        actual = method.pop('results')
        assert len(actual) == len(known) and all(len(a) == len(b) for a, b in zip(actual, known))
        method['agreement'] = sum(a == b for row_a, row_b in zip(actual, known) for a, b in zip(row_a, row_b))
        if method['method'] != 'greedy':
            assert method['agreement'] == count, method
    print(json.dumps({'rosters': len(batches), 'scenarios': count,
                      'suites': {suite: {'rosters': sum(b['suite'] == suite for b in batches),
                                         'scenarios': sum(len(b['actions']) for b in batches if b['suite'] == suite)} for suite in suites},
                      'methods': methods}, indent=2))


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--cp-sat':
        cp_sat(sys.argv[2])
    else:
        main()
