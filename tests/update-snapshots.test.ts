import { renameSync } from "node:fs";
import { withWriter } from "../scripts/publish";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Runs the real snapshot refresh commands in a throwaway copy of the repository
// layout. `tar`, the filesystem and the exit code are real; only `fetch` is replaced,
// so no test reaches the network. The contract: a refresh either records the whole
// upstream registry and its license, or exits non-zero and leaves both as they were.

const repository = join(import.meta.dir, "..");
const revision = "0123456789abcdef0123456789abcdef01234567";
const oldSnapshot = '{ "previous": "snapshot" }\n';
const oldLicense = "previous license\n";
const newLicense = "refreshed upstream license\n";
const TIMEOUT = 30_000;

type Files = Array<[path: string, content: string | Uint8Array]>;
type Reply =
  | { kind: "archive"; status?: number }
  | { kind: "offline" }
  | { kind: "dropped" };

interface Source {
  script: string;
  url: string;
  directory: string;
  snapshot: string;
  license: string;
  upstreamLicense: string;
  entryPath: (id: number) => string;
  entry: (value: object) => string;
}

const sources: Source[] = [
  {
    script: "update-chainlist.ts",
    url: `https://codeload.github.com/DefiLlama/chainlist/tar.gz/${revision}`,
    directory: `chainlist-${revision}`,
    snapshot: "data/chainlist.json",
    license: "LICENSE.chainlist",
    upstreamLicense: "LICENCE.md",
    entryPath: (id) => `constants/additionalChainRegistry/chainid-${id}.js`,
    entry: (value) => `export const data = ${JSON.stringify(value)};\n`,
  },
  {
    script: "update-ethereum-lists.ts",
    url: `https://codeload.github.com/ethereum-lists/chains/tar.gz/${revision}`,
    directory: `chains-${revision}`,
    snapshot: "data/ethereum-lists.json",
    license: "LICENSE.ethereum-lists",
    upstreamLicense: "LICENSE",
    entryPath: (id) => `_data/chains/eip155-${id}.json`,
    entry: (value) => JSON.stringify(value),
  },
];

function chain(chainId: number) {
  return {
    name: `Chain ${chainId}`,
    chain: "TEST",
    chainId,
    shortName: `test${chainId}`,
    rpc: [`https://rpc-${chainId}.example`],
    nativeCurrency: { name: "Test", symbol: "TST", decimals: 18 },
  };
}

// Neither the archive order nor a name sort yields the numeric order of these IDs.
const sortedIds = [2, 9, 10, 30, 100];
function upstream(source: Source): Files {
  const registry = dirname(source.entryPath(2));
  const templated = {
    ...chain(10),
    rpc: ["https://rpc-10.example/${API_KEY}", ...chain(10).rpc],
  };
  return [
    [source.upstreamLicense, newLicense],
    [source.entryPath(2), source.entry(chain(2))],
    [`${registry}/README.md`, "not a chain"],
    [source.entryPath(10), source.entry(templated)],
    ...[100, 9, 30].map((id): Files[number] => [
      source.entryPath(id),
      source.entry(chain(id)),
    ]),
  ];
}

