import { Database } from "bun:sqlite";
import {
  existsSync,
  linkSync,
  mkdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

// Keep the recovery paths independent of both upstream data and the next
// invocation's output set. All staged files live on the destination filesystem.
const destinations = new Set([
  "LICENSE.chainlist",
  "data/chainlist.json",
  "LICENSE.ethereum-lists",
  "data/ethereum-lists.json",
  "data/compatibility.json",
  "src/chains.ts",
  "src/chains.js",
  "src/chains.d.ts",
  "src/chains.zig",
  "src/chains.go",
]);

function recover(root: string, stage: string) {
  const pending = join(stage, "pending");
  if (existsSync(pending)) {
    // Consuming a backup is atomic. After another interruption the remaining
    // backups still describe exactly the files that need restoring.
    for (const file of destinations) {
      const key = file.replace("/", "-");
      if (existsSync(join(stage, `new-${key}`))) continue;
      const old = join(stage, `old-${key}`);
      const path = join(root, file);
      if (existsSync(old)) renameSync(old, path);
      if (existsSync(join(stage, `absent-${key}`)))
        rmSync(path, { force: true });
    }
    unlinkSync(pending);
  }
  rmSync(stage, { recursive: true, force: true });
}

type Publish = (files: Record<string, string>) => void;

// SQLite supplies a cross-process writer lock released by the OS on exit.
// No registry data lives in the database. Only hold it for local operations.
export async function withWriter(
  root: string,
  action: (publish: Publish) => Promise<void>,
  replace = renameSync,
) {
  const directory = join(root, ".chains-publish");
  mkdirSync(directory, { recursive: true });
  const stage = join(directory, "stage");
  const db = new Database(join(directory, "lock.sqlite"));
  try {
    db.run("PRAGMA busy_timeout = 60000");
    db.run("BEGIN IMMEDIATE");
    recover(root, stage);
    await action((files) => {
      mkdirSync(stage);
      const pending = join(stage, "pending");
      try {
        const replacements = [];
        for (const [file, content] of Object.entries(files)) {
          if (!destinations.has(file))
            throw new Error(`Unknown output ${file}`);
          const key = file.replace("/", "-");
          const path = join(root, file);
          const next = join(stage, `new-${key}`);
          writeFileSync(next, content);
          if (existsSync(path)) linkSync(path, join(stage, `old-${key}`));
          else writeFileSync(join(stage, `absent-${key}`), "");
          replacements.push({ next, path });
        }
        writeFileSync(pending, "");
        for (const { next, path } of replacements) replace(next, path);
        unlinkSync(pending);
      } catch (error) {
        recover(root, stage);
        throw error;
      }
      // The batch is committed. Leftover backups are harmless and the next
      // writer retries cleanup before starting any other work.
      try {
        rmSync(stage, { recursive: true, force: true });
      } catch (error) {
        console.warn("Could not clean up published backups", error);
      }
    });
  } finally {
    db.close();
  }
}
