import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { createServer } from 'vite';
import { examples } from '../src/examples.ts';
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

try {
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
    if (native.nodes !== studio.nodes || native.edges !== studio.edges || native.reading.labels !== studio.reading.labels) {
      throw new Error(`Mismatched node, edge or label counts for ${item.id}`);
    }
    const file = join(outDir, `${item.id}.png`);
    await browser('screenshot', '--full', file);
    rows.push({ ...item, native, studio });
    console.log(`${item.id.padEnd(32)} fit=${native.fittedFont}/${studio.fittedFont}px  label risks=${native.reading.labelRisks}/${studio.reading.labelRisks}  Studio crossings=${studio.routing.crossings}  backtracks=${studio.routing.backtracks}`);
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
const total = key => ['native', 'studio'].map(side => rows.reduce((sum, row) => sum + row[side].reading[key], 0)).join(' / ');
const readme = `# Side-by-Side Comparisons: Standard Mermaid vs. Mermaid Studio

Every image below renders **identical Mermaid source** in equal side-by-side panels
(left: Standard Mermaid, right: Mermaid Studio). Regenerate at any time with:

\`\`\`sh
npm run compare
\`\`\`

## Reading the rendered SVGs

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
