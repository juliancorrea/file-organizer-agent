import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, symlink, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileTools, removeEmptyFolders } from '../file-tools.mjs';

let root, tools;
const ctx = { signal: new AbortController().signal, progress: async () => {} };
const call = (name, args) => tools[name].execute(args, ctx);

beforeEach(async () => {
  // Exclusions are compared against canonical paths (macOS tmp is a symlink).
  root = await realpath(await mkdtemp(join(tmpdir(), 'file-tools-')));
  await mkdir(join(root, 'Existing'));
  await mkdir(join(root, 'project'));
  await writeFile(join(root, 'Existing', 'kept.txt'), 'already organized');
  await writeFile(join(root, 'notes.txt'), 'plain notes');
  await writeFile(join(root, 'config.txt'), 'openai=sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX123456');
  await writeFile(join(root, 'env'), 'DB_URL=postgres://secret');
  ({ tools } = await fileTools(root, undefined, [join(root, 'project')]));
});

test('rejects paths that escape the chosen folder', async () => {
  for (const path of ['../etc/passwd', '/etc/passwd', 'a/../../x', 'C:/x', ''])
    assert.ok((await call('read_file', { path })).error, path);
});

test('rejects symlinks and excluded paths', async () => {
  await symlink('/etc/hosts', join(root, 'link.txt'));
  assert.match((await call('read_file', { path: 'link.txt' })).error, /Symlinks/);
  assert.match((await call('list_files', { path: 'project' })).error, /excluded/);
  const listing = await call('list_files', { path: '.' });
  assert.ok(!listing.entries.some(e => e.name === 'project'), 'excluded folder must be hidden');
});

test('refuses to read env / *key files and redacts keys elsewhere', async () => {
  assert.match((await call('read_file', { path: 'env' })).error, /Blocked/);
  const secret = await call('read_file', { path: 'config.txt' });
  assert.equal(secret.confidential, true);
  assert.ok(!secret.text.includes('sk-proj-'));
  assert.deepEqual(await call('read_file', { path: 'notes.txt' }), { text: 'plain notes', confidential: false });
});

test('moves only loose root files and never overwrites', async () => {
  await call('create_directory', { path: 'Documents' });
  assert.deepEqual(await call('move_file', { from: 'notes.txt', to: 'Documents/notes.txt' }),
    { moved: { from: 'notes.txt', to: 'Documents/notes.txt' } });
  assert.match((await call('move_file', { from: 'Existing/kept.txt', to: 'Documents/kept.txt' })).error, /root/);
  await writeFile(join(root, 'notes.txt'), 'second copy');
  assert.ok((await call('move_file', { from: 'notes.txt', to: 'Documents/notes.txt' })).error, 'must not overwrite');
  assert.equal(await readFile(join(root, 'Documents', 'notes.txt'), 'utf8'), 'plain notes');
});

test('confidential files can only go through move_to_confidential', async () => {
  assert.match((await call('move_file', { from: 'config.txt', to: 'Documents/config.txt' })).error, /confidential/);
  assert.match((await call('move_file', { from: 'notes.txt', to: 'Confidential/notes.txt' })).error, /move_to_confidential/);
  assert.match((await call('move_to_confidential', { from: 'notes.txt' })).error, /Not confidential/);
  await call('move_to_confidential', { from: 'config.txt' });
  await call('move_to_confidential', { from: 'env' });
  assert.deepEqual((await readdir(join(root, 'Confidential'))).sort(), ['config.txt', 'env']);
});

test('only removes empty folders, never the root', async () => {
  assert.ok((await call('delete_directory', { path: 'Existing' })).error);
  assert.ok((await call('delete_directory', { path: '.' })).error);
  await call('create_directory', { path: 'Empty' });
  assert.deepEqual(await call('delete_directory', { path: 'Empty' }), { removed: 'Empty' });
});

test('reports folders it creates and cleans up only the empty ones', async () => {
  const created = [];
  const { tools: tracked } = await fileTools(root, undefined, [], { onCreateDirectory: p => created.push(p) });
  const run = (name, args) => tracked[name].execute(args, ctx);
  await run('create_directory', { path: 'Documents' });
  await run('create_directory', { path: 'Code' });
  await run('create_directory', { path: 'Code/Scripts' });
  await run('create_directory', { path: 'Existing' }); // already exists: not reported
  await run('move_file', { from: 'notes.txt', to: 'Documents/notes.txt' });
  assert.deepEqual(created, ['Documents', 'Code', 'Code/Scripts']);
  assert.deepEqual(await removeEmptyFolders(root, created), ['Code/Scripts', 'Code']);
  const left = (await readdir(root)).sort();
  assert.ok(left.includes('Documents') && left.includes('Existing') && !left.includes('Code'));
});

test('removeEmptyFolders ignores paths outside the root', async () => {
  assert.deepEqual(await removeEmptyFolders(root, ['..', '../x', '', '/tmp']), []);
});
