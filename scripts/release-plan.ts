import pkg from "../package.json";

interface Publication {
  name: string;
  version: string;
  gitHead?: string;
  dist?: { integrity?: string };
}

// Only a 404 authorizes publication. Retrying the GitHub release alone
// requires both the same revision and the identical packed artifact.
export async function shouldPublish(
  sha: string,
  integrity: string,
  fetch: (url: string) => Promise<Response> = globalThis.fetch,
): Promise<boolean> {
  if (!/^[a-f0-9]{40}$/.test(sha) || !integrity?.startsWith("sha512-"))
    throw new Error("Missing release revision or packed integrity");
  const response = await fetch(
    `https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/${pkg.version}`,
  );
  if (response.status === 404) return true;
  if (!response.ok)
    throw new Error(`npm registry returned HTTP ${response.status}`);
  const existing = (await response.json()) as Publication;
  if (
    existing.name !== pkg.name ||
    existing.version !== pkg.version ||
    existing.gitHead !== sha ||
    existing.dist?.integrity !== integrity
  )
    throw new Error(
      "Published package does not match this revision and tarball",
    );
  return false;
}

if (import.meta.main) {
  const [packed] = await Bun.file(Bun.argv[2]!).json();
  const publish = await shouldPublish(
    process.env.GITHUB_SHA ?? "",
    packed.integrity,
  );
  console.log(`publish=${publish}`);
}
