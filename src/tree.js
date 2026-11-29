/**
 * Build a folder tree from a flat list of file paths, with totals per folder.
 */
import { detectLanguage } from './languages.js';

/**
 * @typedef {object} TreeNode
 * @property {string} name
 * @property {string} path - "" for the root
 * @property {boolean} isDir
 * @property {number} size - bytes (sum of descendants for folders)
 * @property {number} fileCount - 1 for a file
 * @property {number} depth - 0 for the root, 1 for top-level entries
 * @property {string} [language] - files only
 * @property {TreeNode[]} children - sorted by size, largest first
 * @property {TreeNode|null} parent
 */

/**
 * @param {[string, number][]} files - [path, sizeInBytes] pairs
 * @returns {{ root: TreeNode, folderCount: number, fileCount: number, totalSize: number }}
 */
export function buildTree(files) {
  const root = makeNode('', '', true, 0, null);
  const folders = new Map([['', root]]);

  for (const [path, size] of files) {
    const parts = path.split('/');
    let parent = root;
    let prefix = '';
    for (let i = 0; i < parts.length - 1; i++) {
      prefix = prefix ? `${prefix}/${parts[i]}` : parts[i];
      let folder = folders.get(prefix);
      if (!folder) {
        folder = makeNode(parts[i], prefix, true, i + 1, parent);
        parent.children.push(folder);
        folders.set(prefix, folder);
      }
      parent = folder;
    }
    const file = makeNode(parts.at(-1), path, false, parts.length, parent);
    file.size = Math.max(0, Number(size) || 0);
    file.fileCount = 1;
    file.language = detectLanguage(path);
    parent.children.push(file);
  }

  aggregate(root);
  return { root, folderCount: folders.size - 1, fileCount: root.fileCount, totalSize: root.size };
}

function makeNode(name, path, isDir, depth, parent) {
  return { name, path, isDir, size: 0, fileCount: 0, depth, children: [], parent };
}

/** Post-order walk: folder totals, then children sorted largest first (the treemap expects that). */
function aggregate(node) {
  if (!node.isDir) return;
  let size = 0;
  let count = 0;
  for (const child of node.children) {
    aggregate(child);
    size += child.size;
    count += child.fileCount;
  }
  node.size = size;
  node.fileCount = count;
  node.children.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
}

/**
 * Bytes per language, largest first.
 * @param {TreeNode} root
 * @returns {{ language: string, size: number, files: number }[]}
 */
export function languageBreakdown(root) {
  const totals = new Map();
  walkFiles(root, (file) => {
    const entry = totals.get(file.language) || { language: file.language, size: 0, files: 0 };
    entry.size += file.size;
    entry.files += 1;
    totals.set(file.language, entry);
  });
  return [...totals.values()].sort((a, b) => b.size - a.size);
}

/**
 * The n largest files.
 * @param {TreeNode} root
 * @param {number} n
 * @returns {TreeNode[]}
 */
export function largestFiles(root, n) {
  const all = [];
  walkFiles(root, (file) => all.push(file));
  return all.sort((a, b) => b.size - a.size).slice(0, n);
}

/** Visit every file under a node, without recursion (deep trees cannot overflow the stack). */
export function walkFiles(node, visit) {
  const stack = [node];
  while (stack.length) {
    const current = stack.pop();
    if (current.isDir) stack.push(...current.children);
    else visit(current);
  }
}
