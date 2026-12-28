# File Organizer Agent

A local web app where an AI agent tidies up a folder: it sorts every loose file into sensible subfolders, shows each tool call live, asks before touching anything sensitive, and remembers how you like things organized.

Built with the [OpenWorker Harness SDK](https://openworker.com/docs/sdk/). The harness runs the agent loop; this app supplies the tools, the guardrails, the human-in-the-loop flow and the UI.

<!-- Add a screenshot or GIF of a run here, e.g. docs/demo.gif -->
<!-- ![Demo](docs/demo.gif) -->

## Features

- **Agent with custom file tools.** The model can only list a folder, read a file, create a folder, remove an empty folder and move a file. There is no shell tool. Every path is checked in code: it must stay inside the chosen folder, symlinks are rejected, files are never overwritten, and only loose files at the root are moved (existing subfolders are treated as already organized).
- **Guardrails on file contents.**
  - Files named `env` (`.env`, `env.local`, …) or ending in `key` can't be read at all.
  - Every other file is scanned with regular expressions for API keys (OpenAI, Anthropic, AWS, GitHub, GitLab, Google, Slack, Stripe, PEM private keys and `api_key = "…"` assignments). Keys are replaced with `[REDACTED_API_KEY]` before the model sees the text, and the file is flagged as confidential.
- **Human approval for sensitive moves.** Confidential files can only be moved by a dedicated tool, `move_to_confidential`, which pauses the agent until you click **Approve** or **Deny** in the browser. The regular move tool refuses confidential files, so the model can't skip the approval step. Closing the page counts as a denial.
- **Memory of your preferences.** When there is more than one reasonable way to organize (by file type vs by project, for example), the agent asks at most two multiple-choice questions in the UI and saves your answer. Later runs recall it and don't ask again. A button clears saved preferences.
- **Live activity feed.** Each tool call is streamed to the page as it starts and finishes, alongside approval and question cards and a final summary.
- **Robust on large folders.** Work is split into batches of 25 files, each in a fresh agent session, so the context stays small. If the model keeps failing, the run stops without moving anything instead of dumping files into a catch-all folder.

## How it works

```mermaid
flowchart LR
  B[Browser UI<br/>public/index.html] -- "POST /api/organize<br/>(NDJSON stream)" --> S[Node server<br/>server.mjs]
  B -- "POST /api/approve<br/>POST /api/answer" --> S
  S -- "Harness SDK" --> H[OpenWorker harness<br/>managed Rust process]
  H -- "model calls" --> M[(LLM provider)]
  H -- "tool calls" --> T[File tools<br/>file-tools.mjs]
  T --> G[Guardrails<br/>guardrails.mjs]
  T --> F[(Chosen folder)]
  H --> D[(state/<br/>sessions + memory)]
```

1. The browser posts the folder name. The server streams progress back as newline-delimited JSON.
2. The server starts the harness, registers the file tools and creates the agent: built-in memory on, questions on, approval required only for `move_to_confidential`.
3. For each batch of loose files, a new session is sent a prompt listing them. When the run pauses for an approval or a question, the server forwards it to the browser, waits for your click, responds to the harness and resumes the same run.
4. If a few files are still loose after the agent finishes, they go to `Other/`, except confidential files and files whose move you denied.

## Run it

Requires Node.js 20+ and an OpenAI or Anthropic API key.

```sh
npm install
echo "OPENAI_API_KEY=sk-..." > .env
npm start
```

Open http://127.0.0.1:3000, pick a folder inside your home directory (default `Downloads/`) and click **Organize**.

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | (none) | Key for the default provider |
| `MODEL_ID` | `gpt-4.1` | Model to use |
| `MODEL_API` | `openai` | Set to `anthropic` to use Claude (needs `ANTHROPIC_API_KEY`) |
| `PORT` | `3000` | HTTP port (the server only listens on 127.0.0.1) |

> **Heads up:** the app really moves files. Try it on a test folder before your real `Downloads/`.

## Tests

```sh
npm test
```

11 tests with Node's built-in test runner. They cover the guardrails (blocked names, redaction of each key format, no false positives on plain text, binary files) and the file tools (path escapes, symlinks, excluded folders, no overwrites, root-only moves, the confidential-only move path, empty-folder removal). They don't call a model.

## Project structure

```
server.mjs         HTTP server, agent setup, batching, approval/question loop
file-tools.mjs     Scoped filesystem tools exposed to the agent
guardrails.mjs     Blocked names, API-key detection and redaction
public/index.html  Single-page UI (no build step)
test/              node:test suites
```

## Design decisions

- **Guardrails live in the tools, not in the prompt.** The prompt explains the rules, but the code enforces them, so a confused or prompt-injected model still can't read a blocked file or skip an approval.
- **Tools return refusals instead of throwing.** A thrown callback error fails the whole harness turn. Returning `{ error }` lets the model read the reason and pick another action, like switching to `move_to_confidential`.
- **No harness workspace.** The harness refuses a workspace that contains the app itself, which broke organizing `Downloads/` while the project lived there. The tools enforce the folder scope on their own.
- **The project folder is always excluded**, computed from where the app lives, so the agent can never reorganize its own source.

## Limitations

- Regex detection is a heuristic, not a full secret scanner. Unusual key formats can slip through.
- Whether a situation is ambiguous enough to ask is the model's judgment.
- "Don't store file contents or secrets in memory" is an instruction to the model, not enforced in code.
- Path checks assume no other process is changing the folder at the same time. They are not an OS sandbox.
- Single user, local only: no authentication, and preferences are global rather than per folder.

## License

[MIT](LICENSE)
