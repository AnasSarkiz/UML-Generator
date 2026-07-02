const NODE_DEFAULTS = {
  actor: { w: 110, h: 154 },
  usecase: { w: 180, h: 54 },
  system: { w: 170, h: 60 },
  note: { w: 220, h: 78 },
};

const ROUTER = {
  clearance: 18,
  bendPenalty: 34,
  crossingPenalty: 120,
  edgeMargin: 36,
};

export function routeDiagram(diagram) {
  const nodeMap = new Map(diagram.nodes.map((node) => [node.id, node]));
  const routedSegments = [];
  const routes = new Map();

  for (const edge of diagram.edges) {
    const from = nodeMap.get(edge.from);
    const to = nodeMap.get(edge.to);
    if (!from || !to) continue;
    const points = routeEdge(diagram, edge, from, to, routedSegments);
    routes.set(edge.id, points);
    routedSegments.push(...segmentsFromPoints(points));
  }

  return {
    routes,
    stats: {
      edges: diagram.edges.length,
      routedSegments: routedSegments.length,
      crossings: countSegmentCrossings(routedSegments),
    },
  };
}

export function nodeBounds(node, inflate = 0) {
  const defaults = NODE_DEFAULTS[node.kind] ?? NODE_DEFAULTS.usecase;
  const w = node.w ?? defaults.w;
  const h = node.h ?? defaults.h;

  if (node.kind === "actor") {
    return {
      left: node.x - 48 - inflate,
      right: node.x + 48 + inflate,
      top: node.y - 62 - inflate,
      bottom: node.y + 92 + inflate,
      w: 96 + inflate * 2,
      h: 154 + inflate * 2,
    };
  }

  return {
    left: node.x - w / 2 - inflate,
    right: node.x + w / 2 + inflate,
    top: node.y - h / 2 - inflate,
    bottom: node.y + h / 2 + inflate,
    w: w + inflate * 2,
    h: h + inflate * 2,
  };
}

export function anchorPoint(node, side) {
  const bounds = nodeBounds(node, 0);
  if (side === "left") return { x: bounds.left, y: node.y };
  if (side === "right") return { x: bounds.right, y: node.y };
  if (side === "top") return { x: node.x, y: bounds.top };
  return { x: node.x, y: bounds.bottom };
}

export function preferredAnchor(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "right" : "left";
  return dy >= 0 ? "bottom" : "top";
}

export function oppositeAnchor(side) {
  if (side === "left") return "right";
  if (side === "right") return "left";
  if (side === "top") return "bottom";
  return "top";
}

export function pathWithJumps(points, previousSegments, jumpSize = 8) {
  if (!points.length) return "";
  let d = `M ${round(points[0].x)} ${round(points[0].y)}`;

  for (let index = 0; index < points.length - 1; index += 1) {
    const segment = normalizeSegment({
      x1: points[index].x,
      y1: points[index].y,
      x2: points[index + 1].x,
      y2: points[index + 1].y,
    });
    d += segmentPathWithJumps(segment, previousSegments, jumpSize);
  }

  return d;
}

export function segmentsFromPoints(points) {
  const segments = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    segments.push(
      normalizeSegment({
        x1: points[index].x,
        y1: points[index].y,
        x2: points[index + 1].x,
        y2: points[index + 1].y,
      }),
    );
  }
  return segments;
}

export function routeLabelPoint(points) {
  if (points.length < 2) return points[0] ?? { x: 0, y: 0 };
  const lengths = [];
  let total = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const len = manhattan(points[index], points[index + 1]);
    lengths.push(len);
    total += len;
  }

  let target = total / 2;
  for (let index = 0; index < lengths.length; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    if (target <= lengths[index]) {
      const ratio = lengths[index] === 0 ? 0 : target / lengths[index];
      return {
        x: round(start.x + (end.x - start.x) * ratio),
        y: round(start.y + (end.y - start.y) * ratio - 14),
      };
    }
    target -= lengths[index];
  }

  const last = points[points.length - 1];
  return { x: last.x, y: last.y - 14 };
}