// Scoped, so the hooks do not run for the tests of a file that imports this one.
describe("snapshot refresh", () => {
  let scratch: string;
  let project: string;
  let temporary: string;

  beforeEach(async () => {
    scratch = await mkdtemp(join(tmpdir(), "chains-update-test-"));
    project = join(scratch, "project");
    temporary = join(scratch, "tmp");
    await mkdir(join(project, "data"), { recursive: true });
    await mkdir(temporary);
    await cp(join(repository, "scripts"), join(project, "scripts"), {
      recursive: true,
    });
    await symlink(
      join(repository, "node_modules"),
      join(project, "node_modules"),
      "dir",
    );
    for (const source of sources) {
      await writeFile(join(project, source.snapshot), oldSnapshot);
      await writeFile(join(project, source.license), oldLicense);
    }
    await writeFile(
      join(scratch, "fetch.ts"),
      `
import { appendFileSync, readFileSync } from "node:fs";
const scratch = ${JSON.stringify(scratch)};
globalThis.fetch = (async (url: unknown) => {
  appendFileSync(scratch + "/requests", String(url) + "\\n");
  const reply = JSON.parse(process.env.TEST_REPLY!);
  if (reply.kind === "offline") throw new TypeError("network unreachable");
  const body = readFileSync(scratch + "/" + (reply.file ?? "archive.tar.gz"));
  if (reply.kind === "archive")
    return new Response(body, { status: reply.status ?? 200 });
  let sent = false;
  return new Response(new ReadableStream({
    pull(controller) {
      if (sent) return controller.error(new Error("connection dropped"));
      sent = true;
      controller.enqueue(body.subarray(0, body.length / 2));
    },
  }));
}) as unknown as typeof fetch;
`,
    );
  });

  afterEach(async () => {
    await rm(scratch, { recursive: true, force: true });
  });

  async function pack(source: Source, files: Files): Promise<Uint8Array> {
    const staging = await mkdtemp(join(scratch, "upstream-"));
    const members = files.map(([path]) => `${source.directory}/${path}`);
    for (const [index, [, content]] of files.entries()) {
      const path = join(staging, members[index]!);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    }
    const result = Bun.spawnSync(["tar", "-cz", "-C", staging, ...members]);
    if (result.exitCode !== 0) throw new Error(result.stderr.toString());
    return result.stdout;
  }

  async function update(
    source: Source,
    archive: Uint8Array,
    reply: Reply = { kind: "archive" },
    args = [revision],
  ) {
    await writeFile(join(scratch, "archive.tar.gz"), archive);
    await writeFile(join(scratch, "requests"), "");
    const result = Bun.spawnSync(
      [
        process.execPath,
        "--preload",
        join(scratch, "fetch.ts"),
        join(project, "scripts", source.script),
        ...args,
      ],
      {
        cwd: project,
        env: {
          ...process.env,
          NO_COLOR: "1",
          TMPDIR: temporary,
          TEST_REPLY: JSON.stringify(reply),
        },
      },
    );
    return {
      exitCode: result.exitCode,
      stderr: result.stderr.toString(),
      requests: await Bun.file(join(scratch, "requests")).text(),
    };
  }

  // Every file a refresh may write, for both sources: neither may touch the other's.
  async function recorded(): Promise<Record<string, string>> {
    const files: Record<string, string> = {};
    for (const { snapshot, license } of sources) {
      files[snapshot] = await Bun.file(join(project, snapshot)).text();
      files[license] = await Bun.file(join(project, license)).text();
    }
    return files;
  }

  async function expectRefreshed(source: Source) {
    const before = await recorded();
    const result = await update(source, await pack(source, upstream(source)));
    expect(result).toMatchObject({ exitCode: 0, requests: `${source.url}\n` });
    expect(await recorded()).toEqual({
      ...before,
      [source.snapshot]: `${JSON.stringify({ revision, chains: sortedIds.map(chain) }, null, 2)}\n`,
      [source.license]: newLicense,
    });
    expect(await readdir(temporary)).toEqual([]);
  }

  async function expectRejected(
    attempt: ReturnType<typeof update>,
    message: string,
  ) {
    const { exitCode, stderr } = await attempt;
    expect(stderr).toContain(message);
    expect(exitCode).not.toBe(0);
    for (const [path, content] of Object.entries(await recorded())) {
      expect({ path, content }).toEqual({
        path,
        content: path.startsWith("data/") ? oldSnapshot : oldLicense,
      });
    }
    // The extracted archive is removed on failure as well.
    expect(await readdir(temporary)).toEqual([]);
  }

  test("a failed second replacement restores every previous byte", async () => {
    const before = await recorded();
    for (const source of sources) {
      let calls = 0;
      await expect(
        withWriter(
          project,
          async (publish) => {
            publish({
              [source.license]: newLicense,
              [source.snapshot]: "new snapshot",
            });
          },
          (from, to) => {
            if (++calls === 2) throw new Error("injected failure");
            renameSync(from, to);
          },
        ),
      ).rejects.toThrow("injected failure");
      expect(calls).toBe(2);
      expect(await recorded()).toEqual(before);
    }
  });

  test("the five-output batch rolls back existing and absent files", async () => {
    const outputs = {
      "src/chains.ts": "ts",
      "src/chains.js": "js",
      "src/chains.d.ts": "declarations",
      "src/chains.zig": "zig",
      "src/chains.go": "go",
    };
    await mkdir(join(project, "src"));
    const path = join(project, "src/chains.ts");
    await writeFile(path, "previous");
    let calls = 0;
    await expect(
      withWriter(
        project,
        async (publish) => publish(outputs),
        (from, to) => {
          if (++calls === 5) throw new Error("last rename failed");
          renameSync(from, to);
        },
      ),
    ).rejects.toThrow("last rename failed");
    expect(await readdir(join(project, "src"))).toEqual(["chains.ts"]);
    expect(await Bun.file(path).text()).toBe("previous");
  });

  test("a new writer recovers interrupted replacements before reading", async () => {
    const before = await recorded();
    const worker = join(project, "interrupt.ts");
    await writeFile(
      worker,
      `import { withWriter } from "./scripts/publish";
       import { renameSync } from "node:fs";
       await withWriter(".", async publish => publish({
         "LICENSE.chainlist": "interrupted",
         "data/chainlist.json": "unfinished"
       }), (from, to) => {
         renameSync(from, to);
         process.exit(23);
       });`,
    );
    const result = Bun.spawnSync([process.execPath, worker], { cwd: project });
    expect(result.exitCode).toBe(23);
    expect((await recorded())["LICENSE.chainlist"]).toBe("interrupted");
    await withWriter(project, async () => {
      expect(await recorded()).toEqual(before);
    });
  });

  test("overlapping fixture writers serialize both replacements", async () => {
    const worker = join(project, "overlap.ts");
    await writeFile(
      worker,
      `import { withWriter } from "./scripts/publish";
       import { readFileSync, renameSync, writeFileSync } from "node:fs";
       const revision = Bun.argv[2];
       await withWriter(".", async publish => {
         const license = readFileSync("LICENSE.chainlist", "utf8");
         const snapshot = readFileSync("data/chainlist.json", "utf8");
         if (revision === "second" && (license !== "first" || snapshot !== "first"))
           throw new Error("writer saw an incomplete refresh");
         publish({ "LICENSE.chainlist": revision, "data/chainlist.json": revision });
       }, (from, to) => {
         renameSync(from, to);
         if (revision === "first" && to.endsWith("LICENSE.chainlist")) {
           writeFileSync("started", "");
           Bun.sleepSync(250);
         }
       });`,
    );
    const launch = (value: string) =>
      Bun.spawn([process.execPath, worker, value], { cwd: project });
    const first = launch("first");
    while (!(await Bun.file(join(project, "started")).exists())) {
      if (first.exitCode !== null) throw new Error("first writer failed");
      await Bun.sleep(10);
    }
    const second = launch("second");
    expect(await Promise.all([first.exited, second.exited])).toEqual([0, 0]);
    expect(await recorded()).toMatchObject({
      "LICENSE.chainlist": "second",
      "data/chainlist.json": "second",
    });
  });

  for (const source of sources) {
    test(
      `${source.script} records the pinned registry in chain ID order with its license`,
      () => expectRefreshed(source),
      TIMEOUT,
    );

    test(
      `${source.script} keeps a matching license under concurrent refreshes`,
      async () => {
        const revisions = [revision, "a".repeat(40)];
        for (const pin of revisions) {
          const fixture = {
            ...source,
            directory: source.directory.replace(revision, pin),
          };
          const files = upstream(fixture);
          files[0] = [source.upstreamLicense, pin];
          await writeFile(join(scratch, pin), await pack(fixture, files));
        }
        const runs = revisions.map((pin) =>
          Bun.spawn(
            [
              process.execPath,
              "--preload",
              join(scratch, "fetch.ts"),
              join(project, "scripts", source.script),
              pin,
            ],
            {
              cwd: project,
              env: {
                ...process.env,
                TMPDIR: temporary,
                TEST_REPLY: JSON.stringify({ kind: "archive", file: pin }),
              },
            },
          ),
        );
        expect(await Promise.all(runs.map((child) => child.exited))).toEqual([
          0, 0,
        ]);
        const result = await recorded();
        const pin = JSON.parse(result[source.snapshot]!).revision;
        expect(revisions).toContain(pin);
        expect(result[source.license]).toBe(pin);
      },
      TIMEOUT,
    );

    test(
      `${source.script} refuses an unpinned revision before any request`,
      async () => {
        const archive = await pack(source, upstream(source));
        for (const args of [[], ["main"], [revision.slice(0, 12)]]) {
          const attempt = update(source, archive, undefined, args);
          await expectRejected(attempt, "Usage: bun run update-");
          expect((await attempt).requests).toBe("");
        }
      },
      TIMEOUT,
    );

    test(
      `${source.script} keeps the last snapshot when the download fails, then recovers`,
      async () => {
        // The error response carries a valid archive, so only the status can reject it.
        const archive = await pack(source, upstream(source));
        await expectRejected(
          update(source, archive, { kind: "archive", status: 503 }),
          "HTTP 503",
        );
        await expectRejected(
          update(source, archive, { kind: "offline" }),
          "network unreachable",
        );
        await expectRejected(
          update(source, archive, { kind: "dropped" }),
          "connection dropped",
        );
        await expectRefreshed(source);
      },
      TIMEOUT,
    );

    test(
      `${source.script} refuses a truncated archive instead of dropping chains`,
      async () => {
        // Hashes barely compress, so the cut falls inside the padding: the license and
        // chain 2 extract intact and the other chains are lost.
        const padding = Buffer.concat(
          Array.from({ length: 8192 }, (_, index) =>
            new Bun.CryptoHasher("sha256").update(String(index)).digest(),
          ),
        );
        const [license, first, ...rest] = upstream(source);
        const registry = dirname(source.entryPath(2));
        const archive = await pack(source, [
          license!,
          first!,
          [`${registry}/padding.bin`, padding],
          ...rest,
        ]);
        await expectRejected(
          update(source, archive.subarray(0, archive.length / 2)),
          "Cannot extract the",
        );
      },
      TIMEOUT,
    );

    test(
      `${source.script} names the bad upstream file and keeps the last snapshot`,
      async () => {
        const path = source.entryPath(3);
        const name = path.slice(path.lastIndexOf("/") + 1);
        const { nativeCurrency: _, ...incomplete } = chain(3);
        for (const [content, cause] of [
          [source.entry(chain(4)), `Chain ID does not match ${name}`],
          [source.entry(incomplete), "Expected an object"],
          ["<!doctype html>", ""],
        ] as const) {
          const archive = await pack(source, [
            ...upstream(source),
            [path, content],
          ]);
          const attempt = update(source, archive);
          await expectRejected(attempt, `Cannot read ${name}`);
          expect((await attempt).stderr).toContain(cause);
        }
      },
      TIMEOUT,
    );

    test(
      `${source.script} refuses an archive without chains or without its license`,
      async () => {
        const files = upstream(source);
        const isChain = ([path]: Files[number]) => /-\d+\.js(on)?$/.test(path);
        await expectRejected(
          update(
            source,
            await pack(
              source,
              files.filter((file) => !isChain(file)),
            ),
          ),
          "Empty chainlist",
        );
        await expectRejected(
          update(source, await pack(source, files.slice(1))),
          source.upstreamLicense,
        );
      },
      TIMEOUT,
    );
  }
});
