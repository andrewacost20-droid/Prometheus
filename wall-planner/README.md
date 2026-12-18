# Wall planner

A to-scale planner for hanging frames, prints and photos on real walls, staircase walls included.
It runs as a private claude.ai page (artifact `d2e5af28-ea00-49de-aba4-860a0835e1a3`), built from
plain HTML, CSS and ES modules with no build step.

- `index.html`, `css/`, `js/`: the page. Publish exactly these files.
- `tests/*.test.js`: unit tests for the measuring, snapping, stair and nail-map math (`npm test`).
- `tests/e2e.mjs`: the whole app in a phone-size browser, with stand-ins for Claude and the store
  connector (`node tests/e2e.mjs`; screenshots go to `tests/out/`).
- `docs/superpowers/`: the design and the build plan.

The page asks for: its database (walls and photos), picture uploads, Claude (with pictures and web
search), and the Shopping by Supraise connector's `search_catalog` and `get_product`.
