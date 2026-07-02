import {
  nodeBounds,
  pathWithJumps,
  routeDiagram,
  routeLabelPoint,
  segmentsFromPoints,
} from "./router.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const STORAGE_KEY = "usecase-uml-studio:model";
const COLORS = {
  ink: "#111827",
  muted: "#64748b",
  green: "#15803d",
  greenFill: "#dcfce7",
  orange: "#ea580c",
  teal: "#0f766e",
  blue: "#2563eb",
  border: "#cbd5e1",
};

const NODE_PRESETS = {
  actor: { kind: "actor", label: "New Actor", color: COLORS.ink },
  usecase: { kind: "usecase", label: "New Use Case", w: 190, h: 54, color: COLORS.green },
  system: { kind: "system", label: "External System", w: 175, h: 60, color: "#475569" },
  note: { kind: "note", label: "Note", w: 220, h: 78, color: "#b45309" },
};

const state = {
  sampleModel: null,
  model: null,
  activeDiagramId: null,
  selected: null,
  edgeTool: null,
  pendingEdgeFrom: null,
  drag: null,
  lastSvg: null,
};

const els = {
  diagramList: document.querySelector("#diagramList"),
  canvasHost: document.querySelector("#canvasHost"),
  inspector: document.querySelector("#inspectorContent"),
  activeTitle: document.querySelector("#activeTitle"),
  routeStats: document.querySelector("#routeStats"),
  jsonText: document.querySelector("#jsonText"),
  edgeToolHint: document.querySelector("#edgeToolHint"),
};

main();

async function main() {
  const sample = await fetch("./data/eduverse-usecases.json").then((response) => response.json());
  state.sampleModel = deepClone(sample);
  state.model = loadSavedModel() ?? deepClone(sample);
  state.activeDiagramId = state.model.diagrams[0]?.id ?? null;
  bindGlobalActions();
  render();
}

function bindGlobalActions() {
  document.querySelector("#addDiagramButton").addEventListener("click", addDiagram);
  document.querySelector("#copyJsonButton").addEventListener("click", copyJson);
  document.querySelector("#downloadJsonButton").addEventListener("click", downloadJson);
  document.querySelector("#applyJsonButton").addEventListener("click", applyJson);
  document.querySelector("#routeButton").addEventListener("click", renderCanvas);
  document.querySelector("#fitButton").addEventListener("click", () => els.canvasHost.scrollTo({ top: 0, left: 0, behavior: "smooth" }));
  document.querySelector("#copySvgButton").addEventListener("click", copySvg);
  document.querySelector("#downloadSvgButton").addEventListener("click", downloadSvg);
  document.querySelector("#resetButton").addEventListener("click", resetSample);

  document.querySelectorAll("[data-add-node]").forEach((button) => {
    button.addEventListener("click", () => addNode(button.dataset.addNode));
  });

  document.querySelectorAll("[data-edge-tool]").forEach((button) => {
    button.addEventListener("click", () => {
      const nextTool = button.dataset.edgeTool;
      state.edgeTool = state.edgeTool === nextTool ? null : nextTool;
      state.pendingEdgeFrom = null;
      updateEdgeToolUi();
    });
  });

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      state.edgeTool = null;
      state.pendingEdgeFrom = null;
      state.drag = null;
      updateEdgeToolUi();
      renderCanvas();
    }
    if ((event.key === "Delete" || event.key === "Backspace") && !isTypingInField(event)) {
      deleteSelected();
    }
  });
}

function render() {
  renderDiagramList();
  renderCanvas();
  renderInspector();
}

function renderDiagramList() {
  els.diagramList.innerHTML = "";
  for (const diagram of state.model.diagrams) {
    const button = document.createElement("button");
    button.className = diagram.id === state.activeDiagramId ? "diagram-item active" : "diagram-item";
    button.innerHTML = `<strong>${escapeHtml(diagram.title)}</strong><span>${diagram.nodes.length} nodes / ${diagram.edges.length} edges</span>`;
    button.addEventListener("click", () => {
      state.activeDiagramId = diagram.id;
      state.selected = null;
      state.pendingEdgeFrom = null;
      saveModel();
      render();
    });
    els.diagramList.append(button);
  }
}

