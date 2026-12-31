import type { Box, CurvePath, DiagramLayout, Point } from '../src/model.ts';
import { curvesCross, distance, mix, sampleCurve, sampleIntersectsBox, segmentIntersectsBox } from '../src/curves.ts';
import { flowBacktracks } from '../src/flow-routing.ts';
import { markerDepth } from '../src/geometry.ts';

export interface ReadingMetrics {
  traceLength: number;
  excessLength: number;
  longestDetour: number;
  tightTurns: number;
  labelRisks: number;
  labels: number;
  headingHits: number;
}

interface Trace {
  id: string;
  length: number;
  points: Point[];
}

export function readingMetrics(traces: Trace[], labels: { id: string; box: Box }[], headings: Box[]): ReadingMetrics {
  const touches = (trace: Trace, box: Box) =>
    trace.points.some((point, i) => i > 0 && segmentIntersectsBox(trace.points[i - 1], point, box));
  const labelRisks = labels.filter(({ id, box }) => {
    const near = { x: box.x - 6, y: box.y - 6, width: box.width + 12, height: box.height + 12 };
    const owners = new Set(traces.filter(trace => touches(trace, near)).map(trace => trace.id));
    return owners.size !== 1 || !owners.has(id);
  }).length;
  const tightTurns = traces.filter(({ points }) => points.some((p, i) => {
    const a = points[i - 2];
    const b = points[i + 2];
    if (!a || !b) return false;
    // Two adjacent 8-unit spans can turn sharply even inside a single cubic.
    const dot = (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y);
    const lengths = distance(a, p) * distance(p, b);
    return lengths > 0 && dot <= 0.5 * lengths;
  })).length;
  const detours = traces.map(({ length, points }) => Math.max(0, length - distance(points[0], points.at(-1)!)));
  return {
    traceLength: Math.round(traces.reduce((total, trace) => total + trace.length, 0)),
    excessLength: Math.round(detours.reduce((sum, length) => sum + length, 0)),
    longestDetour: Math.round(Math.max(0, ...detours)),
    tightTurns, labelRisks, labels: labels.length,
    headingHits: headings.filter(box => traces.some(trace => touches(trace, box))).length,
  };
}

export function svgReadingMetrics(svg: SVGSVGElement): ReadingMetrics {
  // Compare both renderers in drawing units, independent of CSS fitting and nested translations.
  const toDrawing = svg.getScreenCTM()!.inverse();
  const bounds = (element: Element): Box => {
    const rect = element.getBoundingClientRect();
    const { x, y } = new DOMPoint(rect.left, rect.top).matrixTransform(toDrawing);
    const end = new DOMPoint(rect.right, rect.bottom).matrixTransform(toDrawing);
    return { x, y, width: end.x - x, height: end.y - y };
  };
  const traces = [...svg.querySelectorAll<SVGPathElement>('path.flowchart-link, path.edge-line')].map(path => {
    const id = path.dataset.id ?? path.closest<SVGGElement>('g.edge')?.dataset.edge;
    if (!id) throw new Error('Cannot identify a rendered flowchart path.');
    const transform = toDrawing.multiply(path.getScreenCTM()!);
    const length = path.getTotalLength();
    const steps = Math.max(1, Math.ceil(length / 4));
    const points = Array.from({ length: steps + 1 }, (_, i) =>
      path.getPointAtLength(length * i / steps).matrixTransform(transform));
    return { id, length, points };
  });
  const ids = new Set(traces.map(trace => trace.id));
  const labels = [...svg.querySelectorAll<SVGGElement>('g.edgeLabel > g.label, g[data-label-for]')]
    .filter(label => label.textContent?.trim())
    .map(label => {
      const id = label.dataset.id ?? label.dataset.labelFor;
      if (!id || !ids.has(id)) throw new Error(`No path for edge label "${label.textContent}".`);
      return { id, box: bounds(label) };
    });
  const headings = [...svg.querySelectorAll('.cluster-label, .group-label, .section-title')].map(bounds);
  return readingMetrics(traces, labels, headings);
}

interface CurveMetrics {
  length: number;
  sharpJoins: number;
  segments: number;
  maxJoinAngle: number;
}

export interface RouteMetrics extends CurveMetrics {
  crossings: number;
  solidCrossings: number;
  labelWraps: number;
  obscuredMarkers: number;
  groupIntrusions: number;
  opposingPorts: number;
  backtracks: number;
}