function routeEdge(diagram, edge, from, to, routedSegments) {
  const fromAnchor = edge.fromAnchor ?? preferredAnchor(from, to);
  const toAnchor = edge.toAnchor ?? oppositeAnchor(fromAnchor);
  const start = anchorPoint(from, fromAnchor);
  const end = anchorPoint(to, toAnchor);

  if (edge.waypoints?.length) {
    return simplifyPoints([start, ...edge.waypoints, end]);
  }

  const obstacles = diagram.nodes
    .filter((node) => node.id !== from.id && node.id !== to.id)
    .map((node) => nodeBounds(node, ROUTER.clearance));

  const route = gridRoute({
    start,
    end,
    diagram,
    obstacles,
    routedSegments,
  });

  return route.length ? simplifyPoints(route) : fallbackRoute(start, end);
}

function gridRoute({ start, end, diagram, obstacles, routedSegments }) {
  const candidate = makeCandidateGrid(diagram, obstacles, start, end);
  const xIndex = new Map(candidate.xs.map((x, index) => [x, index]));
  const yIndex = new Map(candidate.ys.map((y, index) => [y, index]));
  const startKey = key(xIndex.get(start.x), yIndex.get(start.y), "none");
  const targetCell = `${xIndex.get(end.x)},${yIndex.get(end.y)}`;
  const queue = [{ key: startKey, score: 0, point: start, direction: "none" }];
  const best = new Map([[startKey, 0]]);
  const previous = new Map();
  const maxIterations = candidate.xs.length * candidate.ys.length * 8;
  let iterations = 0;
  let winnerKey = "";

  while (queue.length && iterations < maxIterations) {
    iterations += 1;
    queue.sort((a, b) => a.score - b.score);
    const current = queue.shift();
    const currentScore = best.get(current.key);
    if (currentScore == null || current.score !== currentScore) continue;

    const [xi, yi] = parseKey(current.key);
    if (`${xi},${yi}` === targetCell) {
      winnerKey = current.key;
      break;
    }

    for (const next of neighbors(candidate, xi, yi)) {
      const segment = { x1: current.point.x, y1: current.point.y, x2: next.point.x, y2: next.point.y };
      if (!isSegmentClear(segment, obstacles)) continue;

      const direction = segmentDirection(segment);
      const bendCost = current.direction !== "none" && current.direction !== direction ? ROUTER.bendPenalty : 0;
      const crossingCost = countCrossingsForSegment(segment, routedSegments) * ROUTER.crossingPenalty;
      const distanceCost = manhattan(current.point, next.point);
      const score = current.score + distanceCost + bendCost + crossingCost;
      const nextKey = key(next.xi, next.yi, direction);

      if (score < (best.get(nextKey) ?? Number.POSITIVE_INFINITY)) {
        best.set(nextKey, score);
        previous.set(nextKey, current.key);
        queue.push({ key: nextKey, score, point: next.point, direction });
      }
    }
  }

  if (!winnerKey) return [];
  const reversed = [];
  let cursor = winnerKey;
  while (cursor) {
    const [xi, yi] = parseKey(cursor);
    reversed.push({ x: candidate.xs[xi], y: candidate.ys[yi] });
    cursor = previous.get(cursor);
  }

  return reversed.reverse();
}

