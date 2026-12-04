// Fills the left and right side boards with a Penrose tiling (P3 rhombs)
// using just three colors, so that tiles sharing an edge never match.
// (Every Penrose rhomb tiling can be 3-colored this way: Sibley & Wagon, 2000.)
//
// The tiling is built by repeatedly subdividing a wheel of "Robinson triangles"
// placed at a random spot and angle; pairs of triangles that share a base form each rhomb.
// One tiling spans the whole window, and each side board shows its own slice.
// The shuffle button animates the tiles into a brand-new pattern.

const COLORS = ["#C65651", "#58AA4B", "#4C7FBA"]; // red, green, blue
const LIGHTEN = 0.45; // how much lighter a tile gets on hover (0 = none, 1 = white)
const PHI = (1 + Math.sqrt(5)) / 2;
const root = document.documentElement;

function cssNumber(name) {
  return parseFloat(getComputedStyle(root).getPropertyValue(name));
}

// Share of the empty space beside the content that the tiles fill (1 = all of it).
const BOARD_FILL = 0.75;

// Width of each tiled side area, in pixels.
function boardWidthForWindow() {
  if (window.innerWidth <= 700) return 24; // phones: one thin strip
  const content = cssNumber("--max-width");
  const sideSpace = (root.clientWidth - content) / 2;
  return Math.max(24, Math.round(sideSpace * BOARD_FILL));
}

// Tile edge length, and the space between neighboring tiles, in pixels.
const tileEdge = () => (window.innerWidth <= 700 ? 22 : 66);
const tileGap = () => (window.innerWidth <= 700 ? 2 : 4);