function renderCanvas() {
  const diagram = activeDiagram();
  if (!diagram) return;

  const { routes, stats } = routeDiagram(diagram);
  els.activeTitle.textContent = diagram.title;
  els.routeStats.textContent = `${stats.edges} edges / ${stats.routedSegments} trace segments / ${stats.crossings} crossings`;
  els.canvasHost.innerHTML = "";

  const svg = svgEl("svg", {
    viewBox: `0 0 ${diagram.canvas.w} ${diagram.canvas.h}`,
    width: diagram.canvas.w,
    height: diagram.canvas.h,
    class: "diagram-svg",
  });
  state.lastSvg = svg;

  svg.append(renderDefs());
  svg.append(svgEl("rect", { x: 0, y: 0, width: diagram.canvas.w, height: diagram.canvas.h, fill: "#f8fafc" }));
  svg.append(svgEl("rect", { x: 0, y: 0, width: diagram.canvas.w, height: diagram.canvas.h, fill: "url(#grid)" }));
  svg.append(renderBoundary(diagram));

  const edgeLayer = svgEl("g", { class: "edge-layer" });
  const previousSegments = [];
  for (const edge of diagram.edges) {
    const points = routes.get(edge.id);
    if (!points) continue;
    edgeLayer.append(renderEdge(edge, points, previousSegments));
    previousSegments.push(...segmentsFromPoints(points));
  }
  svg.append(edgeLayer);

  const nodeLayer = svgEl("g", { class: "node-layer" });
  for (const node of diagram.nodes) {
    nodeLayer.append(renderNode(node));
  }
  svg.append(nodeLayer);

  svg.addEventListener("pointerdown", (event) => {
    if (event.target === svg) {
      state.selected = null;
      renderCanvas();
      renderInspector();
    }
  });
  svg.addEventListener("pointermove", onCanvasPointerMove);
  svg.addEventListener("pointerup", () => {
    state.drag = null;
  });
  svg.addEventListener("pointerleave", () => {
    state.drag = null;
  });

  els.canvasHost.append(svg);
  updateEdgeToolUi();
}

function renderDefs() {
  const defs = svgEl("defs");
  const pattern = svgEl("pattern", { id: "grid", width: 28, height: 28, patternUnits: "userSpaceOnUse" });
  pattern.append(svgEl("path", { d: "M 28 0 L 0 0 0 28", fill: "none", stroke: "#e2e8f0", "stroke-width": 0.8 }));
  defs.append(pattern);

  const openMarker = svgEl("marker", {
    id: "openArrow",
    viewBox: "0 0 10 10",
    refX: 9,
    refY: 5,
    markerWidth: 8,
    markerHeight: 8,
    orient: "auto-start-reverse",
  });
  openMarker.append(svgEl("path", { d: "M 1 1 L 9 5 L 1 9", fill: "none", stroke: "#334155", "stroke-width": 1.5 }));
  defs.append(openMarker);

  const triangleMarker = svgEl("marker", {
    id: "triangleArrow",
    viewBox: "0 0 12 12",
    refX: 10.5,
    refY: 6,
    markerWidth: 10,
    markerHeight: 10,
    orient: "auto",
  });
  triangleMarker.append(svgEl("path", { d: "M 1.5 1.5 L 10.5 6 L 1.5 10.5 Z", fill: "#ffffff", stroke: "#111827", "stroke-width": 1.4 }));
  defs.append(triangleMarker);
  return defs;
}

function renderBoundary(diagram) {
  const group = svgEl("g", { class: "boundary" });
  const box = diagram.boundary;
  group.append(svgEl("rect", { x: box.x, y: box.y, width: box.w, height: box.h, rx: 3, fill: "#ffffff", stroke: "#111827", "stroke-width": 1.4 }));
  group.append(svgText(box.x + box.w / 2, box.y + 32, diagram.title, { anchor: "middle", size: 24, weight: 800 }));
  group.append(svgText(box.x + box.w / 2, box.y + 62, box.label, { anchor: "middle", size: 14, weight: 700, fill: COLORS.muted }));
  return group;
}

