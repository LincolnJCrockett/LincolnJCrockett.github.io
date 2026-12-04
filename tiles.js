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
const SVG_NS = "http://www.w3.org/2000/svg";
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

function lighten(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c) => Math.round(c + (255 - c) * amount);
  return `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}

const lerp = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
const key = (p) => `${Math.round(p.x * 10)},${Math.round(p.y * 10)}`;

// Build Penrose rhombs covering a circle of the given radius around (cx, cy),
// with rhomb edges `edge` pixels long, and the whole pattern rotated by `angle`.
function penroseRhombs(cx, cy, radius, edge, angle = 0) {
  // Starting wheel of 10 triangles. kind 0 = half of a thin rhomb, 1 = half of a thick rhomb.
  // Each subdivision shrinks tiles by the golden ratio. Pick enough steps to reach
  // the target size, then grow the starting wheel so edges come out exactly `edge`.
  const steps = Math.max(1, Math.ceil(Math.log(radius / edge) / Math.log(PHI)));
  radius = edge * Math.pow(PHI, steps);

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
    for (const { kind, a, b, c } of tris) {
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
  for (const t of tris) {
    const k = [key(t.b), key(t.c)].sort().join("|");
    const other = byBase.get(k);
    if (other) {
      other.points = [t.a, t.b, other.a, t.c];
    } else {
      byBase.set(k, { a: t.a, points: [t.a, t.b, t.c] });
    }
  }
  return [...byBase.values()];
}

function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Find which tiles share an edge with each other.
function findNeighbors(tiles) {
  const edges = new Map();
  tiles.forEach((tile, i) => {
    tile.neighbors = [];
    const pts = tile.points;
    pts.forEach((p, j) => {
      const k = [key(p), key(pts[(j + 1) % pts.length])].sort().join("|");
      if (!edges.has(k)) edges.set(k, []);
      edges.get(k).push(i);
    });
  });
  for (const shared of edges.values()) {
    if (shared.length === 2) {
      tiles[shared[0]].neighbors.push(shared[1]);
      tiles[shared[1]].neighbors.push(shared[0]);
    }
  }
}

// One attempt at coloring every tile with no matching neighbors. Always colors
// the most-constrained tile next, and backs up to try another color when stuck.
// Gives up (returns false) after too many steps, so a fresh random try can start.
function tryColoring(tiles, maxSteps) {
  const n = tiles.length;
  const color = new Array(n).fill(-1);
  let steps = 0;

  const usedAround = (i) => {
    const used = new Set();
    for (const j of tiles[i].neighbors) if (color[j] >= 0) used.add(color[j]);
    return used;
  };

  function pickNext() {
    let best = -1, bestUsed = -1, bestDegree = -1;
    for (let i = 0; i < n; i++) {
      if (color[i] >= 0) continue;
      const used = usedAround(i).size;
      const degree = tiles[i].neighbors.length;
      if (used > bestUsed || (used === bestUsed && degree > bestDegree)) {
        best = i; bestUsed = used; bestDegree = degree;
      }
    }
    return best;
  }

  function solve(remaining) {
    if (remaining === 0) return true;
    if (++steps > maxSteps) return false;
    const i = pickNext();
    const used = usedAround(i);
    for (const c of shuffled(COLORS.keys())) {
      if (used.has(c)) continue;
      color[i] = c;
      if (solve(remaining - 1)) return true;
      if (steps > maxSteps) return false;
    }
    color[i] = -1;
    return false;
  }

  if (!solve(n)) return false;
  tiles.forEach((tile, i) => (tile.color = COLORS[color[i]]));
  return true;
}

function colorTiles(tiles) {
  findNeighbors(tiles);
  // Visit tiles in a random order so each page load gets different colors.
  const order = shuffled(tiles);
  order.forEach((t) => (t.neighbors = t.neighbors.map((j) => order.indexOf(tiles[j]))));
  for (let attempt = 0; attempt < 100; attempt++) {
    if (tryColoring(order, 2000)) return;
  }
  // Fallback (should never be needed): allow a rare matching pair.
  for (const tile of order) {
    const used = tile.neighbors.map((j) => order[j].color);
    tile.color = COLORS.find((c) => !used.includes(c)) || COLORS[0];
  }
}

// ---------------------------------------------------------------------------
// Drawing and shuffling
//
// Every tile is one of 6 kinds: thick or thin rhomb, in one of 3 colors.
// Each tile is drawn as a standard rhomb centered at (0, 0) and then moved into
// place with a CSS transform (slide + rotate). That lets a shuffle animate each
// tile sliding and turning into a spot of the same kind in the new pattern.

const MOVE_MS = 1400; // length of the shuffle animation (keep in sync with style.css)
const MAX_DELAY_MS = 250; // tiles start moving at slightly different times
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let boards = []; // [{ el, svg, x0, tiles: [{ poly, kind, x, y, angle }] }]

// Describe a tile by its kind, center, and rotation.
function placeTile(tile) {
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
    x: (p0.x + p1.x + p2.x + p3.x) / 4,
    y: (p0.y + p1.y + p2.y + p3.y) / 4,
    angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
  };
}

function transformFor(x, y, angle, scale = 1) {
  return `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${angle.toFixed(2)}deg) scale(${scale})`;
}

function makePoly(spot) {
  const poly = document.createElementNS(SVG_NS, "polygon");
  const L = (spot.long / 2).toFixed(2);
  const S = (spot.short / 2).toFixed(2);
  poly.setAttribute("points", `${L},0 0,${S} -${L},0 0,-${S}`);
  poly.setAttribute("class", "tile");
  poly.style.setProperty("--tile-color", spot.color);
  poly.style.setProperty("--tile-light", lighten(spot.color, LIGHTEN));
  return poly;
}

// Build a fresh random pattern: board sizes plus the tile spots in each board.
function newLayout() {
  const boardWidth = boardWidthForWindow();
  root.style.setProperty("--board-width", `${boardWidth}px`);

  const width = root.clientWidth;
  const height = window.innerHeight;
  const edge = window.innerWidth <= 700 ? 22 : 66; // tile edge length in pixels
  // A random center and rotation give a different part of the
  // (never-repeating) Penrose pattern every time.
  const cx = width * (Math.random() * 2 - 0.5);
  const cy = height * (Math.random() * 2 - 0.5);
  const angle = Math.random() * 2 * Math.PI;
  const farthestCorner = Math.max(Math.hypot(cx, cy), Math.hypot(width - cx, cy), Math.hypot(cx, height - cy), Math.hypot(width - cx, height - cy));
  const radius = (farthestCorner / Math.cos(Math.PI / 10)) * 1.05;

  const areas = [
    { el: document.querySelector(".board-left"), x0: 0 },
    { el: document.querySelector(".board-right"), x0: width - boardWidth },
  ];

  // Keep only whole rhombs that show up in one of the boards.
  const inBoard = (tile, x0) => {
    const xs = tile.points.map((p) => p.x);
    const ys = tile.points.map((p) => p.y);
    return Math.max(...xs) >= x0 && Math.min(...xs) <= x0 + boardWidth && Math.max(...ys) >= 0 && Math.min(...ys) <= height;
  };
  const tiles = penroseRhombs(cx, cy, radius, edge, angle).filter(
    (t) => t.points.length === 4 && areas.some((a) => inBoard(t, a.x0))
  );
  colorTiles(tiles);

  return areas.map((area) => ({
    ...area,
    viewBox: `${area.x0} 0 ${boardWidth} ${height}`,
    spots: tiles.filter((t) => inBoard(t, area.x0)).map(placeTile),
  }));
}

// Draw a new pattern right away, with no animation (page load and resizing).
function drawBoards() {
  boards = newLayout().map((layout) => {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", layout.viewBox);
    svg.setAttribute("preserveAspectRatio", "none");
    const tiles = layout.spots.map((spot) => {
      const poly = makePoly(spot);
      poly.style.transform = transformFor(spot.x, spot.y, spot.angle);
      svg.appendChild(poly);
      return { poly, kind: spot.kind, x: spot.x, y: spot.y, angle: spot.angle };
    });
    layout.el.replaceChildren(svg);
    return { el: layout.el, svg, x0: layout.x0, tiles };
  });
}

// Animate to a new pattern: each tile slides and turns into a random spot of
// the same kind. Spots left over grow in place; tiles left over shrink away.
function shuffleBoards() {
  if (reduceMotion.matches) return drawBoards();
  const layouts = newLayout();

  boards.forEach((board, b) => {
    const layout = layouts[b];
    board.svg.setAttribute("viewBox", layout.viewBox);

    // Group current tiles by kind, in random order.
    const pool = new Map();
    for (const tile of shuffled(board.tiles)) {
      if (!pool.has(tile.kind)) pool.set(tile.kind, []);
      pool.get(tile.kind).push(tile);
    }

    const next = [];
    for (const spot of layout.spots) {
      const delay = `${Math.round(Math.random() * MAX_DELAY_MS)}ms`;
      const tile = pool.get(spot.kind)?.pop();
      if (tile) {
        // Rhombs look the same turned by 180 degrees, so pick the matching angle
        // closest to the current one, then add a half turn for a visible spin.
        const turns = Math.round((tile.angle - spot.angle) / 180);
        const angle = spot.angle + 180 * turns + (Math.random() < 0.5 ? 180 : -180);
        tile.poly.style.setProperty("--move-delay", delay);
        tile.poly.style.transform = transformFor(spot.x, spot.y, angle);
        next.push({ ...tile, x: spot.x, y: spot.y, angle });
      } else {
        // No spare tile of this kind: grow a new one in place.
        const poly = makePoly(spot);
        poly.style.setProperty("--move-delay", delay);
        poly.style.transform = transformFor(spot.x, spot.y, spot.angle - 90, 0);
        board.svg.appendChild(poly);
        poly.getBoundingClientRect(); // apply the starting size before animating
        poly.style.transform = transformFor(spot.x, spot.y, spot.angle);
        next.push({ poly, kind: spot.kind, x: spot.x, y: spot.y, angle: spot.angle });
      }
    }

    // Tiles with no spot in the new pattern shrink away, then are removed.
    for (const leftovers of pool.values()) {
      for (const tile of leftovers) {
        tile.poly.classList.add("leaving");
        tile.poly.style.transform = transformFor(tile.x, tile.y, tile.angle + 90, 0);
        setTimeout(() => tile.poly.remove(), MOVE_MS + MAX_DELAY_MS + 50);
      }
    }

    board.tiles = next;
  });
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
