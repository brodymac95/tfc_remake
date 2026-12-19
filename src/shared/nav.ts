import type { Waypoint } from './map.js';

export interface NavGraph {
  nodes: Map<string, Waypoint>;
}

export function buildNav(waypoints: Waypoint[]): NavGraph {
  return { nodes: new Map(waypoints.map((w) => [w.id, w])) };
}

export function nearestWaypoint(graph: NavGraph, x: number, y: number, z: number): Waypoint {
  let best: Waypoint | null = null;
  let bestScore = Infinity;
  for (const node of graph.nodes.values()) {
    const dy = Math.abs(node.y - y);
    const score = Math.hypot(node.x - x, node.z - z) + dy * 1.6 + (dy > 2.4 ? 6 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = node;
    }
  }
  if (!best) throw new Error('nav graph is empty');
  return best;
}

export function findPath(graph: NavGraph, fromId: string, toId: string, blocked?: (id: string) => boolean): string[] {
  if (fromId === toId) return [fromId];
  const start = graph.nodes.get(fromId);
  const goal = graph.nodes.get(toId);
  if (!start || !goal) return [];

  const open: string[] = [fromId];
  const came = new Map<string, string>();
  const gScore = new Map<string, number>([[fromId, 0]]);
  const fScore = new Map<string, number>([[fromId, heuristic(start, goal)]]);
  const closed = new Set<string>();

  while (open.length > 0) {
    let bestI = 0;
    for (let i = 1; i < open.length; i++) {
      if ((fScore.get(open[i]) ?? Infinity) < (fScore.get(open[bestI]) ?? Infinity)) bestI = i;
    }
    const currentId = open.splice(bestI, 1)[0];
    if (currentId === toId) return reconstruct(came, currentId);
    closed.add(currentId);
    const current = graph.nodes.get(currentId);
    if (!current) continue;
    for (const nextId of current.links) {
      if (closed.has(nextId)) continue;
      if (blocked && nextId !== toId && nextId !== fromId && blocked(nextId)) continue;
      const next = graph.nodes.get(nextId);
      if (!next) continue;
      const tentative = (gScore.get(currentId) ?? Infinity) + dist(current, next);
      if (tentative >= (gScore.get(nextId) ?? Infinity)) continue;
      came.set(nextId, currentId);
      gScore.set(nextId, tentative);
      fScore.set(nextId, tentative + heuristic(next, goal));
      if (!open.includes(nextId)) open.push(nextId);
    }
  }
  return [];
}

function dist(a: Waypoint, b: Waypoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function heuristic(a: Waypoint, b: Waypoint): number {
  return dist(a, b);
}

function reconstruct(came: Map<string, string>, current: string): string[] {
  const path = [current];
  while (came.has(current)) {
    current = came.get(current) as string;
    path.push(current);
  }
  path.reverse();
  return path;
}