function lighten(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c) => Math.round(c + (255 - c) * amount);
  return `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}

function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const lerp = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
const key = (p) => `${Math.round(p.x * 10)},${Math.round(p.y * 10)}`;

// ---------------------------------------------------------------------------
// Building the tiling

// Build the Penrose rhombs inside the given rectangles ({ left, right, top, bottom }).
// The pattern is a wheel centered at (cx, cy), rotated by `angle`, big enough to
// reach `radius`, with rhomb edges `edge` pixels long.
function penroseRhombs(cx, cy, radius, edge, angle, rects) {
  // Each subdivision shrinks tiles by the golden ratio. Pick enough steps to reach
  // the target size, then grow the starting wheel so edges come out exactly `edge`.
  const steps = Math.max(1, Math.ceil(Math.log(radius / edge) / Math.log(PHI)));
  radius = edge * Math.pow(PHI, steps);

  // Only keep subdividing triangles near the rectangles; the rest are never seen.
  // The margin keeps both halves of every rhomb that touches a rectangle.
  const margin = 2 * edge;
  const nearRects = ({ a, b, c }) => {
    const left = Math.min(a.x, b.x, c.x), right = Math.max(a.x, b.x, c.x);
    const top = Math.min(a.y, b.y, c.y), bottom = Math.max(a.y, b.y, c.y);
    return rects.some((r) => right >= r.left - margin && left <= r.right + margin && bottom >= r.top - margin && top <= r.bottom + margin);
  };

  // Starting wheel of 10 triangles. kind 0 = half of a thin rhomb, 1 = half of a thick rhomb.
  let tris = [];
  for (let i = 0; i < 10; i++) {
    const t1 = angle + ((2 * i - 1) * Math.PI) / 10;
    const t2 = angle + ((2 * i + 1) * Math.PI) / 10;
    let b = { x: cx + radius * Math.cos(t1), y: cy + radius * Math.sin(t1) };
    let c = { x: cx + radius * Math.cos(t2), y: cy + radius * Math.sin(t2) };
    if (i % 2 === 0) [b, c] = [c, b];
    tris.push({ kind: 0, a: { x: cx, y: cy }, b, c });
  }

  for (let s = 0; s < steps; s++) {
    const next = [];
    for (const t of tris) {
      if (!nearRects(t)) continue;
      const { kind, a, b, c } = t;
      if (kind === 0) {
        const p = lerp(a, b, 1 / PHI);
        next.push({ kind: 0, a: c, b: p, c: b }, { kind: 1, a: p, b: c, c: a });
      } else {
        const q = lerp(b, a, 1 / PHI);
        const r = lerp(b, c, 1 / PHI);
        next.push({ kind: 1, a: r, b: c, c: a }, { kind: 1, a: q, b: r, c: b }, { kind: 0, a: r, b: q, c: a });
      }
    }
    tris = next;
  }

  // Join the two triangles that share each base (b–c) into one rhomb.
  const byBase = new Map();
  const rhombs = [];
  for (const t of tris) {
    const k = [key(t.b), key(t.c)].sort().join("|");
    const other = byBase.get(k);
    if (other) {
      rhombs.push({ points: [t.a, t.b, other.a, t.c] });
      byBase.delete(k);
    } else {
      byBase.set(k, t);
    }
  }
  return rhombs;
}

// ---------------------------------------------------------------------------
// Three-coloring

// Find which tiles share an edge with each other.
function findNeighbors(tiles) {
  const edges = new Map();
  tiles.forEach((tile, i) => {
    tile.neighbors = [];
    const pts = tile.points;
    pts.forEach((p, j) => {
      const k = [key(p), key(pts[(j + 1) % pts.length])].sort().join("|");
      const other = edges.get(k);
      if (other === undefined) {
        edges.set(k, i);
      } else {
        tiles[other].neighbors.push(i);
        tile.neighbors.push(other);
      }
    });
  });
}

// One attempt at giving every tile one of 3 colors with no matching neighbors.
// Always colors the most-constrained tile next and backs up when stuck.
// Gives up (returns null) after `maxSteps`, so a fresh random try can start;
// short random restarts finish far more reliably than one long search.
function tryColoring(neighbors, maxSteps) {
  const n = neighbors.length;
  const color = new Int8Array(n).fill(-1);
  const seen = new Uint8Array(n * 3); // seen[3i + c]: neighbors of tile i with color c
  const tieBreak = Float64Array.from({ length: n }, Math.random);
  let steps = 0;

  const options = (i) => 3 - (seen[3 * i] > 0) - (seen[3 * i + 1] > 0) - (seen[3 * i + 2] > 0);

  function pickNext() {
    let best = -1, bestOptions = 4, bestScore = -1;
    for (let i = 0; i < n; i++) {
      if (color[i] >= 0) continue;
      const o = options(i);
      const score = neighbors[i].length + tieBreak[i];
      if (o < bestOptions || (o === bestOptions && score > bestScore)) {
        best = i; bestOptions = o; bestScore = score;
        if (o === 0) break; // dead end: no need to look further
      }
    }
    return best;
  }

  function setColor(i, c, delta) {
    color[i] = delta > 0 ? c : -1;
    for (const j of neighbors[i]) seen[3 * j + c] += delta;
  }

  function solve(remaining) {
    if (remaining === 0) return true;
    if (++steps > maxSteps) return false;
    const i = pickNext();
    for (const c of shuffled([0, 1, 2])) {
      if (seen[3 * i + c]) continue;
      setColor(i, c, 1);
      if (solve(remaining - 1)) return true;
      setColor(i, c, -1);
      if (steps > maxSteps) return false;
    }
    return false;
  }

  return solve(n) ? color : null;
}

function colorTiles(tiles) {
  findNeighbors(tiles);
  const neighbors = tiles.map((t) => t.neighbors);
  for (let attempt = 0; attempt < 200; attempt++) {
    const color = tryColoring(neighbors, 3 * tiles.length);
    if (color) {
      tiles.forEach((tile, i) => (tile.color = COLORS[color[i]]));
      return;
    }
  }
  // Fallback (never needed in testing): allow a rare matching pair.
  for (const tile of tiles) {
    const used = tile.neighbors.map((j) => tiles[j].color);
    tile.color = COLORS.find((c) => !used.includes(c)) || COLORS[0];
  }
}

// ---------------------------------------------------------------------------
// Drawing and shuffling
//
// Every tile is one of 6 kinds: thick or thin rhomb, in one of 3 colors.
// Each tile is an SVG rhomb centered at (0, 0) and moved into place with a CSS
// transform (slide + rotate). That lets a shuffle animate each tile sliding and
// turning into a spot of the same kind in the new pattern.

const SVG_NS = "http://www.w3.org/2000/svg";
const MOVE_MS = 1400; // length of the shuffle animation (keep in sync with style.css)
const MAX_DELAY_MS = 250; // tiles start moving at slightly different times
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let boards = []; // [{ el, svg, side, width, height, tiles: [{ el, kind, x, y, angle }] }]

// Describe a tile by its kind, center (relative to its board), and rotation.
function placeTile(tile, x0) {
  const [p0, p1, p2, p3] = tile.points;
  const d1 = Math.hypot(p2.x - p0.x, p2.y - p0.y);
  const d2 = Math.hypot(p3.x - p1.x, p3.y - p1.y);
  const [long, short, a, b] = d1 >= d2 ? [d1, d2, p0, p2] : [d2, d1, p1, p3];
  const shape = long / short > 2 ? "thin" : "thick";
  return {
    color: tile.color,
    kind: `${shape} ${tile.color}`,
    long,
    short,
    x: (p0.x + p1.x + p2.x + p3.x) / 4 - x0,
    y: (p0.y + p1.y + p2.y + p3.y) / 4,
    angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
  };
}

function transformFor(x, y, angle) {
  return `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${angle.toFixed(2)}deg)`;
}

function makeTile(spot) {
  const el = document.createElementNS(SVG_NS, "polygon");
  // Shrink the rhomb so each side moves in by half the gap; the background
  // shows through as the space between tiles.
  const side = Math.hypot(spot.long, spot.short) / 2;
  const height = (spot.long * spot.short) / (2 * side); // distance between opposite sides
  const shrink = Math.max(0, 1 - tileGap() / height);
  const L = ((spot.long / 2) * shrink).toFixed(2);
  const S = ((spot.short / 2) * shrink).toFixed(2);
  el.setAttribute("points", `${L},0 0,${S} -${L},0 0,-${S}`);
  el.setAttribute("class", "tile");
  el.style.setProperty("--tile-color", spot.color);
  el.style.setProperty("--tile-light", lighten(spot.color, LIGHTEN));
  return el;
}

// A point just off the screen, out the nearest edge that isn't next to the
// page content (outer side, top, or bottom), so tiles can fly in and out.
function offscreenPoint(board, x, y) {
  const beyond = 2 * tileEdge() + Math.random() * 60;
  const outer = board.side === "left" ? x : board.width - x;
  const exits = [
    { d: outer, x: board.side === "left" ? -beyond : board.width + beyond, y },
    { d: y, x, y: -beyond },
    { d: board.height - y, x, y: board.height + beyond },
  ];
  const exit = exits.reduce((a, b) => (b.d < a.d ? b : a));
  // A little sideways drift so tiles don't all travel in straight lines.
  const drift = (Math.random() - 0.5) * 120;
  return exit.y === y ? { x: exit.x, y: y + drift } : { x: x + drift, y: exit.y };
}

// Build a fresh random pattern: board sizes plus the tile spots in each board.
function newLayout() {
  const boardWidth = boardWidthForWindow();
  root.style.setProperty("--board-width", `${boardWidth}px`);

  const width = root.clientWidth;
  const height = window.innerHeight;
  const edge = tileEdge();
  // A random center and rotation give a different part of the
  // (never-repeating) Penrose pattern every time.
  const cx = width * (Math.random() * 2 - 0.5);
  const cy = height * (Math.random() * 2 - 0.5);
  const angle = Math.random() * 2 * Math.PI;
  const farthestCorner = Math.max(Math.hypot(cx, cy), Math.hypot(width - cx, cy), Math.hypot(cx, height - cy), Math.hypot(width - cx, height - cy));
  const radius = (farthestCorner / Math.cos(Math.PI / 10)) * 1.05;

  const areas = [
    { el: document.querySelector(".board-left"), side: "left", x0: 0 },
    { el: document.querySelector(".board-right"), side: "right", x0: width - boardWidth },
  ].map((a) => ({ ...a, left: a.x0, right: a.x0 + boardWidth, top: 0, bottom: height }));

  // Keep only rhombs that show up in one of the boards.
  const inArea = (tile, r) => {
    const xs = tile.points.map((p) => p.x);
    const ys = tile.points.map((p) => p.y);
    return Math.max(...xs) >= r.left && Math.min(...xs) <= r.right && Math.max(...ys) >= r.top && Math.min(...ys) <= r.bottom;
  };
  const tiles = penroseRhombs(cx, cy, radius, edge, angle, areas).filter((t) => areas.some((a) => inArea(t, a)));
  colorTiles(tiles);

  return areas.map((area) => ({
    el: area.el,
    side: area.side,
    width: boardWidth,
    height,
    spots: tiles.filter((t) => inArea(t, area)).map((t) => placeTile(t, area.x0)),
  }));
}

// Draw a new pattern right away, with no animation (page load and resizing).
function drawBoards() {
  boards = newLayout().map((layout) => {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${layout.width} ${layout.height}`);
    svg.setAttribute("preserveAspectRatio", "none");
    const tiles = layout.spots.map((spot) => {
      const el = makeTile(spot);
      el.style.transform = transformFor(spot.x, spot.y, spot.angle);
      svg.appendChild(el);
      return { el, kind: spot.kind, x: spot.x, y: spot.y, angle: spot.angle };
    });
    layout.el.replaceChildren(svg);
    return { el: layout.el, svg, side: layout.side, width: layout.width, height: layout.height, tiles };
  });
}