function renderEdge(edge, points, previousSegments) {
  const group = svgEl("g", {
    class: selectedClass("edge", edge.id),
    "data-edge-id": edge.id,
  });
  const dashed = edge.kind === "include" || edge.kind === "extend";
  const markerEnd = edge.kind === "include" || edge.kind === "extend" ? "url(#openArrow)" : edge.kind === "generalization" ? "url(#triangleArrow)" : null;
  const pathData = pathWithJumps(points, previousSegments);

  const hitPath = svgEl("path", {
    d: pathData,
    fill: "none",
    stroke: "transparent",
    "stroke-width": 18,
    "pointer-events": "stroke",
  });
  const visiblePath = svgEl("path", {
    d: pathData,
    fill: "none",
    stroke: edge.kind === "association" ? "#111827" : "#334155",
    "stroke-width": edge.kind === "generalization" ? 1.5 : 1.35,
    "stroke-dasharray": dashed ? "7 5" : null,
    "marker-end": markerEnd,
  });

  hitPath.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
    state.selected = { type: "edge", id: edge.id };
    renderCanvas();
    renderInspector();
  });

  group.append(hitPath, visiblePath);

  const label = edge.label || relationLabel(edge.kind);
  if (label) {
    const point = routeLabelPoint(points);
    group.append(renderEdgeLabel(point.x, point.y, label, edge.condition));
  }

  return group;
}

function renderEdgeLabel(x, y, label, condition) {
  const lines = condition ? [label, `[${condition}]`] : [label];
  const width = Math.max(84, Math.max(...lines.map((line) => line.length)) * 6.2 + 18);
  const height = condition ? 36 : 22;
  const group = svgEl("g", { class: "edge-label", transform: `translate(${x} ${y})` });
  group.append(svgEl("rect", { x: -width / 2, y: -height / 2, width, height, rx: 5, fill: "#ffffff", stroke: "#e2e8f0" }));
  group.append(svgText(0, condition ? -1 : 4, label, { anchor: "middle", size: 11, weight: 800 }));
  if (condition) group.append(svgText(0, 13, `[${condition}]`, { anchor: "middle", size: 9, weight: 600, fill: COLORS.muted }));
  return group;
}

function renderNode(node) {
  const group = svgEl("g", {
    class: selectedClass("node", node.id),
    transform: `translate(${node.x} ${node.y})`,
    "data-node-id": node.id,
  });
  group.addEventListener("pointerdown", (event) => onNodePointerDown(event, node));
  group.addEventListener("dblclick", (event) => {
    event.stopPropagation();
    quickEditLabel(node);
  });

  if (node.kind === "actor") renderActor(group, node);
  if (node.kind === "usecase") renderUsecase(group, node);
  if (node.kind === "system") renderSystem(group, node);
  if (node.kind === "note") renderNote(group, node);

  if (isSelected("node", node.id)) {
    const bounds = nodeBounds({ ...node, x: 0, y: 0 }, 8);
    group.append(svgEl("rect", {
      x: bounds.left,
      y: bounds.top,
      width: bounds.right - bounds.left,
      height: bounds.bottom - bounds.top,
      rx: 10,
      fill: "none",
      stroke: COLORS.blue,
      "stroke-width": 1.8,
      "stroke-dasharray": "7 5",
    }));
  }

  if (state.pendingEdgeFrom === node.id) {
    const bounds = nodeBounds({ ...node, x: 0, y: 0 }, 12);
    group.append(svgEl("rect", {
      x: bounds.left,
      y: bounds.top,
      width: bounds.right - bounds.left,
      height: bounds.bottom - bounds.top,
      rx: 12,
      fill: "none",
      stroke: "#f59e0b",
      "stroke-width": 2.2,
    }));
  }

  return group;
}

function renderActor(group, node) {
  const color = node.color || COLORS.ink;
  group.append(svgEl("rect", { x: -52, y: -66, width: 104, height: 160, fill: "transparent" }));
  group.append(svgEl("circle", { cx: 0, cy: -36, r: 14, fill: "#ffffff", stroke: color, "stroke-width": 2.2 }));
  group.append(svgEl("line", { x1: 0, y1: -22, x2: 0, y2: 16, stroke: color, "stroke-width": 2.2 }));
  group.append(svgEl("line", { x1: -25, y1: -8, x2: 25, y2: -8, stroke: color, "stroke-width": 2.2 }));
  group.append(svgEl("line", { x1: 0, y1: 16, x2: -23, y2: 50, stroke: color, "stroke-width": 2.2 }));
  group.append(svgEl("line", { x1: 0, y1: 16, x2: 23, y2: 50, stroke: color, "stroke-width": 2.2 }));
  appendWrappedText(group, node.label, 0, 78, 110, {
    size: 13,
    weight: 700,
    fill: COLORS.ink,
    style: node.abstract ? "italic" : "normal",
  });
}

