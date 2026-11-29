/**
 * City layout: a nested squarified treemap.
 *
 * Squarified treemap (Bruls, Huizing & van Wijk, 2000): split a rectangle into tiles whose
 * areas match the given weights while keeping every tile as close to a square as possible.
 * Square tiles matter here: they become building footprints, and a 1 × 400 sliver
 * would be an unreadable wall.
 */

/**
 * @typedef {{ x: number, y: number, w: number, h: number }} Rect
 */

/**
 * Split `rect` into tiles with areas proportional to `weights`.
 * Expects weights sorted largest first (gives the best aspect ratios).
 * @param {number[]} weights - non-negative numbers
 * @param {Rect} rect
 * @returns {Rect[]} one tile per weight, same order
 */
export function squarify(weights, rect) {
  const total = weights.reduce((sum, w) => sum + w, 0);
  const result = new Array(weights.length);
  if (total <= 0 || rect.w <= 0 || rect.h <= 0) {
    for (let i = 0; i < weights.length; i++) result[i] = { x: rect.x, y: rect.y, w: 0, h: 0 };
    return result;
  }

  const scale = (rect.w * rect.h) / total;
  const areas = weights.map((w) => w * scale);
  let { x, y, w, h } = rect;
  let start = 0;

  while (start < areas.length) {
    const side = Math.min(w, h);
    // Grow the row while adding the next tile improves the worst aspect ratio.
    let end = start + 1;
    let rowSum = areas[start];
    let best = worstRatio(areas, start, end, rowSum, side);
    while (end < areas.length) {
      const nextSum = rowSum + areas[end];
      const next = worstRatio(areas, start, end + 1, nextSum, side);
      if (next > best) break;
      best = next;
      rowSum = nextSum;
      end += 1;
    }

    // Lay the row along the short side, then shrink the free rectangle.
    if (w >= h) {
      const columnWidth = h > 0 ? rowSum / h : 0;
      let cy = y;
      for (let i = start; i < end; i++) {
        const tileHeight = columnWidth > 0 ? areas[i] / columnWidth : 0;
        result[i] = { x, y: cy, w: columnWidth, h: tileHeight };
        cy += tileHeight;
      }
      x += columnWidth;
      w -= columnWidth;
    } else {
      const rowHeight = w > 0 ? rowSum / w : 0;
      let cx = x;
      for (let i = start; i < end; i++) {
        const tileWidth = rowHeight > 0 ? areas[i] / rowHeight : 0;
        result[i] = { x: cx, y, w: tileWidth, h: rowHeight };
        cx += tileWidth;
      }
      y += rowHeight;
      h -= rowHeight;
    }
    start = end;
  }
  return result;
}

/** Worst (largest) aspect ratio of tiles start..end-1 laid along a side of length `side`. */
function worstRatio(areas, start, end, sum, side) {
  if (sum <= 0) return Infinity;
  let max = 0;
  let min = Infinity;
  for (let i = start; i < end; i++) {
    if (areas[i] > max) max = areas[i];
    if (areas[i] < min) min = areas[i];
  }
  if (min <= 0) return Infinity;
  const side2 = side * side;
  const sum2 = sum * sum;
  return Math.max((side2 * max) / sum2, sum2 / (side2 * min));
}

/**
 * Footprint weight of a file. Square root of the size: big files still dominate,
 * but one 5 MB fixture cannot swallow the whole city.
 */
export function fileWeight(size) {
  return Math.sqrt(size) + 4;
}

/**
 * Margin inside a folder's tile. It forms the street around the district, so the renderer
 * uses the same formula to drive traffic along it.
 * @param {number} w - tile width
 * @param {number} d - tile depth
 */
export function districtPadding(w, d) {
  return Math.min(2.2, Math.min(w, d) * 0.05);
}

/**
 * Lay out a whole tree as districts (folders) and buildings (files).
 * @param {import('./tree.js').TreeNode} root
 * @param {number} citySize - width and depth of the city in world units
 * @returns {{
 *   districts: { node: object, x: number, z: number, w: number, d: number, depth: number }[],
 *   buildings: { node: object, x: number, z: number, w: number, d: number, depth: number }[],
 *   hidden: number
 * }} x/z are centers, centered on the origin; `hidden` counts files too small to draw
 */
export function layoutCity(root, citySize) {
  const districts = [];
  const buildings = [];
  let hidden = 0;
  const weights = new Map();

  // Folder weight = sum of its files' weights (computed iteratively, deepest first).
  const order = [];
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    order.push(node);
    if (node.isDir) stack.push(...node.children);
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const node = order[i];
    weights.set(node, node.isDir ? node.children.reduce((s, c) => s + weights.get(c), 0) : fileWeight(node.size));
  }

  const half = citySize / 2;
  const place = (node, rect) => {
    if (!node.isDir) {
      // A street-like gap around each building.
      const gap = Math.min(0.35, Math.min(rect.w, rect.h) * 0.14);
      const w = rect.w - gap * 2;
      const d = rect.h - gap * 2;
      if (w < 0.05 || d < 0.05) { hidden += 1; return; }
      buildings.push({ node, x: rect.x + rect.w / 2 - half, z: rect.y + rect.h / 2 - half, w, d, depth: node.depth });
      return;
    }
    if (node.depth > 0) {
      districts.push({ node, x: rect.x + rect.w / 2 - half, z: rect.y + rect.h / 2 - half, w: rect.w, d: rect.h, depth: node.depth });
    }
    // Folders get a margin so nested districts read as terraces.
    const pad = node.depth === 0 ? 0 : districtPadding(rect.w, rect.h);
    const inner = { x: rect.x + pad, y: rect.y + pad, w: rect.w - pad * 2, h: rect.h - pad * 2 };
    if (inner.w <= 0.05 || inner.h <= 0.05) { hidden += node.fileCount; return; }
    const children = node.children.filter((c) => weights.get(c) > 0);
    const tiles = squarify(children.map((c) => weights.get(c)), inner);
    children.forEach((child, i) => place(child, tiles[i]));
  };

  place(root, { x: 0, y: 0, w: citySize, h: citySize });
  return { districts, buildings, hidden };
}
