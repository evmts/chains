import { Flow } from "@smthrs/flow"
import { Node } from "@smthrs/plan"
import { CiJob } from "@smthrs/sandbox"
import { Schema } from "effect"

const upstreamDrift = CiJob.make("upstream-drift", {
  steps: [
    {
      name: "check-ethereum-lists-drift",
      run: [
        "pinned=$(node -e 'let d=\"\";process.stdin.on(\"data\",c=>d+=c);process.stdin.on(\"end\",()=>console.log(JSON.parse(d).revision||\"\"))' < data/ethereum-lists.json)",
        "echo \"ethereum-lists pinned=$pinned\"",
        "if command -v curl >/dev/null 2>&1; then",
        "  latest=$(curl -fsSL --max-time 15 -H 'Accept: application/vnd.github.sha' https://api.github.com/repos/ethereum-lists/chains/commits/master 2>/dev/null || true)",
        "  if [ -n \"$latest\" ]; then echo \"ethereum-lists upstream=$latest\"; if [ \"$pinned\" != \"$latest\" ]; then echo \"DRIFT: ethereum-lists/chains moved from $pinned to $latest\"; fi; else echo 'ethereum-lists upstream check skipped (offline/rate-limited)'; fi",
        "fi",
      ].join("\n"),
    },
    {
      name: "check-chainlist-drift",
      run: [
        "pinned=$(node -e 'let d=\"\";process.stdin.on(\"data\",c=>d+=c);process.stdin.on(\"end\",()=>console.log(JSON.parse(d).revision||\"\"))' < data/chainlist.json)",
        "echo \"defillama-chainlist pinned=$pinned\"",
        "if command -v curl >/dev/null 2>&1; then",
        "  latest=$(curl -fsSL --max-time 15 -H 'Accept: application/vnd.github.sha' https://api.github.com/repos/DefiLlama/chainlist/commits/main 2>/dev/null || true)",
        "  if [ -n \"$latest\" ]; then echo \"defillama-chainlist upstream=$latest\"; if [ \"$pinned\" != \"$latest\" ]; then echo \"DRIFT: DefiLlama/chainlist moved from $pinned to $latest\"; fi; else echo 'defillama-chainlist upstream check skipped (offline/rate-limited)'; fi",
        "fi",
      ].join("\n"),
    },
  ],
})

const tsSuite = CiJob.make("ts-suite", {
  needs: ["upstream-drift"],
  steps: [
    {
      name: "install-and-verify-generated",
      run: "command -v bun && command -v zig && command -v gofmt && bun install --frozen-lockfile && bun run check:generated && bun run typecheck && bun run build",
    },
    {
      name: "run-ts-unit-property-e2e",
      run: "bun run test && bun run test:property && bun run test:e2e",
    },
  ],
})

const zigAndGoSuite = CiJob.make("zig-go-suite", {
  needs: ["upstream-drift"],
  steps: [
    {
      name: "verify-zig",
      run: "zig fmt --check build.zig build.zig.zon src/*.zig && zig build && zig build test",
    },
    {
      name: "verify-go-and-fuzz",
      run: "files=$(gofmt -l src/*.go cmd) && test -z \"$files\" && go vet ./... && go build ./... && go test ./... && go test ./src -run '^$' -fuzz '^FuzzGetChainByID$' -fuzztime 5s -parallel 2",
    },
  ],
})

export default Flow.make("chains-sync", {
  description:
    "Daily upstream ethereum-lists/chains + DefiLlama/chainlist drift audit and multi-language TS/Zig/Go + property/fuzz verification.",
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
    upstreamDrift: CiJob.Result,
    tsSuite: CiJob.Result,
    zigAndGoSuite: CiJob.Result,
  }),
  body: () =>
    Node.all({
      upstreamDrift: upstreamDrift.call(),
      tsSuite: tsSuite.call(),
      zigAndGoSuite: zigAndGoSuite.call(),
    }),
})
