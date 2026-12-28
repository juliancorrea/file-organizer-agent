import { lstat, realpath, readdir, readFile, mkdir, rmdir, link, unlink } from 'node:fs/promises';
import { isAbsolute, join, resolve, relative, sep, basename } from 'node:path';
import { isBlockedName, isConfidential, redactApiKeys } from './guardrails.mjs';

export const CONFIDENTIAL_DIR = 'Confidential';

// Application-level scope for an app-owned demo directory. This is not OS
// isolation: no other process should concurrently replace directory entries.
export async function fileTools(directory, activity = () => {}, exclude = [], { onCreateDirectory = () => {} } = {}) {
  const root = await realpath(directory);
  const excluded = path => exclude.some(ex => path === ex || path.startsWith(ex + sep));
  if (!(await lstat(root)).isDirectory()) throw Error('Expected a directory');
  async function scoped(value, { missingLeaf = false } = {}) {
    if (typeof value !== 'string' || !value || value.includes('\0') ||
        isAbsolute(value) || /^[A-Za-z]:/.test(value) || value.includes('\\') ||
        value.split('/').some(part => part === '..' || part === ''))
      throw Error('Use a relative path inside the demo directory');
    const path = resolve(root, value);
    const rel = relative(root, path);
    if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw Error('Outside demo directory');
    if (excluded(path)) throw Error('This path is excluded from organizing');
    const parts = rel ? rel.split(sep) : [];
    let current = root;
    for (let i = 0; i < parts.length; i++) {
      current = join(current, parts[i]);
      try {
        const stat = await lstat(current);
        if (stat.isSymbolicLink()) throw Error('Symlinks are not allowed');
        if (i < parts.length - 1 && !stat.isDirectory()) throw Error('Parent is not a directory');
      } catch (error) {
        if (error.code === 'ENOENT' && missingLeaf && i === parts.length - 1) return path;
        throw error;
      }
    }
    return path;
  }
  const schema = properties => ({ type: 'object', properties,
    required: Object.keys(properties), additionalProperties: false });
  const string = { type: 'string' };
  const tool = (name, description, inputSchema, execute) => ({ description, inputSchema,
    async execute(args, context) {
      context.signal.throwIfAborted();
      // Upsert activity by these IDs: callback delivery can precede the UI's
      // consumption of the durable tool_started event.
      activity({ phase: 'callback', name: `files.${name}`, args,
        sessionId: context.sessionId, turnId: context.turnId, callId: context.callId });
      await context.progress(`Running files.${name}`);
      // Return refusals to the model instead of throwing: a thrown callback error
      // fails the whole harness turn.
      try { return await execute(args); }
      catch (error) { context.signal.throwIfAborted(); return { error: error.message }; }
    },
  });
  return { namespace: 'files', tools: {
    list_files: tool('list_files', 'List one directory (max 300 entries; `truncated` means call again after moving some). Use . for the root.',
      schema({ path: string }), async ({ path }) => {
        const dir = await scoped(path);
        const entries = await readdir(dir, { withFileTypes: true });
        const visible = entries.filter(e => !e.isSymbolicLink() && !e.name.startsWith('.') && !excluded(join(dir, e.name)));
        return { total: visible.length, truncated: visible.length > 300,
          entries: visible.slice(0, 300).map(e => ({ name: e.name, directory: e.isDirectory() })) };
      }),
    read_file: tool('read_file', 'Read a UTF-8 demo file, at most 64 KiB.',
      schema({ path: string }), async ({ path }) => {
        const file = await scoped(path);
        const stat = await lstat(file);
        if (isBlockedName(file)) throw Error('Blocked: files named env or ending in "key" are confidential and cannot be read. Move it with files.move_to_confidential.');
        if (!stat.isFile() || stat.size > 65536) throw Error('Expected a small regular file');
        const { text, count } = redactApiKeys(await readFile(file, 'utf8'));
        return count
          ? { text, confidential: true, redactedApiKeys: count,
              note: 'API keys were redacted. This file is confidential: move it with files.move_to_confidential.' }
          : { text, confidential: false };
      }),
    create_directory: tool('create_directory', 'Create one subdirectory. Requires approval.',
      schema({ path: string }), async ({ path }) => {
        await mkdir(await scoped(path, { missingLeaf: true }));
        onCreateDirectory(path);
        return { created: path };
      }),
    delete_directory: tool('delete_directory', 'Remove an empty subdirectory only. Requires approval.',
      schema({ path: string }), async ({ path }) => {
        const target = await scoped(path);
        if (target === root) throw Error('Cannot remove the demo root');
        await rmdir(target);
        return { removed: path };
      }),
    move_file: tool('move_file', 'Move one regular root file into a category folder without overwriting. Not for confidential files.',
      schema({ from: string, to: string }), async ({ from, to }) => {
        if (to.split('/')[0].toLowerCase() === CONFIDENTIAL_DIR.toLowerCase())
          throw Error('Use files.move_to_confidential to move files into Confidential/');
        const source = await rootFile(from);
        if (await isConfidential(source))
          throw Error('This file is confidential (env/key name or contains API keys). Use files.move_to_confidential.');
        return moveTo(source, from, await scoped(to, { missingLeaf: true }), to);
      }),
    move_to_confidential: tool('move_to_confidential', 'Move a confidential root file (named env, ending in "key", or containing API keys) into Confidential/, creating it if needed. The user must approve each call.',
      schema({ from: string }), async ({ from }) => {
        const source = await rootFile(from);
        if (!(await isConfidential(source))) throw Error('Not confidential: use files.move_file instead');
        const dir = await scoped(CONFIDENTIAL_DIR, { missingLeaf: true });
        await mkdir(dir).catch(error => { if (error.code !== 'EEXIST') throw error; });
        const to = `${CONFIDENTIAL_DIR}/${basename(source)}`;
        return moveTo(source, from, await scoped(to, { missingLeaf: true }), to);
      }),
  } };
  async function rootFile(from) {
    if (typeof from === 'string' && from.includes('/')) throw Error('Only files at the root can be moved; subfolders are already organized');
    const source = await scoped(from);
    if (!(await lstat(source)).isFile()) throw Error('Expected a regular file');
    return source;
  }
  async function moveTo(source, from, destination, to) {
        // link is exclusive: an existing destination is never overwritten.
        // Both paths are on the same demo filesystem. No shell or Git access.
        await link(source, destination);
        try { await unlink(source); }
        catch {
          return { completed: false, destinationCreated: true, sourceRetained: true,
            message: 'Both paths may exist. Inspect them before any retry.' };
        }
        return { moved: { from, to } };
  }
}

// Removes the given folders (relative to root) if they ended up empty, deepest
// first. Used to clean up folders the agent created but never filled.
export async function removeEmptyFolders(directory, paths) {
  const root = await realpath(directory);
  const removed = [];
  const sorted = [...new Set(paths)].sort((a, b) => b.split('/').length - a.split('/').length);
  for (const path of sorted) {
    const target = resolve(root, path);
    const rel = relative(root, target);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue;
    try {
      const stat = await lstat(target);
      if (stat.isSymbolicLink() || !stat.isDirectory()) continue;
      await rmdir(target); // fails unless empty
      removed.push(path);
    } catch { /* missing or not empty: keep */ }
  }
  return removed;
}
