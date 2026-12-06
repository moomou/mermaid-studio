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
    const file = join(outDir, `${item.id}.png`);
    await browser('screenshot', '--full', file);
    rows.push({
      id: item.id,
      title: item.title,
      summary: item.summary,
      nativeSize: `${result.native.width} x ${result.native.height}`,
      studioSize: `${result.studio.width} x ${result.studio.height}`,
      nativeFont: result.native.fittedFont,
      studioFont: result.studio.fittedFont,
      sharpJoins: result.studio.routing?.sharpJoins ?? 0,
      crossings: result.studio.routing?.crossings ?? 0,
      intrusions: result.studio.routing?.groupIntrusions ?? 0,
    });
    console.log(`${item.id.padEnd(32)} native=${result.native.fittedFont}px  studio=${result.studio.fittedFont}px  cross=${result.studio.routing?.crossings ?? 0}  intr=${result.studio.routing?.groupIntrusions ?? 0}  sharp=${result.studio.routing?.sharpJoins ?? 0}`);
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

const readme = `# Side-by-Side Comparisons: Standard Mermaid vs. Mermaid Studio

Every image below renders **identical Mermaid source** in equal side-by-side panels
(left: Standard Mermaid, right: Mermaid Studio). Regenerate at any time with:

\`\`\`sh
npm run compare
\`\`\`

| Diagram | Standard Mermaid (fitted label) | Mermaid Studio (fitted label) | Edge Crossings | Group Intrusions | Sharp Joins |
| --- | ---: | ---: | ---: | ---: | ---: |
${rows.map(r => `| [${r.title}](#${r.id}) | ${r.nativeSize} (${r.nativeFont}px) | ${r.studioSize} (${r.studioFont}px) | ${r.crossings} | ${r.intrusions} | ${r.sharpJoins} |`).join('\n')}

${rows.map(r => `## ${r.title}\n<a id="${r.id}"></a>\n\n${r.summary}.\n\n![${r.title}: Standard Mermaid vs. Mermaid Studio](./${r.id}.png)\n`).join('\n')}`;

writeFileSync(join(outDir, 'README.md'), readme);
console.log(`Generated ${rows.length} side-by-side comparisons in ${outDir}`);
