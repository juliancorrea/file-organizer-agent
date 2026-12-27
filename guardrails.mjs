import { open } from 'node:fs/promises';
import { basename } from 'node:path';

// Guardrails for file contents the model may see. Regex detection is a
// best-effort heuristic, not a complete secret scanner.

// "env" (also ".env", "env.local", ".env.production") or any name ending in "key"
// (e.g. "server.key", "apikey"): contents are never read.
export function isBlockedName(path) {
  const name = basename(path);
  return /^\.?env(\..*)?$/i.test(name) || /key$/i.test(name);
}

const PATTERNS = [
  /\bsk-ant-[A-Za-z0-9_-]{20,}/g,                        // Anthropic
  /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g,  // OpenAI
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,                      // AWS access key ID
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g,                     // GitHub tokens
  /\bgithub_pat_[A-Za-z0-9_]{22,}\b/g,                   // GitHub fine-grained PAT
  /\bglpat-[A-Za-z0-9_-]{20,}\b/g,                       // GitLab PAT
  /\bAIza[0-9A-Za-z_-]{35}\b/g,                          // Google API key
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,                     // Slack
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}\b/g,           // Stripe
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];
// Generic `api_key = "..."` style assignments: only the value is redacted.
const ASSIGNMENT = /((?:api[_-]?key|apikey|secret[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|bearer)["']?\s*[:=]?\s*["']?)([A-Za-z0-9_\-./+=]{16,})/gi;

export const REDACTED = '[REDACTED_API_KEY]';

export function redactApiKeys(text) {
  let count = 0;
  for (const re of PATTERNS) text = text.replace(re, () => { count++; return REDACTED; });
  text = text.replace(ASSIGNMENT, (_, prefix, value) => {
    if (value === REDACTED || value.includes('REDACTED')) return prefix + value;
    count++; return prefix + REDACTED;
  });
  return { text, count };
}

// Scans up to 1 MiB of a text file. Binary files (NUL bytes) are not scanned.
export async function containsApiKey(file) {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const chunk = buffer.subarray(0, bytesRead);
    if (chunk.includes(0)) return false;
    return redactApiKeys(chunk.toString('utf8')).count > 0;
  } finally { await handle.close(); }
}

export async function isConfidential(file) {
  return isBlockedName(file) || await containsApiKey(file);
}