function makeCandidateGrid(diagram, obstacles, start, end) {
  const canvas = diagram.canvas ?? { w: 1400, h: 900 };
  const xs = new Set([0, canvas.w, start.x, end.x, ROUTER.edgeMargin, canvas.w - ROUTER.edgeMargin]);
  const ys = new Set([0, canvas.h, start.y, end.y, ROUTER.edgeMargin, canvas.h - ROUTER.edgeMargin]);

  const boundary = diagram.boundary;
  if (boundary) {
    xs.add(boundary.x);
    xs.add(boundary.x + boundary.w);
    xs.add(boundary.x - ROUTER.edgeMargin);
    xs.add(boundary.x + boundary.w + ROUTER.edgeMargin);
    ys.add(boundary.y);
    ys.add(boundary.y + boundary.h);
    ys.add(boundary.y - ROUTER.edgeMargin);
    ys.add(boundary.y + boundary.h + ROUTER.edgeMargin);
  }

  for (const rect of obstacles) {
    xs.add(round(rect.left - ROUTER.edgeMargin));
    xs.add(round(rect.left));
    xs.add(round(rect.right));
    xs.add(round(rect.right + ROUTER.edgeMargin));
    ys.add(round(rect.top - ROUTER.edgeMargin));
    ys.add(round(rect.top));
    ys.add(round(rect.bottom));
    ys.add(round(rect.bottom + ROUTER.edgeMargin));
  }

  return {
    xs: [...xs].filter((value) => value >= 0 && value <= canvas.w).sort((a, b) => a - b),
    ys: [...ys].filter((value) => value >= 0 && value <= canvas.h).sort((a, b) => a - b),
  };
}

function neighbors(candidate, xi, yi) {
  const result = [];
  if (xi > 0) result.push({ xi: xi - 1, yi, point: { x: candidate.xs[xi - 1], y: candidate.ys[yi] } });
  if (xi < candidate.xs.length - 1) result.push({ xi: xi + 1, yi, point: { x: candidate.xs[xi + 1], y: candidate.ys[yi] } });
  if (yi > 0) result.push({ xi, yi: yi - 1, point: { x: candidate.xs[xi], y: candidate.ys[yi - 1] } });
  if (yi < candidate.ys.length - 1) result.push({ xi, yi: yi + 1, point: { x: candidate.xs[xi], y: candidate.ys[yi + 1] } });
  return result;
}

function isSegmentClear(segment, obstacles) {
  const normalized = normalizeSegment(segment);
  if (manhattan({ x: normalized.x1, y: normalized.y1 }, { x: normalized.x2, y: normalized.y2 }) < 1) return false;
  for (const rect of obstacles) {
    if (segmentIntersectsRect(normalized, rect)) return false;
  }
  return true;
}

function segmentIntersectsRect(segment, rect) {
  const horizontal = Math.abs(segment.y1 - segment.y2) < 0.5;
  const vertical = Math.abs(segment.x1 - segment.x2) < 0.5;
  const minX = Math.min(segment.x1, segment.x2);
  const maxX = Math.max(segment.x1, segment.x2);
  const minY = Math.min(segment.y1, segment.y2);
  const maxY = Math.max(segment.y1, segment.y2);

  if (horizontal) {
    return segment.y1 > rect.top && segment.y1 < rect.bottom && maxX > rect.left && minX < rect.right;
  }

  if (vertical) {
    return segment.x1 > rect.left && segment.x1 < rect.right && maxY > rect.top && minY < rect.bottom;
  }

  return false;
}

function segmentPathWithJumps(segment, previousSegments, jumpSize) {
  const horizontal = Math.abs(segment.y1 - segment.y2) < 0.5;
  const vertical = Math.abs(segment.x1 - segment.x2) < 0.5;
  if (!horizontal && !vertical) return ` L ${round(segment.x2)} ${round(segment.y2)}`;

  const crossings = previousSegments
    .map((candidate) => crossing(segment, candidate))
    .filter(Boolean)
    .filter((point) => !nearEndpoint(point, segment));

  if (!crossings.length) return ` L ${round(segment.x2)} ${round(segment.y2)}`;

  let d = "";
  if (horizontal) {
    const dir = segment.x2 >= segment.x1 ? 1 : -1;
    crossings.sort((a, b) => (dir > 0 ? a.x - b.x : b.x - a.x));
    for (const point of crossings) {
      d += ` L ${round(point.x - dir * jumpSize)} ${round(segment.y1)}`;
      d += ` Q ${round(point.x)} ${round(segment.y1 - jumpSize * 1.65)} ${round(point.x + dir * jumpSize)} ${round(segment.y1)}`;
    }
    return `${d} L ${round(segment.x2)} ${round(segment.y2)}`;
  }

  const dir = segment.y2 >= segment.y1 ? 1 : -1;
  crossings.sort((a, b) => (dir > 0 ? a.y - b.y : b.y - a.y));
  for (const point of crossings) {
    d += ` L ${round(segment.x1)} ${round(point.y - dir * jumpSize)}`;
    d += ` Q ${round(segment.x1 + jumpSize * 1.65)} ${round(point.y)} ${round(segment.x1)} ${round(point.y + dir * jumpSize)}`;
  }
  return `${d} L ${round(segment.x2)} ${round(segment.y2)}`;
}

