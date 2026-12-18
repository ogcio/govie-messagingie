import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  cacheControl,
  stageExport,
} from "../../scripts/static-export-cache-control.mjs"

// Same headers and precedence as the portal nginx: the extension regex beats
// the /_next/static/ prefix, and everything else is the page location.
const WEEK = "public, max-age=604800, stale-while-revalidate=86400"
const IMMUTABLE = "public, max-age=31536000, immutable"

describe("static export cache control", () => {
  it("leaves pages revalidated", () => {
    expect(cacheControl("en/messages.html")).toBe("no-cache")
  })

  it("caches hashed scripts for a year", () => {
    expect(cacheControl("_next/static/chunks/main-abc123.js")).toBe(IMMUTABLE)
  })

  it("caches fonts for a week even under the static prefix", () => {
    expect(cacheControl("_next/static/media/font.woff2")).toBe(WEEK)
    expect(cacheControl("favicon.ico")).toBe(WEEK)
  })

  it("revalidates route payloads, which embed the build id", () => {
    expect(cacheControl("en/send-a-message.txt")).toBe("no-cache")
    expect(cacheControl("index.txt")).toBe("no-cache")
    expect(cacheControl("robots.txt")).toBe("no-cache")
  })

  it("does not cache scripts outside the hashed prefix", () => {
    expect(cacheControl("sw.js")).toBe("no-cache")
  })

  it("skips the precompressed copies", () => {
    expect(cacheControl("en/messages.html.gz")).toBeNull()
  })
})

describe("stageExport", () => {
  it("groups objects the way they will be uploaded", async () => {
    const src = await mkdtemp(join(tmpdir(), "export-"))
    const dest = await mkdtemp(join(tmpdir(), "staged-"))
    await mkdir(join(src, "_next/static/chunks"), { recursive: true })
    await mkdir(join(src, "_next/static/media"), { recursive: true })
    await mkdir(join(src, "en"), { recursive: true })
    await writeFile(join(src, "en/messages.html"), "page")
    await writeFile(join(src, "en/messages.html.gz"), "gzip")
    await writeFile(join(src, "_next/static/chunks/main.js"), "js")
    await writeFile(join(src, "_next/static/media/font.woff2"), "font")
    await writeFile(join(src, "favicon.ico"), "icon")

    await stageExport(src, dest)

    expect(await readFile(join(dest, "all/en/messages.html"), "utf8")).toBe(
      "page",
    )
    await expect(
      readFile(join(dest, "all/en/messages.html.gz"), "utf8"),
    ).rejects.toThrow()
    expect(
      await readFile(
        join(dest, "immutable/_next/static/chunks/main.js"),
        "utf8",
      ),
    ).toBe("js")
    expect(
      await readFile(join(dest, "week/_next/static/media/font.woff2"), "utf8"),
    ).toBe("font")
    expect(await readFile(join(dest, "week/favicon.ico"), "utf8")).toBe("icon")
    await rm(src, { recursive: true, force: true })
    await rm(dest, { recursive: true, force: true })
  })
})

describe("sync-static-export.sh", () => {
  it("passes its shell tests", () => {
    const out = execFileSync("sh", ["scripts/sync-static-export.test.sh"], {
      cwd: join(__dirname, "../.."),
      encoding: "utf8",
    })
    expect(out.trim()).toBe("ok")
  })
})
