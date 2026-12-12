"""Design experiment for single-edge roster counterfactuals on synthetic inputs."""

from dataclasses import dataclass
from itertools import product
from random import Random
from statistics import median
from time import perf_counter

import numpy as np
import scipy
from ortools import __version__ as ortools_version
from ortools.graph.python import min_cost_flow
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import bellman_ford, dijkstra


@dataclass
class Roster:
    limits: list
    seats: list


def generate(seed, staff, blocks, seats_per_block, density):
    rng = Random(seed)
    limits = [rng.randint(1, blocks) for _ in range(staff)]
    published_load = [0] * staff
    seats = []
    for block in range(blocks):
        published = rng.sample(range(staff), seats_per_block)
        absent = rng.choice(published)
        for original in published:
            published_load[original] += 1
            eligible = [worker for worker in range(staff)
                        if worker != absent and (worker == original or rng.random() < density)]
            seats.append((block, original, rng.random() < 0.35, eligible))
    return Roster([max(limit, load) for limit, load in zip(limits, published_load)], seats)


def model(roster):
    arcs, assignments, work_blocks = [], {}, {}
    staff = len(roster.limits)
    blocks = max(seat[0] for seat in roster.seats) + 1
    first_seat = 1 + staff * (blocks + 1)
    supply = [len(roster.seats)] + [0] * (first_seat - 1) + [-1] * len(roster.seats)
    radix = len(roster.seats) + 1
    for worker, limit in enumerate(roster.limits):
        arcs.append((0, 1 + worker, limit, 0))
        for block in range(blocks):
            block_node = 1 + staff + staff * block + worker
            work_blocks[(worker, block)] = len(arcs)
            arcs.append((1 + worker, block_node, 1, 0))
    for index, (block, original, critical, eligible) in enumerate(roster.seats):
        seat_node = first_seat + index
        arcs.append((0, seat_node, 1, (radix**2 if critical else radix) + 1))
        for worker in eligible:
            block_node = 1 + staff + staff * block + worker
            assignments[(index, worker)] = len(arcs)
            arcs.append((block_node, seat_node, 1, int(worker != original)))
    return np.array(arcs, dtype=np.int64).T, np.array(supply), assignments, work_blocks


def solve(arcs, supply, query=None):
    tails, heads, original_capacities, costs = arcs
    capacities = original_capacities.copy()
    balance = supply.copy()
    fixed_cost = 0
    if query is not None:
        index, fixed_value = query
        capacities[index] = 0
        balance[tails[index]] -= fixed_value
        balance[heads[index]] += fixed_value
        fixed_cost = int(fixed_value * costs[index])
    solver = min_cost_flow.SimpleMinCostFlow()
    edge_ids = solver.add_arcs_with_capacity_and_unit_cost(tails, heads, capacities, costs)
    solver.set_nodes_supplies(np.arange(len(balance), dtype=np.int32), balance)
    status = solver.solve()
    if status == solver.INFEASIBLE:
        return None, None
    if status != solver.OPTIMAL:
        raise RuntimeError(f'Unexpected baseline status {status}')
    return solver.optimal_cost() + fixed_cost, solver.flows(edge_ids)


def sparse(arcs, size):
    tails, heads, costs = np.asarray(arcs, dtype=np.int64).T
    return csr_matrix((costs, (tails, heads)), shape=(size, size))


def query_all(arcs, supply, cost, flow, queries):
    tails, heads, capacities, costs = arcs
    forward = flow < capacities
    backward = flow > 0
    left = np.concatenate((tails[forward], heads[backward]))
    right = np.concatenate((heads[forward], tails[backward]))
    weight = np.concatenate((costs[forward], -costs[backward]))
    residual = list(zip(left, right, weight))
    n = len(supply)
    potential = bellman_ford(sparse(residual + [(n, node, 0) for node in range(n)], n + 1),
                             directed=True, indices=n)[:n].astype(np.int64)
    reduced = weight + potential[left] - potential[right]
    if np.any(reduced < 0):
        raise AssertionError('The baseline flow failed the reduced-cost check')

    # A forced unit arc needs a path back from its head. A forbidden used arc
    # is equivalent to sending a unit along its residual reverse arc.
    return_paths = [(heads[i], tails[i], costs[i]) if value else (tails[i], heads[i], -costs[i])
                    for i, value in queries]
    sources = sorted({source for source, _, _ in return_paths})
    distances = dijkstra(sparse(list(zip(left, right, reduced)), n), directed=True, indices=sources)
    row = {source: index for index, source in enumerate(sources)}
    answers = []
    for source, target, closing_cost in return_paths:
        distance = distances[row[source], target]
        delta = None if np.isinf(distance) else int(distance) - potential[source] + potential[target] + closing_cost
        answers.append(None if delta is None else cost + int(delta))
    return answers, len(sources)


