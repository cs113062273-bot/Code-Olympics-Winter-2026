"""Check production TypeScript results using a direct CP-SAT roster model."""
from collections import defaultdict
import json
from pathlib import Path
import subprocess

from ortools.sat.python import cp_model


def reference(roster, condition):
    model = cp_model.CpModel()
    absences = {(row['staffId'], row['blockId']) for row in roster['absences']}
    actions = condition['actions'] if condition and condition['kind'] == 'joint' else [condition] if condition else []
    absences.update((action['staffId'], action['blockId']) for action in actions if action['kind'] == 'decline')
    per_worker = defaultdict(list)
    per_block = defaultdict(list)
    critical, regular, changed = [], [], []
    for seat in roster['seats']:
        block = seat['blockId']
        options = {None: model.new_bool_var(f"empty/{seat['id']}")}
        for person in roster['staff']:
            worker = person['id']
            if (worker, block) in absences or block not in person['blocks'] or seat['skill'] not in person['skills']:
                continue
            option = model.new_bool_var(f"{worker}/{seat['id']}")
            options[worker] = option
            per_worker[worker].append(option)
            per_block[(worker, block)].append(option)
        model.add_exactly_one(options.values())
        if seat.get('locked'):
            pinned = options.get(seat['published'])
            if pinned is None:
                return None
            model.add(pinned == 1)
        for action in actions:
            if action['kind'] != 'assign' or action['seatId'] != seat['id']:
                continue
            forced = options.get(action['staffId'])
            if forced is None:
                return None
            model.add(forced == 1)
        (critical if seat['critical'] else regular).append(options[None])
        changed.extend(option for worker, option in options.items() if worker != seat['published'])
    for person in roster['staff']:
        model.add(sum(per_worker[person['id']]) <= person['maxShifts'])
    for options in per_block.values():
        model.add_at_most_one(options)
    radix = len(roster['seats']) + 1
    model.minimize(sum(critical) * radix ** 2 + sum(regular) * radix + sum(changed))
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    status = solver.solve(model)
    if status == cp_model.INFEASIBLE:
        return None
    if status != cp_model.OPTIMAL:
        raise RuntimeError(solver.status_name(status))
    return {name: sum(solver.value(option) for option in options)
            for name, options in [('critical', critical), ('regular', regular), ('changed', changed)]}


def main():
    root = Path(__file__).resolve().parent.parent
    raw = subprocess.check_output(['node', 'research/benchmark.ts', '--oracle-input'], cwd=root, encoding='utf8')
    cases = json.loads(raw)
    count = 0
    for case in cases:
        roster = case['roster']
        for scenario in case['scenarios']:
            condition = scenario['condition']
            actual = reference(roster, condition)
            if actual != scenario['expected']:
                raise AssertionError((roster['title'], condition, actual, scenario['expected']))
            count += 1
    print(f'Independent CP-SAT agreed on {count} objectives or infeasibility results across {len(cases)} rosters.')


if __name__ == '__main__':
    main()