// Animate to a new pattern: each tile slides and turns into a random spot of
// the same kind. Extra tiles fly off the screen, and spots with no matching
// tile are filled by new tiles flying in from off the screen.
function shuffleBoards() {
  if (reduceMotion.matches) return drawBoards();
  const layouts = newLayout();
  const arriving = [];
  const spin = () => (Math.random() < 0.5 ? 180 : -180);

  boards.forEach((board, b) => {
    // Group current tiles by kind, in random order.
    const pool = new Map();
    for (const tile of shuffled(board.tiles)) {
      if (!pool.has(tile.kind)) pool.set(tile.kind, []);
      pool.get(tile.kind).push(tile);
    }

    const next = [];
    for (const spot of layouts[b].spots) {
      const delay = `${Math.round(Math.random() * MAX_DELAY_MS)}ms`;
      const tile = pool.get(spot.kind)?.pop();
      if (tile) {
        // Rhombs look the same turned by 180 degrees, so pick the matching angle
        // closest to the current one, then add a half turn for a visible spin.
        const turns = Math.round((tile.angle - spot.angle) / 180);
        const angle = spot.angle + 180 * turns + spin();
        tile.el.style.setProperty("--move-delay", delay);
        tile.el.style.transform = transformFor(spot.x, spot.y, angle);
        next.push({ ...tile, x: spot.x, y: spot.y, angle });
      } else {
        // No spare tile of this kind: a new one flies in from off the screen.
        const el = makeTile(spot);
        const start = offscreenPoint(board, spot.x, spot.y);
        el.style.setProperty("--move-delay", delay);
        el.style.transform = transformFor(start.x, start.y, spot.angle + spin());
        board.svg.appendChild(el);
        arriving.push({ el, spot });
        next.push({ el, kind: spot.kind, x: spot.x, y: spot.y, angle: spot.angle });
      }
    }

    // Tiles with no spot in the new pattern fly off the screen, then are removed.
    for (const leftovers of pool.values()) {
      for (const tile of leftovers) {
        const end = offscreenPoint(board, tile.x, tile.y);
        tile.el.classList.add("leaving");
        tile.el.style.setProperty("--move-delay", `${Math.round(Math.random() * MAX_DELAY_MS)}ms`);
        tile.el.style.transform = transformFor(end.x, end.y, tile.angle + spin());
        setTimeout(() => tile.el.remove(), MOVE_MS + MAX_DELAY_MS + 50);
      }
    }

    board.tiles = next;
  });

  // Send the new tiles on their way on the next frame, after their starting
  // spots have been drawn (one batch, instead of a layout per tile).
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      for (const { el, spot } of arriving) el.style.transform = transformFor(spot.x, spot.y, spot.angle);
    })
  );
}

drawBoards();

const shuffleButton = document.querySelector(".shuffle-button");
if (shuffleButton) {
  shuffleButton.addEventListener("click", () => {
    shuffleBoards();
    // Spin the icon once per click.
    shuffleButton.classList.remove("spinning");
    void shuffleButton.offsetWidth;
    shuffleButton.classList.add("spinning");
  });
}

// Redraw after the window stops resizing.
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(drawBoards, 150);
});
