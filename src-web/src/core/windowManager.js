import { emit } from "./events.js";

let nextId = 1;
let nextZ = 10;
const items = [];

const defaultSize = {
  chat: { w: 420, h: 580 },
  dashboard: { w: 900, h: 620 },
  projects: { w: 820, h: 560 },
  activity: { w: 760, h: 540 },
  environment: { w: 720, h: 520 },
  settings: { w: 860, h: 600 },
  agents: { w: 760, h: 540 },
  mcps: { w: 820, h: 580 },
  notes: { w: 560, h: 520 },
  files: { w: 880, h: 600 },
  import: { w: 920, h: 680 },
  automations: { w: 860, h: 620 },
  collab: { w: 820, h: 680 },
};

export function isGroup(item) {
  return !!item && Array.isArray(item.tiles);
}

export function getItems() {
  return items;
}

export function getWindows() {
  return items;
}

export function getOpenApps() {
  const apps = new Set();
  for (const it of items) {
    if (isGroup(it)) it.tiles.forEach(t => apps.add(t.app));
    else apps.add(it.app);
  }
  return apps;
}

export function findByApp(app) {
  return items.find(it => !isGroup(it) && it.app === app);
}

export function getFocused() {
  const visible = items.filter(it => !it.minimized);
  if (!visible.length) return null;
  const topZ = Math.max(...visible.map(it => it.z));
  return visible.find(it => it.z === topZ) || null;
}

export function getWorkspaceRect() {
  const ws = document.getElementById("workspace");
  if (!ws) return { w: window.innerWidth, h: window.innerHeight - 32 };
  const r = ws.getBoundingClientRect();
  return { w: r.width, h: r.height };
}

export function open(app) {
  const existing = findByApp(app);
  if (existing) {
    existing.minimized = false;
    focus(existing.id);
    return existing;
  }
  const size = defaultSize[app] || { w: 800, h: 560 };
  const offset = items.length * 28;
  const item = {
    id: nextId++,
    app,
    x: 120 + offset,
    y: 40 + offset,
    w: size.w,
    h: size.h,
    z: ++nextZ,
    minimized: false,
    maximized: false,
    snap: null,
    floatBounds: null,
    prevBounds: null,
  };
  items.push(item);
  emit("windows:change");
  return item;
}

export function close(id) {
  const i = items.findIndex(it => it.id === id);
  if (i >= 0) items.splice(i, 1);
  emit("windows:change");
}

export function focus(id) {
  const it = items.find(it => it.id === id);
  if (it) it.z = ++nextZ;
  emit("windows:change");
}

export function setBounds(id, bounds) {
  const it = items.find(it => it.id === id);
  if (!it) return;
  Object.assign(it, bounds);
}

export function toggleMaximize(id) {
  const it = items.find(it => it.id === id);
  if (!it) return;
  if (it.maximized) {
    Object.assign(it, it.prevBounds);
    it.maximized = false;
    it.prevBounds = null;
  } else {
    it.prevBounds = { x: it.x, y: it.y, w: it.w, h: it.h };
    it.maximized = true;
  }
  emit("windows:change");
}

export function minimize(id) {
  const it = items.find(it => it.id === id);
  if (!it) return;
  it.minimized = true;
  emit("windows:change");
}

export function snap(id, zone) {
  const it = items.find(it => it.id === id);
  if (!it || !zone) return;

  if (!isGroup(it) && !it.floatBounds) {
    it.floatBounds = { x: it.x, y: it.y, w: it.w, h: it.h };
  }

  // Try auto-merge if complementary snap exists
  if (!isGroup(it) && tryAutoMerge(it, zone)) return;

  it.snap = zone;
  it.maximized = false;
  const b = computeSnapBounds(zone);
  it.x = b.x; it.y = b.y; it.w = b.w; it.h = b.h;
  emit("windows:change");
}

