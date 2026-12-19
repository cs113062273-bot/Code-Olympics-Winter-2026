// The sample rosters offered as tabs, each with the question it is meant to show.
import showcase from '../../cases/showcase.json' with { type: 'json' }
import bottleneck from '../../cases/bottleneck.json' with { type: 'json' }
import tie from '../../cases/tie.json' with { type: 'json' }
import crossBlock from '../../cases/cross-block.json' with { type: 'json' }

export const examples = [
  { value: showcase, summary: 'Compare two audio leads and see the moves each choice requires.' },
  { value: bottleneck, summary: 'Find the only person who can keep a critical post covered.' },
  { value: tie, summary: 'See two replacements with exactly the same cost.' },
  { value: crossBlock, summary: 'Trace how a morning assignment changes the evening crew.' },
]
