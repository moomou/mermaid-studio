import type { Box, CurvePath, DiagramEdge, DiagramLayout, Direction, FlowGraph, Point, PositionedEdge, PositionedNode } from './model.ts';
import type { MeasureText } from './text.ts';
import { markerDepth } from './geometry.ts';
import { EDGE_FONT_SIZE, EDGE_LINE_HEIGHT, NODE_FONT_SIZE, wrapText } from './text.ts';
import { advance, channelCurve, curveBounds, curveCost, curveIntersectsBox, curveIntersectsNode, curvesCross, directCurve, distance, flattenCurve, lineSegment, mix, sampleCurve, sampleIntersectsBox, shapePort, smoothGuide, viaCurve } from './curves.ts';
import type { CurveSample, Port, Side } from './curves.ts';
import { GuideRouter } from './routing.ts';

export function forwardEdges(graph: FlowGraph): Set<string> {
  const parents = new Map([...graph.nodes, ...graph.groups].map(entity => [entity.id, entity.parent]));
  const topRoot = (id: string): string => {
    let root = id;
    while (parents.get(root)) root = parents.get(root)!;
    return root;
  };
  const outgoing = new Map<string, DiagramEdge[]>();
  for (const edge of graph.edges) {
    if (edge.stroke === 'invisible' || edge.stroke === 'dotted' || edge.source === edge.target) continue;
    const edges = outgoing.get(edge.source) ?? [];
    edges.push(edge);
    outgoing.set(edge.source, edges);
  }
  const state = new Map<string, number>();
  const forward = new Set<string>();
  const rootAdj = new Map<string, Set<string>>();
  const rootReaches = (from: string, to: string): boolean => {
    const stack = [from];
    const seen = new Set<string>();
    while (stack.length) {
      const current = stack.pop()!;
      if (current === to) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      for (const next of rootAdj.get(current) ?? []) stack.push(next);
    }
    return false;
  };
  const visit = (id: string): void => {
    state.set(id, 1);
    for (const edge of outgoing.get(id) ?? []) {
      if (state.get(edge.target) === 1) continue;
      const srcRoot = topRoot(edge.source);
      const dstRoot = topRoot(edge.target);
      // Avoid compound hierarchy cycles where a return edge exits a declared outer
      // subgraph back to an ancestor/entry node outside it.
      if (srcRoot !== dstRoot && rootReaches(dstRoot, srcRoot)) continue;
      forward.add(edge.id);
      if (srcRoot !== dstRoot) {
        const targets = rootAdj.get(srcRoot) ?? new Set<string>();
        targets.add(dstRoot);
        rootAdj.set(srcRoot, targets);
      }
      if (!state.has(edge.target)) visit(edge.target);
    }
    state.set(id, 2);
  };
  for (const entity of [...graph.nodes, ...graph.groups]) if (!state.has(entity.id)) visit(entity.id);
  const adjacency = new Map<string, Set<string>>();
  for (const edge of graph.edges.filter(edge => forward.has(edge.id))) {
    const targets = adjacency.get(edge.source) ?? new Set<string>();
    targets.add(edge.target);
    adjacency.set(edge.source, targets);
  }
  for (const edge of graph.edges.filter(edge => edge.stroke === 'dotted' && edge.source !== edge.target)) {
    const pending = [edge.target];
    const visited = new Set<string>();
    while (pending.length) {
      const id = pending.pop()!;
      if (visited.has(id)) continue;
      visited.add(id);
      for (const target of adjacency.get(id) ?? []) pending.push(target);
    }
    if (visited.has(edge.source)) continue;
    forward.add(edge.id);
    const targets = adjacency.get(edge.source) ?? new Set<string>();
    targets.add(edge.target);
    adjacency.set(edge.source, targets);
  }
  return forward;
}

export function flowBacktracks(layout: DiagramLayout, forward = forwardEdges(layout.graph)): number {
  const { graph, structure } = layout;
  const order = new Map(structure.sections.map(section => [section.id, section.index]));
  const parents = new Map([...graph.nodes, ...graph.groups].map(entity => [entity.id, entity.parent]));
  const directions = new Map(graph.groups.map(group => [group.id, group.direction]));
  const directionOf = (id: string): Direction => {
    let scope = parents.get(id);
    while (scope && !directions.get(scope)) scope = parents.get(scope);
    return scope ? directions.get(scope)! : graph.direction;
  };
  return layout.edges.filter(({ edge, curves }) => {
    if (!forward.has(edge.id) || edge.stroke === 'dotted' || edge.startMarker !== 'none' || edge.endMarker === 'none') return false;
    const from = structure.sectionByEntity.get(edge.source)!;
    const to = structure.sectionByEntity.get(edge.target)!;
    // A row wrap is forward if it enters a later section, regardless of the x displacement.
    if (from !== to) return order.get(from)! > order.get(to)!;
    const direction = directionOf(edge.source);
    if (direction !== directionOf(edge.target)) return false;
    let peak = -Infinity;
    for (const path of curves ?? []) for (const point of flattenCurve(path)) {
      const progress = direction === 'LR' ? point.x : direction === 'RL' ? -point.x : direction === 'TB' ? point.y : -point.y;
      if (peak - progress > NODE_FONT_SIZE) return true;
      peak = Math.max(peak, progress);
    }
    return false;
  }).length;
}

interface Entity { box: Box; node?: PositionedNode; sectionId: string }
const exits: Record<Direction, Side> = { TB: 'bottom', BT: 'top', LR: 'right', RL: 'left' };
const opposite: Record<Side, Side> = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' };
const center = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
const expanded = (box: Box, padding: number): Box => ({ x: box.x - padding, y: box.y - padding, width: box.width + padding * 2, height: box.height + padding * 2 });
const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const styleKey = (edge: DiagramEdge): string => JSON.stringify([
  edge.stroke, edge.startMarker, edge.endMarker, edge.paint.fill, edge.paint.stroke,
  edge.paint.color, edge.paint.strokeWidth, edge.paint.dash,
]);

function frameDirection(layout: DiagramLayout, sectionId: string): Direction {
  return layout.groups.find(group => group.depth === -1 && group.sectionId === sectionId)?.group.direction ?? layout.graph.direction;
}

function families(edges: DiagramEdge[], endpoint: 'source' | 'target'): Map<string, Map<string, DiagramEdge[]>> {
  const result = new Map<string, Map<string, DiagramEdge[]>>();
  for (const edge of edges) {
    let styles = result.get(edge[endpoint]);
    if (!styles) { styles = new Map(); result.set(edge[endpoint], styles); }
    const key = styleKey(edge);
    const members = styles.get(key) ?? [];
    members.push(edge);
    styles.set(key, members);
  }
  return result;
}

function withStems(curve: CurvePath, start: Port, end: Port): CurvePath {
  const segments = [...curve.segments];
  if (distance(start.point, curve.start) > 0.01) segments.unshift(lineSegment(start.point, curve.start));
  if (distance(segments.at(-1)?.end ?? curve.start, end.point) > 0.01) {
    segments.push(lineSegment(segments.at(-1)?.end ?? curve.start, end.point));
  }
  return { start: start.point, segments };
}

function selfLoop(entity: Entity, index: number, side: Side, reach = 28): CurvePath {
  const vertical = side === 'left' || side === 'right';
  const span = (vertical ? entity.box.height : entity.box.width) * 0.27;
  const start = shapePort(entity.box, side, entity.node, -span);
  const end = shapePort(entity.box, side, entity.node, span);
  const normal = shapePort(entity.box, side, entity.node).normal;
  const middle = advance(center(entity.box), normal, (vertical ? entity.box.width : entity.box.height) / 2 + reach + index * 40);
  const tangent = vertical ? { x: 0, y: 1 } : { x: 1, y: 0 };
  const outward = Math.max(16, reach * 0.65) + index * 24;
  const turn = Math.max(20, span * 1.5);
  return {
    start: start.point,
    segments: [
      { control1: advance(start.point, start.normal, outward), control2: advance(middle, tangent, -turn), end: middle },
      { control1: advance(middle, tangent, turn), control2: advance(end.point, end.normal, outward), end: end.point },
    ],
  };
}

function parallelCurve(start: Port, end: Port, offset: number, direction: Direction): CurvePath {
  const vertical = direction === 'TB' || direction === 'BT';
  const middle = mix(start.point, end.point, 0.5);
  if (vertical) middle.x += offset; else middle.y += offset;
  const axis = { TB: { x: 0, y: 1 }, BT: { x: 0, y: -1 }, LR: { x: 1, y: 0 }, RL: { x: -1, y: 0 } }[direction];
  const handle = Math.max(12, Math.min(48, distance(start.point, end.point) / 4));
  return {
    start: start.point,
    segments: [
      { control1: advance(start.point, start.normal, handle), control2: advance(middle, axis, -handle), end: middle },
      { control1: advance(middle, axis, handle), control2: advance(end.point, end.normal, handle), end: end.point },
    ],
  };
}