export function layoutMetrics(layout: DiagramLayout): RouteMetrics {
  const visible = layout.edges.filter(edge => edge.edge.stroke !== 'invisible');
  const base = curveMetrics(visible.flatMap(edge => edge.curves ?? []));
  const samples = visible.map(({ edge, curves }) => {
    if (!curves?.length) throw new Error(`No geometry for visible edge "${edge.id}".`);
    return { edge, paths: curves.map(curve => sampleCurve(curve)) };
  });
  let crossings = 0;
  let solidCrossings = 0;
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) {
      const a = samples[i];
      const b = samples[j];
      const shareEndpoint = a.edge.source === b.edge.source || a.edge.source === b.edge.target
        || a.edge.target === b.edge.source || a.edge.target === b.edge.target;
      if (a.paths.some(path => b.paths.some(other => curvesCross(path, other, shareEndpoint)))) {
        crossings++;
        if (a.edge.stroke !== 'dotted' && b.edge.stroke !== 'dotted') solidCrossings++;
      }
    }
  }
  const parents = new Map([...layout.graph.nodes, ...layout.graph.groups].map(entity => [entity.id, entity.parent]));
  const inside = (id: string, groupId: string): boolean => {
    let current: string | undefined = id;
    while (current) { if (current === groupId) return true; current = parents.get(current); }
    return false;
  };
  let groupIntrusions = 0;
  for (const item of samples) {
    for (const group of layout.groups) {
      if (inside(item.edge.source, group.group.id) || inside(item.edge.target, group.group.id)) continue;
      const box = { x: group.x + 2, y: group.y + 2, width: Math.max(0, group.width - 4), height: Math.max(0, group.height - 4) };
      if (item.paths.some(path => sampleIntersectsBox(path, box))) groupIntrusions++;
    }
  }
  let opposingPorts = 0;
  for (const a of samples) for (const b of samples) {
    if (a !== b && a.edge.target === b.edge.source && distance(a.paths.at(-1)!.points.at(-1)!, b.paths[0].points[0]) < 10) opposingPorts++;
  }
  const labelWraps = visible.reduce((total, route) => total + (route.label
    ? Math.max(0, route.label.lines.length - route.edge.label.split('\n').length) : 0), 0);
  let obscuredMarkers = 0;
  for (const { edge, curves } of visible) {
    const first = curves![0];
    const last = curves!.at(-1)!.segments.at(-1)!;
    for (const [marker, tip, control] of [
      [edge.startMarker, first.start, first.segments[0].control1],
      [edge.endMarker, last.end, last.control2],
    ] as const) {
      if (marker === 'none' || distance(tip, control) < 1e-6) continue;
      const back = mix(tip, control, markerDepth[marker] / distance(tip, control));
      if (visible.some(route => route.label && segmentIntersectsBox(tip, back, route.label))) obscuredMarkers++;
    }
  }
  return { ...base, crossings, solidCrossings, labelWraps, obscuredMarkers, groupIntrusions, opposingPorts, backtracks: flowBacktracks(layout) };
}

export function curveMetrics(paths: CurvePath[]): CurveMetrics {
  const result = { length: 0, sharpJoins: 0, segments: 0, maxJoinAngle: 0 };
  const length = (point: Point) => Math.hypot(point.x, point.y);
  const vector = (a: Point, b: Point) => ({ x: b.x - a.x, y: b.y - a.y });
  for (const path of paths) {
    let start = path.start;
    let incoming: Point | undefined;
    for (const segment of path.segments) {
      const outgoing = [segment.control1, segment.control2, segment.end].map(point => vector(start, point)).find(point => length(point) > 1e-6);
      if (incoming && outgoing) {
        const angle = Math.acos(Math.max(-1, Math.min(1, (incoming.x * outgoing.x + incoming.y * outgoing.y) / length(incoming) / length(outgoing)))) * 180 / Math.PI;
        result.maxJoinAngle = Math.max(result.maxJoinAngle, angle);
        if (angle > 1) result.sharpJoins++;
      }
      let previous = start;
      for (let step = 1; step <= 32; step++) {
        const t = step / 32;
        const point = {
          x: (1 - t) ** 3 * start.x + 3 * (1 - t) ** 2 * t * segment.control1.x
            + 3 * (1 - t) * t ** 2 * segment.control2.x + t ** 3 * segment.end.x,
          y: (1 - t) ** 3 * start.y + 3 * (1 - t) ** 2 * t * segment.control1.y
            + 3 * (1 - t) * t ** 2 * segment.control2.y + t ** 3 * segment.end.y,
        };
        result.length += length(vector(previous, point));
        previous = point;
      }
      if (outgoing) {
        incoming = [segment.control2, segment.control1, start].map(point => vector(point, segment.end)).find(point => length(point) > 1e-6);
        result.segments++;
      }
      start = segment.end;
    }
  }
  return result;
}
