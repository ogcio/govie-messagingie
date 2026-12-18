import { cp, mkdir, readdir } from "node:fs/promises"
import { dirname, join, relative, sep } from "node:path"
import { pathToFileURL } from "node:url"

const WEEK = "public, max-age=604800, stale-while-revalidate=86400"
const IMMUTABLE = "public, max-age=31536000, immutable"
const ASSET =
  /\.(?:ico|gif|jpe?g|png|webp|avif|svg|woff2?|ttf|eot|otf|webmanifest|xml)$/i

// Mirrors the portal nginx: the extension regex outranks the /_next/static/
// prefix, and every other object is a page (no-cache). Precompressed siblings
// from `gzip -k` are not objects. Route payloads (`*.txt`) embed the build id,
// so they stay no-cache like the pages they belong to.
export function cacheControl(relativePath) {
  const key = relativePath.split(sep).join("/")
  if (key.endsWith(".gz")) return null
  if (ASSET.test(key)) return WEEK
  if (key.startsWith("_next/static/")) return IMMUTABLE
  return "no-cache"
}

const GROUP = {
  [WEEK]: "week",
  [IMMUTABLE]: "immutable",
  "no-cache": "all",
}

export async function stageExport(src, dest) {
  await mkdir(join(dest, "all"), { recursive: true })
  await mkdir(join(dest, "immutable"), { recursive: true })
  await mkdir(join(dest, "week"), { recursive: true })

  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(path)
        continue
      }
      const key = relative(src, path)
      const header = cacheControl(key)
      if (header === null) continue
      for (const group of ["all", GROUP[header]]) {
        const target = join(dest, group, key)
        await mkdir(dirname(target), { recursive: true })
        await cp(path, target)
      }
    }
  }
  await walk(src)
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await stageExport(process.argv[2], process.argv[3])
}
