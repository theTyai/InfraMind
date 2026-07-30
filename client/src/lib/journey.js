/**
 * Works out the route one API request takes through a blueprint, using only what
 * the blueprint declares: its connections, and each endpoint's service, sign-in
 * rule and collections.
 *
 * A step is { path: [{ id, back }], from, to, text, about }, where path lists the
 * connections travelled in order and `back` means against the arrow.
 */
const words = s => new Set(s.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 3));

function shortestRoute(bp, start, goal, passable = () => true) {
  const seen = new Map([[start, null]]);
  const queue = [start];
  while (queue.length) {
    const at = queue.shift();
    if (at === goal) {
      const route = [];
      for (let link = seen.get(at); link; link = seen.get(link.from)) route.unshift(link);
      return route;
    }
    for (const c of bp.connections)
      if (c.from === at && !seen.has(c.to) && (c.to === goal || passable(c.to))) {
        seen.set(c.to, c);
        queue.push(c.to);
      }
  }
  return null;
}

/** The screen or outside service most likely to make this call. */
function callers(bp, ep) {
  const hint = words(`${ep.path} ${ep.summary}`);
  const fit = c => [...words(c.name)].filter(w => hint.has(w) || hint.has(`${w}s`)).length;
  const wanted = /webhook|callback/i.test(ep.path) ? ["external", "frontend"] : ["frontend", "external"];
  return bp.components
    .filter(c => wanted.includes(c.kind))
    .map((c, order) => ({ c, order, score: fit(c) * 10 - wanted.indexOf(c.kind) * 100 }))
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(x => x.c);
}

const list = names => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]);

export function requestJourney(bp, ep) {
  const part = id => bp.components.find(c => c.id === id);
  const target = part(ep.component);
  if (!target) return [];
  let route = null;
  for (const c of callers(bp, ep)) {
    route = shortestRoute(bp, c.id, target.id);
    if (route) break;
  }
  route ||= [];

  const steps = [];
  const stops = [...route.map(c => c.from), target.id];
  const guard = ep.auth === "public" ? null : bp.connections.find(c => stops.includes(c.from) && !stops.includes(c.to) && part(c.to)?.kind === "auth");
  const checkAt = at => {
    if (guard?.from === at)
      steps.push({
        path: [{ id: guard.id }, { id: guard.id, back: true }],
        from: guard.from,
        to: guard.to,
        about: "session",
        text: `${part(guard.from).name} asks ${part(guard.to).name} who is making the request.`
      });
  };
  route.forEach((c, i) => {
    checkAt(c.from);
    steps.push({
      path: [{ id: c.id }],
      from: c.from,
      to: c.to,
      about: ep.path,
      text: i ? `${part(c.from).name} passes it on to ${part(c.to).name}.` : `${part(c.from).name} sends the request to ${part(c.to).name}.`
    });
  });
  checkAt(target.id);

  const stores = new Map();
  for (const id of ep.collections) {
    const col = bp.collections.find(c => c.id === id);
    if (col?.component && col.component !== target.id) stores.set(col.component, [...(stores.get(col.component) || []), col.name]);
  }
  for (const [store, names] of stores) {
    const link = bp.connections.find(c => c.from === target.id && c.to === store);
    if (!link) {
      // Saved later by someone else, for example through a queue and a worker.
      const relay = shortestRoute(bp, target.id, store, id => ["queue", "worker", "backend"].includes(part(id).kind)) || [];
      for (const c of relay)
        steps.push({ path: [{ id: c.id }], from: c.from, to: c.to, about: names[0], text: `${part(c.from).name} hands ${list(names)} on to ${part(c.to).name}.` });
      continue;
    }
    steps.push({
      path: [{ id: link.id }, { id: link.id, back: true }],
      from: target.id,
      to: store,
      about: names[0],
      text:
        ep.method === "GET"
          ? `${target.name} reads ${list(names)} from ${part(store).name}.`
          : `${target.name} works with ${list(names)} in ${part(store).name}.`
    });
  }
  if (route.length)
    steps.push({
      path: [...route].reverse().map(c => ({ id: c.id, back: true })),
      from: target.id,
      to: route[0].from,
      about: "reply",
      text: `The answer travels back to ${part(route[0].from).name}.`
    });
  return steps;
}

/** Just the parts and connections a journey touches, for a smaller drawing. */
export function journeyParts(bp, steps) {
  const links = new Set(steps.flatMap(s => s.path.map(p => p.id)));
  const connections = bp.connections.filter(c => links.has(c.id));
  const ids = new Set(connections.flatMap(c => [c.from, c.to]));
  return { ...bp, connections, components: bp.components.filter(c => ids.has(c.id)) };
}