function renderUsecase(group, node) {
  const w = node.w ?? 190;
  const h = node.h ?? 54;
  group.append(svgEl("ellipse", { rx: w / 2, ry: h / 2, fill: COLORS.greenFill, stroke: COLORS.green, "stroke-width": 1.7 }));
  appendWrappedText(group, node.label, 0, -6, w - 20, { size: 13, weight: 800, fill: COLORS.ink });
}

function renderSystem(group, node) {
  const w = node.w ?? 175;
  const h = node.h ?? 60;
  group.append(svgEl("rect", { x: -w / 2, y: -h / 2, width: w, height: h, rx: 9, fill: "#f8fafc", stroke: "#475569", "stroke-width": 1.4 }));
  group.append(svgText(0, -8, "<<system>>", { anchor: "middle", size: 10, weight: 700, fill: COLORS.muted }));
  appendWrappedText(group, node.label, 0, 12, w - 18, { size: 12, weight: 800, fill: COLORS.ink });
}

function renderNote(group, node) {
  const w = node.w ?? 220;
  const h = node.h ?? 78;
  group.append(svgEl("rect", { x: -w / 2, y: -h / 2, width: w, height: h, rx: 8, fill: "#fff7ed", stroke: "#f59e0b", "stroke-width": 1.3 }));
  appendWrappedText(group, node.label, 0, -14, w - 20, { size: 11, weight: 650, fill: "#7c2d12" });
}

function renderInspector() {
  const diagram = activeDiagram();
  if (!diagram) return;
  const selected = getSelectedItem();

  if (!selected) {
    els.inspector.innerHTML = `
      <label>Diagram title</label>
      <input id="diagramTitleInput" value="${escapeAttr(diagram.title)}" />
      <label>System boundary label</label>
      <input id="boundaryLabelInput" value="${escapeAttr(diagram.boundary.label)}" />
      <div class="two-col">
        <div><label>Canvas W</label><input id="canvasWInput" type="number" value="${diagram.canvas.w}" /></div>
        <div><label>Canvas H</label><input id="canvasHInput" type="number" value="${diagram.canvas.h}" /></div>
      </div>
      <div class="two-col">
        <div><label>Boundary W</label><input id="boundaryWInput" type="number" value="${diagram.boundary.w}" /></div>
        <div><label>Boundary H</label><input id="boundaryHInput" type="number" value="${diagram.boundary.h}" /></div>
      </div>
      <p class="hint">Select a node or relationship to edit details. Drag nodes on the canvas to clean overlaps.</p>
    `;
    bindInput("#diagramTitleInput", (value) => {
      diagram.title = value;
    });
    bindInput("#boundaryLabelInput", (value) => {
      diagram.boundary.label = value;
    });
    bindNumber("#canvasWInput", (value) => {
      diagram.canvas.w = value;
    });
    bindNumber("#canvasHInput", (value) => {
      diagram.canvas.h = value;
    });
    bindNumber("#boundaryWInput", (value) => {
      diagram.boundary.w = value;
    });
    bindNumber("#boundaryHInput", (value) => {
      diagram.boundary.h = value;
    });
    return;
  }

  if (selected.type === "node") {
    renderNodeInspector(diagram, selected.item);
  } else {
    renderEdgeInspector(diagram, selected.item);
  }
}

