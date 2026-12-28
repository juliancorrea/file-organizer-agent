import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isBlockedName, redactApiKeys, isConfidential, REDACTED } from '../guardrails.mjs';

test('blocks env files and names ending in "key"', () => {
  for (const name of ['env', '.env', 'env.local', '.env.production', 'server.key', 'apikey', 'dir/ssh.KEY'])
    assert.equal(isBlockedName(name), true, name);
  for (const name of ['environment.txt', 'keys.txt', 'notes.md', 'keynote.pdf'])
    assert.equal(isBlockedName(name), false, name);
});

test('redacts common API key formats', () => {
  const samples = {
    openai: 'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX123456',
    anthropic: 'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUV',
    aws: 'AKIAABCDEFGHIJKLMNOP',
    github: 'ghp_' + 'a'.repeat(36),
    google: 'AIza' + 'b'.repeat(35),
    stripe: 'sk_live_' + 'c'.repeat(24),
    slack: 'xoxb-1234567890-abcdefghij',
  };
  for (const [kind, key] of Object.entries(samples)) {
    const { text, count } = redactApiKeys(`config ${kind}: ${key} end`);
    assert.equal(count, 1, kind);
    assert.ok(!text.includes(key), `${kind} key leaked`);
    assert.ok(text.includes(REDACTED), kind);
  }
});

test('redacts only the value of api_key style assignments', () => {
  const { text, count } = redactApiKeys('api_key = "x9Y8z7W6v5U4t3S2r1Q0"\nname = "demo"');
  assert.equal(count, 1);
  assert.match(text, /api_key = "\[REDACTED_API_KEY\]"/);
  assert.match(text, /name = "demo"/);
});

test('leaves ordinary text alone', () => {
  const plain = 'Grocery list: eggs, milk. The key to success is a skeleton key.';
  assert.deepEqual(redactApiKeys(plain), { text: plain, count: 0 });
});

test('isConfidential checks names and contents', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'guardrails-'));
  await writeFile(join(dir, 'notes.txt'), 'nothing secret');
  await writeFile(join(dir, 'config.txt'), 'token sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX123456');
  await writeFile(join(dir, 'server.key'), 'anything');
  await writeFile(join(dir, 'image.bin'), Buffer.from([0, 1, 2, 3]));
  assert.equal(await isConfidential(join(dir, 'notes.txt')), false);
  assert.equal(await isConfidential(join(dir, 'config.txt')), true);
  assert.equal(await isConfidential(join(dir, 'server.key')), true);
  assert.equal(await isConfidential(join(dir, 'image.bin')), false);
});