function feedbackLane(
  sourceFrame: Box, targetFrame: Box, frames: Box[], labelWidth: number, labelHeight: number,
  port: (endpoint: 'source' | 'target', side: Side) => Port,
  clear: (path: CurvePath) => boolean,
): { path: CurvePath; label: CurvePath } | undefined {
  const horizontal = sourceFrame.y === targetFrame.y;
  const convert = (point: Point): Point => horizontal ? point : { x: point.y, y: point.x };
  const side = (value: Side): Side => horizontal ? value : ({ top: 'left', right: 'bottom', bottom: 'right', left: 'top' } as const)[value];
  const end = port('target', side('right'));
  const endPoint = convert(end.point);
  const endJunction = advance(endPoint, convert(end.normal), 24);
  const lane = horizontal ? targetFrame.x + targetFrame.width + 32 : targetFrame.y + targetFrame.height + 32;
  const between = frames.filter(frame => convert(frame).x > convert(targetFrame).x && convert(frame).x < convert(sourceFrame).x);
  if (between.length) {
    // A return spanning whole sections belongs in the outside gutter. Merge
    // branches only after the label, then turn into the common arrival lane.
    const start = port('source', side('bottom'));
    const p = convert(start.point);
    const bottom = Math.max(...[...between, sourceFrame].map(frame => horizontal ? frame.y + frame.height : frame.x + frame.width)) + 32;
    const left = { x: -1, y: 0 };
    const up = { x: 0, y: -1 };
    const branch = { x: p.x - 48, y: bottom };
    const corner = { x: lane + 40, y: bottom };
    const rise = { x: lane, y: bottom - 40 };
    const arrival = { x: lane, y: endJunction.y + 32 };
    if (branch.x > corner.x && arrival.y < rise.y) {
      const path: CurvePath = {
        start: start.point,
        segments: [
          ...directCurve(start, { point: convert(branch), normal: convert({ x: 1, y: 0 }) }, 32).segments,
          lineSegment(convert(branch), convert(corner)),
          ...directCurve({ point: convert(corner), normal: convert(left) }, { point: convert(rise), normal: convert({ x: 0, y: 1 }) }, 24).segments,
          lineSegment(convert(rise), convert(arrival)),
          ...directCurve({ point: convert(arrival), normal: convert(up) }, { point: convert(endJunction), normal: end.normal }, 20).segments,
          lineSegment(convert(endJunction), end.point),
        ],
      };
      if (clear(path)) return { path, label: { start: start.point, segments: [path.segments[0]] } };
    }
    return undefined;
  }
  for (const candidate of ['left', 'bottom', 'top', 'right'] as Side[]) {
    const start = port('source', side(candidate));
    const startPoint = convert(start.point);
    const normal = convert(start.normal);
    const minimumLabelLength = (Math.abs(start.normal.x) * labelWidth + Math.abs(start.normal.y) * labelHeight) + 24;
    const labelLength = candidate === 'left' ? Math.max(0, startPoint.x - lane - 24)
      : candidate === 'bottom' ? 0 : minimumLabelLength;
    const junction = advance(startPoint, normal, labelLength);
    const label: CurvePath = { start: start.point, segments: [lineSegment(start.point, convert(junction))] };
    if (!clear(label)) continue;
    if (Math.abs(junction.y - endJunction.y) < 96) {
      const core = directCurve(
        { point: convert(junction), normal: start.normal },
        { point: convert(endJunction), normal: end.normal },
        Math.max(24, Math.min(140, Math.abs(junction.x - endJunction.x) / 2)),
      );
      const path = withStems(core, start, end);
      if (clear(path)) return { path, label };
      continue;
    }
    const travel = junction.y > endJunction.y ? -1 : 1;
    const branchEnd = { x: lane, y: junction.y + (normal.y === -travel ? 0 : travel * 48) };
    const laneEnd = { x: lane, y: endJunction.y - travel * 32 };
    const branch = directCurve(
      { point: convert(junction), normal: start.normal },
      { point: convert(branchEnd), normal: convert({ x: 0, y: -travel }) },
      normal.y === -travel ? Math.max(48, Math.sqrt(Math.abs(junction.x - lane) * 16))
        : Math.max(12, Math.min(Math.abs(junction.x - lane), Math.abs(junction.y - branchEnd.y)) * 0.65),
    );
    const turn = directCurve(
      { point: convert(laneEnd), normal: convert({ x: 0, y: travel }) },
      { point: convert(endJunction), normal: end.normal },
      Math.max(12, Math.min(Math.abs(laneEnd.x - endJunction.x), Math.abs(laneEnd.y - endJunction.y)) * 0.65),
    );
    const path: CurvePath = {
      start: start.point,
      segments: [
        ...(labelLength ? [lineSegment(start.point, convert(junction))] : []), ...branch.segments,
        lineSegment(convert(branchEnd), convert(laneEnd)), ...turn.segments,
        lineSegment(convert(endJunction), end.point),
      ],
    };
    if (clear(path)) return { path, label: labelLength ? label : branch };
  }
  return undefined;
}

function regionBridge(start: Port, end: Port, source: Box, target: Box): { path: CurvePath; label: CurvePath } | undefined {
  if (source.y === target.y
    || !start.normal.x || start.normal.x !== -end.normal.x
    || (end.point.x - start.point.x) * start.normal.x >= 0) return undefined;
  const direction = Math.sign(start.normal.x);
  const gap = source.y < target.y ? (source.y + source.height + target.y) / 2 : (target.y + target.height + source.y) / 2;
  const right = Math.max(source.x + source.width, target.x + target.width) + 32;
  const left = Math.min(source.x, target.x) - 32;
  const exit = { x: direction > 0 ? right : left, y: gap };
  const entry = { x: direction > 0 ? left : right, y: gap };
  const sourceControl = exit.x + direction * 64;
  const targetControl = entry.x - direction * 64;
  return {
    path: {
      start: start.point,
      segments: [
        { control1: { x: sourceControl, y: start.point.y }, control2: { x: sourceControl, y: gap }, end: exit },
        lineSegment(exit, entry),
        { control1: { x: targetControl, y: gap }, control2: { x: targetControl, y: end.point.y }, end: end.point },
      ],
    },
    label: { start: exit, segments: [lineSegment(exit, entry)] },
  };
}

function pointAt(path: CurvePath, fraction: number): { point: Point; normal: Point } {
  const points = flattenCurve(path);
  const lengths = points.slice(1).map((point, index) => distance(points[index], point));
  let remaining = lengths.reduce((a, b) => a + b, 0) * fraction;
  for (let index = 0; index < lengths.length; index++) {
    if (remaining <= lengths[index] || index + 1 === lengths.length) {
      const length = Math.max(0.001, lengths[index]);
      return {
        point: mix(points[index], points[index + 1], remaining / length),
        normal: { x: -(points[index + 1].y - points[index].y) / length, y: (points[index + 1].x - points[index].x) / length },
      };
    }
    remaining -= lengths[index];
  }
  return { point: path.start, normal: { x: 0, y: -1 } };
}

export function positionGroupCaptions(layout: DiagramLayout, measure: MeasureText, forward = forwardEdges(layout.graph)): void {
  const entities = new Map<string, Entity>([
    ...layout.nodes.map(node => [node.node.id, { box: node, node, sectionId: node.sectionId }] as const),
    ...layout.groups.map(group => [group.group.id, { box: group, sectionId: group.sectionId }] as const),
  ]);
  const parents = new Map([...layout.graph.nodes, ...layout.graph.groups].map(entity => [entity.id, entity.parent]));
  const sectionById = new Map(layout.sections.map(section => [section.section.id, section]));
  for (const group of layout.groups) {
    const lines = group.depth === -1 ? (sectionById.get(group.sectionId)?.lines ?? []) : group.lines;
    if (!lines.length) continue;
    const members = layout.nodes.filter(node => {
      let parent = parents.get(node.node.id);
      while (parent) { if (parent === group.group.id) return true; parent = parents.get(parent); }
      return false;
    });
    const width = Math.max(0, ...lines.map(line => measure(line, 16))) + 4;
    const height = lines.length * 19 + 3;
    const direction = frameDirection(layout, group.sectionId);
    const memberIds = new Set(members.map(node => node.node.id));
    const crossings = layout.graph.edges.filter(edge => forward.has(edge.id)
      && memberIds.has(edge.source) !== memberIds.has(edge.target))
      .map(edge => {
        const inner = entities.get(memberIds.has(edge.source) ? edge.source : edge.target)!;
        const outer = entities.get(memberIds.has(edge.source) ? edge.target : edge.source)!;
        return center(outer.box).y < group.y ? center(inner.box).x : Infinity;
      })
      .filter(Number.isFinite);
    const leftIn = group.x + 8;
    const rightIn = Math.max(leftIn, group.x + group.width - width - 8);
    const hitsCrossing = (x: number): boolean => crossings.some(axis => axis >= x - 12 && axis <= x + width + 12);
    const hitsNode = (x: number): boolean => layout.nodes.some(node => overlaps({ x, y: group.y + 7, width, height }, expanded(node, 3)));
    let x = leftIn;
    if (crossings.length) {
      const axes = [...new Set(crossings)].sort((a, b) => a - b);
      const insideCandidates = [leftIn, rightIn, ...axes.flatMap(axis => [axis + 14, axis - width - 14])]
        .filter(candidate => candidate >= leftIn && candidate <= rightIn);
      const clearInside = insideCandidates.find(candidate => !hitsCrossing(candidate) && !hitsNode(candidate));
      if (clearInside !== undefined) {
        x = clearInside;
      } else if (group.depth >= 0 && axes.length === 1 && (direction === 'TB' || direction === 'BT')) {
        // A fan with one shared entry needs just as much caption clearance as a single wire.
        const outsideCandidates = [axes[0] - width - 16, axes[0] + 16];
        x = outsideCandidates.find(candidate => !hitsNode(candidate) && !layout.nodes.some(node => !memberIds.has(node.node.id)
          && overlaps({ x: candidate - 8, y: group.y, width: width + 16, height: group.height }, expanded(node, 4)))) ?? leftIn;
      } else {
        x = insideCandidates.find(candidate => !hitsNode(candidate)) ?? leftIn;
      }
    } else if (hitsNode(leftIn) && !hitsNode(rightIn)) {
      x = rightIn;
    }
    group.caption = { x, y: group.y + 7, width, height };
  }
}