function fallbackRoute(start, end) {
  const midX = round((start.x + end.x) / 2);
  if (Math.abs(start.x - end.x) < 4 || Math.abs(start.y - end.y) < 4) return [start, end];
  return simplifyPoints([start, { x: midX, y: start.y }, { x: midX, y: end.y }, end]);
}

function simplifyPoints(points) {
  const filtered = points.filter((point, index) => {
    const previous = points[index - 1];
    return !previous || Math.abs(previous.x - point.x) > 0.5 || Math.abs(previous.y - point.y) > 0.5;
  });

  const simplified = [];
  for (const point of filtered) {
    simplified.push(point);
    while (simplified.length >= 3) {
      const a = simplified[simplified.length - 3];
      const b = simplified[simplified.length - 2];
      const c = simplified[simplified.length - 1];
      const collinearX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
      const collinearY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
      if (!collinearX && !collinearY) break;
      simplified.splice(simplified.length - 2, 1);
    }
  }
  return simplified.map((point) => ({ x: round(point.x), y: round(point.y) }));
}

function countSegmentCrossings(segments) {
  let count = 0;
  for (let i = 0; i < segments.length; i += 1) {
    for (let j = i + 1; j < segments.length; j += 1) {
      if (crossing(segments[i], segments[j])) count += 1;
    }
  }
  return count;
}

function countCrossingsForSegment(segment, routedSegments) {
  let count = 0;
  for (const candidate of routedSegments) {
    if (crossing(segment, candidate)) count += 1;
  }
  return count;
}

function crossing(a, b) {
  const first = normalizeSegment(a);
  const second = normalizeSegment(b);
  const ah = Math.abs(first.y1 - first.y2) < 0.5;
  const av = Math.abs(first.x1 - first.x2) < 0.5;
  const bh = Math.abs(second.y1 - second.y2) < 0.5;
  const bv = Math.abs(second.x1 - second.x2) < 0.5;

  if (ah && bv && between(second.x1, first.x1, first.x2) && between(first.y1, second.y1, second.y2)) {
    return { x: second.x1, y: first.y1 };
  }
  if (av && bh && between(first.x1, second.x1, second.x2) && between(second.y1, first.y1, first.y2)) {
    return { x: first.x1, y: second.y1 };
  }
  return null;
}

function nearEndpoint(point, segment) {
  const gap = 18;
  const start = manhattan(point, { x: segment.x1, y: segment.y1 });
  const end = manhattan(point, { x: segment.x2, y: segment.y2 });
  return start < gap || end < gap;
}

function between(value, a, b) {
  return value > Math.min(a, b) + 6 && value < Math.max(a, b) - 6;
}

function normalizeSegment(segment) {
  return {
    x1: round(segment.x1),
    y1: round(segment.y1),
    x2: round(segment.x2),
    y2: round(segment.y2),
  };
}

function segmentDirection(segment) {
  return Math.abs(segment.x1 - segment.x2) > Math.abs(segment.y1 - segment.y2) ? "h" : "v";
}

function manhattan(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function key(xi, yi, direction) {
  return `${xi},${yi},${direction}`;
}

function parseKey(value) {
  const [xi, yi, direction] = value.split(",");
  return [Number(xi), Number(yi), direction];
}

function round(value) {
  return Math.round(value * 10) / 10;
}