function renderNodeInspector(diagram, node) {
  els.inspector.innerHTML = `
    <div class="selected-kind">Node / ${escapeHtml(node.kind)}</div>
    <label>Label</label>
    <textarea id="nodeLabelInput" spellcheck="false">${escapeHtml(node.label)}</textarea>
    <label>Kind</label>
    <select id="nodeKindInput">
      ${option("actor", node.kind)}
      ${option("usecase", node.kind)}
      ${option("system", node.kind)}
      ${option("note", node.kind)}
    </select>
    <div class="two-col">
      <div><label>X</label><input id="nodeXInput" type="number" value="${node.x}" /></div>
      <div><label>Y</label><input id="nodeYInput" type="number" value="${node.y}" /></div>
    </div>
    <div class="two-col">
      <div><label>Width</label><input id="nodeWInput" type="number" value="${node.w ?? ""}" placeholder="auto" /></div>
      <div><label>Height</label><input id="nodeHInput" type="number" value="${node.h ?? ""}" placeholder="auto" /></div>
    </div>
    <label>Color</label>
    <input id="nodeColorInput" type="color" value="${escapeAttr(node.color ?? COLORS.ink)}" />
    <label class="checkbox-row"><input id="nodeAbstractInput" type="checkbox" ${node.abstract ? "checked" : ""} /> Abstract actor</label>
    <button id="deleteSelectedButton" class="danger wide-button">Delete node</button>
  `;

  bindInput("#nodeLabelInput", (value) => {
    node.label = value;
  });
  bindInput("#nodeKindInput", (value) => {
    node.kind = value;
  });
  bindNumber("#nodeXInput", (value) => {
    node.x = value;
  });
  bindNumber("#nodeYInput", (value) => {
    node.y = value;
  });
  bindOptionalNumber("#nodeWInput", (value) => {
    node.w = value;
  });
  bindOptionalNumber("#nodeHInput", (value) => {
    node.h = value;
  });
  bindInput("#nodeColorInput", (value) => {
    node.color = value;
  });
  document.querySelector("#nodeAbstractInput").addEventListener("change", (event) => {
    node.abstract = event.target.checked;
    commit();
  });
  document.querySelector("#deleteSelectedButton").addEventListener("click", deleteSelected);
}

function renderEdgeInspector(diagram, edge) {
  els.inspector.innerHTML = `
    <div class="selected-kind">Relationship / ${escapeHtml(edge.kind)}</div>
    <label>Kind</label>
    <select id="edgeKindInput">
      ${option("association", edge.kind)}
      ${option("include", edge.kind)}
      ${option("extend", edge.kind)}
      ${option("generalization", edge.kind)}
    </select>
    <label>Source</label>
    <select id="edgeFromInput">${diagram.nodes.map((node) => option(node.id, edge.from, node.label.replace(/\n/g, " / "))).join("")}</select>
    <label>Target</label>
    <select id="edgeToInput">${diagram.nodes.map((node) => option(node.id, edge.to, node.label.replace(/\n/g, " / "))).join("")}</select>
    <label>Custom label</label>
    <input id="edgeLabelInput" value="${escapeAttr(edge.label ?? "")}" placeholder="Auto label for include/extend" />
    <label>Condition</label>
    <input id="edgeConditionInput" value="${escapeAttr(edge.condition ?? "")}" placeholder="optional guard text" />
    <div class="two-col">
      <div><label>From anchor</label><select id="edgeFromAnchorInput">${anchorOptions(edge.fromAnchor)}</select></div>
      <div><label>To anchor</label><select id="edgeToAnchorInput">${anchorOptions(edge.toAnchor)}</select></div>
    </div>
    <button id="deleteSelectedButton" class="danger wide-button">Delete relationship</button>
  `;

  bindInput("#edgeKindInput", (value) => {
    edge.kind = value;
  });
  bindInput("#edgeFromInput", (value) => {
    edge.from = value;
  });
  bindInput("#edgeToInput", (value) => {
    edge.to = value;
  });
  bindInput("#edgeLabelInput", (value) => {
    edge.label = value || undefined;
  });
  bindInput("#edgeConditionInput", (value) => {
    edge.condition = value || undefined;
  });
  bindInput("#edgeFromAnchorInput", (value) => {
    edge.fromAnchor = value || undefined;
  });
  bindInput("#edgeToAnchorInput", (value) => {
    edge.toAnchor = value || undefined;
  });
  document.querySelector("#deleteSelectedButton").addEventListener("click", deleteSelected);
}

function onNodePointerDown(event, node) {
  event.stopPropagation();
  if (state.edgeTool) {
    pickNodeForEdge(node);
    return;
  }

  const svg = state.lastSvg;
  const point = svgPoint(event, svg);
  state.selected = { type: "node", id: node.id };
  state.drag = { nodeId: node.id, dx: point.x - node.x, dy: point.y - node.y };
  event.currentTarget.setPointerCapture(event.pointerId);
  renderCanvas();
  renderInspector();
}

function onCanvasPointerMove(event) {
  if (!state.drag) return;
  const diagram = activeDiagram();
  const node = diagram.nodes.find((item) => item.id === state.drag.nodeId);
  if (!node) return;
  const point = svgPoint(event, state.lastSvg);
  node.x = Math.round(point.x - state.drag.dx);
  node.y = Math.round(point.y - state.drag.dy);
  saveModel();
  renderCanvas();
}