export function routeFlowConnections(
  layout: DiagramLayout,
  measure: MeasureText,
  options: { forward?: Set<string>; fit?: boolean; preserve?: Set<string>; interfaces?: boolean; bounds?: Box } = {},
): void {
  const forward = options.forward ?? forwardEdges(layout.graph);
  const entities = new Map<string, Entity>([
    ...layout.nodes.map(node => [node.node.id, { box: node, node, sectionId: node.sectionId }] as const),
    ...layout.groups.map(group => [group.group.id, { box: group, sectionId: group.sectionId }] as const),
  ]);
  positionGroupCaptions(layout, measure, forward);
  const parents = new Map([...layout.graph.nodes, ...layout.graph.groups].map(entity => [entity.id, entity.parent]));
  const inside = (id: string, groupId: string): boolean => {
    let parent = parents.get(id);
    while (parent) { if (parent === groupId) return true; parent = parents.get(parent); }
    return false;
  };
  const topCrossings = (groupId: string): number => {
    const groupBox = layout.groups.find(g => g.group.id === groupId);
    if (!groupBox) return 0;
    return layout.graph.edges.filter(edge => forward.has(edge.id)
      && inside(edge.source, groupId) !== inside(edge.target, groupId)
      && center(entities.get(inside(edge.source, groupId) ? edge.target : edge.source)!.box).y < groupBox.y).length;
  };
  const sectionCaptions: Box[] = layout.sections
    .filter(section => section.headerHeight > 0 && section.lines.length > 0)
    .map(section => ({
      x: section.x + 10, y: section.y + 8,
      width: Math.max(0, ...section.lines.map(line => measure(line, 13))) + 32,
      height: section.lines.length * 17 + 2,
    }));
  const captions: Box[] = [];
  const sharedHeaders: Box[] = [];
  for (const group of layout.groups) {
    if (!group.caption) continue;
    // Prefer moving a multi-entry heading to forcing every wire around it.
    const obstacles = topCrossings(group.group.id) >= 2 ? sharedHeaders : captions;
    obstacles.push(group.caption);
  }
  const original = new Map(layout.edges.map(edge => [edge.edge.id, edge]));
  const visible = layout.graph.edges.filter(edge => edge.stroke !== 'invisible');
  const primary = visible.filter(edge => forward.has(edge.id));
  const outgoingFamilies = families(primary, 'source');
  const incomingFamilies = families(visible, 'target');
  const placed: PositionedEdge[] = [];
  const placedSamples: { edge: DiagramEdge; sample: CurveSample }[] = [];
  const labelPaths = new Map<string, CurvePath>();
  const labelAnchors: { edge: DiagramEdge; box: Box }[] = [];
  type Endpoint = 'source' | 'target';
  const docks: { edge: DiagramEdge; endpoint: Endpoint; point: Point }[] = [];
  const conflict = (edge: DiagramEdge, endpoint: Endpoint, point: Point) =>
    docks.find(dock => edge[endpoint] === dock.edge[dock.endpoint] && distance(point, dock.point) < 10
      && !(endpoint === dock.endpoint && styleKey(edge) === styleKey(dock.edge)
        && forward.has(edge.id) === forward.has(dock.edge.id)));
  const remember = (route: PositionedEdge): void => {
    const last = route.curves?.at(-1)?.segments.at(-1)?.end;
    if (!last || !route.curves?.length) return;
    docks.push({ edge: route.edge, endpoint: 'source', point: route.curves[0].start },
      { edge: route.edge, endpoint: 'target', point: last });
    for (const curve of route.curves) placedSamples.push({ edge: route.edge, sample: sampleCurve(curve) });
  };
  for (const route of original.values()) if (options.preserve?.has(route.edge.id)) remember(route);
  const insideEntity = (id: string, groupId: string): boolean => id === groupId || inside(id, groupId);
  const preservedLabels: Box[] = [...original.values()]
    .flatMap(other => options.preserve?.has(other.edge.id) && other.label ? [expanded(other.label, 2)] : []);
  let guideRouter: GuideRouter | undefined;
  const getGuideRouter = (): GuideRouter => {
    if (guideRouter) return guideRouter;
    const allBoxes: Box[] = [...layout.nodes, ...layout.groups, ...layout.sections, ...captions, ...preservedLabels];
    const minX = allBoxes.length ? Math.min(...allBoxes.map(b => b.x)) : 0;
    const minY = allBoxes.length ? Math.min(...allBoxes.map(b => b.y)) : 0;
    const maxX = allBoxes.length ? Math.max(...allBoxes.map(b => b.x + b.width)) : layout.width;
    const maxY = allBoxes.length ? Math.max(...allBoxes.map(b => b.y + b.height)) : layout.height;
    const routerObstacles = [
      ...layout.nodes.map(node => ({ x: node.x, y: node.y, width: node.width, height: node.height, owner: node.node.id })),
      ...captions.map(box => ({ x: box.x, y: box.y, width: box.width, height: box.height })),
      ...preservedLabels.map(box => ({ x: box.x, y: box.y, width: box.width, height: box.height })),
    ];
    guideRouter = new GuideRouter(routerObstacles, { x: minX, y: minY, width: maxX - minX, height: maxY - minY });
    return guideRouter;
  };
  const allSides: Side[] = ['top', 'right', 'bottom', 'left'];
  // Route short primary spines before longer cross-group, dotted, and feedback links so
  // secondary connections can cleanly avoid crossing established main paths.
  const routePriority = (edge: DiagramEdge): number => {
    if (options.preserve?.has(edge.id)) return 0;
    const src = entities.get(edge.source)!;
    const dst = entities.get(edge.target)!;
    const isForward = forward.has(edge.id);
    if (!isForward) return 5;
    if (edge.stroke === 'dotted') return 4;
    if (src.sectionId !== dst.sectionId) return 3;
    if (parents.get(edge.source) === parents.get(edge.target)) return 1;
    return 2;
  };
  const routingOrder = [...visible].sort((a, b) => {
    const pa = routePriority(a);
    const pb = routePriority(b);
    if (pa !== pb) return pa - pb;
    const da = distance(center(entities.get(a.source)!.box), center(entities.get(a.target)!.box));
    const db = distance(center(entities.get(b.source)!.box), center(entities.get(b.target)!.box));
    return da - db;
  });
  for (const edge of routingOrder) {
    const retained = original.get(edge.id);
    if (options.preserve?.has(edge.id) && retained?.curves) { placed.push(retained); continue; }
    const source = entities.get(edge.source)!;
    const target = entities.get(edge.target)!;
    const direction = frameDirection(layout, source.sectionId);
    const vertical = direction === 'TB' || direction === 'BT';
    const crossSection = source.sectionId !== target.sectionId;
    const reverse = placed.filter(other => other.edge.source === edge.target && other.edge.target === edge.source
      && edge.source !== edge.target);
    const sharedLabels = edge.label ? labelAnchors.filter(other => other.edge.source === edge.source
      || other.edge.target === edge.target) : [];
    const port = (endpoint: Endpoint, side: Side, offset = 0, strict = true): Port => {
      const entity = endpoint === 'source' ? source : target;
      const extent = (side === 'top' || side === 'bottom' ? entity.box.width : entity.box.height) / 2 - 6;
      let pitch = reverse.length && (direction === 'TB' || direction === 'RL') ? -12 : 12;
      for (let step = 0; step <= Math.ceil(Math.max(0, extent) / 12) * 2; step++) {
        const delta = step ? Math.ceil(step / 2) * (step % 2 ? pitch : -pitch) : 0;
        if (Math.abs(offset + delta) > Math.max(0, extent)) continue;
        const candidate = shapePort(entity.box, side, entity.node, offset + delta);
        const occupied = strict && conflict(edge, endpoint, candidate.point);
        if (!occupied) return candidate;
        if (!step && !crossSection && !reverse.length && (endpoint === occupied.endpoint || options.interfaces)) {
          // Order neighboring ports by their far ends so the wires needn't swap sides.
          const peer = endpoint === 'source' ? 'target' : 'source';
          const axis = side === 'top' || side === 'bottom' ? 'x' : 'y';
          const reference = endpoint === occupied.endpoint ? entities.get(occupied.edge[peer])! : entity;
          if (center(entities.get(edge[peer])!.box)[axis] < center(reference.box)[axis]) pitch = -12;
        }
      }
      return shapePort(entity.box, side, entity.node, offset);
    };
    const sourceCenter = center(source.box);
    const targetCenter = center(target.box);
    const outgoing = outgoingFamilies.get(edge.source)?.get(styleKey(edge)) ?? [];
    const incoming = incomingFamilies.get(edge.target)?.get(styleKey(edge)) ?? [];
    const parallel = visible.filter(other => other.source === edge.source && other.target === edge.target && other.stroke !== 'dotted');
    const companions = visible.filter(other => other.source === edge.source && other.target === edge.target);
    const feedback = !forward.has(edge.id);
    const localOutgoing = primary.filter(other => other.source === edge.source && entities.get(other.target)!.sectionId === source.sectionId);
    const fork = localOutgoing.length === 2 && new Set(localOutgoing.map(other => other.target)).size === 2;
    const secondaryParallel = edge.stroke === 'dotted' && companions.some(other => styleKey(other) !== styleKey(edge));
    let startSide = exits[direction];
    let endSide = opposite[startSide];
    const forwardProjection = (targetCenter.x - sourceCenter.x) * (startSide === 'right' ? 1 : startSide === 'left' ? -1 : 0)
      + (targetCenter.y - sourceCenter.y) * (startSide === 'bottom' ? 1 : startSide === 'top' ? -1 : 0);
    const sameGroup = parents.get(edge.source) === parents.get(edge.target);
    const lateral = vertical ? targetCenter.x - sourceCenter.x : targetCenter.y - sourceCenter.y;
    const returnAcross = options.interfaces && !sameGroup && forwardProjection < 0;
    const towardPeer: Side = vertical ? lateral < 0 ? 'left' : 'right' : lateral < 0 ? 'top' : 'bottom';
    if (crossSection) {
      const sourceFrame = layout.sections.find(section => section.section.id === source.sectionId)!;
      const targetFrame = layout.sections.find(section => section.section.id === target.sectionId)!;
      // Stacked rows can be indented by more than their vertical separation.
      const horizontal = sourceFrame.y === targetFrame.y;
      startSide = horizontal ? targetFrame.x > sourceFrame.x ? 'right' : 'left' : targetFrame.y > sourceFrame.y ? 'bottom' : 'top';
      endSide = opposite[startSide];
      const targetDirection = frameDirection(layout, target.sectionId);
      // Only route vertically stacked horizontal sections around their shared side when
      // their authored flow directions exit and enter on the same edge (for example LR -> RL).
      if (!horizontal && !vertical && (targetDirection === 'LR' || targetDirection === 'RL')
        && exits[direction] === opposite[exits[targetDirection]]) {
        startSide = exits[direction];
        endSide = opposite[exits[targetDirection]];
      }
    } else if (options.interfaces) {
      // Peers on one rank face each other. Other wires use the facing group
      // boundaries unless a wide fan can leave directly toward its destination.
      if (sameGroup && Math.abs(forwardProjection) < 1) {
        startSide = towardPeer;
        endSide = opposite[startSide];
      } else if (returnAcross) {
        startSide = opposite[exits[direction]];
        endSide = exits[direction];
      } else if (sameGroup ? incoming.length > 2 && Math.abs(lateral) > 1.5 * Math.abs(forwardProjection)
        : outgoing.length > 1 && Math.abs(lateral) > forwardProjection && !incomingFamilies.has(edge.source)) {
        startSide = towardPeer;
      }
    } else if (feedback && forwardProjection < -1) {
      startSide = endSide = direction === 'TB' ? 'left' : direction === 'BT' ? 'right' : direction === 'LR' ? 'bottom' : 'top';
      const styles = [...new Set(visible.filter(other => other.target === edge.target && !forward.has(other.id)).map(styleKey))];
      if (styles.indexOf(styleKey(edge)) % 2 === 1) startSide = endSide = opposite[startSide];
    } else if (feedback) {
      const horizontal = Math.abs(targetCenter.x - sourceCenter.x) > Math.abs(targetCenter.y - sourceCenter.y);
      startSide = horizontal ? targetCenter.x > sourceCenter.x ? 'right' : 'left' : targetCenter.y > sourceCenter.y ? 'bottom' : 'top';
      endSide = opposite[startSide];
    } else if (source.node?.node.shape === 'diamond' && fork) {
      const ordered = [...localOutgoing].sort((a, b) => {
        const x = center(entities.get(a.target)!.box);
        const y = center(entities.get(b.target)!.box);
        return (vertical ? x.x - y.x : x.y - y.y) || visible.indexOf(a) - visible.indexOf(b);
      });
      startSide = vertical ? ordered[0] === edge ? 'left' : 'right' : ordered[0] === edge ? 'top' : 'bottom';
    }
    if (!crossSection && secondaryParallel) {
      startSide = endSide = direction === 'TB' ? 'right' : direction === 'BT' ? 'left' : direction === 'LR' ? 'top' : 'bottom';
    } else if (!crossSection && !returnAcross && edge.stroke === 'dotted' && !feedback
      && visible.some(other => other.target === edge.target && styleKey(other) !== styleKey(edge))) {
      // Differentiate arrival side without forcing a backward U-turn at the source.
      const perpDelta = vertical ? Math.abs(sourceCenter.x - targetCenter.x) : Math.abs(sourceCenter.y - targetCenter.y);
      if (perpDelta > 16) {
        endSide = vertical ? sourceCenter.x < targetCenter.x ? 'left' : 'right' : sourceCenter.y < targetCenter.y ? 'top' : 'bottom';
        startSide = forwardProjection > 8 ? exits[direction] : opposite[endSide];
      }
    }
    const hasIncomingReturn = (id: string) => visible.some(other => other.target === id && !forward.has(other.id) && other.source !== other.target);
    const hasOutgoingReturn = (id: string) => visible.some(other => other.source === id && !forward.has(other.id) && other.source !== other.target);
    const returnOffset = direction === 'BT' || direction === 'RL' ? 1 : -1;
    const startOffset = !crossSection && feedback && forwardProjection < -1 && hasIncomingReturn(edge.source)
      ? returnOffset * Math.min(10, (vertical ? source.box.height : source.box.width) / 4) : 0;
    const endOffset = !crossSection && feedback && forwardProjection < -1 && hasOutgoingReturn(edge.target)
      ? -returnOffset * Math.min(10, (vertical ? target.box.height : target.box.width) / 4) : 0;
    const parallelStyles = [...new Set(parallel.map(styleKey))];
    const lane = parallelStyles.length > 1 && !secondaryParallel && !feedback ? parallelStyles.indexOf(styleKey(edge)) - (parallelStyles.length - 1) / 2 : 0;
    const styleStartOffset = lane * Math.min(20, (startSide === 'left' || startSide === 'right' ? source.box.height - 16 : source.box.width - 16) / Math.max(1, parallelStyles.length - 1));
    const styleEndOffset = lane * Math.min(20, (endSide === 'left' || endSide === 'right' ? target.box.height - 16 : target.box.width - 16) / Math.max(1, parallelStyles.length - 1));
    const dottedStyleShift = !crossSection && edge.stroke === 'dotted' && !feedback && !secondaryParallel
      && visible.some(other => other.target === edge.target && styleKey(other) !== styleKey(edge))
      && endSide === opposite[exits[direction]]
      ? Math.min(16, ((endSide === 'left' || endSide === 'right' ? target.box.height : target.box.width) - 16) / 3) : 0;
    const exchange = options.interfaces && !sameGroup && visible.some(other => other.source === edge.target && other.target === edge.source);
    const exchangeOffset = exchange ? (forwardProjection > 0 ? 1 : -1) * Math.min(40, (vertical
      ? Math.min(source.box.width, target.box.width) : Math.min(source.box.height, target.box.height)) * 0.28) : 0;
    if (returnAcross && !exchange && hasIncomingReturn(edge.target) && hasOutgoingReturn(edge.target)) {
      endSide = opposite[towardPeer];
    }
    const start = port('source', startSide, exchangeOffset || startOffset + styleStartOffset);
    const end = port('target', endSide, exchangeOffset || endOffset + styleEndOffset + dottedStyleShift);
    if (!crossSection && !feedback && fork && source.node?.node.shape === 'diamond') {
      const span = distance(start.point, end.point);
      start.normal = { x: (end.point.x - start.point.x) / span, y: (end.point.y - start.point.y) / span };
    }
    const padding = (edge.paint.strokeWidth ?? (edge.stroke === 'thick' ? 3 : 1.3)) / 2 + 1.5;
    const nodeObstacles = [...entities.entries()]
      .filter(([id, entity]) => entity.node && id !== edge.source && id !== edge.target)
      .map(([, entity]) => expanded(entity.box, padding));
    const unrelatedGroups: Box[] = layout.groups
      .filter(group => !insideEntity(edge.source, group.group.id) && !insideEntity(edge.target, group.group.id))
      .map(group => expanded(group, options.interfaces ? 2 : -2));
    const softObstacles = [
      ...captions.filter(box => !overlaps(box, source.box) && !overlaps(box, target.box)),
      ...preservedLabels,
      // Separate the bodies of reciprocal arrows, not just their ports.
      ...reverse.map(other => expanded({ ...pointAt(other.curves![0], 0.5).point, width: 0, height: 0 }, EDGE_LINE_HEIGHT)),
    ];
    const obstacles = [...nodeObstacles, ...softObstacles];
    const clearNodesOnly = (path: CurvePath): boolean => !nodeObstacles.some(box => curveIntersectsBox(path, box))
      && !(source.node && curveIntersectsNode(path, source.node))
      && !(target.node && curveIntersectsNode(path, target.node));
    const withinBounds = (path: CurvePath, bounds: Box): boolean => {
      const box = curveBounds(path);
      return box.x >= bounds.x && box.y >= bounds.y
        && box.x + box.width <= bounds.x + bounds.width && box.y + box.height <= bounds.y + bounds.height;
    };
    const clear = (path: CurvePath): boolean => (!options.bounds || withinBounds(path, options.bounds)) && clearNodesOnly(path)
      && !softObstacles.some(box => curveIntersectsBox(path, box))
      && !conflict(edge, 'source', path.start)
      && !conflict(edge, 'target', path.segments.at(-1)?.end ?? path.start);
    const evaluateRoute = (path: CurvePath, sidePenalty = 0): { score: number; crosses: number; solidCrosses: number; intrusions: number } => {
      const sample = sampleCurve(path);
      let arcLen = 0;
      for (let i = 1; i < sample.points.length; i++) arcLen += distance(sample.points[i - 1], sample.points[i]);
      let crosses = 0;
      let solidCrosses = 0;
      let crossPenalty = 0;
      const isSolid = edge.stroke !== 'dotted';
      for (const other of placedSamples) {
        const shareEndpoint = edge.source === other.edge.source || edge.source === other.edge.target
          || edge.target === other.edge.source || edge.target === other.edge.target;
        if (curvesCross(sample, other.sample, shareEndpoint)) {
          crosses++;
          const otherSolid = other.edge.stroke !== 'dotted';
          if (isSolid && otherSolid) { solidCrosses++; crossPenalty += 620; }
          else if (!isSolid && otherSolid) crossPenalty += 320;
          else if (isSolid && !otherSolid) crossPenalty += 160;
          else crossPenalty += 140;
        }
      }
      let intrusions = 0;
      for (const groupBox of unrelatedGroups) {
        if (sampleIntersectsBox(sample, groupBox)) intrusions++;
      }
      // Keep curve smoothness influential while preventing rounded corners on multi-segment
      // obstacle guides from overriding crossing, intrusion, and backward-exit avoidance.
      const chord = distance(path.start, path.segments.at(-1)?.end ?? path.start);
      const geomCost = Math.min(arcLen * 2.2 + 320, curveCost(path)) + Math.max(0, arcLen - chord * 1.45 - 80);
      const labelPenalty = sharedLabels.some(other => sampleIntersectsBox(sample, other.box)) ? 600 : 0;
      const headerPenalty = sharedHeaders.some(box => sampleIntersectsBox(sample, box)) ? 320 : 0;
      const score = geomCost + crossPenalty + intrusions * 2000 + sidePenalty + labelPenalty + headerPenalty;
      return { score, crosses, solidCrosses, intrusions };
    };
    const bypassCurves = (a: Port, b: Port, includeGroups = true): CurvePath[] => {
      const probe = directCurve(a, b, Math.max(20, Math.min(120, distance(a.point, b.point) * 0.35)));
      const pool = includeGroups ? [...nodeObstacles, ...unrelatedGroups] : nodeObstacles;
      const hits = pool.filter(box => curveIntersectsBox(probe, box));
      if (!hits.length) return [];
      const minX = Math.min(...hits.map(box => box.x));
      const maxX = Math.max(...hits.map(box => box.x + box.width));
      const minY = Math.min(...hits.map(box => box.y));
      const maxY = Math.max(...hits.map(box => box.y + box.height));
      const midX = (a.point.x + b.point.x) / 2;
      const midY = (a.point.y + b.point.y) / 2;
      const chordDx = b.point.x - a.point.x;
      const chordDy = b.point.y - a.point.y;
      const chordLen = Math.max(1, Math.hypot(chordDx, chordDy));
      const tx = chordDx / chordLen;
      const ty = chordDy / chordLen;
      const out: CurvePath[] = [];
      const yTangent = { x: 0, y: Math.sign(chordDy) || 1 };
      const xTangent = { x: Math.sign(chordDx) || 1, y: 0 };
      // Never turn back past a port to reach the far corner of a blocking box.
      const channel = (start: number, end: number, low: number, high: number) => {
        const inset = Math.min(32, Math.abs(end - start) / 4);
        const first = Math.max(low - 12, Math.min(start, end) + inset);
        const last = Math.min(high + 12, Math.max(start, end) - inset);
        return end < start ? [last, first] : [first, last];
      };
      const [vStartY, vEndY] = channel(a.point.y, b.point.y, minY, maxY);
      const [hStartX, hEndX] = channel(a.point.x, b.point.x, minX, maxX);
      for (const gap of [22, 44, 72]) {
        out.push(
          viaCurve(a, { x: minX - gap, y: midY }, yTangent, b),
          viaCurve(a, { x: maxX + gap, y: midY }, yTangent, b),
          viaCurve(a, { x: midX, y: minY - gap }, xTangent, b),
          viaCurve(a, { x: midX, y: maxY + gap }, xTangent, b),
          viaCurve(a, { x: minX - gap, y: midY }, { x: tx, y: ty }, b),
          viaCurve(a, { x: maxX + gap, y: midY }, { x: tx, y: ty }, b),
          // 2-waypoint channels clear tall or wide rectangular subgraphs without clipping their corners.
          channelCurve(a, { x: minX - gap, y: vStartY }, { x: minX - gap, y: vEndY }, yTangent, b),
          channelCurve(a, { x: maxX + gap, y: vStartY }, { x: maxX + gap, y: vEndY }, yTangent, b),
          channelCurve(a, { x: hStartX, y: minY - gap }, { x: hEndX, y: minY - gap }, xTangent, b),
          channelCurve(a, { x: hStartX, y: maxY + gap }, { x: hEndX, y: maxY + gap }, xTangent, b),
        );
      }
      return out;
    };
    let curve: CurvePath | undefined;
    let labelPath: CurvePath | undefined;
    let bestRouteScore = Infinity;
    let bestRouteCrosses = 0;
    let bestRouteIntrusions = 0;
    let bestRouteBack = false;
    const lockArrivalPort = !crossSection && !feedback && incoming.length > 2 && parallel.length === 1;
    let lockDeparturePort = false;
    let directFan = false;
    if (crossSection && !feedback) {
      const sourceFrame = layout.sections.find(section => section.section.id === source.sectionId)!;
      const targetFrame = layout.sections.find(section => section.section.id === target.sectionId)!;
      const bridge = regionBridge(start, end, sourceFrame, targetFrame);
      if (bridge && clear(bridge.path)) {
        const q = evaluateRoute(bridge.path, 0);
        curve = bridge.path; labelPath = bridge.label;
        bestRouteScore = q.score; bestRouteCrosses = q.solidCrosses; bestRouteIntrusions = q.intrusions;
      }
    }
    if (crossSection && feedback && incoming.length > 1) {
      const sourceFrame = layout.sections.find(section => section.section.id === source.sectionId)!;
      const targetFrame = layout.sections.find(section => section.section.id === target.sectionId)!;
      if (layout.structure.sections.find(section => section.id === source.sectionId)!.index
        > layout.structure.sections.find(section => section.id === target.sectionId)!.index) {
        const lines = wrapText(edge.label, 160, EDGE_FONT_SIZE, measure);
        const result = feedbackLane(sourceFrame, targetFrame, layout.sections,
          edge.label ? Math.max(...lines.map(line => measure(line, EDGE_FONT_SIZE))) + 10 : 0,
          edge.label ? lines.length * EDGE_LINE_HEIGHT + 6 : 0, port, clear);
        if (result) { curve = result.path; labelPath = result.label; }
      }
    }
    if (edge.source === edge.target) {
      const loops = visible.filter(other => other.source === edge.source && other.target === edge.target);
      const preferred: Side = direction === 'TB' ? 'right' : direction === 'BT' ? 'left' : direction === 'LR' ? 'top' : 'bottom';
      for (const side of [preferred, opposite[preferred], ...allSides.filter(s => s !== preferred && s !== opposite[preferred])]) {
        const containers = layout.groups.filter(group => overlaps(group, source.box));
        const labelLines = wrapText(edge.label, 160, EDGE_FONT_SIZE, measure);
        const labelSize = side === 'left' || side === 'right'
          ? Math.max(0, ...labelLines.map(line => measure(line, EDGE_FONT_SIZE))) + 10 : labelLines.length * EDGE_LINE_HEIGHT + 6;
        const border = side === 'right' ? Math.max(0, ...containers.map(group => group.x + group.width - source.box.x - source.box.width))
          : side === 'left' ? Math.max(0, ...containers.map(group => source.box.x - group.x))
            : side === 'top' ? Math.max(0, ...containers.map(group => source.box.y - group.y))
              : Math.max(0, ...containers.map(group => group.y + group.height - source.box.y - source.box.height));
        const candidate = selfLoop(source, loops.indexOf(edge), side, Math.max(28, border + labelSize / 2 + 12));
        if (clear(candidate)) { curve = candidate; break; }
      }
      if (!curve) {
        for (const side of [preferred, opposite[preferred], ...allSides]) {
          const candidate = selfLoop(source, visible.filter(other => other.source === edge.source && other.target === edge.target).indexOf(edge), side, 30);
          if (clearNodesOnly(candidate)) { curve = candidate; break; }
        }
      }
    } else if (!curve) {
      const span = distance(start.point, end.point);
      const stem = 24;
      const lines = wrapText(edge.label, 160, EDGE_FONT_SIZE, measure);
      const labelExtent = vertical ? lines.length * EDGE_LINE_HEIGHT + 6
        : Math.max(...lines.map(line => measure(line, EDGE_FONT_SIZE))) + 10;
      const sourceLabel = !feedback && !crossSection && incoming.length > 2 && !!edge.label;
      const targetLabel = !feedback && !crossSection && outgoing.length > 2 && !!edge.label;
      let startStem = sourceLabel ? labelExtent + 12
        : outgoing.length > 2 && source.node?.node.shape !== 'diamond' && parallel.length === 1 ? stem : 0;
      let targetStem = targetLabel ? labelExtent + 12 : incoming.length > 2 && parallel.length === 1 ? stem : 0;
      if (options.interfaces) startStem = targetStem = 0;
      // Reserve at least half the run for the bend, even when a label is wide.
      const run = (end.point.x - start.point.x) * start.normal.x + (end.point.y - start.point.y) * start.normal.y;
      if (run > 0 && startStem + targetStem > run / 2 && start.normal.x === -end.normal.x && start.normal.y === -end.normal.y) {
        const scale = run / 2 / (startStem + targetStem);
        startStem *= scale;
        targetStem *= scale;
      }
      // Drop shared stems when another node sits immediately ahead of the port so fan branches
      // curve away smoothly instead of stabbing into an adjacent node and hooking sharply.
      if (startStem > 0) {
        const probe = { start: start.point, segments: [lineSegment(start.point, advance(start.point, start.normal, startStem + 18))] };
        if (nodeObstacles.some(box => curveIntersectsBox(probe, box))) startStem = 0;
      }
      if (targetStem > 0) {
        const probe = { start: end.point, segments: [lineSegment(end.point, advance(end.point, end.normal, targetStem + 18))] };
        if (nodeObstacles.some(box => curveIntersectsBox(probe, box))) targetStem = 0;
      }
      const startJunction: Port = { point: advance(start.point, start.normal, startStem), normal: start.normal };
      const endJunction: Port = { point: advance(end.point, end.normal, targetStem), normal: end.normal };
      const candidates: { path: CurvePath; label: CurvePath }[] = [];
      if (secondaryParallel) {
        const offset = direction === 'TB' || direction === 'RL' ? 80 : -80;
        const main = parallelCurve(startJunction, endJunction, offset, direction);
        candidates.push({ path: withStems(main, start, end), label: main });
      } else if (parallel.length > 1 && !feedback) {
        const main = parallelCurve(startJunction, endJunction, (parallel.indexOf(edge) - (parallel.length - 1) / 2) * 48, direction);
        candidates.push({ path: withStems(main, start, end), label: main });
      } else if (!crossSection && !returnAcross && feedback && forwardProjection < -1) {
        const styles = [...new Set(visible.filter(other => other.target === edge.target && !forward.has(other.id)).map(styleKey))];
        const feedbackSides: Side[] = styles.length > 1 ? [startSide] : [startSide, opposite[startSide]];
        for (const side of feedbackSides) {
          const sPort = side === startSide ? start : port('source', side, startOffset);
          const ePort = side === endSide ? end : port('target', side, endOffset);
          const containers = layout.groups.filter(group => group.group.paint.stroke !== 'none'
            && (overlaps(group, source.box) || overlaps(group, target.box)));
          const localMinY = Math.min(source.box.y, target.box.y);
          const localMaxY = Math.max(source.box.y + source.box.height, target.box.y + target.box.height);
          const localMinX = Math.min(source.box.x, target.box.x);
          const localMaxX = Math.max(source.box.x + source.box.width, target.box.x + target.box.width);
          const between = layout.nodes.filter(node => node.node.id !== edge.source && node.node.id !== edge.target
            && (side === 'left' || side === 'right'
              ? node.y + node.height > localMinY - 12 && node.y < localMaxY + 12
              : node.x + node.width > localMinX - 12 && node.x < localMaxX + 12));
          const midY = (sPort.point.y + ePort.point.y) / 2;
          const midX = (sPort.point.x + ePort.point.x) / 2;
          if (side === 'left' || side === 'right') {
            const leftEdge = Math.min(sPort.point.x, ePort.point.x, ...between.map(n => n.x), ...containers.map(g => g.x));
            const rightEdge = Math.max(sPort.point.x, ePort.point.x, ...between.map(n => n.x + n.width), ...containers.map(g => g.x + g.width));
            const laneX = side === 'left' ? leftEdge - 28 : rightEdge + 28;
            const ty = Math.sign(ePort.point.y - sPort.point.y) || -1;
            const channel = viaCurve(sPort, { x: laneX, y: midY }, { x: 0, y: ty }, ePort, 0.38);
            candidates.push({ path: channel, label: channel });
          } else {
            const topEdge = Math.min(sPort.point.y, ePort.point.y, ...between.map(n => n.y), ...containers.map(g => g.y));
            const bottomEdge = Math.max(sPort.point.y, ePort.point.y, ...between.map(n => n.y + n.height), ...containers.map(g => g.y + g.height));
            const laneY = side === 'top' ? topEdge - 28 : bottomEdge + 28;
            const tx = Math.sign(ePort.point.x - sPort.point.x) || -1;
            const channel = viaCurve(sPort, { x: midX, y: laneY }, { x: tx, y: 0 }, ePort, 0.38);
            candidates.push({ path: channel, label: channel });
          }
          for (const factor of [0.35, 0.55]) {
            const handle = Math.max(56, Math.min(180, distance(sPort.point, ePort.point) * factor));
            const main = directCurve(sPort, ePort, handle);
            candidates.push({ path: main, label: main });
          }
        }
      } else {
        const dx = endJunction.point.x - startJunction.point.x;
        const dy = endJunction.point.y - startJunction.point.y;
        const aligned = Math.abs(dx) < 0.01 || Math.abs(dy) < 0.01;
        const outward = dx * start.normal.x + dy * start.normal.y > 0.01
          && dx * end.normal.x + dy * end.normal.y < -0.01;
        if (aligned && outward && ((!feedback && !startStem && !targetStem)
          || (start.normal.x === -end.normal.x && start.normal.y === -end.normal.y))) {
          const main = { start: startJunction.point, segments: [lineSegment(startJunction.point, endJunction.point)] };
          candidates.push({ path: withStems(main, start, end), label: main });
        }
        for (const factor of [0.4, 0.6, 0.25]) {
          let handle = Math.max(20, Math.min(160, span * factor));
          if (start.normal.x === -end.normal.x && start.normal.y === -end.normal.y) {
            const projection = (endJunction.point.x - startJunction.point.x) * start.normal.x
              + (endJunction.point.y - startJunction.point.y) * start.normal.y;
            if (projection > 0) handle = Math.min(handle, projection / 2);
          }
          const main = directCurve(startJunction, endJunction, handle);
          candidates.push({ path: withStems(main, start, end), label: main });
        }
        for (const bypass of bypassCurves(startJunction, endJunction)) {
          candidates.push({ path: withStems(bypass, start, end), label: bypass });
        }
      }
      let bestPrimary: { path: CurvePath; label: CurvePath; score: number; crosses: number; solidCrosses: number; intrusions: number } | undefined;
      for (const candidate of candidates) {
        if (!clear(candidate.path)) continue;
        const quality = evaluateRoute(candidate.path, 0);
        if (!bestPrimary || quality.score < bestPrimary.score) bestPrimary = { ...candidate, ...quality };
      }
      if (bestPrimary) {
        curve = bestPrimary.path;
        bestRouteScore = bestPrimary.score;
        bestRouteCrosses = bestPrimary.solidCrosses;
        bestRouteIntrusions = bestPrimary.intrusions;
        labelPath = sourceLabel && startStem ? { start: start.point, segments: [lineSegment(start.point, startJunction.point)] }
          : targetLabel && targetStem ? { start: endJunction.point, segments: [lineSegment(endJunction.point, end.point)] } : bestPrimary.label;
      }
      // If the primary-side curve crosses established lines or pierces an unrelated subgraph,
      // also search alternate port sides and bypass arcs (preserving shared arrival stems on local fans).
      lockDeparturePort = startStem > 0 && !crossSection && !feedback && outgoing.length > 2 && parallel.length === 1;
      // In a many-to-many rank, routing around the outside to avoid an inevitable
      // crossing breaks the order of both fans. Keep the unobstructed stems.
      directFan = lockArrivalPort && lockDeparturePort && bestPrimary?.label.segments.length === 1 && bestPrimary.intrusions === 0;
      const costlyBend = bestPrimary && bestPrimary.score > span + 300 && !lockArrivalPort && !lockDeparturePort
        && parallel.length <= 1 && !secondaryParallel;
      if (!directFan && (!bestPrimary || bestPrimary.intrusions > 0 || bestPrimary.crosses > 0 || costlyBend)) {
        let best = bestPrimary ? bestPrimary.score : Infinity;
        const sourceSides: Side[] = (source.node?.node.shape === 'diamond' && fork) || (lockDeparturePort && (!bestPrimary || bestPrimary.intrusions === 0))
          ? [startSide] : [startSide, ...allSides.filter(side => side !== startSide)];
        const targetSides: Side[] = lockArrivalPort && (!bestPrimary || bestPrimary.intrusions === 0)
          ? [endSide] : [endSide, ...allSides.filter(side => side !== endSide)];
        const backwardStart = opposite[exits[direction]];
        const backwardEnd = opposite[endSide];
        const isSolid = edge.stroke !== 'dotted';
        for (const a of sourceSides) for (const b of targetSides) {
          const alternativeStart = port('source', a);
          const alternativeEnd = port('target', b);
          const isBackStart = a === backwardStart || (crossSection && a === opposite[startSide]);
          const reversePenalty = !feedback
            ? (isBackStart && a !== startSide ? (isSolid ? 4000 : 480) : 0)
              + (b === backwardEnd && b !== endSide ? (isSolid ? 640 : 320) : 0)
            : 0;
          const sidePenalty = (a === startSide ? 0 : 100) + (b === endSide ? 0 : 80) + reversePenalty;
          const tries: CurvePath[] = [];
          for (const factor of [0.35, 0.65]) {
            tries.push(directCurve(alternativeStart, alternativeEnd, Math.max(20, Math.min(180, distance(alternativeStart.point, alternativeEnd.point) * factor))));
          }
          tries.push(...bypassCurves(alternativeStart, alternativeEnd));
          for (const candidate of tries) {
            if (!clear(candidate)) continue;
            const q = evaluateRoute(candidate, sidePenalty);
            if (q.score < best) {
              best = q.score; curve = candidate; labelPath = candidate;
              bestRouteScore = q.score; bestRouteCrosses = q.solidCrosses;
              bestRouteIntrusions = q.intrusions; bestRouteBack = !feedback && isBackStart && a !== startSide;
            }
          }
        }
      }
    }
    const previous = original.get(edge.id);
    if (!curve && previous?.paths[0]?.length) {
      const guide = previous.paths[0];
      const points = [start.point, advance(start.point, start.normal, 16), ...guide.slice(1, -1), advance(end.point, end.normal, 16), end.point];
      const candidate = smoothGuide(points, obstacles);
      if (clear(candidate)) curve = candidate;
      if (!curve) {
        const guided = smoothGuide(guide, obstacles);
        if (clear(guided)) curve = guided;
      }
    }
    // Invoke the visibility guide router both when no simple curve cleared obstacles AND
    // when the best simple curve had to exit backwards or pierce an unrelated subgraph.
    const needsGuideUpgrade = Boolean(curve && !directFan && !feedback && edge.stroke !== 'dotted'
      && (bestRouteBack || bestRouteIntrusions > 0 || bestRouteCrosses >= 2));
    if ((!curve || needsGuideUpgrade) && edge.source !== edge.target) {
      const router = getGuideRouter();
      const backwardStart = opposite[exits[direction]];
      const backwardEnd = opposite[endSide];
      const sourceSides: Side[] = lockDeparturePort && curve ? [startSide] : [startSide, ...allSides.filter(side => side !== startSide)];
      const targetSides: Side[] = lockArrivalPort && curve ? [endSide] : [endSide, ...allSides.filter(side => side !== endSide)];
      const passes: readonly (readonly [boolean, number])[] = curve
        ? [[true, 3]]
        : [[true, 3], [true, 1], [false, 1]];
      for (const [strictCheck, pad] of passes) {
        let best = curve ? bestRouteScore : Infinity;
        for (const a of sourceSides) for (const b of targetSides) {
          const isBackStart = a === backwardStart || (crossSection && a === opposite[startSide]);
          if (curve && !feedback && isBackStart && a !== startSide) continue;
          const sPort = port('source', a, 0, strictCheck);
          const ePort = port('target', b, 0, strictCheck);
          const raw = router.route(sPort.point, sPort.normal, ePort.point, ePort.normal, edge.source, edge.target, pad);
          if (!raw || raw.length < 2) continue;
          const candidate = smoothGuide(raw, strictCheck ? obstacles : nodeObstacles);
          if (!(strictCheck ? clear(candidate) : clearNodesOnly(candidate))) continue;
          const reversePenalty = !feedback
            ? (isBackStart && a !== startSide ? 4000 : 0) + (b === backwardEnd && b !== endSide ? 640 : 0)
            : 0;
          const sidePenalty = (a === startSide ? 0 : 100) + (b === endSide ? 0 : 80) + reversePenalty;
          const q = evaluateRoute(candidate, sidePenalty);
          if (q.score < best) { best = q.score; curve = candidate; labelPath = candidate; }
        }
        if (curve && !needsGuideUpgrade) break;
      }
    }
    if (!curve) throw new Error(`No smooth, clear connection could be drawn from "${edge.source}" to "${edge.target}".`);
    const positioned: PositionedEdge = {
      edge, paths: previous?.paths ?? [], curves: [curve], sectionId: source.sectionId, crossSection,
    };
    if (labelPath) labelPaths.set(edge.id, labelPath);
    if (edge.label) {
      // Prefer a distinct stretch of wire for each label before merging fan stems.
      const { point } = pointAt(labelPath ?? curve, 0.5);
      labelAnchors.push({ edge, box: expanded({ ...point, width: 0, height: 0 }, EDGE_LINE_HEIGHT) });
    }
    placed.push(positioned);
    remember(positioned);
  }
  // The actual entry curves may differ from the predicted port axes. Slide a
  // covered heading within its own header strip rather than breaking the wire.
  if (options.fit !== false) for (const group of layout.groups) {
    const caption = group.caption;
    if (!caption) continue;
    const clearAt = (x: number): boolean => {
      const box = expanded({ ...caption, x }, 3);
      return !placedSamples.some(({ sample }) => sampleIntersectsBox(sample, box))
        && !layout.nodes.some(node => overlaps(box, node))
        && !preservedLabels.some(label => overlaps(box, label));
    };
    const right = group.x + group.width - caption.width - 8;
    if (options.interfaces) caption.x = Math.max(group.x + 8, Math.min(caption.x, right));
    if (clearAt(caption.x)) continue;
    for (let x = group.x + 8; x <= right; x += 8) {
      if (clearAt(x)) { caption.x = x; break; }
    }
  }
  const allCaptions = [...sectionCaptions, ...layout.groups.flatMap(group => group.caption ? [expanded(group.caption, 5)] : [])];
  const markers = docks.flatMap(({ edge, endpoint, point }) => {
    const marker = endpoint === 'source' ? edge.startMarker : edge.endMarker;
    return marker === 'none' ? [] : [expanded({ ...point, width: 0, height: 0 }, Math.ceil(markerDepth[marker]) + 1)];
  });
  const labelClearance = 7;
  const crowdingPenalty = 200;
  for (const positioned of placed) {
    const edge = positioned.edge;
    const retained = options.preserve?.has(edge.id);
    if (retained) {
      // A newly routed bridge can crowd an otherwise well placed local label.
      if (!positioned.label) continue;
      const halo = expanded(positioned.label, labelClearance);
      if (!placedSamples.some(other => !options.preserve?.has(other.edge.id) && sampleIntersectsBox(other.sample, halo))) continue;
    }
    if (edge.label) {
      const primaryPath = labelPaths.get(edge.id) ?? positioned.curves![0];
      const fullPath = positioned.curves![0];
      const candidatePaths = primaryPath === fullPath ? [primaryPath] : [primaryPath, fullPath];
      const nodeBoxes = layout.nodes.map(node => expanded(node, 2));
      const existingLabels = placed.flatMap(other => other !== positioned && other.label ? [expanded(other.label, 3)] : []);
      const borders = layout.groups.filter(group => !inside(edge.source, group.group.id) || !inside(edge.target, group.group.id)).flatMap(group => [
        { x: group.x - 2, y: group.y, width: 4, height: group.height },
        { x: group.x + group.width - 2, y: group.y, width: 4, height: group.height },
        { x: group.x, y: group.y - 2, width: group.width, height: 4 },
        { x: group.x, y: group.y + group.height - 2, width: group.width, height: 4 },
      ]);
      const fractions = [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.25, 0.75, 0.2, 0.8, 0.15, 0.85, 0.1, 0.9];
      const from = entities.get(edge.source)!.box;
      const to = entities.get(edge.target)!.box;
      const left = Math.min(from.x + from.width, to.x + to.width) + 2;
      const right = Math.max(from.x, to.x) - 2;
      const room = right - left - 6;
      const widths = new Set([160, 112, 80]);
      if (room > 80 && room < 160) widths.add(room);
      let bestLabel: { box: Box; lines: string[]; penalty: number } | undefined;
      for (const maxWidth of [...widths].sort((a, b) => b - a)) {
        const lines = wrapText(edge.label, maxWidth, EDGE_FONT_SIZE, measure);
        const padding = lines.length > 1 ? 4 : maxWidth === room ? 6 : 10;
        const width = Math.max(...lines.map(line => measure(line, EDGE_FONT_SIZE))) + padding;
        const height = lines.length * EDGE_LINE_HEIGHT + 6;
        // Keep the center or one face of the label anchored to the wire.
        const offsets = [{ x: 0, y: 0 }, { x: 0, y: height / 2 + 2 }, { x: 0, y: -height / 2 - 2 },
          { x: width / 2 + 2, y: 0 }, { x: -width / 2 - 2, y: 0 }];
        for (const [pathIdx, path] of candidatePaths.entries()) {
          for (const fraction of fractions) {
            const location = pointAt(path, fraction);
            for (const delta of offsets) {
              const point = advance(location.point, delta, 1);
              const box = { x: point.x - width / 2, y: point.y - height / 2, width, height };
              if (!delta.x && width <= right - left && point.x >= left && point.x <= right) {
                box.x = Math.max(left, Math.min(box.x, right - width));
              }
              // Slide the label off a nearby arrowhead without losing its wire.
              const marker = !delta.x && !delta.y && markers.find(marker => overlaps(box, marker));
              if (marker) {
                const dx = marker.x < point.x ? marker.x + marker.width - box.x : marker.x - box.x - width;
                const dy = marker.y < point.y ? marker.y + marker.height - box.y : marker.y - box.y - height;
                const shifted = Math.abs(dx) < Math.abs(dy) ? { ...box, x: box.x + dx } : { ...box, y: box.y + dy };
                if (curveIntersectsBox(fullPath, expanded(shifted, 4))) Object.assign(box, shifted);
              }
              if (nodeBoxes.some(obstacle => overlaps(box, obstacle))) continue;
              let penalty = pathIdx * 80 + (maxWidth < 160 ? 25 : 0) + Math.abs(fraction - 0.5) * 180 + (delta.x || delta.y ? 35 : 0);
              if (existingLabels.some(obstacle => overlaps(box, obstacle))) penalty += 5000;
              if (allCaptions.some(obstacle => overlaps(box, obstacle))) penalty += 4500;
              if (markers.some(marker => overlaps(box, marker))) penalty += 400;
              if (borders.some(border => overlaps(box, border))) penalty += 140;
              const halo = expanded(box, labelClearance);
              for (const other of placed) {
                if (other === positioned) continue;
                if (other.curves?.some(path => curveIntersectsBox(path, halo))) {
                  const ink = expanded(box, Math.max(2, (other.edge.paint.strokeWidth ?? 1.3) / 2 + 1));
                  penalty += other.curves.some(path => curveIntersectsBox(path, ink)) ? 600 : crowdingPenalty;
                }
              }
              if (!bestLabel || penalty < bestLabel.penalty) {
                bestLabel = { box, lines, penalty };
                if (penalty < 15) break;
              }
            }
            if (bestLabel && bestLabel.penalty < 15) break;
          }
          if (bestLabel && bestLabel.penalty < 15) break;
        }
        if (bestLabel && bestLabel.penalty < 120) break;
      }
      if (retained && (!bestLabel || bestLabel.penalty >= crowdingPenalty)) continue;
      if (!bestLabel) {
        // Last resort: search slightly outside the curve in clear space without ever overlapping a node.
        const lines = wrapText(edge.label, 112, EDGE_FONT_SIZE, measure);
        const width = Math.max(...lines.map(line => measure(line, EDGE_FONT_SIZE))) + 10;
        const height = lines.length * EDGE_LINE_HEIGHT + 6;
        for (const fraction of fractions) {
          const location = pointAt(fullPath, fraction);
          for (const radius of [1, 1.5, 2, 2.8]) for (const sign of [1, -1]) {
            const dist = (Math.abs(location.normal.x) * width / 2 + Math.abs(location.normal.y) * height / 2 + 4) * radius;
            const point = advance(location.point, location.normal, sign * dist);
            const box = { x: point.x - width / 2, y: point.y - height / 2, width, height };
            if (nodeBoxes.some(obstacle => overlaps(box, obstacle))) continue;
            bestLabel = { box, lines, penalty: 10_000 };
            break;
          }
          if (bestLabel) break;
        }
      }
      if (!bestLabel) throw new Error(`No clear midpoint label position was found for "${edge.label}".`);
      positioned.label = { ...bestLabel.box, lines: bestLabel.lines };
    }
  }
  layout.edges = [...placed, ...layout.edges.filter(edge => edge.edge.stroke === 'invisible')];
  if (options.fit === false) return;
  const points = [...placed.flatMap(edge => [
    ...edge.curves!.flatMap(path => {
      const box = curveBounds(path);
      return [{ x: box.x, y: box.y }, { x: box.x + box.width, y: box.y + box.height }];
    }),
    ...(edge.label ? [{ x: edge.label.x, y: edge.label.y }, { x: edge.label.x + edge.label.width, y: edge.label.y + edge.label.height }] : []),
  ]), ...layout.groups.flatMap(group => group.caption ? [
    { x: group.caption.x, y: group.caption.y },
    { x: group.caption.x + group.caption.width, y: group.caption.y + group.caption.height },
  ] : [])];
  const dx = Math.max(0, 16 - Math.min(...points.map(point => point.x)));
  const dy = Math.max(0, 48 - Math.min(...points.map(point => point.y)));
  if (dx || dy) {
    for (const box of [...layout.nodes, ...layout.groups, ...layout.sections, ...layout.groups.flatMap(group => group.caption ? [group.caption] : [])]) {
      box.x += dx; box.y += dy;
    }
    for (const edge of layout.edges) {
      edge.paths = edge.paths.map(path => path.map(point => ({ x: point.x + dx, y: point.y + dy })));
      for (const path of edge.curves ?? []) {
        path.start = advance(path.start, { x: dx, y: dy }, 1);
        for (const segment of path.segments) for (const key of ['control1', 'control2', 'end'] as const) {
          segment[key] = advance(segment[key], { x: dx, y: dy }, 1);
        }
      }
      if (edge.label) { edge.label.x += dx; edge.label.y += dy; }
    }
  }
  layout.width = Math.max(layout.width + dx, ...points.map(point => point.x + dx + 16));
  layout.height = Math.max(layout.height + dy, ...points.map(point => point.y + dy + 16));
}
