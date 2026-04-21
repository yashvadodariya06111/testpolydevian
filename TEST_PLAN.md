# Test Plan — Polymarket · Cosmos of Events

**Context:** Standalone 3D visualization delivered to `~/Desktop/polymarket-3d/`.
Served locally via `python3 -m http.server 8765` (already running). No PR / no CI.

**What to prove:** The cosmos loads real Polymarket data and the four core interactive
primitives (hover, click, legend filter, search) all work against that data — proving
the visualization is not a static/empty shell.

---

## Test 1 — Cosmos loads with real Polymarket data

**Steps**
1. Open `http://localhost:8765/` in Chrome (already done).
2. Wait for the "INITIALIZING COSMOS…" loader to disappear.
3. Observe the HUD stats strip at the top.

**Pass criteria (all must hold)**
- `events` stat shows **`500`** (matches `data/events.json` count).
- `total vol` is a non-zero USD value in the **$B** range (total Polymarket volume across active events is >$5B).
- `galaxies` stat shows **`23`** (top-22 tags + merged `Other`).
- The canvas shows multiple **colored glowing clusters** on a dark starfield background (not all-white, not all-black).
- Central blue-white core sprite visible near the origin.

**Why this catches a broken build**
If `events.json` failed to load or the Three.js scene didn't initialize, stats would be `—` and the canvas would stay black. If bloom/sprites were misconfigured, the scene would be all-white (the earlier state we fixed).

---

## Test 2 — Hover shows a live tooltip with real event data

**Steps**
1. Move the cursor onto one of the bright cluster nodes.
2. Observe the tooltip that appears next to the cursor.

**Pass criteria**
- Tooltip contains: a **tag label** (e.g. `POLITICS`), a **title** (non-empty, matches a real event from `data/events.json`), **Volume** `$…`, **24h**, **Top outcome** `%`, and **Ends** date.
- Volume on the tooltip is **`$…M` or `$…B`** (top Polymarket events are in millions+).
- Hovered node's halo brightens and the core scales up (visual affordance).
- Moving cursor off the node hides the tooltip.

**Why this catches a broken build**
Raycasting or data wiring bugs would leave the tooltip empty, showing `—`, or would not trigger at all. Hardcoded strings would not match the real titles.

---

## Test 3 — Click opens the detail panel with a working Polymarket link

**Steps**
1. Click a cluster node.
2. Observe the right-side detail panel.

**Pass criteria**
- Detail panel becomes visible on the right.
- Shows: category tag (colored), event title, icon image, 6 metrics (`Total volume`, `24h volume`, `Liquidity`, `Markets`, `Top outcome`, `Ends`) — none are empty placeholders.
- `Open on Polymarket →` button has `href` starting with `https://polymarket.com/event/` and ending with a real slug (non-empty).
- Closing with the `×` button hides the panel.

**Why this catches a broken build**
If `showDetail` didn't wire data correctly or slug was missing, the link would go to `https://polymarket.com/` instead of a specific event page.

---

## Test 4 — Legend toggle visibly filters the cosmos

**Steps**
1. Click the **"Politics"** row in the left legend (it has 62 events — biggest single category).
2. Observe which nodes remain visible.
3. Click the row again to re-enable.

**Pass criteria**
- On first click: only red-pink (`#ff5a7a`) Politics cluster remains visible; all other colored clusters disappear.
- Legend row for Politics stays active (not muted); all other rows become muted (dimmed).
- On second click: all clusters re-appear.

**Why this catches a broken build**
If the filter logic is broken, clicking a legend item would either do nothing or hide everything.

---

## Test 5 — Search filters to a specific event

**Steps**
1. Type `bitcoin` into the search box at top-right.
2. Observe the canvas.
3. Clear the search.

**Pass criteria**
- Only events whose title or tag contains `bitcoin` (case-insensitive) remain visible (well under 50 of the 500 nodes).
- Clearing the search restores all nodes.

**Why this catches a broken build**
A typo in `applyFilter` that matches the wrong field or doesn't re-evaluate on input would leave all nodes visible or hide all of them.

---

## Test 6 — Camera controls (autorotate + reset)

**Steps**
1. Drag on the canvas to rotate the camera manually.
2. Click the **⟲** (reset) button.
3. Click the **◴** (autorotate) button twice.

**Pass criteria**
- Drag rotates the view — clusters visibly pan across the screen.
- Reset smoothly animates the camera back to the default angle.
- Toggling autorotate stops/starts slow automatic rotation.

---

## Notes

- All six tests will be run as a single continuous screen recording.
- If a step fails, it will be clearly reported with what was expected vs. observed.
- This is not a PR — there is no CI to check.