function tryAutoMerge(it, zone) {
  const complement = { left: "right", right: "left", top: "bottom", bottom: "top" };
  const counterZone = complement[zone];
  if (!counterZone) return false;

  const other = items.find(x =>
    x !== it && !isGroup(x) && x.snap === counterZone && !x.minimized
  );
  if (!other) return false;

  const layout = (zone === "left" || zone === "right") ? "split-h" : "split-v";
  const ordered = (zone === "left" || zone === "top") ? [it, other] : [other, it];

  const tiles = ordered.map(w => ({
    app: w.app,
    ratio: 0.5,
    floatBounds: w.floatBounds || { x: w.x, y: w.y, w: w.w, h: w.h },
  }));

  // remove both originals
  for (const w of ordered) {
    const i = items.findIndex(x => x.id === w.id);
    if (i >= 0) items.splice(i, 1);
  }

  const rect = getWorkspaceRect();
  const group = {
    id: nextId++,
    tiles,
    layout,
    x: 0, y: 0,
    w: rect.w, h: rect.h,
    z: ++nextZ,
    minimized: false,
    maximized: false,
    snap: "full",
    floatBounds: null,
  };
  items.push(group);
  emit("windows:change");
  return true;
}

export function unsnap(id, atX = null, atY = null) {
  const it = items.find(it => it.id === id);
  if (!it || !it.snap) return;
  const fb = it.floatBounds || { w: isGroup(it) ? 900 : 700, h: isGroup(it) ? 560 : 500 };
  it.snap = null;
  it.w = fb.w;
  it.h = fb.h;
  if (atX !== null && atY !== null) {
    it.x = atX - it.w / 2;
    it.y = Math.max(0, atY - 20);
  } else if (fb.x !== undefined) {
    it.x = fb.x; it.y = fb.y;
  }
  it.floatBounds = null;
  emit("windows:change");
}

export function dissolveGroup(id) {
  const i = items.findIndex(it => it.id === id);
  if (i < 0) return;
  const group = items[i];
  if (!isGroup(group)) return;
  items.splice(i, 1);

  for (const tile of group.tiles) {
    const size = defaultSize[tile.app] || { w: 760, h: 540 };
    const fb = tile.floatBounds || { x: 120, y: 60, w: size.w, h: size.h };
    items.push({
      id: nextId++,
      app: tile.app,
      x: fb.x, y: fb.y, w: fb.w, h: fb.h,
      z: ++nextZ,
      minimized: false, maximized: false,
      snap: null, floatBounds: null, prevBounds: null,
    });
  }
  emit("windows:change");
}

export function setTileRatio(groupId, ratio) {
  const g = items.find(it => it.id === groupId);
  if (!g || !isGroup(g)) return;
  const r = Math.min(0.85, Math.max(0.15, ratio));
  g.tiles[0].ratio = r;
  g.tiles[1].ratio = 1 - r;
  emit("windows:change");
}

export function computeSnapBounds(zone) {
  const ws = getWorkspaceRect();
  const w = ws.w, h = ws.h;
  const zones = {
    full:   { x: 0,     y: 0,     w,       h     },
    left:   { x: 0,     y: 0,     w: w/2,  h     },
    right:  { x: w/2,   y: 0,     w: w/2,  h     },
    top:    { x: 0,     y: 0,     w,       h: h/2 },
    bottom: { x: 0,     y: h/2,   w,       h: h/2 },
    tl:     { x: 0,     y: 0,     w: w/2,  h: h/2 },
    tr:     { x: w/2,   y: 0,     w: w/2,  h: h/2 },
    bl:     { x: 0,     y: h/2,   w: w/2,  h: h/2 },
    br:     { x: w/2,   y: h/2,   w: w/2,  h: h/2 },
  };
  return zones[zone] || zones.full;
}

export function isAppOpen(app) {
  return getOpenApps().has(app);
}

export function reapplyAllSnaps() {
  for (const it of items) {
    if (it.snap) {
      const b = computeSnapBounds(it.snap);
      it.x = b.x; it.y = b.y; it.w = b.w; it.h = b.h;
    }
  }
  emit("windows:change");
}

window.addEventListener("resize", reapplyAllSnaps);