function pickNodeForEdge(node) {
  if (!state.pendingEdgeFrom) {
    state.pendingEdgeFrom = node.id;
    state.selected = { type: "node", id: node.id };
    updateEdgeToolUi();
    renderCanvas();
    renderInspector();
    return;
  }

  if (state.pendingEdgeFrom === node.id) {
    state.pendingEdgeFrom = null;
    updateEdgeToolUi();
    renderCanvas();
    return;
  }

  const diagram = activeDiagram();
  const id = uniqueId(`${state.edgeTool}_${state.pendingEdgeFrom}_${node.id}`);
  diagram.edges.push({
    id,
    from: state.pendingEdgeFrom,
    to: node.id,
    kind: state.edgeTool,
  });
  state.selected = { type: "edge", id };
  state.pendingEdgeFrom = null;
  commit();
}

function addNode(kind) {
  const diagram = activeDiagram();
  const preset = NODE_PRESETS[kind] ?? NODE_PRESETS.usecase;
  const id = uniqueId(kind);
  const node = {
    ...deepClone(preset),
    id,
    x: Math.round(diagram.boundary.x + diagram.boundary.w / 2),
    y: Math.round(diagram.boundary.y + diagram.boundary.h / 2),
  };
  diagram.nodes.push(node);
  state.selected = { type: "node", id };
  commit();
}

function addDiagram() {
  const id = uniqueId("diagram");
  state.model.diagrams.push({
    id,
    title: "New Use-Case Diagram",
    canvas: { w: 1200, h: 760 },
    boundary: { label: "System Boundary", x: 220, y: 70, w: 760, h: 600 },
    nodes: [],
    edges: [],
  });
  state.activeDiagramId = id;
  state.selected = null;
  commit();
}

function quickEditLabel(node) {
  const next = window.prompt("Edit label", node.label);
  if (next == null) return;
  node.label = next;
  commit();
}

function deleteSelected() {
  const diagram = activeDiagram();
  if (!state.selected || !diagram) return;
  if (state.selected.type === "node") {
    diagram.nodes = diagram.nodes.filter((node) => node.id !== state.selected.id);
    diagram.edges = diagram.edges.filter((edge) => edge.from !== state.selected.id && edge.to !== state.selected.id);
  } else {
    diagram.edges = diagram.edges.filter((edge) => edge.id !== state.selected.id);
  }
  state.selected = null;
  commit();
}

function copyJson() {
  const text = JSON.stringify(state.model, null, 2);
  els.jsonText.value = text;
  navigator.clipboard?.writeText(text).catch(() => undefined);
}

function downloadJson() {
  downloadFile("eduverse-usecases.json", JSON.stringify(state.model, null, 2), "application/json");
}

function applyJson() {
  try {
    const parsed = JSON.parse(els.jsonText.value);
    if (!Array.isArray(parsed.diagrams)) throw new Error("Missing diagrams array");
    state.model = parsed;
    state.activeDiagramId = parsed.diagrams[0]?.id ?? null;
    state.selected = null;
    commit();
  } catch (error) {
    window.alert(`Invalid JSON: ${error.message}`);
  }
}

function copySvg() {
  if (!state.lastSvg) return;
  navigator.clipboard?.writeText(serializedSvg()).catch(() => undefined);
}

function downloadSvg() {
  const diagram = activeDiagram();
  downloadFile(`${diagram.id}.svg`, serializedSvg(), "image/svg+xml");
}

function resetSample() {
  if (!window.confirm("Reset all diagrams back to the bundled Eduverse sample?")) return;
  state.model = deepClone(state.sampleModel);
  state.activeDiagramId = state.model.diagrams[0]?.id ?? null;
  state.selected = null;
  commit();
}

function serializedSvg() {
  const clone = state.lastSvg.cloneNode(true);
  clone.setAttribute("xmlns", SVG_NS);
  clone.querySelectorAll(".selected").forEach((node) => node.classList.remove("selected"));
  return new XMLSerializer().serializeToString(clone);
}

function activeDiagram() {
  return state.model.diagrams.find((diagram) => diagram.id === state.activeDiagramId) ?? state.model.diagrams[0] ?? null;
}

function getSelectedItem() {
  const diagram = activeDiagram();
  if (!diagram || !state.selected) return null;
  if (state.selected.type === "node") {
    const item = diagram.nodes.find((node) => node.id === state.selected.id);
    return item ? { type: "node", item } : null;
  }
  const item = diagram.edges.find((edge) => edge.id === state.selected.id);
  return item ? { type: "edge", item } : null;
}

