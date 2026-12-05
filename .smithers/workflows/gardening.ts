import { Flow } from "@smthrs/flow"
import { Node } from "@smthrs/plan"
import { CiJob } from "@smthrs/sandbox"
import { Schema } from "effect"

const promptCheck = CiJob.make("gardening-prompt", {
  steps: [
    {
      name: "verify-prompt",
      run: "test -s .smithers/prompts/gardening.md && head -n 5 .smithers/prompts/gardening.md",
    },
    {
      name: "verify-factory-manifest",
      run: "node -e 'let d=\"\";process.stdin.on(\"data\",c=>d+=c);process.stdin.on(\"end\",()=>{const f=JSON.parse(d);if(f.apiVersion!==1||!Array.isArray(f.contributes?.triggers))process.exit(1);console.log(\"triggers:\",f.contributes.triggers.length)})' < .smithers/factory.json",
    },
  ],
})

const hygiene = CiJob.make("ts-hygiene", {
  steps: [
    {
      name: "install-deps",
      run: "if command -v bun >/dev/null 2>&1; then bun install --frozen-lockfile; else echo 'bun unavailable in container'; fi",
    },
    {
      name: "check-generated-and-lint",
      run: "if command -v bun >/dev/null 2>&1; then if command -v zig >/dev/null 2>&1 && command -v gofmt >/dev/null 2>&1; then bun run check:generated; else echo 'skipping check:generated (zig/gofmt unavailable)'; fi && bun run lint && bun run typecheck && bun run build; else echo 'skipping bun lint/typecheck'; fi",
    },
    {
      name: "unit-property-e2e",
      run: "if command -v bun >/dev/null 2>&1; then bun run test && bun run test:property && bun run test:e2e; else echo 'skipping bun tests'; fi",
    },
  ],
})

const docsCheck = CiJob.make("docs-and-licenses", {
  steps: [
    {
      name: "verify-licenses-and-docs",
      run: "test -s README.md && test -s CLAUDE.md && test -s LICENSE && test -s LICENSE.chainlist && test -s LICENSE.ethereum-lists && test -s data/compatibility.json",
    },
  ],
})

export default Flow.make("gardening", {
  description:
    "Daily repository gardening for evmts/chains: prompt integrity, generated-source parity, lint, typecheck, tests, and license/doc hygiene.",
  capabilities: ["sandbox:job"],
  modelInvocable: true,
  payload: {
    run: Schema.String,
    repo: Schema.String,
    sha: Schema.String,
    ref: Schema.String,
    event: Schema.String,
  },
  success: Schema.Struct({
    promptCheck: CiJob.Result,
    hygiene: CiJob.Result,
    docsCheck: CiJob.Result,
  }),
  body: () =>
    Node.all({
      promptCheck: promptCheck.call(),
      hygiene: hygiene.call(),
      docsCheck: docsCheck.call(),
    }),
})
