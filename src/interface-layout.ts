import type { Box, DiagramLayout, PositionedGroup, PositionedNode } from './model.ts';
import { wrapText, type MeasureText } from './text.ts';

interface Neighbor {
  node: PositionedNode;
  incoming: boolean;
  delta: number;
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

// Try a shallow alternative to ELK's internal ranks when whole groups exchange
// traffic in both directions. Keep ELK's ordering of groups and of their peers.
export function interfaceLayout(original: DiagramLayout, measure: MeasureText): DiagramLayout | undefined {
  const graph = original.graph;
  if (original.sections.length !== 1 || graph.groups.length < 2 || graph.groups.some(g => g.parent || g.direction)
    || graph.nodes.some(n => !n.parent) || graph.edges.some(e => e.stroke === 'invisible' || e.source === e.target || e.length > 1)) return;
  const vertical = graph.direction === 'TB' || graph.direction === 'BT';
  const reverse = graph.direction === 'BT' || graph.direction === 'RL';
  const along = (box: Box) => vertical ? box.height : box.width;
  const across = (box: Box) => vertical ? box.width : box.height;
  const center = (box: Box) => (vertical ? box.x : box.y) + across(box) / 2;
  const start = (box: Box) => vertical ? box.y : box.x;
  const drawing = structuredClone(original);
  const bands: PositionedGroup[][] = [];
  const members = (g: PositionedGroup) => drawing.nodes.filter(n => n.node.parent === g.group.id);
  for (const group of [...drawing.groups].sort((a, b) => start(a) - start(b))) {
    let band = bands.at(-1);
    if (!band || band.every(other => start(group) >= start(other) + along(other))) {
      band = [];
      bands.push(band);
    }
    band.push(group);
  }
  if (reverse) bands.reverse();
  const ranks = new Map(bands.flatMap((band, i) => band.flatMap(group => members(group).map(n => [n.node.id, i] as const))));
  const nodes = new Map(drawing.nodes.map(n => [n.node.id, n]));
  const peers = new Map<PositionedNode, Neighbor[]>(drawing.nodes.map(n => [n, []]));
  let hasReturn = false;
  for (const edge of graph.edges) {
    const a = nodes.get(edge.source);
    const b = nodes.get(edge.target);
    if (!a || !b) return;
    const delta = ranks.get(edge.target)! - ranks.get(edge.source)!;
    if (!delta && a.node.parent !== b.node.parent) return;
    if (delta < 0 && edge.stroke !== 'dotted') hasReturn = true;
    peers.get(a)!.push({ node: b, incoming: false, delta });
    peers.get(b)!.push({ node: a, incoming: true, delta: -delta });
  }
  if (!hasReturn) return;

  const gap = 36;
  const margin = 22;
  const header = Math.max(40, ...drawing.groups.map(group => (group.caption?.height ?? 0) + 14));
  const inset = vertical ? margin : header;
  const span = (row: PositionedNode[]) => row.reduce((size, n) => size + across(n), 0) + Math.max(0, row.length - 1) * gap;
  const depth = (row: PositionedNode[]) => Math.max(0, ...row.map(along));
  const groups = bands.map(band => band.sort((a, b) => center(a) - center(b)).map(group => {
    const all = members(group).sort((a, b) => center(a) - center(b));
    const entry = all.filter(n => {
      const links = peers.get(n)!;
      if (links.some(p => p.delta < 0 && p.incoming)) return true;
      if (links.some(p => p.delta < 0)) return !links.some(p => p.delta > 0);
      return !links.some(p => p.delta === 0 && p.incoming);
    });
    const exit = all.filter(n => !entry.includes(n));
    const caption = group.caption?.width ?? 0;
    const singleEntry = vertical && entry.length === 1 && peers.get(entry[0])!.some(p => p.delta < 0);
    const topExit = vertical && reverse && exit.length === 1 && peers.get(exit[0])!.some(p => p.delta > 0);
    const width = Math.max(Math.max(span(entry), span(exit)) + 2 * inset, vertical ? caption + 32 : 0,
      singleEntry ? caption + span(exit) / 2 + 4 * margin : 0, topExit ? 2 * (caption + margin) : 0);
    const split = entry.length && exit.length ? gap : 0;
    const height = Math.max(depth(entry) + depth(exit) + split + header + 20, vertical ? 0 : caption + 32);
    return { group, all, entry, exit, width, height, singleEntry };
  }));
  if (groups.some(band => band.some(g => !g.entry.length))) return;
  const widths = groups.map(band => band.reduce((sum, g) => sum + g.width, 0) + (band.length - 1) * 48);
  const breadth = Math.max(...widths);
  const heights = groups.map(band => Math.max(...band.map(g => g.height)));
  const offsets: number[] = [];
  let length = 0;
  for (const [index, height] of heights.entries()) {
    if (index) length += groups[index - 1].some(g => g.entry.length > 1) ? 88 : 46;
    offsets.push(length);
    length += height;
  }
  drawing.width = (vertical ? breadth : length) + 48;
  drawing.titleLines = original.titleLines.length ? wrapText(graph.title, drawing.width - 32, 20, measure) : [];
  const top = drawing.titleLines.length ? 34 + drawing.titleLines.length * 24 : 24;
  drawing.height = (vertical ? length : breadth) + top + 24;
  const position = (box: Box, x: number, y: number) => {
    const alongAxis = reverse ? length - y - along(box) : y;
    box.x = 24 + (vertical ? x : alongAxis);
    box.y = top + (vertical ? alongAxis : x);
  };
  const downstream = (n: PositionedNode) => peers.get(n)!.filter(p => p.delta > 0);
  const axis = (n: PositionedNode) => center(n) - (vertical ? 24 : top);
  // Work upstream so each rank can align with already placed destinations.
  for (let i = groups.length - 1; i >= 0; i--) {
    const band = groups[i];
    let cursor = (breadth - widths[i]) / 2;
    for (const { group, all, entry, exit, width, singleEntry } of band) {
      const links = all.flatMap(downstream);
      const returns = links.filter(p => p.incoming);
      const size = band.length === 1 && entry.length > 1 ? breadth : width;
      if (band.length === 1) {
        const anchor = links.length ? mean((returns.length ? returns : links).map(p => axis(p.node))) : breadth / 2;
        cursor = clamp(anchor - size / 2, 0, breadth - size);
      }
      group.width = vertical ? size : heights[i];
      group.height = vertical ? heights[i] : size;
      position(group, cursor, offsets[i]);
      for (const row of [entry, exit]) {
        if (!row.length) continue;
        const rowWidth = span(row);
        const rowHeight = depth(row);
        let x = (size - rowWidth) / 2;
        const local = row.map(n => {
          const origin = x + across(n) / 2;
          x += across(n) + gap;
          return { n, origin, targets: downstream(n).map(p => axis(p.node) - cursor) };
        });
        const shifts = local.filter(item => item.targets.length).map(item => mean(item.targets) - item.origin);
        const slack = (size - rowWidth) / 2 - inset;
        const shift = singleEntry && exit.length && !links.length ? (size - span(exit)) / 2 - inset
          : shifts.length ? clamp(mean(shifts), -slack, slack) : 0;
        const v = offsets[i] + (reverse ? 20 : header) + (row === exit ? depth(entry) + gap : 0);
        for (const { n, origin, targets } of local) {
          let u = origin + shift;
          if (row === entry && targets.length === 1 && rowWidth < size / 2) u = targets[0];
          if (entry.length === 1 && exit.length === 1 && links.length) u = origin;
          if (row === exit && row.length === 1 && entry.length > 1) {
            const sources = peers.get(n)!.filter(p => !p.delta && p.incoming);
            if (sources.length) u = mean(sources.map(p => axis(p.node))) - cursor;
          }
          u = clamp(u, across(n) / 2 + inset, size - across(n) / 2 - inset);
          position(n, cursor + u - across(n) / 2, v + (rowHeight - along(n)) / 2);
        }
      }
      cursor += size + 48;
    }
  }
  Object.assign(drawing.sections[0], { x: 24, y: top, width: drawing.width - 48, height: drawing.height - top - 24 });
  drawing.edges = [];
  return drawing;
}
