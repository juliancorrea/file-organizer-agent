import { readdir, rename, rmdir, lstat, realpath } from 'node:fs/promises';
import { join, parse, sep } from 'node:path';

async function freeName(dir, name) {
  const { name: base, ext } = parse(name);
  for (let i = 0; ; i++) {
    const candidate = i ? `${base} (${i})${ext}` : name;
    try { await lstat(join(dir, candidate)); } catch { return candidate; }
  }
}

// Deterministic step 1+2: move every file to the root, then delete emptied subdirs.
// Hidden entries and symlinks are left untouched.
export async function flatten(root, log, exclude = []) {
  root = await realpath(root);
  const dirs = [];
  let moved = 0;
  async function walk(dir) {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.isSymbolicLink()) continue;
      const full = join(dir, e.name);
      if (exclude.some(ex => full === ex || full.startsWith(ex + sep))) continue;
      if (e.isDirectory()) { dirs.push(full); await walk(full); }
      else if (e.isFile() && dir !== root) {
        await rename(full, join(root, await freeName(root, e.name)));
        moved++;
      }
    }
  }
  await walk(root);
  log(`Moved ${moved} file(s) to the root`);
  let removed = 0;
  for (const d of dirs.reverse()) {
    try { await rmdir(d); removed++; } catch { /* not empty (hidden files): keep */ }
  }
  log(`Removed ${removed} empty subdirector${removed === 1 ? 'y' : 'ies'}`);
}
