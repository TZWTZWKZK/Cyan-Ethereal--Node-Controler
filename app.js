/* eslint-disable no-alert */
(async () => {
  const bc =
    "BroadcastChannel" in window ? new BroadcastChannel("obsidianplus.graph.db") : null;

  const stage = document.getElementById("stage");
  const nodesLayer = document.getElementById("nodes");
  const edgesGroup = document.getElementById("edges");
  const edgesHitGroup = document.getElementById("edgesHit");
  const ghostGroup = document.getElementById("ghost");
  const statusEl = document.getElementById("status");
  const topbar = document.getElementById("topbar");
  const panel = document.getElementById("panel");
  const main = document.querySelector(".main");
  const btnReset = document.getElementById("btnReset");
  const btnExport = document.getElementById("btnExport");
  const btnExportSql = document.getElementById("btnExportSql");
  const btnToggleTopbar = document.getElementById("btnToggleTopbar");
  const btnTogglePanel = document.getElementById("btnTogglePanel");
  const btnAddNode = document.getElementById("btnAddNode");
  const btnDeleteNode = document.getElementById("btnDeleteNode");
  const btnDeleteEdge = document.getElementById("btnDeleteEdge");
  const btnApplyForcefield = document.getElementById("btnApplyForcefield");
  const forceCreatePanel = document.getElementById("forceCreatePanel");
  const btnForceRect = document.getElementById("btnForceRect");
  const btnForceCircle = document.getElementById("btnForceCircle");
  const forcefieldEditor = document.getElementById("forcefieldEditor");
  const btnNewGraph = document.getElementById("btnNewGraph");
  const graphSelect = document.getElementById("graphSelect");
  const layersList = document.getElementById("layersList");
  const forcefieldsList = document.getElementById("forcefieldsList");
  const dbGraphsEl = document.getElementById("dbGraphs");
  const dbNodesEl = document.getElementById("dbNodes");
  const dbEdgesEl = document.getElementById("dbEdges");

  // hard requirements for this app to function
  if (!stage || !nodesLayer || !edgesGroup || !edgesHitGroup || !ghostGroup || !statusEl) {
    // eslint-disable-next-line no-console
    console.error("[ObsidianPlus] missing required DOM elements");
    return;
  }

  if (btnApplyForcefield) btnApplyForcefield.disabled = false;

  /** @type {{ id: string; name: string; created_at: number; kind?: "normal"|"relation"; layer_on?: boolean; a_id?: string|null; b_id?: string|null }[]} */
  let graphs = [];
  /** @type {{ id: string; graph_id: string; label: string; tags?: string[]; x: number; y: number; created_at?: number|null; updated_at?: number|null; fx?: number|null; fy?: number|null }[]} */
  let nodes = [];
  /** @type {{ id: string; graph_id: string; from: string; to: string; created_at?: number|null }[]} */
  let edges = [];
  /** @type {{ id: string; name: string; tags?: string[]; excluded_node_ids?: string[]; kind?: "rect"|"circle"; x1?: number|null; y1?: number|null; x2?: number|null; y2?: number|null; cx?: number|null; cy?: number|null; r?: number|null; node_ids: string[]; created_at: number }[]} */
  let forcefields = [];
  /** @type {string|null} */
  let currentGraphId = null;

  const STORAGE_KEY = "obsidianplus.graph.db.v3";
  const API_DB_URL = "/api/db";

  let serverOk = false;
  let ws = null;
  let pushing = false;
  let pushTimer = 0;

  /** @type {HTMLInputElement | null} */
  let sharedColorPicker = null;
  /** @type {string | null} */
  let sharedColorGraphId = null;

  // Ctrl-hover node name editor (bottom-left); releasing Ctrl does not hide
  /** @type {HTMLDivElement | null} */
  let nodeEditorEl = null;
  /** @type {HTMLInputElement | null} */
  let nodeEditorInput = null;
  /** @type {HTMLDivElement | null} */
  let nodeEditorTagsList = null;
  /** @type {HTMLInputElement | null} */
  let nodeEditorTagInput = null;
  /** @type {string | null} */
  let nodeEditorNodeId = null;

  const id = () =>
    "n_" + Math.random().toString(16).slice(2) + Date.now().toString(16);

  const gid = () =>
    "g_" + Math.random().toString(16).slice(2) + Date.now().toString(16);

  const setStatus = (text) => {
    statusEl.textContent = text;
  };

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

  // --- View transform (zoom/pan) ---
  const view = { x: 0, y: 0, k: 1 };
  const worldToScreen = (p) => ({ x: p.x * view.k + view.x, y: p.y * view.k + view.y });
  const screenToWorld = (p) => ({ x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k });

  const ensureForceOverlay = () => {
    let el = stage.querySelector(".forceOverlay");
    if (el) return el;
    el = document.createElement("div");
    el.className = "forceOverlay";
    stage.appendChild(el);
    return el;
  };

  const renderForceOverlay = () => {
    const overlay = ensureForceOverlay();
    overlay.replaceChildren();
    for (const f of forcefields) {
      const active = f.id === selectedForcefieldId;
      const kind = f.kind === "circle" ? "circle" : "rect";
      if (kind === "circle" && f.cx != null && f.cy != null && f.r != null) {
        const el = document.createElement("div");
        el.className = "forceCircle" + (active ? " is-active" : "");
        const c = worldToScreen({ x: f.cx, y: f.cy + NODE_DOT_OFFSET_Y });
        const rr = Number(f.r) * view.k;
        el.style.left = `${c.x - rr}px`;
        el.style.top = `${c.y - rr}px`;
        el.style.width = `${rr * 2}px`;
        el.style.height = `${rr * 2}px`;
        overlay.appendChild(el);
      } else if (f.x1 != null && f.y1 != null && f.x2 != null && f.y2 != null) {
        const rect = document.createElement("div");
        rect.className = "forceRect" + (active ? " is-active" : "");
        // Align forcefield display with node-dot based interaction space
        const a = worldToScreen({ x: f.x1, y: f.y1 + NODE_DOT_OFFSET_Y });
        const b = worldToScreen({ x: f.x2, y: f.y2 + NODE_DOT_OFFSET_Y });
        const x1 = Math.min(a.x, b.x);
        const y1 = Math.min(a.y, b.y);
        const x2 = Math.max(a.x, b.x);
        const y2 = Math.max(a.y, b.y);
        rect.style.left = `${x1}px`;
        rect.style.top = `${y1}px`;
        rect.style.width = `${x2 - x1}px`;
        rect.style.height = `${y2 - y1}px`;
        overlay.appendChild(rect);
      }
    }
  };

  const applyViewTransform = () => {
    // HTML nodes layer
    nodesLayer.style.transformOrigin = "0 0";
    nodesLayer.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;

    // SVG groups
    const t = `translate(${view.x},${view.y}) scale(${view.k})`;
    edgesGroup.setAttribute("transform", t);
    edgesHitGroup.setAttribute("transform", t);
    ghostGroup.setAttribute("transform", t);

    renderForceOverlay();
  };

  const getStageSize = () => {
    const r = stage.getBoundingClientRect();
    return { w: r.width, h: r.height };
  };

  const stageScreenPointFromEvent = (evt) => {
    const r = stage.getBoundingClientRect();
    return {
      x: evt.clientX - r.left,
      y: evt.clientY - r.top,
    };
  };

  const stagePointFromEvent = (evt) => screenToWorld(stageScreenPointFromEvent(evt));

  // keep in sync with CSS: .node height(70px), .node__dot top(22px)
  const NODE_BOX_H = 60;
  const NODE_BOX_W = 60;
  const NODE_DOT_Y = 22;
  const NODE_DOT_OFFSET_Y = NODE_DOT_Y - NODE_BOX_H / 2;
  const getNodeCenter = (node) => ({ x: node.x, y: node.y + NODE_DOT_OFFSET_Y });
  // Forcefield constraint uses a smaller logical collider than visual node size
  const FORCE_NODE_W = 10;
  const FORCE_NODE_H = 10;
  const nodeAabb = (node, w = NODE_BOX_W, h = NODE_BOX_H) => {
    const hw = w / 2;
    const hh = h / 2;
    return {
      x1: node.x - hw,
      y1: node.y - hh,
      x2: node.x + hw,
      y2: node.y + hh,
    };
  };
  // Forcefield logic should align with the dot-centered interaction space.
  const nodeForceAabb = (node, w = FORCE_NODE_W, h = FORCE_NODE_H) => {
    const hw = w / 2;
    const hh = h / 2;
    const cy = node.y + NODE_DOT_OFFSET_Y;
    return {
      x1: node.x - hw,
      y1: cy - hh,
      x2: node.x + hw,
      y2: cy + hh,
    };
  };
  const getNodeDotPos = (node) => ({ x: node.x, y: node.y + NODE_DOT_OFFSET_Y });
  const setNodeFromDotPos = (node, p) => {
    node.x = p.x;
    node.y = p.y - NODE_DOT_OFFSET_Y;
  };
  const rectNorm = (r) => ({
    x1: Math.min(r.x1, r.x2),
    y1: Math.min(r.y1, r.y2),
    x2: Math.max(r.x1, r.x2),
    y2: Math.max(r.y1, r.y2),
  });
  const rectContainsAabb = (rect, aabb) =>
    aabb.x1 >= rect.x1 && aabb.x2 <= rect.x2 && aabb.y1 >= rect.y1 && aabb.y2 <= rect.y2;
  const rectIntersectsAabb = (rect, aabb) =>
    !(aabb.x2 < rect.x1 || aabb.x1 > rect.x2 || aabb.y2 < rect.y1 || aabb.y1 > rect.y2);

  const circleContainsAabb = (c, aabb) => {
    const pts = [
      { x: aabb.x1, y: aabb.y1 },
      { x: aabb.x2, y: aabb.y1 },
      { x: aabb.x1, y: aabb.y2 },
      { x: aabb.x2, y: aabb.y2 },
    ];
    for (const p of pts) {
      if (Math.hypot(p.x - c.cx, p.y - c.cy) > c.r) return false;
    }
    return true;
  };

  const circleIntersectsAabb = (c, aabb) => {
    const qx = clamp(c.cx, aabb.x1, aabb.x2);
    const qy = clamp(c.cy, aabb.y1, aabb.y2);
    return Math.hypot(qx - c.cx, qy - c.cy) <= c.r;
  };

  const rectClosestPointOnPerimeter = (rect, p) => {
    const x = clamp(p.x, rect.x1, rect.x2);
    const y = clamp(p.y, rect.y1, rect.y2);
    // if inside, project to nearest edge
    const inside = p.x >= rect.x1 && p.x <= rect.x2 && p.y >= rect.y1 && p.y <= rect.y2;
    if (!inside) return { x, y };
    const dl = Math.abs(p.x - rect.x1);
    const dr = Math.abs(rect.x2 - p.x);
    const dt = Math.abs(p.y - rect.y1);
    const db = Math.abs(rect.y2 - p.y);
    const m = Math.min(dl, dr, dt, db);
    if (m === dl) return { x: rect.x1, y: p.y };
    if (m === dr) return { x: rect.x2, y: p.y };
    if (m === dt) return { x: p.x, y: rect.y1 };
    return { x: p.x, y: rect.y2 };
  };

  const circlePointOnPerimeterToward = (c, p) => {
    const vx = p.x - c.cx;
    const vy = p.y - c.cy;
    const d = Math.hypot(vx, vy) || 1;
    return { x: c.cx + (vx / d) * c.r, y: c.cy + (vy / d) * c.r };
  };

  const nodeHasAnyTag = (n, tagSet) => {
    const tags = Array.isArray(n.tags) ? n.tags : [];
    for (const t of tags) if (tagSet.has(t)) return true;
    return false;
  };

  const applyForceTagAttraction = (alpha = 1, doMove = true) => {
    if (!enableForcefields) return;
    if (forcefields.length === 0) return;
    forceGlowNodeIds.clear();

    // Precompute forcefield shapes + tag sets + member sets once.
    const fs = forcefields
      .map((f) => {
        const tags = Array.isArray(f.tags) ? f.tags.filter(Boolean) : [];
        const kind = f.kind === "circle" ? "circle" : "rect";
        const rect =
          kind === "rect" && f.x1 != null && f.y1 != null && f.x2 != null && f.y2 != null
            ? rectNorm({ x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2 })
            : null;
        const circle =
          kind === "circle" && f.cx != null && f.cy != null && f.r != null
            ? { cx: Number(f.cx), cy: Number(f.cy), r: Number(f.r) }
            : null;
        return {
          f,
          tags,
          tagSet: tags.length ? new Set(tags) : null,
          members: new Set(Array.isArray(f.node_ids) ? f.node_ids : []),
          rect,
          circle,
        };
      })
      .filter((x) => x.rect || x.circle);

    const nodesNow = displayedNodes();

    // Precompute "node is inside/overlapping any forcefield" for prioritizing constraints.
    const nodeInAnyForce = new Set();
    for (const n of nodesNow) {
      const aabb = nodeForceAabb(n, FORCE_NODE_W, FORCE_NODE_H);
      for (const x of fs) {
        const hit = x.rect
          ? rectIntersectsAabb(x.rect, aabb)
          : x.circle
            ? circleIntersectsAabb(x.circle, aabb)
            : false;
        if (hit) {
          nodeInAnyForce.add(n.id);
          break;
        }
      }
    }

    // 1) Glow rule (as requested):
    // node has some tag T, and there exists a forcefield (NOT containing this node)
    // whose tags include T. When that node is currently inside/overlapping ANY forcefield,
    // it glows red + red label.
    for (const n of nodesNow) {
      const nodeTags = Array.isArray(n.tags) ? n.tags.filter(Boolean) : [];
      if (nodeTags.length === 0) continue;

      if (!nodeInAnyForce.has(n.id)) continue;

      // exists "external" forcefield tag match?
      let externalMatch = false;
      for (const x of fs) {
        if (!x.tagSet || x.tagSet.size === 0) continue;
        if (x.members.has(n.id)) continue; // "没有该节点的力场"
        for (const t of nodeTags) {
          if (x.tagSet.has(t)) {
            externalMatch = true;
            break;
          }
        }
        if (externalMatch) break;
      }
      if (!externalMatch) continue;
      forceGlowNodeIds.add(n.id);
    }

    // 2) Move rule (unchanged): each forcefield attracts matching-tag nodes to its outer perimeter,
    // but never pulls nodes through/out when already inside/overlapping that forcefield.
    for (const x of fs) {
      if (!x.tagSet || x.tagSet.size === 0) continue;
      for (const n of nodesNow) {
        if (!nodeHasAnyTag(n, x.tagSet)) continue;
        if (x.members.has(n.id)) continue;
        // Forcefield constraints have top priority: do not move nodes that are currently
        // inside/overlapping ANY forcefield. This prevents "burst out then clamp back" jitter.
        if (nodeInAnyForce.has(n.id)) continue;

        const aabb = nodeForceAabb(n, FORCE_NODE_W, FORCE_NODE_H);
        const intersects = x.rect
          ? rectIntersectsAabb(x.rect, aabb)
          : x.circle
            ? circleIntersectsAabb(x.circle, aabb)
            : false;
        if (intersects) continue;

        const p = getNodeDotPos(n);
        const target = x.rect
          ? rectClosestPointOnPerimeter(x.rect, p)
          : x.circle
            ? circlePointOnPerimeterToward(x.circle, p)
            : p;

        const dx = target.x - p.x;
        const dy = target.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d <= 12) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }
        if (!doMove) continue;
        if (!simulation) continue;

        const OUT = 10;
        let ox = 0;
        let oy = 0;
        if (x.rect) {
          const vx = n.x - target.x;
          const vy = n.y - target.y;
          const vd = Math.hypot(vx, vy) || 1;
          ox = (vx / vd) * OUT;
          oy = (vy / vd) * OUT;
        } else if (x.circle) {
          const vx = target.x - x.circle.cx;
          const vy = target.y - x.circle.cy;
          const vd = Math.hypot(vx, vy) || 1;
          ox = (vx / vd) * OUT;
          oy = (vy / vd) * OUT;
        } else {
          const vx = -dx;
          const vy = -dy;
          const vd = Math.hypot(vx, vy) || 1;
          ox = (vx / vd) * OUT;
          oy = (vy / vd) * OUT;
        }
        const tx = target.x + ox;
        const ty = target.y + oy;
        if (n.fx != null && n.fy != null) continue;
        n.vx = 0;
        n.vy = 0;
        setNodeFromDotPos(n, { x: tx, y: ty });
      }
    }
  };

  // Keep forcefield glow responsive even when simulation is settled (no ticks).
  let forceGlowTimer = 0;
  const startForceGlowLoop = () => {
    if (forceGlowTimer) return;
    forceGlowTimer = window.setInterval(() => {
      // This is intentionally lightweight: just recompute glow + update node classes.
      if (enableForcefields) applyForceConstraints();
      applyForceTagAttraction(1, false);
      updateNodesDomOnly();
      updateEdgesOnly();
    }, 120);
  };

  const getNodeById = (nodeId) => nodes.find((n) => n.id === nodeId);

  const now = () => Date.now();

  const escapeSqlString = (s) => String(s).replaceAll("'", "''");

  const startInlineRename = (hostEl, initialValue, onCommit) => {
    if (!(hostEl instanceof Element)) return;
    const prev = hostEl.textContent ?? "";
    const input = document.createElement("input");
    input.className = "inlineRename";
    input.type = "text";
    input.value = String(initialValue ?? prev);
    input.setAttribute("aria-label", "重命名");
    // Prevent parent row click handlers from rerendering while editing.
    input.addEventListener("pointerdown", (e) => e.stopPropagation());
    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("dblclick", (e) => e.stopPropagation());

    const commit = () => {
      const v = String(input.value ?? "").trim();
      hostEl.replaceChildren(document.createTextNode(prev));
      if (!v) return;
      if (v === prev) return;
      onCommit(v);
    };
    const cancel = () => {
      hostEl.replaceChildren(document.createTextNode(prev));
    };

    hostEl.replaceChildren(input);
    input.focus();
    // Put caret at end; allow user click to reposition caret naturally.
    try {
      const len = input.value.length;
      input.setSelectionRange(len, len);
    } catch {
      // ignore
    }
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commit();
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancel();
      }
    });
    input.addEventListener("blur", () => {
      commit();
    });
  };

  const toDb = () => {
    // DB-like tables
    return {
      schema_version: 3,
      tables: {
        graphs: graphs.map((g) => ({
          id: g.id,
          name: g.name,
          created_at: g.created_at,
          kind: g.kind ?? "normal",
          layer_on: g.layer_on ?? true,
          color: g.color ?? null,
          color_on: g.color_on ?? false,
          a_id: g.a_id ?? null,
          b_id: g.b_id ?? null,
        })),
        nodes: nodes.map((n) => ({
          id: n.id,
          graph_id: n.graph_id,
          title: n.label,
          tags: Array.isArray(n.tags) ? n.tags : [],
          x: n.x,
          y: n.y,
          created_at: n.created_at ?? null,
          updated_at: n.updated_at ?? null,
        })),
        edges: edges.map((e) => ({
          id: e.id,
          graph_id: e.graph_id,
          from_id: e.from,
          to_id: e.to,
          created_at: e.created_at ?? null,
        })),
        forcefields: forcefields.map((f) => ({
          id: f.id,
          name: f.name,
          tags: Array.isArray(f.tags) ? f.tags : [],
          excluded_node_ids: Array.isArray(f.excluded_node_ids) ? f.excluded_node_ids : [],
          kind: f.kind ?? "rect",
          x1: f.x1 ?? null,
          y1: f.y1 ?? null,
          x2: f.x2 ?? null,
          y2: f.y2 ?? null,
          cx: f.cx ?? null,
          cy: f.cy ?? null,
          r: f.r ?? null,
          node_ids: Array.isArray(f.node_ids) ? f.node_ids : [],
          created_at: f.created_at,
        })),
      },
      meta: {
        current_graph_id: currentGraphId,
      },
    };
  };

  const fromDb = (db) => {
    if (!db || !db.tables) return false;

    if (db.schema_version === 3) {
      const tGraphs = db.tables.graphs;
      const tNodes = db.tables.nodes;
      const tEdges = db.tables.edges;
      const tForces = db.tables.forcefields;
      if (!Array.isArray(tGraphs) || !Array.isArray(tNodes) || !Array.isArray(tEdges)) return false;

      graphs = tGraphs.map((r) => ({
        id: String(r.id),
        name: String(r.name ?? "未命名图"),
        created_at: Number(r.created_at ?? now()),
        kind: r.kind === "relation" ? "relation" : "normal",
        layer_on: r.layer_on !== false,
        color:
          typeof r.color === "string" && r.color
            ? String(r.color)
            : null,
        color_on: r.color_on === true,
        a_id: r.a_id ?? null,
        b_id: r.b_id ?? null,
      }));
      nodes = tNodes.map((r) => ({
        id: String(r.id),
        graph_id: String(r.graph_id),
        label: String(r.title ?? ""),
        tags: Array.isArray(r.tags) ? r.tags.map((x) => String(x)).filter(Boolean) : [],
        x: Number(r.x),
        y: Number(r.y),
        created_at: r.created_at ?? null,
        updated_at: r.updated_at ?? null,
      }));
      edges = tEdges.map((r) => ({
        id: String(r.id),
        graph_id: String(r.graph_id),
        from: String(r.from_id),
        to: String(r.to_id),
        created_at: r.created_at ?? null,
      }));
      forcefields = Array.isArray(tForces)
        ? tForces.map((r) => ({
          id: String(r.id),
          name: String(r.name ?? "力场"),
          tags: Array.isArray(r.tags) ? r.tags.map((x) => String(x)).filter(Boolean) : [],
          excluded_node_ids: Array.isArray(r.excluded_node_ids) ? r.excluded_node_ids.map((x) => String(x)).filter(Boolean) : [],
          kind: r.kind === "circle" ? "circle" : "rect",
          x1: r.x1 != null ? Number(r.x1) : null,
          y1: r.y1 != null ? Number(r.y1) : null,
          x2: r.x2 != null ? Number(r.x2) : null,
          y2: r.y2 != null ? Number(r.y2) : null,
          cx: r.cx != null ? Number(r.cx) : null,
          cy: r.cy != null ? Number(r.cy) : null,
          r: r.r != null ? Number(r.r) : null,
          node_ids: Array.isArray(r.node_ids) ? r.node_ids.map(String) : [],
          created_at: Number(r.created_at ?? now()),
        }))
        : [];
      currentGraphId =
        (db.meta && typeof db.meta.current_graph_id === "string" && db.meta.current_graph_id) ||
        (graphs[0]?.id ?? null);
      return graphs.length > 0;
    }

    // schema_version 1 -> migrate
    if (db.schema_version === 1) {
      const tNodes = db.tables?.nodes;
      const tEdges = db.tables?.edges;
      if (!Array.isArray(tNodes) || !Array.isArray(tEdges)) return false;
      const g0 = { id: gid(), name: "图 1", created_at: now() };
      graphs = [g0];
      currentGraphId = g0.id;
      nodes = tNodes.map((r) => ({
        id: String(r.id),
        graph_id: g0.id,
        label: String(r.title ?? ""),
        x: Number(r.x),
        y: Number(r.y),
        created_at: r.created_at ?? null,
        updated_at: r.updated_at ?? null,
      }));
      edges = tEdges.map((r) => ({
        id: String(r.id),
        graph_id: g0.id,
        from: String(r.from_id),
        to: String(r.to_id),
        created_at: r.created_at ?? null,
      }));
      return true;
    }

    // schema_version 2 -> migrate
    if (db.schema_version === 2) {
      const tGraphs = db.tables.graphs;
      const tNodes = db.tables.nodes;
      const tEdges = db.tables.edges;
      if (!Array.isArray(tGraphs) || !Array.isArray(tNodes) || !Array.isArray(tEdges)) return false;
      graphs = tGraphs.map((r) => ({
        id: String(r.id),
        name: String(r.name ?? "未命名图"),
        created_at: Number(r.created_at ?? now()),
        kind: "normal",
        layer_on: true,
        a_id: null,
        b_id: null,
      }));
      nodes = tNodes.map((r) => ({
        id: String(r.id),
        graph_id: String(r.graph_id),
        label: String(r.title ?? ""),
        x: Number(r.x),
        y: Number(r.y),
        created_at: r.created_at ?? null,
        updated_at: r.updated_at ?? null,
      }));
      edges = tEdges.map((r) => ({
        id: String(r.id),
        graph_id: String(r.graph_id),
        from: String(r.from_id),
        to: String(r.to_id),
        created_at: r.created_at ?? null,
      }));
      currentGraphId =
        (db.meta && typeof db.meta.current_graph_id === "string" && db.meta.current_graph_id) ||
        (graphs[0]?.id ?? null);
      return graphs.length > 0;
    }

    return false;
  };

  const saveState = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toDb()));
      try {
        bc?.postMessage({ type: "db-updated", ts: now() });
      } catch {
        // ignore
      }
    } catch {
      // ignore
    }

    // push to server (cross-device sync)
    if (serverOk) {
      clearTimeout(pushTimer);
      pushTimer = setTimeout(() => {
        void pushDbToServer();
      }, 120);
    }
  };

  const fetchDbFromServer = async () => {
    const r = await fetch(API_DB_URL, { cache: "no-store" });
    if (!r.ok) {
      if (r.status === 404) {
        serverOk = false;
        setStatus("当前是纯静态服务（/api/db 404）。要跨端同步请用 npm run dev 打开 http://localhost:5174");
      }
      throw new Error(`fetch db failed: ${r.status}`);
    }
    return await r.json();
  };

  const pushDbToServer = async () => {
    if (pushing) return;
    pushing = true;
    try {
      const db = toDb();
      const r = await fetch(API_DB_URL, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(db),
      });
      if (!r.ok) throw new Error(`push db failed: ${r.status}`);
    } catch {
      // server down? keep local save as fallback
      serverOk = false;
      setStatus("服务端同步失败（已切回本地保存）");
    } finally {
      pushing = false;
    }
  };

  const migrateFromLegacy = (legacy) => {
    // legacy: { nodes:[{id,label,x,y}], edges:[{id,from,to}] }
    if (!legacy || !Array.isArray(legacy.nodes) || !Array.isArray(legacy.edges)) return false;
    nodes = legacy.nodes.map((n) => ({
      id: String(n.id),
      label: String(n.label ?? ""),
      x: Number(n.x),
      y: Number(n.y),
      created_at: now(),
      updated_at: now(),
    }));
    edges = legacy.edges.map((e) => ({
      id: String(e.id),
      from: String(e.from),
      to: String(e.to),
      created_at: now(),
    }));
    return nodes.length > 0;
  };

  const loadState = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (fromDb(parsed)) return true;
      }

      // try schema v1 key (previous versions)
      const v1Raw = localStorage.getItem("obsidianplus.graph.db.v1");
      if (v1Raw) {
        const v1Parsed = JSON.parse(v1Raw);
        if (fromDb(v1Parsed)) {
          saveState();
          return true;
        }
      }

      // try very old legacy key
      const legacyRaw = localStorage.getItem("obsidianplus.graph.v1");
      if (legacyRaw) {
        const legacyParsed = JSON.parse(legacyRaw);
        if (!migrateFromLegacy(legacyParsed)) return false;
        // wrap into v2: create graph 1
        const g0 = { id: gid(), name: "图 1", created_at: now() };
        graphs = [g0];
        currentGraphId = g0.id;
        nodes = nodes.map((n) => ({ ...n, graph_id: g0.id }));
        edges = edges.map((e) => ({ ...e, graph_id: g0.id }));
        saveState();
        return true;
      }

      return false;
    } catch {
      return false;
    }
  };

  const applyDbObject = (db, { preserveGraphId } = {}) => {
    const prevGraphId = preserveGraphId ? currentGraphId : null;
    if (!fromDb(db)) return false;
    ensureDefaultGraph();
    if (!currentGraphId) currentGraphId = graphs[0]?.id ?? null;
    // 尽量保持当前图不变
    if (prevGraphId && graphs.some((g) => g.id === prevGraphId)) {
      currentGraphId = prevGraphId;
    }
    clearSelectedEdge();
    render();
    if (simulation) {
      simulation.nodes(displayedNodes());
      syncLinksToSimulation();
      bumpSimulation();
    }
    return true;
  };

  const ensureDefaultGraph = () => {
    if (graphs.length > 0) return;
    const g0 = { id: gid(), name: "图 1", created_at: now(), kind: "normal", layer_on: true, color: null, color_on: false, a_id: null, b_id: null };
    graphs = [g0];
    currentGraphId = g0.id;
  };

  const ensureSharedColorPicker = () => {
    if (sharedColorPicker) return sharedColorPicker;
    const input = document.createElement("input");
    input.type = "color";
    input.value = "#78AFFF";
    // keep it in DOM but out of layout
    input.style.position = "fixed";
    input.style.left = "0px";
    input.style.top = "0px";
    input.style.width = "1px";
    input.style.height = "1px";
    input.style.opacity = "0";
    input.style.padding = "0";
    input.style.margin = "0";
    input.style.border = "0";
    input.style.zIndex = "999999";
    document.body.appendChild(input);
    const onPicked = (e) => {
      const v = e.target && "value" in e.target ? e.target.value : "";
      if (!sharedColorGraphId) return;
      if (typeof v !== "string" || !v) return;
      const g = graphs.find((x) => x.id === sharedColorGraphId);
      if (!g) return;
      g.color = v;
      g.color_on = true;
      saveState();
      renderLayers();
      render();
      setStatus("已更新并保存图层颜色");
    };
    input.addEventListener("input", onPicked);
    input.addEventListener("change", onPicked);
    sharedColorPicker = input;
    return input;
  };

  const ensureNodeEditor = () => {
    if (nodeEditorEl && nodeEditorInput) return { el: nodeEditorEl, input: nodeEditorInput };
    const el = document.createElement("div");
    el.className = "nodeEditor";
    el.hidden = true;

    const title = document.createElement("div");
    title.className = "nodeEditor__title";
    title.textContent = "Ctrl + 悬停节点：编辑名称（松开后仍保留，Esc 或关闭）";

    const row = document.createElement("div");
    row.className = "nodeEditor__row";

    const input = document.createElement("input");
    input.className = "nodeEditor__input";
    input.type = "text";
    input.placeholder = "节点名称";

    const btn = document.createElement("button");
    btn.className = "btn btn--sm nodeEditor__btn";
    btn.type = "button";
    btn.textContent = "保存";

    const btnClose = document.createElement("button");
    btnClose.className = "btn btn--sm nodeEditor__btn";
    btnClose.type = "button";
    btnClose.textContent = "关闭";

    row.append(input, btn, btnClose);
    const tagsWrap = document.createElement("div");
    tagsWrap.className = "nodeEditor__tags";

    const tagsTitle = document.createElement("div");
    tagsTitle.className = "nodeEditor__tagsTitle";
    tagsTitle.textContent = "标签";

    const tagsRow = document.createElement("div");
    tagsRow.className = "nodeEditor__tagsRow";

    const tagInput = document.createElement("input");
    tagInput.className = "nodeEditor__tagInput";
    tagInput.type = "text";
    tagInput.placeholder = "输入标签，回车添加";

    const btnAddTag = document.createElement("button");
    btnAddTag.className = "btn btn--sm nodeEditor__btn";
    btnAddTag.type = "button";
    btnAddTag.textContent = "添加";

    tagsRow.append(tagInput, btnAddTag);

    const tagsList = document.createElement("div");
    tagsList.className = "nodeEditor__tagsList";

    tagsWrap.append(tagsTitle, tagsRow, tagsList);

    el.append(title, row, tagsWrap);
    document.body.appendChild(el);

    const normalizeTag = (s) => String(s ?? "").trim().replace(/\s+/g, " ");
    const renderTags = () => {
      if (!nodeEditorNodeId) return;
      const n = getNodeById(nodeEditorNodeId);
      if (!n) return;
      const tags = Array.isArray(n.tags) ? n.tags : [];
      tagsList.replaceChildren();
      for (const t of tags) {
        const chip = document.createElement("span");
        chip.className = "nodeTag";
        const txt = document.createElement("span");
        txt.className = "nodeTag__text";
        txt.textContent = t;
        const x = document.createElement("button");
        x.className = "nodeTag__x";
        x.type = "button";
        x.textContent = "×";
        x.addEventListener("click", (e) => {
          e.stopPropagation();
          if (!nodeEditorNodeId) return;
          const nn = getNodeById(nodeEditorNodeId);
          if (!nn) return;
          nn.tags = (Array.isArray(nn.tags) ? nn.tags : []).filter((k) => k !== t);
          nn.updated_at = now();
          render();
          saveState();
          renderTags();
        });
        chip.append(txt, x);
        tagsList.appendChild(chip);
      }
    };

    const addTag = () => {
      if (!nodeEditorNodeId) return;
      const n = getNodeById(nodeEditorNodeId);
      if (!n) return;
      const v = normalizeTag(tagInput.value);
      if (!v) return;
      const cur = Array.isArray(n.tags) ? n.tags : [];
      if (cur.includes(v)) {
        tagInput.value = "";
        renderTags();
        return;
      }
      n.tags = [...cur, v];
      n.updated_at = now();
      tagInput.value = "";
      render();
      saveState();
      renderTags();
    };

    const commit = () => {
      if (!nodeEditorNodeId) return;
      const n = getNodeById(nodeEditorNodeId);
      if (!n) return;
      const v = String(input.value ?? "");
      if (n.label === v) return;
      n.label = v;
      n.updated_at = now();
      render(); // sync label + db panel
      saveState();
      setStatus("已更新节点名称");
    };

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      commit();
    });
    btnClose.addEventListener("click", (e) => {
      e.stopPropagation();
      hideNodeEditor();
    });
    btnAddTag.addEventListener("click", (e) => {
      e.stopPropagation();
      addTag();
      tagInput.focus();
    });
    tagInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addTag();
      }
      if (e.key === "Escape") {
        e.preventDefault();
        hideNodeEditor();
      }
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commit();
        input.blur();
      }
      if (e.key === "Escape") {
        e.preventDefault();
        hideNodeEditor();
      }
    });
    input.addEventListener("blur", () => {
      commit();
    });

    nodeEditorEl = el;
    nodeEditorInput = input;
    nodeEditorTagsList = tagsList;
    nodeEditorTagInput = tagInput;
    return { el, input };
  };

  const showNodeEditorFor = (nodeId) => {
    const { el, input } = ensureNodeEditor();
    const n = getNodeById(nodeId);
    if (!n) return;
    nodeEditorNodeId = nodeId;
    input.value = n.label ?? "";
    if (!Array.isArray(n.tags)) n.tags = [];
    // Render tags now (reuse DOM refs)
    if (nodeEditorTagsList) nodeEditorTagsList.replaceChildren();
    if (nodeEditorTagsList) {
      for (const t of n.tags) {
        const chip = document.createElement("span");
        chip.className = "nodeTag";
        const txt = document.createElement("span");
        txt.className = "nodeTag__text";
        txt.textContent = t;
        const x = document.createElement("button");
        x.className = "nodeTag__x";
        x.type = "button";
        x.textContent = "×";
        x.addEventListener("click", (e) => {
          e.stopPropagation();
          if (!nodeEditorNodeId) return;
          const nn = getNodeById(nodeEditorNodeId);
          if (!nn) return;
          nn.tags = (Array.isArray(nn.tags) ? nn.tags : []).filter((k) => k !== t);
          nn.updated_at = now();
          render();
          saveState();
          showNodeEditorFor(nodeEditorNodeId);
        });
        chip.append(txt, x);
        nodeEditorTagsList.appendChild(chip);
      }
    }
    el.hidden = false;
  };

  const hideNodeEditor = () => {
    if (nodeEditorEl) nodeEditorEl.hidden = true;
    nodeEditorNodeId = null;
  };

  const graphColorForNode = (graphId) => {
    const g = graphs.find((x) => x.id === graphId);
    if (!g) return null;
    if ((g.kind ?? "normal") !== "normal") return null;
    if (g.color_on !== true) return null;
    if (typeof g.color !== "string" || !g.color) return null;
    return g.color;
  };

  const getCurrentGraph = () => graphs.find((g) => g.id === currentGraphId) || null;

  const isGraphLayerOn = (graphId) => {
    const g = graphs.find((x) => x.id === graphId);
    if (!g) return false;
    if ((g.kind ?? "normal") !== "normal") return false;
    return g.layer_on !== false;
  };

  // 👁/🚫 同时控制“可见+可交互”
  const visibleGraphIds = () =>
    graphs
      .filter((g) => (g.kind ?? "normal") === "normal" && g.layer_on !== false)
      .map((g) => g.id);

  const visibleNodeIdSet = () => {
    const gids = new Set(visibleGraphIds());
    return new Set(nodes.filter((n) => gids.has(n.graph_id)).map((n) => n.id));
  };

  const currentNodes = () => nodes.filter((n) => n.graph_id === currentGraphId);
  const currentEdges = () => edges.filter((e) => e.graph_id === currentGraphId);

  const displayedNodes = () => {
    const gids = new Set(visibleGraphIds());
    return nodes.filter((n) => gids.has(n.graph_id));
  };

  const displayedEdges = () => {
    const visibleNodes = visibleNodeIdSet();
    const gids = new Set(visibleGraphIds());
    // 1) 同层边：边所在图层可见(👁)，且两端节点可见
    const intra = edges.filter(
      (e) => gids.has(e.graph_id) && visibleNodes.has(e.from) && visibleNodes.has(e.to),
    );
    // 2) 跨层边：存储在 relation 图中，但两端节点所属图层都开启
    const cross = edges.filter((e) => {
      const g = graphs.find((x) => x.id === e.graph_id);
      if (!g || (g.kind ?? "normal") !== "relation") return false;
      return visibleNodes.has(e.from) && visibleNodes.has(e.to);
    });
    return [...intra, ...cross];
  };

  const renderLayers = () => {
    if (!layersList) return;
    layersList.replaceChildren();
    for (const g of graphs.filter((x) => (x.kind ?? "normal") === "normal")) {
      const row = document.createElement("div");
      row.className = "layerRow" + (g.id === currentGraphId ? " is-active" : "");
      row.title = g.name;
      let switchTimer = 0;

      const eye = document.createElement("button");
      eye.className = "layerEye";
      eye.type = "button";
      eye.dataset.on = (g.layer_on !== false).toString();
      eye.title = "显示/隐藏（同时控制互动）";
      eye.textContent = g.layer_on !== false ? "👁" : "🚫";
      eye.addEventListener("click", (e) => {
        e.stopPropagation();
        g.layer_on = !(g.layer_on !== false);
        // 如果把当前图层关了，自动切到下一个可见图层，避免画面空白
        if (g.id === currentGraphId && g.layer_on === false) {
          const next =
            graphs.find((x) => (x.kind ?? "normal") === "normal" && x.layer_on !== false && x.id !== g.id) ||
            null;
          if (next) currentGraphId = next.id;
        }
        saveState();
        renderLayers();
        render();
        if (simulation) {
          simulation.nodes(displayedNodes());
          syncLinksToSimulation();
          bumpSimulation();
        }
        setStatus(
          `图层已${g.layer_on !== false ? "显示👁" : "隐藏🚫"}（当前展示节点：${displayedNodes().length}）`,
        );
      });

      const colorBtn = document.createElement("button");
      colorBtn.className = "layerColor";
      colorBtn.type = "button";
      colorBtn.title = "图层颜色（节点点位高亮）";
      colorBtn.dataset.off = (g.color_on !== true).toString();

      const swatch = document.createElement("div");
      swatch.className = "layerColor__swatch";
      swatch.style.background = typeof g.color === "string" && g.color ? g.color : "rgba(120, 175, 255, 0.85)";
      colorBtn.appendChild(swatch);

      const colorToggle = document.createElement("button");
      colorToggle.className = "layerColorToggle";
      colorToggle.type = "button";
      colorToggle.title = "开启/关闭图层颜色高亮";
      colorToggle.dataset.on = (g.color_on === true).toString();
      colorToggle.textContent = g.color_on === true ? "🎨" : "✕";
      colorToggle.addEventListener("click", (e) => {
        e.stopPropagation();
        g.color_on = !(g.color_on === true);
        saveState();
        renderLayers();
        render();
        setStatus(`图层颜色已${g.color_on === true ? "开启" : "关闭"}`);
      });

      colorBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        try {
          const picker = ensureSharedColorPicker();
          sharedColorGraphId = g.id;
          picker.value = typeof g.color === "string" && g.color ? g.color : "#78AFFF";
          setStatus("打开取色器…");
          // Some browsers won't open if the input is offscreen/non-interactable.
          // Move it under cursor (still transparent) then trigger.
          picker.style.left = `${Math.max(0, Number(e.clientX) || 0)}px`;
          picker.style.top = `${Math.max(0, Number(e.clientY) || 0)}px`;
          picker.style.opacity = "0.01";
          picker.focus?.();
          if (typeof picker.showPicker === "function") picker.showPicker();
          else picker.click();
          setTimeout(() => {
            if (!sharedColorPicker) return;
            sharedColorPicker.style.opacity = "0";
          }, 0);
        } catch {
          setStatus("打开取色器失败：请刷新或检查浏览器权限");
        }
      });

      const name = document.createElement("div");
      name.className = "layerName";
      name.textContent = g.name;
      name.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        clearTimeout(switchTimer);
        startInlineRename(name, g.name, (v) => {
          g.name = v;
          saveState();
          renderGraphSelect();
          renderLayers();
          renderForcefields();
          setStatus("已重命名图层");
        });
      });

      row.append(eye, colorBtn, colorToggle, name);
      row.addEventListener("click", (e) => {
        // Delay switching: allow dblclick rename without first click rerendering the row.
        if (e.detail > 1) return;
        clearTimeout(switchTimer);
        switchTimer = setTimeout(() => {
          switchGraph(g.id);
        }, 220);
      });
      layersList.appendChild(row);
    }
  };

  const renderGraphSelect = () => {
    if (!graphSelect) return;
    graphSelect.replaceChildren();
    for (const g of graphs) {
      const opt = document.createElement("option");
      opt.value = g.id;
      opt.textContent = g.name;
      if (g.id === currentGraphId) opt.selected = true;
      graphSelect.appendChild(opt);
    }
  };

  const switchGraph = (graphId) => {
    if (!graphs.some((g) => g.id === graphId)) return;
    currentGraphId = graphId;
    // Safety: if some nodes got stuck with fx/fy (missed pointerup),
    // release them when switching layers to avoid "layer feels fixed".
    for (const n of nodes) {
      if (n.graph_id !== graphId) continue;
      n.fx = null;
      n.fy = null;
    }
    renderGraphSelect();
    renderLayers();
    // refresh sim
    if (simulation) {
      simulation.nodes(displayedNodes());
      syncLinksToSimulation();
      bumpSimulation();
    }
    render();
    saveState();
    setStatus(`已切换：${getCurrentGraph()?.name ?? ""}`);
  };

  const createNodeEl = (node) => {
    const el = document.createElement("div");
    el.className = "node";
    el.dataset.nodeId = node.id;
    const handle = document.createElement("div");
    handle.className = "node__handle";
    const dot = document.createElement("div");
    dot.className = "node__dot";
    dot.setAttribute("aria-hidden", "true");
    handle.appendChild(dot);

    const label = document.createElement("div");
    label.className = "node__label";
    label.textContent = node.label;

    el.append(handle, label);
    positionNodeEl(el, node);
    const c = graphColorForNode(node.graph_id);
    if (c) {
      el.style.setProperty("--layer-color", c);
      el.dataset.layerColor = "true";
    } else {
      el.style.removeProperty("--layer-color");
      el.dataset.layerColor = "false";
    }
    return el;
  };

  const positionNodeEl = (el, node) => {
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;
  };

  const svgPathForLine = (a, b) => `M ${a.x} ${a.y} L ${b.x} ${b.y}`;
  const NODE_DOT_R = 5; // keep in sync with CSS: .node__dot 10px
  const EDGE_END_GAP = 2; // keep arrow outside the dot
  const trimLineEndToCircle = (a, b, r) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const t = Math.min(r, len);
    return { x: b.x - (dx / len) * t, y: b.y - (dy / len) * t };
  };

  /** @type {Map<string, HTMLDivElement>} */
  const nodeEls = new Map();
  /** @type {Map<string, { hit: SVGPathElement; visual: SVGPathElement }>} */
  const edgeEls = new Map();
  /** @type {string|null} */
  let selectedEdgeId = null;
  /** @type {string|null} */
  let selectedNodeId = null;
  /** @type {string|null} */
  let selectedForcefieldId = null;
  /** @type {null | { x1:number; y1:number; x2:number; y2:number }} */
  let lastSelectionRect = null;
  /** @type {Set<string>} */
  const rangeSelectedNodeIds = new Set();
  /** @type {Set<string>} */
  const rangeSelectedEdgeIds = new Set();
  /** @type {Set<string>} */
  const forceGlowNodeIds = new Set();
  /** @type {null | { start: {x:number;y:number}; last: {x:number;y:number}; }} */
  let marquee = null;
  /** @type {HTMLDivElement | null} */
  let marqueeEl = null;

  const ensureNodeEl = (node) => {
    let el = nodeEls.get(node.id);
    if (!el) {
      el = createNodeEl(node);
      nodeEls.set(node.id, el);
      nodesLayer.appendChild(el);
    } else {
      // keep label synced (node may be loaded/migrated)
      const label = el.querySelector(".node__label");
      if (label && label.textContent !== node.label) label.textContent = node.label;
      const c = graphColorForNode(node.graph_id);
      if (c) {
        el.style.setProperty("--layer-color", c);
        el.dataset.layerColor = "true";
      } else {
        el.style.removeProperty("--layer-color");
        el.dataset.layerColor = "false";
      }
    }
    return el;
  };

  const ensureEdgeEl = (edge) => {
    let entry = edgeEls.get(edge.id);
    if (!entry) {
      const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
      hit.setAttribute("class", "edge-hit");
      hit.dataset.edgeId = edge.id;

      const visual = document.createElementNS("http://www.w3.org/2000/svg", "path");
      visual.setAttribute("class", "edge");
      visual.dataset.edgeId = edge.id;

      entry = { hit, visual };
      edgeEls.set(edge.id, entry);
      edgesHitGroup.appendChild(hit);
      edgesGroup.appendChild(visual);
    }
    return entry;
  };

  const pruneEls = () => {
    // prune by what is DISPLAYED (visibility), not what exists in db
    const nodeIdSet = new Set(displayedNodes().map((n) => n.id));
    for (const [nid, el] of nodeEls) {
      if (!nodeIdSet.has(nid)) {
        el.remove();
        nodeEls.delete(nid);
      }
    }
    const edgeIdSet = new Set(displayedEdges().map((e) => e.id));
    for (const [eid, el] of edgeEls) {
      if (!edgeIdSet.has(eid)) {
        el.hit.remove();
        el.visual.remove();
        edgeEls.delete(eid);
      }
    }
  };

  const render = () => {
    renderGraphSelect();
    renderLayers();
    renderForcefields();
    for (const n of displayedNodes()) ensureNodeEl(n);
    for (const e of displayedEdges()) ensureEdgeEl(e);
    pruneEls();
    // Ensure forcefield tag glow updates even when simulation is settled.
    applyForceTagAttraction(1, false);
    updateNodesDomOnly();
    updateEdgesOnly();
    applySelectedEdgeStyles();
    applySelectedNodeStyles();
    applyRangeEdgeStyles();
    renderDbPanel();
    renderForceOverlay();
  };

  const updateNodesDomOnly = () => {
    for (const n of displayedNodes()) {
      const el = nodeEls.get(n.id);
      if (el) {
        positionNodeEl(el, n);
        el.classList.toggle("is-force-glow", forceGlowNodeIds.has(n.id));
      }
    }
  };

  const renderDbPanel = () => {
    if (!dbNodesEl || !dbEdgesEl || !dbGraphsEl) return;
    const db = toDb();
    dbGraphsEl.textContent = JSON.stringify(db.tables.graphs, null, 2);
    dbNodesEl.textContent = JSON.stringify(db.tables.nodes, null, 2);
    dbEdgesEl.textContent = JSON.stringify(db.tables.edges, null, 2);
  };

  const updateEdgesOnly = () => {
    for (const e of displayedEdges()) {
      const from = getNodeById(e.from);
      const to = getNodeById(e.to);
      if (!from || !to) continue;
      const entry = edgeEls.get(e.id);
      if (!entry) continue;
      const a = getNodeCenter(from);
      const b0 = getNodeCenter(to);
      const b = trimLineEndToCircle(a, b0, NODE_DOT_R + EDGE_END_GAP);
      const d = svgPathForLine(a, b);
      entry.hit.setAttribute("d", d);
      entry.visual.setAttribute("d", d);
    }
  };

  const setSelectedEdge = (edgeId) => {
    selectedEdgeId = edgeId;
    applySelectedEdgeStyles();
    if (btnDeleteEdge) btnDeleteEdge.disabled = !selectedEdgeId;
  };

  const clearSelectedEdge = () => setSelectedEdge(null);

  const setSelectedNode = (nodeId) => {
    selectedNodeId = nodeId;
    applySelectedNodeStyles();
    if (btnDeleteNode) btnDeleteNode.disabled = !selectedNodeId;
  };

  const clearSelectedNode = () => setSelectedNode(null);

  const applySelectedEdgeStyles = () => {
    for (const [eid, el] of edgeEls) {
      el.visual.classList.toggle("is-selected", eid === selectedEdgeId);
    }
  };

  const applySelectedNodeStyles = () => {
    for (const [nid, el] of nodeEls) {
      el.classList.toggle("is-selected", nid === selectedNodeId);
      el.classList.toggle("is-range-selected", rangeSelectedNodeIds.has(nid));
    }
  };

  const applyRangeEdgeStyles = () => {
    for (const [eid, el] of edgeEls) {
      el.visual.classList.toggle("is-range-selected", rangeSelectedEdgeIds.has(eid));
    }
  };

  const ensureMarqueeEl = () => {
    if (marqueeEl) return marqueeEl;
    const el = document.createElement("div");
    el.className = "marquee";
    el.style.display = "none";
    stage.appendChild(el);
    marqueeEl = el;
    return el;
  };

  const updateMarqueeDom = () => {
    if (!marquee) return;
    const el = ensureMarqueeEl();
    const a = worldToScreen(marquee.start);
    const b = worldToScreen(marquee.last);
    const x1 = Math.min(a.x, b.x);
    const y1 = Math.min(a.y, b.y);
    const x2 = Math.max(a.x, b.x);
    const y2 = Math.max(a.y, b.y);
    el.style.display = "block";
    el.style.left = `${x1}px`;
    el.style.top = `${y1}px`;
    el.style.width = `${x2 - x1}px`;
    el.style.height = `${y2 - y1}px`;
  };

  const endMarquee = () => {
    marquee = null;
    if (marqueeEl) marqueeEl.style.display = "none";
  };

  const applyRangeSelectionFromMarquee = () => {
    if (!marquee) return;
    const x1 = Math.min(marquee.start.x, marquee.last.x);
    const y1 = Math.min(marquee.start.y, marquee.last.y);
    const x2 = Math.max(marquee.start.x, marquee.last.x);
    const y2 = Math.max(marquee.start.y, marquee.last.y);
    lastSelectionRect = { x1, y1, x2, y2 };
    if (btnApplyForcefield) btnApplyForcefield.disabled = false;

    rangeSelectedNodeIds.clear();
    rangeSelectedEdgeIds.clear();

    for (const n of displayedNodes()) {
      const c = getNodeCenter(n);
      if (c.x >= x1 && c.x <= x2 && c.y >= y1 && c.y <= y2) {
        rangeSelectedNodeIds.add(n.id);
      }
    }
    for (const e of displayedEdges()) {
      if (rangeSelectedNodeIds.has(e.from) && rangeSelectedNodeIds.has(e.to)) {
        rangeSelectedEdgeIds.add(e.id);
      }
    }

    applySelectedNodeStyles();
    applyRangeEdgeStyles();
    setStatus(`已框选：${rangeSelectedNodeIds.size} 节点 / ${rangeSelectedEdgeIds.size} 连线`);
  };

  const deleteRangeSelection = () => {
    if (rangeSelectedNodeIds.size === 0 && rangeSelectedEdgeIds.size === 0) return;

    // Prefer deleting selected nodes; edges connected to them will be removed too.
    const nodesToDelete = new Set(rangeSelectedNodeIds);
    const beforeNodes = nodes.length;
    const beforeEdges = edges.length;

    if (nodesToDelete.size > 0) {
      nodes = nodes.filter((n) => !nodesToDelete.has(n.id));
      edges = edges.filter((e) => !nodesToDelete.has(e.from) && !nodesToDelete.has(e.to));
    } else {
      // If no nodes selected, allow deleting selected edges only
      edges = edges.filter((e) => !rangeSelectedEdgeIds.has(e.id));
    }

    const deletedNodes = beforeNodes - nodes.length;
    const deletedEdges = beforeEdges - edges.length;

    rangeSelectedNodeIds.clear();
    rangeSelectedEdgeIds.clear();
    clearSelectedNode();
    clearSelectedEdge();

    if (simulation) {
      simulation.nodes(displayedNodes());
      syncLinksToSimulation();
      bumpSimulation();
    }
    render();
    saveState();
    setStatus(`已删除：${deletedNodes} 节点 / ${deletedEdges} 连线`);
  };

  const renderForcefields = () => {
    if (!forcefieldsList) return;
    forcefieldsList.replaceChildren();
    for (const f of forcefields) {
      const row = document.createElement("div");
      row.className = "forceRow" + (f.id === selectedForcefieldId ? " is-active" : "");
      row.title = f.name;

      const name = document.createElement("div");
      name.textContent = f.name;
      name.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        startInlineRename(name, f.name, (v) => {
          f.name = v;
          saveState();
          renderForcefields();
          renderForceOverlay();
          setStatus("已重命名力场");
        });
      });

      const badge = document.createElement("div");
      badge.className = "forceBadge";
      badge.textContent = `${Array.isArray(f.node_ids) ? f.node_ids.length : 0}`;

      row.append(name, badge);
      row.addEventListener("click", (e) => {
        e.stopPropagation();
        if (e.detail > 1) return; // allow dblclick rename
        selectedForcefieldId = f.id;
        renderForcefields();
        renderForceOverlay();
        setStatus(`已选中力场：${f.name}（Delete 可删除）`);
      });
      forcefieldsList.appendChild(row);
    }

    // forcefield tags editor (below list)
    if (forcefieldEditor) {
      forcefieldEditor.replaceChildren();
      const f = selectedForcefieldId ? forcefields.find((x) => x.id === selectedForcefieldId) : null;
      if (!f) {
        forcefieldEditor.hidden = true;
      } else {
        forcefieldEditor.hidden = false;
        if (!Array.isArray(f.tags)) f.tags = [];

        const title = document.createElement("div");
        title.className = "forceEditor__title";
        title.textContent = "力场标签（匹配标签的节点会被吸到力场外边界）";

        const row = document.createElement("div");
        row.className = "forceEditor__row";

        const input = document.createElement("input");
        input.className = "forceEditor__input";
        input.type = "text";
        input.placeholder = "输入标签，回车添加";

        const btnAdd = document.createElement("button");
        btnAdd.className = "btn btn--sm";
        btnAdd.type = "button";
        btnAdd.textContent = "添加";

        row.append(input, btnAdd);

        const list = document.createElement("div");
        list.className = "forceEditor__list";

        const normalizeTag = (s) => String(s ?? "").trim().replace(/\s+/g, " ");
        const renderTags = () => {
          list.replaceChildren();
          const tags = Array.isArray(f.tags) ? f.tags : [];
          for (const t of tags) {
            const chip = document.createElement("span");
            chip.className = "nodeTag";
            const txt = document.createElement("span");
            txt.className = "nodeTag__text";
            txt.textContent = t;
            const x = document.createElement("button");
            x.className = "nodeTag__x";
            x.type = "button";
            x.textContent = "×";
            x.addEventListener("click", (e) => {
              e.stopPropagation();
              f.tags = (Array.isArray(f.tags) ? f.tags : []).filter((k) => k !== t);
              saveState();
              renderTags();
            });
            chip.append(txt, x);
            list.appendChild(chip);
          }
        };

        const addTag = () => {
          const v = normalizeTag(input.value);
          if (!v) return;
          const cur = Array.isArray(f.tags) ? f.tags : [];
          if (!cur.includes(v)) {
            f.tags = [...cur, v];
            saveState();
          }
          input.value = "";
          renderTags();
        };

        btnAdd.addEventListener("click", (e) => {
          e.stopPropagation();
          addTag();
          input.focus();
        });
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            addTag();
          }
        });

        forcefieldEditor.append(title, row, list);
        renderTags();
      }
    }
  };

  const deleteSelectedForcefield = () => {
    if (!selectedForcefieldId) return;
    const before = forcefields.length;
    forcefields = forcefields.filter((f) => f.id !== selectedForcefieldId);
    if (forcefields.length === before) return;
    selectedForcefieldId = null;
    renderForcefields();
    renderForceOverlay();
    saveState();
    setStatus("已删除力场");
  };

  // Forcefield creation mode (choose shape then drag on stage)
  /** @type {{ open: boolean; shape: null | "rect" | "circle"; drag: null | { start:{x:number;y:number}; last:{x:number;y:number}; pointerId:number } }} */
  let forceCreateMode = { open: false, shape: null, drag: null };

  const openForceCreatePanel = () => {
    if (!forceCreatePanel) return;
    forceCreatePanel.classList.add("is-open");
    forceCreateMode.open = true;
    forceCreateMode.shape = null;
    forceCreateMode.drag = null;
    setStatus("选择力场边界（方形/圆形），然后在画布空白处左键拖拽");
  };

  const closeForceCreatePanel = () => {
    if (!forceCreatePanel) return;
    forceCreatePanel.classList.remove("is-open");
    forceCreateMode.open = false;
    forceCreateMode.shape = null;
    forceCreateMode.drag = null;
    // remove preview if exists
    const overlay = stage.querySelector(".forceOverlay");
    overlay?.querySelector(".force--preview")?.remove();
  };

  const renderForceCreatePreview = () => {
    if (!forceCreateMode.drag || !forceCreateMode.shape) return;
    const overlay = ensureForceOverlay();
    let preview = overlay.querySelector(".force--preview");
    if (!preview) {
      preview = document.createElement("div");
      preview.className =
        (forceCreateMode.shape === "circle" ? "forceCircle" : "forceRect") + " force--preview";
      preview.style.borderStyle = "dashed";
      overlay.appendChild(preview);
    }
    const { start, last } = forceCreateMode.drag;
    if (forceCreateMode.shape === "circle") {
      const r = Math.hypot(last.x - start.x, last.y - start.y);
      const c = worldToScreen({ x: start.x, y: start.y + NODE_DOT_OFFSET_Y });
      const rr = r * view.k;
      preview.style.left = `${c.x - rr}px`;
      preview.style.top = `${c.y - rr}px`;
      preview.style.width = `${rr * 2}px`;
      preview.style.height = `${rr * 2}px`;
    } else {
      const a = worldToScreen({ x: start.x, y: start.y + NODE_DOT_OFFSET_Y });
      const b = worldToScreen({ x: last.x, y: last.y + NODE_DOT_OFFSET_Y });
      const x1 = Math.min(a.x, b.x);
      const y1 = Math.min(a.y, b.y);
      const x2 = Math.max(a.x, b.x);
      const y2 = Math.max(a.y, b.y);
      preview.style.left = `${x1}px`;
      preview.style.top = `${y1}px`;
      preview.style.width = `${x2 - x1}px`;
      preview.style.height = `${y2 - y1}px`;
    }
  };

  const finalizeForceCreate = () => {
    if (!forceCreateMode.drag || !forceCreateMode.shape) return;
    const d = forceCreateMode.drag;
    const shape = forceCreateMode.shape;
    const idf = "f_" + Math.random().toString(16).slice(2) + now().toString(16);
    const name = `力场 ${forcefields.length + 1}`;
    let ff;
    if (shape === "circle") {
      const r = Math.hypot(d.last.x - d.start.x, d.last.y - d.start.y);
      const circle = { cx: d.start.x, cy: d.start.y, r };
      const nodeIds = displayedNodes()
        .filter((n) => circleContainsAabb(circle, nodeForceAabb(n, FORCE_NODE_W, FORCE_NODE_H)))
        .map((n) => n.id);
      ff = {
        id: idf,
        name,
        kind: "circle",
        cx: circle.cx,
        cy: circle.cy,
        r: circle.r,
        node_ids: nodeIds,
        created_at: now(),
      };
    } else {
      const rect = rectNorm({ x1: d.start.x, y1: d.start.y, x2: d.last.x, y2: d.last.y });
      const nodeIds = displayedNodes()
        .filter((n) => rectContainsAabb(rect, nodeForceAabb(n, FORCE_NODE_W, FORCE_NODE_H)))
        .map((n) => n.id);
      ff = {
        id: idf,
        name,
        kind: "rect",
        x1: rect.x1,
        y1: rect.y1,
        x2: rect.x2,
        y2: rect.y2,
        node_ids: nodeIds,
        created_at: now(),
      };
    }
    forcefields.push(ff);
    selectedForcefieldId = ff.id;
    render();
    saveState();
    setStatus(`已施加力场：${ff.name}（${ff.node_ids.length} 节点）`);
  };

  const toggleForcefieldMember = (forceId, nodeId) => {
    const f = forcefields.find((x) => x.id === forceId);
    if (!f) return false;
    const set = new Set(Array.isArray(f.node_ids) ? f.node_ids : []);
    const excl = new Set(Array.isArray(f.excluded_node_ids) ? f.excluded_node_ids : []);
    const had = set.has(nodeId);
    if (had) {
      set.delete(nodeId);
      // explicitly exclude so auto-enroll won't add it back while still inside
      excl.add(nodeId);
    } else {
      set.add(nodeId);
      excl.delete(nodeId);
    }
    f.node_ids = Array.from(set);
    f.excluded_node_ids = Array.from(excl);
    renderForcefields();
    renderForceOverlay();
    saveState();
    setStatus(`力场已${had ? "移除" : "加入"}节点（当前 ${f.node_ids.length}）`);
    return true;
  };

  const applyForceConstraints = () => {
    if (forcefields.length === 0) return;
    // If a node is a member of ANY forcefield, don't let other forcefields'
    // "cannot enter" logic push it around (avoids member being shoved out of its own field
    // when forcefields overlap).
    const memberOfAny = new Set();
    for (const f of forcefields) {
      for (const nid of Array.isArray(f.node_ids) ? f.node_ids : []) memberOfAny.add(String(nid));
    }
    // Nodes that are constrained by ANY forcefield (members or currently inside/overlapping)
    // Only these nodes will be subject to "cannot enter" push-out rules.
    const constrainedAny = new Set(memberOfAny);
    for (const f of forcefields) {
      const kind = f.kind === "circle" ? "circle" : "rect";
      const rect =
        kind === "rect" && f.x1 != null && f.y1 != null && f.x2 != null && f.y2 != null
          ? rectNorm({ x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2 })
          : null;
      const circle =
        kind === "circle" && f.cx != null && f.cy != null && f.r != null
          ? { cx: Number(f.cx), cy: Number(f.cy), r: Number(f.r) }
          : null;
      if (!rect && !circle) continue;
      for (const n of displayedNodes()) {
        const aabb = nodeForceAabb(n, FORCE_NODE_W, FORCE_NODE_H);
        const intersects = rect
          ? rectIntersectsAabb(rect, aabb)
          : circle
            ? circleIntersectsAabb(circle, aabb)
            : false;
        if (intersects) constrainedAny.add(n.id);
      }
    }
    const dbgId = debugConstraints ? selectedNodeId : null;
    /** @type {string[] | null} */
    let dbgLines = dbgId ? [`约束调试（F9 开关）`, `nodeId=${dbgId}`] : null;
    if (dbgLines && dbgId) {
      const n0 = getNodeById(dbgId);
      if (n0) {
        const dot0 = getNodeDotPos(n0);
        dbgLines.push(`dot=(${dot0.x.toFixed(1)}, ${dot0.y.toFixed(1)}) graph=${n0.graph_id}`);
      } else {
        dbgLines.push(`(node not found)`);
      }
    }

    for (const f of forcefields) {
      const kind = f.kind === "circle" ? "circle" : "rect";
      const rect =
        kind === "rect" && f.x1 != null && f.y1 != null && f.x2 != null && f.y2 != null
          ? rectNorm({ x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2 })
          : null;
      const circle =
        kind === "circle" && f.cx != null && f.cy != null && f.r != null
          ? { cx: Number(f.cx), cy: Number(f.cy), r: Number(f.r) }
          : null;
      const members = new Set(f.node_ids);
      const excluded = new Set(Array.isArray(f.excluded_node_ids) ? f.excluded_node_ids : []);

      for (const n of displayedNodes()) {
        const aabb = nodeForceAabb(n, FORCE_NODE_W, FORCE_NODE_H);
        const dot = getNodeDotPos(n);
        const fullyInside = rect
          ? rectContainsAabb(rect, aabb)
          : circle
            ? circleContainsAabb(circle, aabb)
            : false;
        const intersects = rect
          ? rectIntersectsAabb(rect, aabb)
          : circle
            ? circleIntersectsAabb(circle, aabb)
            : false;
        const isMember = members.has(n.id);
        const isExcluded = excluded.has(n.id);

        // Hard rule: if a node is currently inside a forcefield, it cannot leave,
        // even if it was not explicitly added to node_ids.
        // Include "intersects" as hysteresis so nodes can't slip out in a single step.
        const effectiveMember = isExcluded ? false : (isMember || fullyInside || intersects);

        // Auto-enroll: once a node fully enters a forcefield, treat it as a member thereafter.
        // This prevents "escape then correct back" when forces are strong.
        if (!isExcluded && fullyInside && !isMember) {
          f.node_ids = Array.isArray(f.node_ids) ? [...new Set([...f.node_ids, n.id])] : [n.id];
          members.add(n.id);
        }

        if (effectiveMember) {
          // cannot leave: clamp so that the ENTIRE node stays inside
          if (rect) {
            const cx = clamp(dot.x, rect.x1 + FORCE_NODE_W / 2, rect.x2 - FORCE_NODE_W / 2);
            const cy = clamp(dot.y, rect.y1 + FORCE_NODE_H / 2, rect.y2 - FORCE_NODE_H / 2);
            setNodeFromDotPos(n, { x: cx, y: cy });
          } else if (circle) {
            const halfDiag = Math.hypot(FORCE_NODE_W / 2, FORCE_NODE_H / 2);
            const R = Math.max(1, circle.r - halfDiag);
            const vx = dot.x - circle.cx;
            const vy = dot.y - circle.cy;
            const d = Math.hypot(vx, vy) || 1;
            const s = Math.min(1, R / d);
            setNodeFromDotPos(n, { x: circle.cx + vx * s, y: circle.cy + vy * s });
          }
          // Avoid accumulating velocity that can overshoot outside before next clamp.
          n.vx = 0;
          n.vy = 0;
          if (n.fx != null && n.fy != null) {
            n.fx = n.x;
            n.fy = n.y;
          }
        } else {
          // Only nodes that are constrained by some forcefield are blocked from entering.
          // Nodes with NO forcefield constraints may pass through forcefields freely.
          if (!constrainedAny.has(n.id)) continue;
          if (memberOfAny.has(n.id)) continue;
          // cannot enter: if AABB intersects, push ENTIRE node out
          if (!intersects) continue;
          if (rect) {
            // Minimal translation to resolve overlap (separating axis)
            const pushLeft = rect.x1 - aabb.x2;   // negative
            const pushRight = rect.x2 - aabb.x1;  // positive
            const pushUp = rect.y1 - aabb.y2;     // negative
            const pushDown = rect.y2 - aabb.y1;   // positive
            const candidates = [
              { dx: pushLeft - 0.01, dy: 0, mag: Math.abs(pushLeft) },
              { dx: pushRight + 0.01, dy: 0, mag: Math.abs(pushRight) },
              { dx: 0, dy: pushUp - 0.01, mag: Math.abs(pushUp) },
              { dx: 0, dy: pushDown + 0.01, mag: Math.abs(pushDown) },
            ];
            candidates.sort((a, b) => a.mag - b.mag);
            const best = candidates[0];
            setNodeFromDotPos(n, { x: dot.x + best.dx, y: dot.y + best.dy });
          } else if (circle) {
            const halfDiag = Math.hypot(FORCE_NODE_W / 2, FORCE_NODE_H / 2);
            const R = circle.r + halfDiag + 0.01;
            const vx = dot.x - circle.cx;
            const vy = dot.y - circle.cy;
            const d = Math.hypot(vx, vy) || 1;
            const s = Math.max(1, R / d);
            setNodeFromDotPos(n, { x: circle.cx + vx * s, y: circle.cy + vy * s });
          }
          n.vx = 0;
          n.vy = 0;
          if (n.fx != null && n.fy != null) {
            n.fx = n.x;
            n.fy = n.y;
          }
        }

        if (dbgLines && dbgId && n.id === dbgId) {
          const tags = Array.isArray(f.tags) ? f.tags.join(",") : "";
          dbgLines.push(
            `force=${f.name} kind=${kind} tags=[${tags}] isMember=${isMember} fullyInside=${fullyInside} intersects=${intersects} effectiveMember=${effectiveMember}`,
          );
        }
      }
    }

    if (debugConstraints) {
      const box = ensureDebugBox();
      box.hidden = false;
      box.textContent = (dbgLines || ["约束调试（F9 开关）", "未选中节点"]).join("\n");
    } else if (debugBoxEl) {
      debugBoxEl.hidden = true;
    }
  };

  const deleteSelectedNode = () => {
    if (!selectedNodeId) return;
    const nid = selectedNodeId;
    const before = nodes.length;
    nodes = nodes.filter((n) => n.id !== nid);
    if (nodes.length === before) {
      clearSelectedNode();
      return;
    }
    edges = edges.filter((e) => e.from !== nid && e.to !== nid);
    clearSelectedEdge();
    clearSelectedNode();
    if (simulation) {
      simulation.nodes(displayedNodes());
      syncLinksToSimulation();
      bumpSimulation();
    }
    render();
    saveState();
    setStatus("已删除节点（含相关连线）");
  };

  const deleteSelectedEdge = () => {
    if (!selectedEdgeId) return;
    const before = edges.length;
    edges = edges.filter((e) => e.id !== selectedEdgeId);
    if (before === edges.length) {
      clearSelectedEdge();
      return;
    }
    // sync simulation + UI
    if (simulation) {
      syncLinksToSimulation();
      bumpSimulation();
    }
    const el = edgeEls.get(selectedEdgeId);
    if (el) {
      el.hit.remove();
      el.visual.remove();
    }
    edgeEls.delete(selectedEdgeId);
    clearSelectedEdge();
    render();
    saveState();
    setStatus("已删除关联线");
  };

  const setHoverNode = (nodeId, on) => {
    const el = nodesLayer.querySelector(`[data-node-id="${nodeId}"]`);
    if (el) el.dataset.hover = on ? "true" : "false";
  };

  const getNodeIdFromEventTarget = (target) => {
    const el =
      target instanceof Element
        ? target.closest?.(".node")
        : null;
    return el?.dataset?.nodeId || null;
  };

  const getNodeIdAtClientPoint = (clientX, clientY) => {
    const el = document.elementFromPoint(clientX, clientY);
    return getNodeIdFromEventTarget(el);
  };

  /** 密集重叠时用距离判定，比 elementFromPoint 更稳 */
  const NEAREST_NODE_PX = 44;
  const pickNearestDisplayedNodeId = (clientX, clientY) => {
    const sp = stageScreenPointFromEvent({ clientX, clientY });
    const wp = screenToWorld(sp);
    const x = wp.x;
    const y = wp.y;
    let best = null;
    let bestD = NEAREST_NODE_PX;
    for (const n of displayedNodes()) {
      const c = getNodeCenter(n);
      const d = Math.hypot(x - c.x, y - c.y);
      if (d <= bestD) {
        bestD = d;
        best = n.id;
      }
    }
    return best;
  };

  // Node pick priority: dot radius 5px in SCREEN space
  const NODE_PICK_R_PX = 5;
  const pickNodeIdWithinDotRadius = (clientX, clientY, radiusPx = NODE_PICK_R_PX) => {
    const sp = stageScreenPointFromEvent({ clientX, clientY });
    const wp = screenToWorld(sp);
    const x = wp.x;
    const y = wp.y;
    const rWorld = radiusPx / view.k;
    let best = null;
    let bestD = rWorld;
    for (const n of displayedNodes()) {
      const c = getNodeCenter(n);
      const d = Math.hypot(x - c.x, y - c.y);
      if (d <= bestD) {
        bestD = d;
        best = n.id;
      }
    }
    return best;
  };

  // If edge-hit overlays node card area, node should win.
  const pickNodeIdWithinNodeBox = (clientX, clientY) => {
    const sp = stageScreenPointFromEvent({ clientX, clientY });
    const wp = screenToWorld(sp);
    const x = wp.x;
    const y = wp.y;
    let best = null;
    let bestD = Infinity;
    for (const n of displayedNodes()) {
      const aabb = nodeAabb(n, NODE_BOX_W, NODE_BOX_H);
      if (x < aabb.x1 || x > aabb.x2 || y < aabb.y1 || y > aabb.y2) continue;
      const c = { x: n.x, y: n.y };
      const d = Math.hypot(x - c.x, y - c.y);
      if (d < bestD) {
        bestD = d;
        best = n.id;
      }
    }
    return best;
  };

  const hasEdge = (from, to) =>
    edges.some((e) => e.from === from && e.to === to);

  const ensureRelationGraph = (aId, bId) => {
    const a = String(aId);
    const b = String(bId);
    const [x, y] = a < b ? [a, b] : [b, a];
    let g = graphs.find(
      (gg) => (gg.kind ?? "normal") === "relation" && gg.a_id === x && gg.b_id === y,
    );
    if (!g) {
      const nameA = graphs.find((gg) => gg.id === x)?.name ?? x;
      const nameB = graphs.find((gg) => gg.id === y)?.name ?? y;
      g = { id: gid(), name: `关联: ${nameA} ↔ ${nameB}`, created_at: now(), kind: "relation", layer_on: false, a_id: x, b_id: y };
      graphs.push(g);
    }
    return g.id;
  };

  const addEdge = (from, to) => {
    if (from === to) return;
    if (hasEdge(from, to)) return;
    const fromNode = getNodeById(from);
    const toNode = getNodeById(to);
    if (!fromNode || !toNode) return;

    // 图层互动关闭(🚫)时，不允许创建边（同层/跨层都不行）
    if (!isGraphLayerOn(fromNode.graph_id) || !isGraphLayerOn(toNode.graph_id)) return;

    const sameLayer = fromNode.graph_id === toNode.graph_id;
    const graphId = sameLayer ? fromNode.graph_id : ensureRelationGraph(fromNode.graph_id, toNode.graph_id);

    // 仅允许在双方图层开启(👁)时创建跨层边
    if (!sameLayer) {
      if (!isGraphLayerOn(fromNode.graph_id) || !isGraphLayerOn(toNode.graph_id)) return;
    }

    edges.push({ id: id(), graph_id: graphId, from, to, created_at: now() });
    syncLinksToSimulation();
    bumpSimulation();
    render();
    saveState();
  };

  // --- d3-force simulation ---
  /** @type {any} */
  let simulation = null;
  /** @type {any} */
  let linkForce = null;
  /** @type {any} */
  let centerForce = null;
  // During drag we temporarily soften link tension to avoid "heavy" dragging.
  let linkStrengthMul = 1;
  // During drag we temporarily shorten link distance so multi-hop nodes start following sooner.
  let linkDistanceMul = 1;
  // Physics toggles
  // Default: enable repulsion + link + collide, but keep center off (prevents "snap back to center").
  let enableLink = true;
  let enableCollide = true;
  let enableCenter = false;
  let enableForcefields = true;
  // Tag attraction move can be visually jarring on refresh; enable after a short warmup.
  let enableTagAttractMove = false;

  // Constraint debug (F9 toggle)
  let debugConstraints = false;
  /** @type {HTMLDivElement | null} */
  let debugBoxEl = null;
  const ensureDebugBox = () => {
    if (debugBoxEl) return debugBoxEl;
    const el = document.createElement("div");
    el.style.position = "fixed";
    el.style.right = "12px";
    el.style.bottom = "12px";
    el.style.width = "min(420px, calc(100vw - 24px))";
    el.style.maxHeight = "40vh";
    el.style.overflow = "auto";
    el.style.borderRadius = "12px";
    el.style.border = "1px solid rgba(255,255,255,0.12)";
    el.style.background = "rgba(10,12,16,0.72)";
    el.style.backdropFilter = "blur(10px)";
    el.style.padding = "10px";
    el.style.zIndex = "9999";
    el.style.fontSize = "12px";
    el.style.lineHeight = "16px";
    el.style.whiteSpace = "pre-wrap";
    el.style.color = "rgba(232,232,234,0.92)";
    el.hidden = true;
    document.body.appendChild(el);
    debugBoxEl = el;
    return el;
  };

  const ensureInitialPositions = () => {
    const { w, h } = getStageSize();
    const cx = w / 2;
    const cy = h / 2;
    for (const n of displayedNodes()) {
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) {
        n.x = cx + (Math.random() - 0.5) * 120;
        n.y = cy + (Math.random() - 0.5) * 120;
      }
    }
  };

  const initSimulation = () => {
    if (!window.d3?.forceSimulation) {
      setStatus("未加载 d3：请刷新或检查网络");
      return;
    }

    // Same-layer extra repulsion: make same-layer roughly 2x of cross-layer
    // by adding an additional force that only applies within the same graph_id.
    const sameLayerExtraRepel = () => {
      /** @type {any[]} */
      let nn = [];
      const R = 140;
      const R2 = R * R;
      const strength = 28; // extra repulsion (matches global charge magnitude)
      const maxK = 0.35; // cap impulse when extremely close
      const force = (alpha) => {
        if (!window.d3?.quadtree) return;
        const qt = window.d3.quadtree(nn, (d) => d.x, (d) => d.y);
        for (const n of nn) {
          if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
          qt.visit((q, x1, y1, x2, y2) => {
            const d = q.data;
            if (d && d !== n && d.graph_id === n.graph_id) {
              const dx = n.x - d.x;
              const dy = n.y - d.y;
              const dsq = dx * dx + dy * dy;
              if (dsq > 0 && dsq < R2) {
                const k = Math.min(maxK, (strength * alpha) / dsq);
                n.vx += dx * k;
                n.vy += dy * k;
              }
            }
            // prune quad if far away
            const cx = (x1 + x2) / 2;
            const cy = (y1 + y2) / 2;
            const ddx = n.x - cx;
            const ddy = n.y - cy;
            return (Math.abs(ddx) > R || Math.abs(ddy) > R);
          });
        }
      };
      force.initialize = (nodes0) => {
        nn = nodes0 || [];
      };
      return force;
    };

    ensureInitialPositions();
    const { w, h } = getStageSize();

    linkForce = window.d3
      .forceLink([])
      .id((d) => d.id)
      .distance((l) => {
        const gid0 = l && typeof l.graph_id === "string" ? l.graph_id : null;
        const g = gid0 ? graphs.find((x) => x.id === gid0) : null;
        // Cross-layer (relation) edges should be much "softer" to avoid layers pulling each other back.
        // Shorter link distances => shorter "pull" lines.
        const base = (g && (g.kind ?? "normal") === "relation") ? 25 : 60;
        return base * linkDistanceMul;
      })
      .strength((l) => {
        const gid0 = l && typeof l.graph_id === "string" ? l.graph_id : null;
        const g = gid0 ? graphs.find((x) => x.id === gid0) : null;
        const base = (g && (g.kind ?? "normal") === "relation") ? 0.06 : 0.25;
        return base * linkStrengthMul;
      });

    centerForce = window.d3.forceCenter(w / 2, h / 2);

    simulation = window.d3
      .forceSimulation(displayedNodes())
      .force(
        "charge",
        window.d3.forceManyBody().strength(-28).distanceMax(140),
      )
      .force("sameLayerCharge", sameLayerExtraRepel())
      .force("link", enableLink ? linkForce : null)
      .force("center", enableCenter ? centerForce : null)
      .force(
        "collide",
        enableCollide
          ? window.d3
              // Use node box size so labels also avoid overlapping.
              .forceCollide(Math.max(NODE_BOX_W, NODE_BOX_H) / 2)
              .strength(0.65)
              .iterations(2)
          : null,
      )
      .alphaDecay(0.03)
      .velocityDecay(0.25)
      .on("tick", () => {
        // allow nodes to exist anywhere (no stage bounds clamping)
        if (enableForcefields) applyForceConstraints();
        applyForceTagAttraction(simulation.alpha(), enableTagAttractMove);
        updateNodesDomOnly();
        updateEdgesOnly();
      });

    if (enableLink) syncLinksToSimulation();
    bumpSimulation();
  };

  const syncLinksToSimulation = () => {
    if (!linkForce) return;
    if (!enableLink) return;
    // only keep valid links
    const cn = displayedNodes();
    const ce = displayedEdges();
    const nodeIdSet = new Set(cn.map((n) => n.id));
    const links = ce
      .filter((e) => nodeIdSet.has(e.from) && nodeIdSet.has(e.to))
      .map((e) => ({ id: e.id, source: e.from, target: e.to, graph_id: e.graph_id }));
    linkForce.links(links);
  };

  const bumpSimulation = () => {
    if (!simulation) return;
    simulation.alphaTarget(0.18).restart();
    clearTimeout(bumpSimulation._t);
    bumpSimulation._t = setTimeout(() => {
      if (!simulation) return;
      simulation.alphaTarget(0);
    }, 180);
  };
  bumpSimulation._t = 0;

  const updateCenterForce = () => {
    if (!centerForce || !simulation) return;
    const { w, h } = getStageSize();
    centerForce.x(w / 2);
    centerForce.y(h / 2);
    bumpSimulation();
  };

  const resetExample = () => {
    const r = stage.getBoundingClientRect();
    const cx = Math.max(420, r.width * 0.55);
    const cy = Math.max(260, r.height * 0.45);

    ensureDefaultGraph();
    const gId = currentGraphId;
    nodes = nodes.filter((n) => n.graph_id !== gId);
    edges = edges.filter((e) => e.graph_id !== gId);

    nodes = [
      { id: id(), label: "未命名.canvas", x: cx - 260, y: cy - 60, created_at: now(), updated_at: now() },
      { id: id(), label: "创建链接", x: cx - 140, y: cy - 40, created_at: now(), updated_at: now() },
      { id: id(), label: "未命名.base", x: cx - 180, y: cy + 80, created_at: now(), updated_at: now() },
      { id: id(), label: "欢迎", x: cx - 40, y: cy + 120, created_at: now(), updated_at: now() },
      { id: id(), label: "Drawing 2026-04-16\n09.30.50.excalidraw", x: cx - 10, y: cy - 30, created_at: now(), updated_at: now() },
      { id: id(), label: "Drawing 2026-04-16\n09.37.38.excalidraw", x: cx + 40, y: cy - 150, created_at: now(), updated_at: now() },
      { id: id(), label: "未命名 1", x: cx + 200, y: cy - 40, created_at: now(), updated_at: now() },
      { id: id(), label: "未命名 1.canvas", x: cx + 120, y: cy + 40, created_at: now(), updated_at: now() },
      { id: id(), label: "未命名", x: cx + 260, y: cy + 120, created_at: now(), updated_at: now() },
      { id: id(), label: "测试接口", x: cx + 20, y: cy + 240, created_at: now(), updated_at: now() },
    ].map((n) => ({ ...n, graph_id: gId }));

    // match left cluster edges in screenshot-ish
    const n0 = nodes[0].id;
    const n1 = nodes[1].id;
    const n2 = nodes[2].id;
    const n4 = nodes[4].id;
    edges = [
      { id: id(), from: n0, to: n2, created_at: now() },
      { id: id(), from: n1, to: n2, created_at: now() },
      { id: id(), from: n4, to: n2, created_at: now() },
      { id: id(), from: n4, to: nodes[3].id, created_at: now() },
    ].map((e) => ({ ...e, graph_id: gId }));

    // refresh simulation nodes/links
    if (simulation) {
      simulation.nodes(displayedNodes());
      syncLinksToSimulation();
      bumpSimulation();
    }
    render();
    setStatus(`已重置：${nodes.length} 节点 / ${edges.length} 关系`);
    saveState();
  };

  // --- Interaction state ---
  let pointerId = null;
  /** @type {null | { mode: "link" | "move"; fromNodeId: string; start: {x:number;y:number}; startNode: {x:number;y:number}; grabOffset?: {x:number;y:number}; connectedNodeIds?: string[]; startPositions?: Map<string,{x:number;y:number}>; lockForceIds?: string[]; }} */
  let drag = null;
  /** @type {null | SVGPathElement} */
  let ghostPath = null;
  /** @type {null | string} */
  let hoverNodeId = null;

  const ensureGhost = () => {
    if (ghostPath) return ghostPath;
    ghostPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
    ghostPath.setAttribute("class", "edge edge--ghost");
    ghostGroup.replaceChildren(ghostPath);
    return ghostPath;
  };

  const clearGhost = () => {
    ghostGroup.replaceChildren();
    ghostPath = null;
  };

  const onPointerMove = (evt) => {
    if (!drag) return;
    if (pointerId !== null && evt.pointerId !== pointerId) return;

    const p = stagePointFromEvent(evt);

    // hover highlight when linking
    if (drag.mode === "link") {
      const targetNodeId = pickNearestDisplayedNodeId(evt.clientX, evt.clientY);
      if (hoverNodeId && hoverNodeId !== targetNodeId) {
        setHoverNode(hoverNodeId, false);
        hoverNodeId = null;
      }
      if (targetNodeId && targetNodeId !== drag.fromNodeId) {
        hoverNodeId = targetNodeId;
        setHoverNode(hoverNodeId, true);
      }
      if (!targetNodeId && hoverNodeId) {
        setHoverNode(hoverNodeId, false);
        hoverNodeId = null;
      }

      const from = getNodeById(drag.fromNodeId);
      if (!from) return;
      const g = ensureGhost();
      g.setAttribute("d", svgPathForLine(getNodeCenter(from), p));
      setStatus("拖动中：松开到另一个节点以创建关联");
      return;
    }

    // move mode (drag connected nodes together)
    const anchor = getNodeById(drag.fromNodeId);
    if (!anchor) return;
    const offset = drag.grabOffset || { x: 0, y: 0 };
    // allow moving to any world position (no stage bounds clamp)
    let targetX = p.x + offset.x;
    let targetY = p.y + offset.y;

    // If drag started within/overlapping a forcefield, clamp the drag target inside it.
    if (enableForcefields && Array.isArray(drag.lockForceIds) && drag.lockForceIds.length > 0) {
      let dot = { x: targetX, y: targetY + NODE_DOT_OFFSET_Y };
      for (const fid of drag.lockForceIds) {
        const f = forcefields.find((x) => x.id === fid);
        if (!f) continue;
        const kind = f.kind === "circle" ? "circle" : "rect";
        if (kind === "rect" && f.x1 != null && f.y1 != null && f.x2 != null && f.y2 != null) {
          const rect = rectNorm({ x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2 });
          dot = {
            x: clamp(dot.x, rect.x1 + FORCE_NODE_W / 2, rect.x2 - FORCE_NODE_W / 2),
            y: clamp(dot.y, rect.y1 + FORCE_NODE_H / 2, rect.y2 - FORCE_NODE_H / 2),
          };
        } else if (kind === "circle" && f.cx != null && f.cy != null && f.r != null) {
          const circle = { cx: Number(f.cx), cy: Number(f.cy), r: Number(f.r) };
          const halfDiag = Math.hypot(FORCE_NODE_W / 2, FORCE_NODE_H / 2);
          const R = Math.max(1, circle.r - halfDiag);
          const vx = dot.x - circle.cx;
          const vy = dot.y - circle.cy;
          const d0 = Math.hypot(vx, vy) || 1;
          const s = Math.min(1, R / d0);
          dot = { x: circle.cx + vx * s, y: circle.cy + vy * s };
        }
      }
      targetX = dot.x;
      targetY = dot.y - NODE_DOT_OFFSET_Y;
    }

    const ids = drag.connectedNodeIds?.length ? drag.connectedNodeIds : [drag.fromNodeId];
    // Incremental move: compute delta from current anchor position.
    // This prevents forcefield constraints / simulation forces from being "overwritten"
    // by a start-position based recompute (which feels like snapping back).
    const dx = targetX - anchor.x;
    const dy = targetY - anchor.y;
    for (const id0 of ids) {
      const n = getNodeById(id0);
      if (!n) continue;
      const nx = n.x + dx;
      const ny = n.y + dy;
      n.x = nx;
      n.y = ny;
      n.updated_at = now();

      if (simulation) {
        n.fx = nx;
        n.fy = ny;
      } else {
        const el = nodeEls.get(n.id) || nodesLayer.querySelector(`[data-node-id="${n.id}"]`);
        if (el) positionNodeEl(el, n);
      }
    }

    // 拖动时“指哪到哪”：固定 fx/fy，完全不受中心吸力影响
    if (simulation) {
      simulation.alphaTarget(0.25).restart();
    } else {
      updateEdgesOnly();
    }

    // keep forcefields constraints even while dragging (must run after fx/fy set)
    applyForceConstraints();

    renderDbPanel();
    setStatus("移动中：已更新关联线位置");
  };

  const onMarqueePointerMove = (evt) => {
    if (!marquee) return;
    marquee.last = stagePointFromEvent(evt);
    updateMarqueeDom();
  };

  const onMarqueePointerUp = (evt) => {
    if (!marquee) return;
    marquee.last = stagePointFromEvent(evt);
    updateMarqueeDom();
    applyRangeSelectionFromMarquee();
    endMarquee();
    stage.releasePointerCapture?.(evt.pointerId);
  };

  const onForceCreatePointerMove = (evt) => {
    const d = forceCreateMode.drag;
    if (!d) return;
    if (d.pointerId !== evt.pointerId) return;
    d.last = stagePointFromEvent(evt);
    renderForceCreatePreview();
  };

  const onForceCreatePointerUp = (evt) => {
    const d = forceCreateMode.drag;
    if (!d) return;
    if (d.pointerId !== evt.pointerId) return;
    d.last = stagePointFromEvent(evt);
    renderForceCreatePreview();
    finalizeForceCreate();
    forceCreateMode.drag = null;
    closeForceCreatePanel();
    stage.releasePointerCapture?.(evt.pointerId);
  };

  const onPointerUp = (evt) => {
    if (!drag) return;
    if (pointerId !== null && evt.pointerId !== pointerId) return;

    try {
      if (drag.mode === "link") {
        const toId = pickNearestDisplayedNodeId(evt.clientX, evt.clientY);
        if (toId && toId !== drag.fromNodeId) {
          addEdge(drag.fromNodeId, toId);
          setStatus("已创建关联");
        } else {
          setStatus("已取消：未连接到目标节点");
        }
      } else {
        setStatus("已完成移动");
        if (simulation) {
          if (enableLink) {
            linkStrengthMul = 1;
            linkDistanceMul = 1;
          }
          const ids = drag.connectedNodeIds?.length ? drag.connectedNodeIds : [drag.fromNodeId];
          for (const id0 of ids) {
            const node = getNodeById(id0);
            if (!node) continue;
            node.fx = null;
            node.fy = null;
          }
          simulation.alphaTarget(0);
          bumpSimulation();
        }
        saveState();
      }
    } finally {
      if (hoverNodeId) {
        setHoverNode(hoverNodeId, false);
        hoverNodeId = null;
      }
      clearGhost();
      drag = null;
      pointerId = null;
      stage.releasePointerCapture?.(evt.pointerId);
    }
  };

  const onPointerDown = (evt) => {
    if (marquee) return;
    if (evt.button !== 0) return; // left only
    let nodeId = getNodeIdFromEventTarget(evt.target);
    // If click lands on edge-hit overlay, still allow starting drag by dot-radius pick.
    if (!nodeId) nodeId = pickNodeIdWithinDotRadius(evt.clientX, evt.clientY);
    // Also allow starting drag when clicking within node box area.
    if (!nodeId) nodeId = pickNodeIdWithinNodeBox(evt.clientX, evt.clientY);
    if (!nodeId) return;

    // Forcefield edit mode: Ctrl+click toggles membership
    if (evt.ctrlKey && selectedForcefieldId) {
      evt.preventDefault();
      evt.stopPropagation();
      toggleForcefieldMember(selectedForcefieldId, nodeId);
      return;
    }

    const node = getNodeById(nodeId);
    if (!node) return;
    setSelectedNode(nodeId);
    clearSelectedEdge();
    if (!isGraphLayerOn(node.graph_id)) {
      setStatus("该图层已关闭互动（🚫）：不可拖动/拉线控制节点");
      return;
    }

    evt.preventDefault();
    pointerId = evt.pointerId;
    stage.setPointerCapture?.(evt.pointerId);

    const p = stagePointFromEvent(evt);
    drag = {
      mode: evt.ctrlKey ? "move" : "link",
      fromNodeId: nodeId,
      start: p,
      startNode: { x: node.x, y: node.y },
    };

    if (drag.mode === "link") {
      const g = ensureGhost();
      g.setAttribute("d", svgPathForLine(getNodeCenter(node), p));
      setStatus("开始拉线：拖动到目标节点松开");
    } else {
      // move default: only the picked node.
      // hold Shift to drag the whole connected component (unlimited hops)
      if (!evt.shiftKey) {
        drag.connectedNodeIds = [nodeId];
      } else {
        const adj = new Map();
        for (const e of displayedEdges()) {
          if (!adj.has(e.from)) adj.set(e.from, []);
          if (!adj.has(e.to)) adj.set(e.to, []);
          adj.get(e.from).push(e.to);
          adj.get(e.to).push(e.from);
        }
        const seen = new Set([nodeId]);
        /** @type {string[]} */
        const q = [nodeId];
        while (q.length) {
          const cur = q.shift();
          if (!cur) break;
          const ns = adj.get(cur) || [];
          for (const nb of ns) {
            if (seen.has(nb)) continue;
            seen.add(nb);
            q.push(nb);
          }
        }
        drag.connectedNodeIds = [...seen];
      }

      if (simulation) {
        if (enableLink) {
          // Dragging tuning:
          // - keep it light by reducing link strength
          // - but shorten link distance so 2+ hop nodes start following sooner (less "rubber band")
          linkStrengthMul = evt.shiftKey ? 0.35 : 0.28;
          // halve link segment length while dragging
          linkDistanceMul = 0.5;
        }
        // 记录抓取偏移，确保拖动时节点精确跟随鼠标
        drag.grabOffset = { x: node.x - p.x, y: node.y - p.y };
        node.fx = node.x;
        node.fy = node.y;
        simulation.alphaTarget(0.25).restart();
      }
      // Lock forcefields that the node is currently inside/overlapping, so drag won't "burst out" first.
      if (enableForcefields) {
        const lock = [];
        const aabb = nodeForceAabb(node, FORCE_NODE_W, FORCE_NODE_H);
        for (const f of forcefields) {
          const kind = f.kind === "circle" ? "circle" : "rect";
          const rect =
            kind === "rect" && f.x1 != null && f.y1 != null && f.x2 != null && f.y2 != null
              ? rectNorm({ x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2 })
              : null;
          const circle =
            kind === "circle" && f.cx != null && f.cy != null && f.r != null
              ? { cx: Number(f.cx), cy: Number(f.cy), r: Number(f.r) }
              : null;
          const hit = rect
            ? rectIntersectsAabb(rect, aabb)
            : circle
              ? circleIntersectsAabb(circle, aabb)
              : false;
          if (hit) lock.push(f.id);
        }
        drag.lockForceIds = lock;
      }
      setStatus(
        evt.shiftKey
          ? `开始移动：拖动连通图（联动 ${Math.max(0, (drag.connectedNodeIds?.length ?? 1) - 1)} 个节点）`
          : "开始移动：拖动单个节点（Shift 可拖动整张连通图）",
      );
    }
  };

  const onDoubleClick = (evt) => {
    const nodeId = getNodeIdFromEventTarget(evt.target);
    if (nodeId) return; // do nothing on node double click
    const p = stagePointFromEvent(evt);
    const ts = now();
    const newNode = {
      id: id(),
      graph_id: currentGraphId,
      label: "未命名",
      x: p.x,
      y: p.y,
      created_at: ts,
      updated_at: ts,
    };
    nodes.push(newNode);
    if (simulation) {
      simulation.nodes(displayedNodes());
      syncLinksToSimulation();
      bumpSimulation();
    }
    render();
    saveState();
    setStatus("已新增节点");
  };

  const addNodeAtCenter = () => {
    const { w, h } = getStageSize();
    const p = { x: w / 2, y: h / 2 };
    const ts = now();
    const newNode = {
      id: id(),
      graph_id: currentGraphId,
      label: "未命名",
      x: p.x,
      y: p.y,
      created_at: ts,
      updated_at: ts,
    };
    nodes.push(newNode);
    if (simulation) {
      simulation.nodes(displayedNodes());
      syncLinksToSimulation();
      bumpSimulation();
    }
    render();
    saveState();
    setStatus("已新增节点");
  };

  const createNewGraph = () => {
    setStatus("新建图文件：处理中…");
    const g = {
      id: gid(),
      name: `图 ${graphs.filter((x) => (x.kind ?? "normal") === "normal").length + 1}`,
      created_at: now(),
      kind: "normal",
      layer_on: true,
      color: null,
      color_on: false,
      a_id: null,
      b_id: null,
    };
    graphs.push(g);
    currentGraphId = g.id;
    // 每个图文件开始自动新建 1 个节点
    addNodeAtCenter();
    renderGraphSelect();
    saveState(); // graphs + 初始节点会一起保存到“数据库”
    setStatus(`已新建图文件：${g.name}（当前图层数：${graphs.filter((x) => (x.kind ?? "normal") === "normal").length}）`);
  };

  const togglePanel = () => {
    if (!panel || !main) return;
    const collapsed = panel.classList.toggle("is-collapsed");
    main.classList.toggle("panel-collapsed", collapsed);
    if (btnTogglePanel) btnTogglePanel.textContent = collapsed ? "展开" : "收起";
    updateCenterForce();
  };

  const toggleTopbar = () => {
    if (!topbar) return;
    const collapsed = topbar.classList.toggle("is-collapsed");
    if (btnToggleTopbar) btnToggleTopbar.textContent = collapsed ? "展开顶部" : "收起顶部";
    updateCenterForce();
  };

  const exportJson = async () => {
    const json = JSON.stringify(toDb(), null, 2);
    try {
      await navigator.clipboard.writeText(json);
      setStatus("已导出并复制到剪贴板");
    } catch {
      setStatus("已导出（未能复制到剪贴板）");
      alert(json);
    }
  };

  const exportSql = async () => {
    const db = toDb();
    const tGraphs = db.tables.graphs;
    const tNodes = db.tables.nodes;
    const tEdges = db.tables.edges;

    const lines = [];
    lines.push("BEGIN;");
    lines.push("");
    lines.push(
      "CREATE TABLE IF NOT EXISTS graphs (" +
        "id TEXT PRIMARY KEY," +
        "name TEXT NOT NULL," +
        "created_at INTEGER," +
        "kind TEXT NOT NULL," +
        "layer_on INTEGER NOT NULL," +
        "a_id TEXT," +
        "b_id TEXT" +
        ");",
    );
    lines.push(
      "CREATE TABLE IF NOT EXISTS nodes (" +
        "id TEXT PRIMARY KEY," +
        "graph_id TEXT NOT NULL," +
        "title TEXT NOT NULL," +
        "x REAL NOT NULL," +
        "y REAL NOT NULL," +
        "created_at INTEGER," +
        "updated_at INTEGER" +
        ",FOREIGN KEY(graph_id) REFERENCES graphs(id)" +
        ");",
    );
    lines.push(
      "CREATE TABLE IF NOT EXISTS edges (" +
        "id TEXT PRIMARY KEY," +
        "graph_id TEXT NOT NULL," +
        "from_id TEXT NOT NULL," +
        "to_id TEXT NOT NULL," +
        "created_at INTEGER," +
        "FOREIGN KEY(graph_id) REFERENCES graphs(id)," +
        "FOREIGN KEY(from_id) REFERENCES nodes(id)," +
        "FOREIGN KEY(to_id) REFERENCES nodes(id)" +
        ");",
    );
    lines.push("");
    lines.push("DELETE FROM edges;");
    lines.push("DELETE FROM nodes;");
    lines.push("DELETE FROM graphs;");
    lines.push("");

    for (const g of tGraphs) {
      lines.push(
        "INSERT INTO graphs (id, name, created_at, kind, layer_on, a_id, b_id) VALUES (" +
          `'${escapeSqlString(g.id)}',` +
          `'${escapeSqlString(g.name)}',` +
          `${g.created_at ?? "NULL"},` +
          `'${escapeSqlString(g.kind)}',` +
          `${g.layer_on ? 1 : 0},` +
          `${g.a_id ? `'${escapeSqlString(g.a_id)}'` : "NULL"},` +
          `${g.b_id ? `'${escapeSqlString(g.b_id)}'` : "NULL"}` +
          ");",
      );
    }
    for (const n of tNodes) {
      lines.push(
        "INSERT INTO nodes (id, graph_id, title, x, y, created_at, updated_at) VALUES (" +
          `'${escapeSqlString(n.id)}',` +
          `'${escapeSqlString(n.graph_id)}',` +
          `'${escapeSqlString(n.title)}',` +
          `${Number(n.x)},` +
          `${Number(n.y)},` +
          `${n.created_at ?? "NULL"},` +
          `${n.updated_at ?? "NULL"}` +
          ");",
      );
    }
    for (const e of tEdges) {
      lines.push(
        "INSERT INTO edges (id, graph_id, from_id, to_id, created_at) VALUES (" +
          `'${escapeSqlString(e.id)}',` +
          `'${escapeSqlString(e.graph_id)}',` +
          `'${escapeSqlString(e.from_id)}',` +
          `'${escapeSqlString(e.to_id)}',` +
          `${e.created_at ?? "NULL"}` +
          ");",
      );
    }

    lines.push("");
    lines.push("COMMIT;");

    const sql = lines.join("\n");
    try {
      await navigator.clipboard.writeText(sql);
      setStatus("已导出 SQL 并复制到剪贴板");
    } catch {
      setStatus("已导出 SQL（未能复制到剪贴板）");
      alert(sql);
    }
  };

  // Wire up events
  stage.addEventListener("pointerdown", onPointerDown);
  stage.addEventListener("pointermove", onPointerMove);
  stage.addEventListener("pointerup", onPointerUp);
  stage.addEventListener("pointercancel", onPointerUp);
  stage.addEventListener("dblclick", onDoubleClick);
  stage.addEventListener("pointermove", onMarqueePointerMove, { passive: true });
  stage.addEventListener("pointerup", onMarqueePointerUp);
  stage.addEventListener("pointercancel", onMarqueePointerUp);
  stage.addEventListener("pointermove", onForceCreatePointerMove, { passive: true });
  stage.addEventListener("pointerup", onForceCreatePointerUp);
  stage.addEventListener("pointercancel", onForceCreatePointerUp);

  // Cursor: ensure node "hand" shows even when edge-hit overlays nodes
  stage.addEventListener(
    "pointermove",
    (evt) => {
      if (marquee) {
        stage.style.cursor = "crosshair";
        return;
      }
      if (drag) {
        stage.style.cursor = drag.mode === "move" ? "grabbing" : "crosshair";
        return;
      }
      const overNode =
        !!pickNodeIdWithinDotRadius(evt.clientX, evt.clientY) ||
        !!pickNodeIdWithinNodeBox(evt.clientX, evt.clientY);
      stage.style.cursor = overNode ? "grab" : "";
    },
    { passive: true },
  );

  stage.addEventListener(
    "wheel",
    (evt) => {
      // zoom around cursor
      evt.preventDefault();
      const sp = stageScreenPointFromEvent(evt);
      const before = screenToWorld(sp);
      const dir = evt.deltaY < 0 ? 1 : -1;
      const factor = dir > 0 ? 1.1 : 0.9;
      const nextK = clamp(view.k * factor, 0.25, 3);
      view.k = nextK;
      view.x = sp.x - before.x * view.k;
      view.y = sp.y - before.y * view.k;
      applyViewTransform();
    },
    { passive: false },
  );

  // Ctrl-hover editor: separate from drag logic; releasing Ctrl does not hide
  stage.addEventListener(
    "pointermove",
    (evt) => {
      if (!evt.ctrlKey) return;
      if (drag) return;
      const nodeId = pickNearestDisplayedNodeId(evt.clientX, evt.clientY);
      if (!nodeId) return;
      if (nodeEditorNodeId !== nodeId) {
        showNodeEditorFor(nodeId);
      }
    },
    { passive: true },
  );
  edgesHitGroup.addEventListener("pointerdown", (evt) => {
    if (marquee) return;
    // If user is within node dot radius, node wins over edge-hit.
    const nearNodeId = pickNodeIdWithinDotRadius(evt.clientX, evt.clientY);
    if (nearNodeId) {
      evt.preventDefault();
      evt.stopPropagation();
      setSelectedNode(nearNodeId);
      clearSelectedEdge();
      return;
    }
    // 选中关联线（点击命中线）
    const t = evt.target;
    const path = t instanceof Element ? t.closest?.("path.edge-hit") : null;
    const edgeId = path?.dataset?.edgeId || null;
    if (edgeId) {
      evt.preventDefault();
      evt.stopPropagation();
      setSelectedEdge(edgeId);
      clearSelectedNode();
    } else {
      clearSelectedEdge();
    }
  });
  stage.addEventListener("pointerdown", (evt) => {
    // 点击空白区域取消选中（命中层为 .edge-hit）
    const isEdge =
      evt.target instanceof Element &&
      (evt.target.closest?.("path.edge") || evt.target.closest?.("path.edge-hit"));
    const isNodeHandle = evt.target instanceof Element && evt.target.closest?.(".node__handle");
    const isNearNodeDot = !!pickNodeIdWithinDotRadius(evt.clientX, evt.clientY);
    const isNearNodeBox = !!pickNodeIdWithinNodeBox(evt.clientX, evt.clientY);

    // Forcefield creation drag (after choosing shape)
    if (forceCreateMode.open && forceCreateMode.shape && !isEdge && !isNodeHandle && !isNearNodeDot && !isNearNodeBox && evt.button === 0) {
      clearSelectedEdge();
      clearSelectedNode();
      selectedForcefieldId = null;
      renderForcefields();
      renderForceOverlay();
      const p = stagePointFromEvent(evt);
      forceCreateMode.drag = { start: p, last: p, pointerId: evt.pointerId };
      renderForceCreatePreview();
      stage.setPointerCapture?.(evt.pointerId);
      return;
    }

    // 空白处拖拽：框选
    if (!isEdge && !isNodeHandle && !isNearNodeDot && !isNearNodeBox && evt.button === 0) {
      clearSelectedEdge();
      clearSelectedNode();
      selectedForcefieldId = null;
      renderForcefields();
      renderForceOverlay();
      // start marquee in world coords
      const p = stagePointFromEvent(evt);
      marquee = { start: p, last: p };
      updateMarqueeDom();
      stage.setPointerCapture?.(evt.pointerId);
      return;
    }

    if (!isEdge) {
      clearSelectedEdge();
      if (!isNodeHandle) clearSelectedNode();
    }
  });

  btnReset?.addEventListener("click", resetExample);
  btnExport?.addEventListener("click", exportJson);
  btnExportSql?.addEventListener("click", exportSql);
  btnAddNode?.addEventListener("click", addNodeAtCenter);
  btnDeleteNode?.addEventListener("click", deleteSelectedNode);
  btnDeleteEdge?.addEventListener("click", deleteSelectedEdge);
  btnApplyForcefield?.addEventListener("click", () => {
    if (forceCreateMode.open) closeForceCreatePanel();
    else openForceCreatePanel();
  });
  btnForceRect?.addEventListener("click", (e) => {
    e.stopPropagation();
    forceCreateMode.shape = "rect";
    setStatus("已选择：方形力场。请在画布空白处左键拖拽范围");
  });
  btnForceCircle?.addEventListener("click", (e) => {
    e.stopPropagation();
    forceCreateMode.shape = "circle";
    setStatus("已选择：圆形力场。请在画布空白处左键拖拽半径");
  });
  btnNewGraph?.addEventListener("click", createNewGraph);
  btnTogglePanel?.addEventListener("click", togglePanel);
  btnToggleTopbar?.addEventListener("click", toggleTopbar);

  graphSelect?.addEventListener("change", (e) => {
    const v = e.target && "value" in e.target ? e.target.value : "";
    if (typeof v === "string" && v) switchGraph(v);
  });

  window.addEventListener("keydown", (e) => {
    // Tab: 新增节点（避免在输入框内干扰）
    const t = e.target;
    const isTyping =
      t instanceof HTMLElement &&
      (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    if (!isTyping && e.key === "Tab") {
      e.preventDefault();
      addNodeAtCenter();
    }

    if (!isTyping && (e.key === "Delete" || e.key === "Backspace")) {
      if (selectedForcefieldId) {
        e.preventDefault();
        deleteSelectedForcefield();
      } else
      if (rangeSelectedNodeIds.size > 0 || rangeSelectedEdgeIds.size > 0) {
        e.preventDefault();
        deleteRangeSelection();
      } else if (selectedNodeId) {
        e.preventDefault();
        deleteSelectedNode();
      } else if (selectedEdgeId) {
        e.preventDefault();
        deleteSelectedEdge();
      }
    }

    // F9: toggle constraint debug box for selected node
    if (!isTyping && e.key === "F9") {
      e.preventDefault();
      debugConstraints = !debugConstraints;
      if (!debugConstraints && debugBoxEl) debugBoxEl.hidden = true;
      if (debugConstraints) {
        applyForceConstraints();
        applyForceTagAttraction(1, false);
        updateNodesDomOnly();
        updateEdgesOnly();
      }
    }

    // Esc: release any stuck fixed nodes (fx/fy)
    if (!isTyping && e.key === "Escape") {
      for (const n of nodes) {
        n.fx = null;
        n.fy = null;
      }
      if (simulation) {
        simulation.alphaTarget(0);
        bumpSimulation();
      }
      setStatus("已解除固定：所有节点已释放 fx/fy");
    }

    // WASD / Arrow keys: pan view
    if (!isTyping) {
      const step = (e.shiftKey ? 60 : 24);
      let dx = 0;
      let dy = 0;
      const k = String(e.key || "");
      if (k === "ArrowLeft" || k === "a" || k === "A") dx += step;
      if (k === "ArrowRight" || k === "d" || k === "D") dx -= step;
      if (k === "ArrowUp" || k === "w" || k === "W") dy += step;
      if (k === "ArrowDown" || k === "s" || k === "S") dy -= step;
      if (dx !== 0 || dy !== 0) {
        e.preventDefault();
        view.x += dx;
        view.y += dy;
        applyViewTransform();
      }
    }

  });

  // Note: do NOT rely on keydown/keyup for Alt on Windows (often intercepted by browser UI).

  // Resize: keep edges aligned after layout changes
  new ResizeObserver(() => {
    updateCenterForce();
  }).observe(stage);

  const reloadFromStorage = () => {
    if (!loadState()) return;
    applyDbObject(toDb(), { preserveGraphId: true });
    setStatus("已从本地同步更新");
  };

  const reloadFromServer = async () => {
    try {
      const db = await fetchDbFromServer();
      applyDbObject(db, { preserveGraphId: true });
      setStatus("已从服务端同步更新");
    } catch {
      // ignore
    }
  };

  const connectWs = () => {
    try {
      if (!("WebSocket" in window)) return;
      if (!location || (location.protocol !== "http:" && location.protocol !== "https:")) return;
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${location.host}/ws`);
      ws.addEventListener("open", () => {
        serverOk = true;
        setStatus("已连接服务端同步");
      });
      ws.addEventListener("message", (e) => {
        try {
          const msg = JSON.parse(String(e.data || ""));
          if (msg?.type === "db-updated") void reloadFromServer();
        } catch {
          // ignore
        }
      });
      ws.addEventListener("close", () => {
        // allow fallback to local
        serverOk = false;
      });
      ws.addEventListener("error", () => {
        serverOk = false;
      });
    } catch {
      // ignore
    }
  };

  // 同一浏览器多标签同步
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) reloadFromStorage();
  });
  bc?.addEventListener("message", (e) => {
    if (e?.data?.type === "db-updated") reloadFromStorage();
  });

  // init: prefer server db, fallback to localStorage
  ensureSharedColorPicker();
  ensureNodeEditor();
  connectWs();
  try {
    if (location && (location.protocol === "http:" || location.protocol === "https:")) {
      const db = await fetchDbFromServer();
      serverOk = true;
      if (applyDbObject(db)) {
        setStatus(`已加载（服务端）：${currentNodes().length} 节点 / ${currentEdges().length} 关系`);
      } else {
        // empty/invalid server db -> seed from local or default
        if (!loadState()) {
          ensureDefaultGraph();
          addNodeAtCenter();
        }
        saveState();
        await pushDbToServer();
      }
    } else {
      throw new Error("not http");
    }
  } catch {
    if (loadState()) {
      ensureDefaultGraph();
      if (!currentGraphId) currentGraphId = graphs[0]?.id ?? null;
      render();
      setStatus(`已加载（本地）：${currentNodes().length} 节点 / ${currentEdges().length} 关系`);
    } else {
      ensureDefaultGraph();
      // 空库：每个图文件开始自动新建 1 个节点
      addNodeAtCenter();
      saveState();
    }
  }

  // On load, enforce forcefield constraints immediately before simulation settles,
  // so nodes don't "burst out" for a few seconds.
  if (enableForcefields) {
    for (let i = 0; i < 3; i++) applyForceConstraints();
    applyForceTagAttraction(1, false);
  }

  applyViewTransform();
  initSimulation();
  startForceGlowLoop();
  // After initial layout/constraint settles, allow tag attraction to move nodes.
  setTimeout(() => {
    enableTagAttractMove = true;
    bumpSimulation();
  }, 350);
})();

