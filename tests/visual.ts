import ELK from 'elkjs/lib/elk-api.js';
import workerUrl from 'elkjs/lib/elk-worker.min.js?url';
import { parseSource, renderNative } from '../src/parser.ts';
import { layoutGraph } from '../src/layout.ts';
import { renderDiagram } from '../src/render.ts';
import { browserMeasure } from '../src/text.ts';
import { renderingCases } from './fixtures/rendering-cases.ts';
import { layoutMetrics, svgReadingMetrics } from './route-metrics.ts';
import type { ReadingMetrics, RouteMetrics } from './route-metrics.ts';

interface PanelMetrics {
  width: number;
  height: number;
  fittedFont: number;
  nodes: number;
  edges: number;
  layout?: string;
  routing?: RouteMetrics;
  reading?: ReadingMetrics;
}

interface Comparison {
  id: string;
  native?: PanelMetrics;
  studio?: PanelMetrics;
  error?: string;
}

interface Canvas {
  width: number;
  height: number;
}

declare global {
  interface Window {
    renderComparisons: (ids: string[], canvas?: Canvas) => Promise<Comparison[]>;
    renderShowcase: (id: string, title?: string) => Promise<Comparison>;
    comparisonResults: Comparison[];
  }
}

const engine = new ELK({ workerFactory: () => new Worker(workerUrl) });
const measure = browserMeasure();
const main = document.querySelector<HTMLElement>('#comparisons')!;
const mount = document.querySelector<HTMLElement>('#mount')!;

function panel(parent: HTMLElement, name: string, svg: SVGSVGElement, flowchart: boolean, canvas?: Canvas): PanelMetrics {
  const container = document.createElement('div');
  container.className = 'panel';
  const caption = document.createElement('div');
  caption.className = 'caption';
  const drawing = document.createElement('div');
  drawing.className = 'drawing';
  if (canvas) drawing.style.height = `${canvas.height + 24}px`;
  drawing.append(svg);
  container.append(caption, drawing);
  parent.append(container);
  const { x, y, width, height } = svg.viewBox.baseVal;
  const scale = Math.min((drawing.clientWidth - 24) / width, (drawing.clientHeight - 24) / height, 1.3);
  svg.style.width = `${width}px`;
  svg.style.height = `${height}px`;
  svg.style.left = `${(drawing.clientWidth - width * scale) / 2}px`;
  svg.style.top = `${(drawing.clientHeight - height * scale) / 2}px`;
  svg.style.transform = `scale(${scale})`;
  svg.style.backgroundColor ||= '#fff';
  const label = svg.querySelector('.node .node-label, .node .nodeLabel, .messageText') ?? svg.querySelector('text');
  const font = label ? Number.parseFloat(getComputedStyle(label).fontSize) : 16;
  const metrics = {
    width: Math.round(width), height: Math.round(height), fittedFont: Math.round(font * scale * 10) / 10,
    nodes: svg.querySelectorAll('.node').length,
    edges: svg.querySelectorAll('.edge, .flowchart-link').length,
    layout: svg.dataset.layout,
    reading: flowchart ? svgReadingMetrics(svg) : undefined,
  };
  caption.textContent = `${name} | ${metrics.width} x ${metrics.height} | fitted label ${metrics.fittedFont}px`;
  svg.dataset.originalViewBox = `${x} ${y} ${width} ${height}`;
  return metrics;
}

async function renderPair(id: string, title?: string, canvas?: Canvas): Promise<Comparison> {
  const example = renderingCases.find(item => item.id === id);
  if (!example) throw new Error(`Unknown comparison case: ${id}`);
  const article = document.createElement('article');
  const heading = document.createElement('h2');
  heading.textContent = title ? `${title} — Standard Mermaid vs. Mermaid Studio` : id;
  const pair = document.createElement('div');
  pair.className = 'pair';
  if (canvas) pair.style.width = `${2 * (canvas.width + 24) + 1}px`;
  article.append(heading, pair);
  main.append(article);
  const result: Comparison = { id };
  const markup = await renderNative(example.source, mount);
  const template = document.createElement('template');
  template.innerHTML = markup;
  const native = template.content.querySelector('svg')!;
  const graph = await parseSource(example.source);
  if ((graph.kind === 'native') !== Boolean(example.native)) throw new Error(`Unexpected renderer for ${id}`);
  native.style.backgroundColor = graph.background;
  result.native = panel(pair, 'Standard Mermaid', native, graph.kind === 'flowchart', canvas);
  const drawing = pair.querySelector<HTMLElement>('.drawing')!;
  let studio: SVGSVGElement;
  let routing: RouteMetrics | undefined;
  if (graph.kind === 'flowchart') {
    const layout = await layoutGraph(graph, engine, {
      automatic: true, detail: true, measure, aspectRatio: (drawing.clientWidth - 24) / (drawing.clientHeight - 24),
    });
    routing = layoutMetrics(layout);
    studio = renderDiagram(layout, () => {});
  } else {
    studio = native.cloneNode(true) as SVGSVGElement;
  }
  const name = graph.kind === 'flowchart' ? 'Mermaid Studio' : 'Mermaid Studio (native)';
  result.studio = { ...panel(pair, name, studio, graph.kind === 'flowchart', canvas), routing };
  if (graph.kind === 'flowchart') {
    const edges = graph.edges.filter(edge => edge.stroke !== 'invisible');
    for (const side of [result.native, result.studio]) {
      if (side.nodes !== graph.nodes.length || side.edges !== edges.length
        || (side.reading?.labels ?? 0) !== edges.filter(edge => edge.label).length) {
        throw new Error(`Node, edge or label count mismatch for ${id}`);
      }
    }
  }
  return result;
}

window.renderComparisons = async (ids, canvas) => {
  document.body.classList.remove('showcase');
  main.replaceChildren();
  const results: Comparison[] = [];
  for (const id of ids) {
    try {
      results.push(await renderPair(id, undefined, canvas));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({ id, error: message });
      const failure = document.createElement('div');
      failure.className = 'panel failure';
      failure.textContent = message;
      main.lastElementChild?.querySelector('.pair')?.append(failure);
    }
  }
  window.comparisonResults = results;
  return results;
};

window.renderShowcase = async (id, title) => {
  document.body.classList.add('showcase');
  main.replaceChildren();
  const result = await renderPair(id, title);
  window.comparisonResults = [result];
  return result;
};

window.addEventListener('pagehide', () => engine.terminateWorker());
const selected = new URLSearchParams(location.search).get('case');
await window.renderComparisons(selected ? selected.split(',') : ['branch-tb', 'checkout']);
