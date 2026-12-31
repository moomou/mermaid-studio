import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { createServer } from 'vite';
import { examples } from '../src/examples.ts';
import { renderingCases } from './fixtures/rendering-cases.ts';
import { showcaseCases } from './fixtures/showcase-cases.ts';

const run = promisify(execFile);

const outDir = resolve(process.argv[2] ?? 'comparisons');
mkdirSync(outDir, { recursive: true });

const featured = [
  {
    id: 'deployment',
    title: examples.find(item => item.id === 'deployment').name,
    summary: '24-node production deployment flow with 5 declared boundaries and cross-stage feedback',
  },
  {
    id: 'data',
    title: examples.find(item => item.id === 'data').name,
    summary: 'Nested ingestion, batch compute, quality gate, and serving pipeline with alert loops',
  },
  ...showcaseCases.map(({ id, title, summary }) => ({ id, title, summary })),
];

const server = await createServer({
  server: {
    host: '127.0.0.1',
    port: 0,
    strictPort: false,
    hmr: false,
    watch: { usePolling: true, interval: 60_000, ignored: ['**/node_modules/**', '**/docs/**', '**/.git/**'] },
  },
  logLevel: 'silent',
});

const session = `mermaid-showcase-${process.pid}`;
async function browser(...args) {
  const { stdout } = await run('agent-browser', ['--session', session, '--json', ...args], {
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const response = JSON.parse(stdout);
  if (!response.success) throw new Error(JSON.stringify(response.error));
  return response.data;
}

const rows = [];
const corpus = [];
const ids = renderingCases.map(item => item.id);
const fallbackCount = renderingCases.filter(item => item.native).length;

try {
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate comparison case ID');
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('Could not resolve local dev server address.');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  await browser('open', `${baseUrl}/tests/visual.html`);
  await browser('set', 'viewport', '1800', '690');
  await browser('wait', '--fn', 'typeof window.renderShowcase === "function" && window.comparisonResults?.length > 0');

  for (const item of featured) {
    const { result } = await browser('eval', `window.renderShowcase(${JSON.stringify(item.id)}, ${JSON.stringify(item.title)})`);
    const { native, studio } = result;
    if (!native.reading || !studio.reading || !studio.routing) throw new Error(`Missing flowchart metrics for ${item.id}`);
    const file = join(outDir, `${item.id}.png`);
    await browser('screenshot', '--full', file);
    rows.push({ ...item, native, studio });
    console.log(`${item.id.padEnd(32)} fit=${native.fittedFont}/${studio.fittedFont}px  label risks=${native.reading.labelRisks}/${studio.reading.labelRisks}  Studio crossings=${studio.routing.crossings}  backtracks=${studio.routing.backtracks}`);
  }

  for (const [width, height] of [[860, 566], [764, 366], [366, 566]]) {
    const cases = [];
    for (let i = 0; i < ids.length; i += 4) {
      const batch = ids.slice(i, i + 4);
      const { result } = await browser('eval', `window.renderComparisons(${JSON.stringify(batch)}, {width:${width},height:${height}})`);
      if (result.length !== batch.length || result.some((item, j) => item.id !== batch[j])) throw new Error('Incomplete comparison batch');
      for (const item of result) {
        if (item.error) throw new Error(`${item.id} at ${width} x ${height}: ${item.error}`);
        if (item.studio.routing) cases.push(item);
      }
    }
    if (cases.length !== ids.length - fallbackCount) throw new Error('Unexpected structured case count');
    corpus.push({ width, height, cases });
    console.log(`${width} x ${height}: ${cases.length} flowcharts, ${fallbackCount} native fallbacks`);
  }

  const { errors } = await browser('errors');
  if (errors?.length) throw new Error(`Browser errors during showcase generation: ${JSON.stringify(errors)}`);
} finally {
  try {
    await browser('close');
  } catch {
    // Session may already be closed if launch failed.
  }
  await server.close();
}

const link = row => `[${row.title}](#${row.id})`;
const size = panel => `${panel.width} x ${panel.height} (${panel.fittedFont}px)`;
const pair = (row, key) => `${row.native.reading[key]} / ${row.studio.reading[key]}`;
const total = (key, cases = rows) => ['native', 'studio'].map(side => cases.reduce((sum, row) => sum + row[side].reading[key], 0)).join(' / ');
const readingKeys = ['traceLength', 'excessLength', 'longestDetour', 'labelRisks', 'headingHits', 'tightTurns'];
const routeKeys = ['crossings', 'solidCrossings', 'backtracks', 'opposingPorts', 'groupIntrusions', 'sharpJoins', 'labelWraps', 'obscuredMarkers'];
const csv = [
  ['case', 'width', 'height', 'nodes', 'edges', 'labels', 'nativeFit', 'studioFit',
    ...readingKeys.flatMap(key => [`native_${key}`, `studio_${key}`]), ...routeKeys],
  ...corpus.flatMap(({ width, height, cases }) => cases.map(({ id, native, studio }) => [
    id, width, height, studio.nodes, studio.edges, studio.reading.labels, native.fittedFont, studio.fittedFont,
    ...readingKeys.flatMap(key => [native.reading[key], studio.reading[key]]), ...routeKeys.map(key => studio.routing[key]),
  ])),
];
writeFileSync(join(outDir, 'corpus.csv'), `${csv.map(row => row.join(',')).join('\n')}\n`);

const readme = `# Side-by-Side Comparisons: Standard Mermaid vs. Mermaid Studio

Every image below renders **identical Mermaid source** in equal side-by-side panels
(left: Standard Mermaid, right: Mermaid Studio). Regenerate at any time with:

\`\`\`sh
npm run compare
\`\`\`

## Whole corpus

Each canvas runs the **same ${ids.length} cases**. The ${fallbackCount} expected native fallbacks are
checked but not counted as Studio results. Each row summarizes the same
${ids.length - fallbackCount} flowcharts. Fit compares node text in Studio against Standard, rounded to
0.1px. Other pairs are **Standard / Studio**.

| Usable canvas | Fit: larger / equal / smaller | Below 8px | Label risks | Heading hits | Tight turns | Wire length | Excess length |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${corpus.map(({ width, height, cases }) => {
  const fit = [1, 0, -1].map(sign => cases.filter(r => Math.sign(r.studio.fittedFont - r.native.fittedFont) === sign).length);
  const small = ['native', 'studio'].map(side => cases.filter(r => r[side].fittedFont < 8).length);
  return `| ${width} x ${height} | ${fit.join(' / ')} | ${small.join(' / ')} | ${total('labelRisks', cases)} | ${total('headingHits', cases)} | ${total('tightTurns', cases)} | ${total('traceLength', cases)} | ${total('excessLength', cases)} |`;
}).join('\n')}

| Studio canvas | Crossing pairs (both solid) | Backtracks | Opposing ports | Group intrusions | Sharp joins | Extra label lines | Obscured markers |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${corpus.map(({ width, height, cases }) => {
  const sum = key => cases.reduce((n, r) => n + r.studio.routing[key], 0);
  return `| ${width} x ${height} | ${sum('crossings')} (${sum('solidCrossings')}) | ${routeKeys.slice(2).map(sum).join(' | ')} |`;
}).join('\n')}

[Per-case results](./corpus.csv) include the longest detour in each drawing.
The 8px cutoff flags small fitted node text for inspection, not a legibility guarantee.
Excess length sums how much farther each path travels than a straight line
between its ends, including loops. Extra label lines exclude explicit line breaks.
Obscured markers count endpoints whose marker centerline runs under a label.
Counts are not scores: a dense rank can require many crossings, while a single
long return or an unreadable label can make a sparse graph hard to follow.

## Featured comparisons

Pairs are **Standard / Studio**. The panels have the same node, visible edge and
edge-label counts. Fitted size is for node text; zoom may still be necessary.

| Diagram | Standard (fitted text) | Studio (fitted text) | Label risks | Heading hits | Tight turns | Wire length |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
${rows.map(r => `| ${link(r)} | ${size(r.native)} | ${size(r.studio)} | ${pair(r, 'labelRisks')} | ${pair(r, 'headingHits')} | ${pair(r, 'tightTurns')} | ${pair(r, 'traceLength')} |`).join('\n')}
| **Total** | | | **${total('labelRisks')}** | **${total('headingHits')}** | **${total('tightTurns')}** | **${total('traceLength')}** |

Both sides use the same browser measurements before fitting. A **label risk** is an
edge label with no matching path or another path within six units of its box
(${rows.reduce((sum, r) => sum + r.studio.reading.labels, 0)} labels per side). **Heading hits** count heading boxes touched by a wire.
**Tight turns** count paths turning at least 60 degrees across two adjacent spans
of about eight units each, including bends inside a single curve. **Wire length**
sums path lengths in SVG units, including each traversal of a shared stem.

## Studio routing checks

| Diagram | Crossing pairs | Backtracks | Opposing ports | Group intrusions | Sharp joins |
| --- | ---: | ---: | ---: | ---: | ---: |
${rows.map(r => {
  const m = r.studio.routing;
  return `| ${link(r)} | ${m.crossings} | ${m.backtracks} | ${m.opposingPorts} | ${m.groupIntrusions} | ${m.sharpJoins} |`;
}).join('\n')}

Crossings count pairs of sampled curves, not distinct intersection points.
Backtracks count directed solid backbone edges returning to an earlier section
or reversing by more than one node font size within a common flow direction. Feedback
and row wraps into later sections are not reversals. Opposing ports count
arrivals and departures less than ten units apart at the same entity.
Intrusions count wires entering unrelated declared groups. Sharp joins measure
tangent discontinuities, not curvature. These are diagnostics, not a combined
score: trace the main path, check grouping and read each return label in context.

${rows.map(r => `## ${r.title}\n<a id="${r.id}"></a>\n\n${r.summary}.\n\n![${r.title}: Standard Mermaid vs. Mermaid Studio](./${r.id}.png)\n`).join('\n')}`;

writeFileSync(join(outDir, 'README.md'), readme);
console.log(`Generated ${rows.length} side-by-side comparisons in ${outDir}`);
