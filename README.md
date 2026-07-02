# Usecase UML Studio

Usecase UML Studio is a small JSON-first editor for professional UML use-case diagrams.

It was built for the Eduverse project, but the data model is generic: diagrams, actors, use cases, external systems, notes, and relationships are all stored in JSON.

## Why this exists

Normal diagram screenshots become painful when use cases overlap or lines cross. This app keeps the diagram as data and redraws connector paths automatically. The router is inspired by tscircuit schematic routing:

- Nodes are treated as keepout rectangles.
- Relationships are routed as orthogonal traces.
- The solver scores distance, bends, and existing line crossings.
- Crossings are drawn with small bridge jumps.
- Moving a node recalculates the relationship paths from the JSON model.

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

## Editing Workflow

1. Pick a diagram from the left sidebar.
2. Drag nodes to remove overlaps.
3. Use the relationship tool to click a source node, then a target node.
4. Select any node or relationship to edit it in the inspector.
5. Export JSON when the data is correct.
6. Export SVG when the diagram is visually ready for a report or PDF.

## UML Notes

The system itself should not be drawn as an actor inside its own boundary. The system is represented by the boundary rectangle. External services such as Supabase Auth, Supabase Database, Email Service, AWS S3, LiveKit, and AI Provider are valid supporting system actors.
