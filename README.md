# Usecase UML Studio

Usecase UML Studio is a small JSON-first editor for professional UML use-case diagrams.

It was built for the Eduverse project, but the data model is generic: diagrams, actors, use cases, external systems, notes, and relationships are all stored in JSON.

## Features

- Create and edit UML use-case diagrams from plain JSON.
- Drag actors, use cases, system actors, and notes directly on the canvas.
- Add relationships by choosing a relationship tool, then clicking source and target nodes.
- Supports `association`, `<<include>>`, `<<extend>>`, and `generalization`.
- Edit selected nodes and relationships from the inspector panel.
- Export the full project as JSON.
- Export the active diagram as SVG for reports, PDFs, and presentations.
- Includes Eduverse seed diagrams for overview, authentication, organization, class content, assessment, live sessions, AI/IDE, and mobile companion flows.

## Why this exists

Normal diagram screenshots become painful when use cases overlap or lines cross. This app keeps the diagram as data and redraws connector paths automatically. The router is inspired by tscircuit schematic routing:

- Nodes are treated as keepout rectangles.
- Relationships are routed as orthogonal traces.
- The solver scores distance, bends, and existing line crossings.
- Crossings are drawn with small bridge jumps.
- Moving a node recalculates the relationship paths from the JSON model.

## Project Structure

```text
.
├── data/
│   └── eduverse-usecases.json
├── schemas/
│   └── usecase-diagram.schema.json
├── src/
│   ├── main.js
│   ├── router.js
│   └── styles.css
├── index.html
├── package.json
└── README.md
```

Key files:

- `src/router.js` contains the tscircuit-inspired orthogonal routing solver.
- `src/main.js` contains the editor UI, canvas rendering, inspector, import/export, and drag/drop behavior.
- `data/eduverse-usecases.json` contains the seed UML model.
- `schemas/usecase-diagram.schema.json` documents the JSON contract.

## Run

```bash
cd /Users/anassarkiz/grad/grade/usecase-uml-studio
npm run dev
```

Then open:

```text
http://127.0.0.1:5173
```

The app has no npm dependencies. The dev command only uses Python's built-in static file server.

## Verify

```bash
npm run check
```

This checks the JavaScript syntax for the editor and router modules.

## Data

Seed data lives at:

```text
data/eduverse-usecases.json
```

Schema lives at:

```text
schemas/usecase-diagram.schema.json
```

The important shape is:

```json
{
  "version": "1.0.0",
  "project": "Eduverse",
  "diagrams": [
    {
      "id": "overview",
      "title": "Complete Eduverse Platform Overview",
      "canvas": { "w": 1400, "h": 920 },
      "boundary": { "label": "Eduverse Platform", "x": 250, "y": 70, "w": 850, "h": 760 },
      "nodes": [],
      "edges": []
    }
  ]
}
```

Node kinds:

- `actor`
- `usecase`
- `system`
- `note`

Relationship kinds:

- `association`
- `include`
- `extend`
- `generalization`

Example relationship:

```json
{
  "id": "signin-auth",
  "from": "signIn",
  "to": "authenticate",
  "kind": "include"
}
```

## Editing Workflow

1. Pick a diagram from the left sidebar.
2. Drag nodes to remove overlaps.
3. Use the relationship tool to click a source node, then a target node.
4. Select any node or relationship to edit it in the inspector.
5. Export JSON when the data is correct.
6. Export SVG when the diagram is visually ready for a report or PDF.

## Routing Model

The router does not store fixed connector paths in the JSON. Instead, it derives paths each time the diagram renders:

1. Read node bounds from the JSON model.
2. Inflate node bounds into keepout areas.
3. Build a candidate routing grid around nodes, anchors, canvas bounds, and the system boundary.
4. Search for an orthogonal path with low distance, fewer bends, and fewer crossings.
5. Render bridge jumps for remaining visual crossings.

That makes the diagrams easier to maintain: move the use cases first, then let the solver redraw the connectors.

## UML Notes

The system itself should not be drawn as an actor inside its own boundary. The system is represented by the boundary rectangle. External services such as Supabase Auth, Supabase Database, Email Service, AWS S3, LiveKit, and AI Provider are valid supporting system actors.
