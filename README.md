# file-organizer-agent

[![tests](https://github.com/juliancorrea/file-organizer-agent/actions/workflows/test.yml/badge.svg)](https://github.com/juliancorrea/file-organizer-agent/actions/workflows/test.yml)

[English](#english) · [Português](#português)

> [!WARNING]
> **Run this app only on test folders.** The agent moves real files and can remove empty folders. Use a separate folder containing only sample files or disposable copies.
>
> **Execute este aplicativo apenas em pastas de teste.** O agente move arquivos de verdade e pode excluir pastas vazias. Use uma pasta separada com apenas arquivos de exemplo ou cópias descartáveis.

![Before and after: loose files sorted into Archives, Confidential, Documents, Images and Installers](docs/before-after.png)

| Approval before moving a file with an API key | Finished run |
| --- | --- |
| ![Approval card](docs/approval.png) | ![Finished run](docs/result.png) |

<sub>Sample folder with made-up file names. The before/after view is an illustration of the real result of that run.</sub>

## English

An example agent built with the [OpenWorker Harness SDK](https://github.com/andrewyng/openworker/tree/main/harness). It runs locally as a small web app: you pick a folder, and the agent moves the loose files at its root into subfolders. Files already inside a subfolder are left alone.

### What it shows

- **Custom tools.** The agent gets five tools: list a folder, read a file, create a folder, remove an empty folder, move a file. There is no shell tool. Path checks run in code: no leaving the chosen folder, no symlinks, no overwriting.
- **Guardrails.** Files named `env` (`.env`, `env.local`, ...) or ending in `key` can't be read. Other files are scanned with regular expressions for API keys. Keys are replaced with `[REDACTED_API_KEY]` before the model sees the text, and the file is marked confidential.
- **Human approval.** Confidential files can only be moved to `Confidential/` through a separate tool that waits for Approve/Deny in the browser. The normal move tool refuses those files.
- **Memory.** If there's more than one sensible way to organize (by type or by project, for example), the agent asks up to two multiple-choice questions and saves the answer. Later runs use the saved preference.
- **Streaming.** Each tool call shows up in the page when it starts and when it finishes.

### How it works

```mermaid
flowchart LR
  B[Browser] -- NDJSON stream --> S[Node server]
  S -- SDK --> H[OpenWorker harness]
  H --> M[(LLM)]
  H --> T[File tools + guardrails]
  T --> F[(Chosen folder)]
```

`server.mjs` starts the harness, registers the tools in `file-tools.mjs` and runs the agent in batches of 25 files, one session per batch. When the agent pauses for an approval or a question, the server sends it to the browser, waits for the answer and resumes the run. `guardrails.mjs` has the name rules and the API-key patterns.

### Run

Node.js 20+ and an OpenAI or Anthropic API key.

```sh
npm install
echo "OPENAI_API_KEY=sk-..." > .env
npm start
```

Open http://127.0.0.1:3000. Select **only a test folder** before starting.

| Variable | Default | |
| --- | --- | --- |
| `MODEL_ID` | `gpt-5.5` | Model |
| `MODEL_API` | `openai` | `anthropic` to use Claude (`ANTHROPIC_API_KEY`) |
| `PORT` | `3000` | Listens on 127.0.0.1 only |

### Tests

```sh
npm test
```

13 tests with `node:test`, covering the guardrails and the file tools. They don't call a model.

### Limitations

- Regex key detection is not a complete secret scanner.
- Not storing secrets in memory is an instruction to the model, not enforced in code.
- Path checks are not an OS sandbox.
- Local, single user, no authentication.

---

## Português

Um exemplo de agente feito com o [OpenWorker Harness SDK](https://github.com/andrewyng/openworker/tree/main/harness). Roda localmente como um pequeno app web: você escolhe uma pasta e o agente move os arquivos soltos na raiz dela para subpastas. O que já está dentro de uma subpasta não é alterado.

### O que o exemplo mostra

- **Ferramentas próprias.** O agente tem cinco ferramentas: listar pasta, ler arquivo, criar pasta, remover pasta vazia e mover arquivo. Não há acesso a shell. As verificações de caminho ficam no código: não sai da pasta escolhida, não segue links simbólicos e não sobrescreve arquivos.
- **Guardrails.** Arquivos chamados `env` (`.env`, `env.local`, ...) ou terminados em `key` não podem ser lidos. Os demais são verificados com expressões regulares em busca de chaves de API. As chaves viram `[REDACTED_API_KEY]` antes de o modelo ver o texto, e o arquivo é marcado como confidencial.
- **Aprovação humana.** Arquivos confidenciais só vão para `Confidential/` por uma ferramenta separada, que espera Approve/Deny no navegador. A ferramenta normal de mover recusa esses arquivos.
- **Memória.** Se houver mais de um jeito razoável de organizar (por tipo ou por projeto, por exemplo), o agente faz até duas perguntas de múltipla escolha e salva a resposta. Nas próximas execuções ele usa a preferência salva.
- **Streaming.** Cada chamada de ferramenta aparece na página quando começa e quando termina.

### Como funciona

`server.mjs` inicia o harness, registra as ferramentas de `file-tools.mjs` e executa o agente em lotes de 25 arquivos, uma sessão por lote. Quando o agente pausa para uma aprovação ou pergunta, o servidor envia ao navegador, espera a resposta e retoma a execução. `guardrails.mjs` tem as regras de nome e os padrões de chave de API. O diagrama está na seção em inglês.

### Como rodar

Node.js 20+ e uma chave da OpenAI ou da Anthropic.

```sh
npm install
echo "OPENAI_API_KEY=sk-..." > .env
npm start
```

Abra http://127.0.0.1:3000. Selecione **apenas uma pasta de teste** antes de iniciar.

Variáveis: `MODEL_ID` (padrão `gpt-5.5`), `MODEL_API` (`anthropic` para usar Claude com `ANTHROPIC_API_KEY`) e `PORT` (padrão `3000`, só em 127.0.0.1).

### Testes

```sh
npm test
```

13 testes com `node:test`, cobrindo os guardrails e as ferramentas de arquivo. Não chamam o modelo.

### Limitações

- A detecção de chaves por regex não é um scanner de segredos completo.
- Não guardar segredos na memória é uma instrução ao modelo, não uma regra no código.
- As verificações de caminho não são um sandbox do sistema operacional.
- Local, um único usuário, sem autenticação.

## License / Licença

[MIT](LICENSE)