def enumerate_rosters(roster, force=None, forbid=None):
    """Brute-force the roster specification directly, without using a flow model."""
    radix = len(roster.seats) + 1
    best = None
    choices = [eligible + [None] for _, _, _, eligible in roster.seats]
    for picks in product(*choices):
        if force is not None and picks[force[0]] != force[1]:
            continue
        work = [(worker, seat[0]) for worker, seat in zip(picks, roster.seats) if worker is not None]
        if forbid in work or len(set(work)) != len(work):
            continue
        if any(picks.count(worker) > limit for worker, limit in enumerate(roster.limits)):
            continue
        costs = [((radix**2 if critical else radix) if worker is None else 0) + int(worker != original)
                 for worker, (_, original, critical, _) in zip(picks, roster.seats)]
        score = sum(costs)
        if best is None or score < best:
            best = score
    return best


def cases(roster):
    arcs, supply, assignments, work_blocks = model(roster)
    cost, flow = solve(arcs, supply)
    labeled_queries = [((index, 1), seat, None) for seat, index in assignments.items() if flow[index] == 0]
    labeled_queries += [((index, 0), None, block) for block, index in work_blocks.items() if flow[index] == 1]
    return arcs, supply, cost, flow, labeled_queries


def correctness():
    cut = Roster([0, 1], [(0, 0, True, [0, 1])])
    event = Roster([0, 1, 1, 1, 1, 1], [
        (0, 0, True, [1, 2]),  # Audio: Alex was absent. Bo or Chen can take over.
        (0, 1, False, [1, 5]),  # Stage desk: Bo or Finn.
        (0, 2, False, [2, 3]),  # Check-in: Chen or Dee.
        (0, 3, False, [3, 4]),  # Runner: Dee or Eli.
    ])
    assert enumerate_rosters(event) == 2
    assert enumerate_rosters(event, force=(0, 2)) == 3
    assert enumerate_rosters(event, forbid=(1, 0)) == 4
    assert enumerate_rosters(cut, force=(0, 0)) is None
    samples = [cut, event] + [generate(seed, 5, 2, 2, 0.55) for seed in range(30)]
    total = 0
    for roster in samples:
        arcs, supply, cost, flow, labeled = cases(roster)
        queries = [query for query, _, _ in labeled]
        answers, _ = query_all(arcs, supply, cost, flow, queries)
        if cost != enumerate_rosters(roster):
            raise AssertionError('Base roster differs from exhaustive enumeration')
        for answer, (query, force, forbid) in zip(answers, labeled):
            if answer != enumerate_rosters(roster, force, forbid) or answer != solve(arcs, supply, query)[0]:
                raise AssertionError(f'Counterfactual differs from oracle: {query}')
        total += len(labeled)
    print(f'Oracle: {len(samples)} base problems and {total} scenarios agree (including an impossible force).')


def benchmark():
    print(f'Versions: OR-Tools {ortools_version}, SciPy {scipy.__version__}, NumPy {np.__version__}')
    configs = [(24, 3, 10, 0.18), (60, 4, 14, 0.18), (100, 4, 18, 0.35)]
    for config in configs:
        counts, nodes, edges, sources, graph_ms, baseline_ms = [], [], [], [], [], []
        for seed in range(5):
            arcs, supply, cost, flow, labeled = cases(generate(200 + seed, *config))
            queries = [query for query, _, _ in labeled]
            queries_start = perf_counter()
            answers, source_count = query_all(arcs, supply, cost, flow, queries)
            graph_ms.append((perf_counter() - queries_start) * 1000)

            baseline_start = perf_counter()
            expected = [solve(arcs, supply, query)[0] for query in queries]
            baseline_ms.append((perf_counter() - baseline_start) * 1000)
            if answers != expected:
                raise AssertionError(f'Residual sensitivity disagrees with full re-solving: {config}, {seed}')
            counts.append(len(queries))
            nodes.append(len(supply))
            edges.append(arcs.shape[1])
            sources.append(source_count)
        print(f'{config}: nodes={median(nodes)}, arcs={median(edges)}, scenarios={median(counts)} '
              f'(total {sum(counts)}), sources={median(sources)}, '
              f'residual median={median(graph_ms):.2f} ms, per-query OR-Tools median={median(baseline_ms):.2f} ms')


if __name__ == '__main__':
    correctness()
    benchmark()