function commit() {
  saveModel();
  render();
}

function saveModel() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.model));
}

function loadSavedModel() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

function updateEdgeToolUi() {
  document.querySelectorAll("[data-edge-tool]").forEach((button) => {
    button.classList.toggle("active", button.dataset.edgeTool === state.edgeTool);
  });
  if (!state.edgeTool) {
    els.edgeToolHint.textContent = "Choose a relationship, then click source and target nodes.";
  } else if (!state.pendingEdgeFrom) {
    els.edgeToolHint.textContent = `Creating ${state.edgeTool}. Click the source node.`;
  } else {
    const source = activeDiagram().nodes.find((node) => node.id === state.pendingEdgeFrom);
    els.edgeToolHint.textContent = `Source: ${source?.label.replace(/\n/g, " ") ?? state.pendingEdgeFrom}. Click the target node.`;
  }
}

function selectedClass(base, id) {
  return isSelected(base, id) ? `${base} selected` : base;
}

function isSelected(type, id) {
  return state.selected?.type === type && state.selected.id === id;
}

function relationLabel(kind) {
  if (kind === "include") return "<<include>>";
  if (kind === "extend") return "<<extend>>";
  return "";
}

function svgPoint(event, svg) {
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const matrix = svg.getScreenCTM()?.inverse();
  const transformed = matrix ? point.matrixTransform(matrix) : point;
  return { x: transformed.x, y: transformed.y };
}

function bindInput(selector, apply) {
  document.querySelector(selector).addEventListener("change", (event) => {
    apply(event.target.value);
    commit();
  });
}

function bindNumber(selector, apply) {
  document.querySelector(selector).addEventListener("change", (event) => {
    apply(Number(event.target.value));
    commit();
  });
}

function bindOptionalNumber(selector, apply) {
  document.querySelector(selector).addEventListener("change", (event) => {
    const value = event.target.value.trim();
    apply(value ? Number(value) : undefined);
    commit();
  });
}

function option(value, selected, label = value) {
  return `<option value="${escapeAttr(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`;
}

function anchorOptions(selected) {
  return [
    option("", selected, "auto"),
    option("left", selected),
    option("right", selected),
    option("top", selected),
    option("bottom", selected),
  ].join("");
}

function appendWrappedText(group, text, x, y, width, options = {}) {
  const size = options.size ?? 12;
  const lines = wrapText(text, Math.max(8, Math.floor(width / (size * 0.58))));
  const startY = y - ((lines.length - 1) * (size + 2)) / 2;
  const textNode = svgEl("text", {
    x,
    y: startY,
    "text-anchor": "middle",
    "font-size": size,
    "font-weight": options.weight ?? 700,
    "font-style": options.style ?? "normal",
    fill: options.fill ?? COLORS.ink,
  });
  lines.forEach((line, index) => {
    textNode.append(svgEl("tspan", { x, y: startY + index * (size + 2) }, line));
  });
  group.append(textNode);
}

function wrapText(text, maxChars) {
  return text
    .split("\n")
    .flatMap((line) => {
      const words = line.trim().split(/\s+/).filter(Boolean);
      if (!words.length) return [""];
      const lines = [];
      let current = "";
      for (const word of words) {
        const next = current ? `${current} ${word}` : word;
        if (next.length > maxChars && current) {
          lines.push(current);
          current = word;
        } else {
          current = next;
        }
      }
      if (current) lines.push(current);
      return lines;
    })
    .slice(0, 5);
}

function svgText(x, y, text, options = {}) {
  return svgEl("text", {
    x,
    y,
    "text-anchor": options.anchor ?? "start",
    "font-size": options.size ?? 12,
    "font-weight": options.weight ?? 600,
    fill: options.fill ?? COLORS.ink,
  }, text);
}

function svgEl(name, attrs = {}, text = "") {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    element.setAttribute(key, value);
  }
  if (text) element.textContent = text;
  return element;
}

function uniqueId(prefix) {
  const cleaned = prefix.replace(/[^a-z0-9_]+/gi, "_");
  return `${cleaned}_${Math.random().toString(36).slice(2, 8)}`;
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function downloadFile(filename, contents, type) {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function isTypingInField(event) {
  const tag = event.target?.tagName?.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeAttr(value) {
  return escapeHtml(value).replaceAll('"', "&quot;");
}
