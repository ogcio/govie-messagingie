import { EventEmitter } from "node:events"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { Page, TestInfo } from "@playwright/test"
import { describe, expect, it } from "vitest"
import { recordFailureEvidence } from "../e2e/helpers/failure-evidence"

const fakePage = () =>
  Object.assign(new EventEmitter(), {
    url: () => "https://admin.test/en/sign-in?code=secret#state",
    locator: () => ({ innerText: async () => "Loading..." }),
  })

const fakeTestInfo = async (status: string) => {
  const dir = await mkdtemp(path.join(tmpdir(), "evidence-"))
  const attachments: { name: string; path: string }[] = []
  return {
    status,
    expectedStatus: "passed",
    outputPath: (name: string) => path.join(dir, name),
    attach: async (name: string, { path }: { path: string }) => {
      attachments.push({ name, path })
    },
    attachments,
  }
}

describe("recordFailureEvidence", () => {
  it("attaches the page state without query strings when the test fails", async () => {
    const page = fakePage()
    const attachOnFailure = recordFailureEvidence(page as unknown as Page)
    page.emit("console", {
      type: () => "error",
      text: () => "load failed https://api.test/orgs?token=abc",
    })
    page.emit("console", { type: () => "log", text: () => "ignored" })
    page.emit("requestfailed", {
      method: () => "GET",
      url: () => "https://api.test/orgs?token=abc",
      failure: () => ({ errorText: "net::ERR_FAILED" }),
    })
    page.emit("response", {
      status: () => 401,
      url: () => "https://api.test/me",
      request: () => ({ method: () => "GET" }),
    })
    page.emit("response", {
      status: () => 200,
      url: () => "https://api.test/ok",
      request: () => ({ method: () => "GET" }),
    })

    const testInfo = await fakeTestInfo("timedOut")
    await attachOnFailure(testInfo as unknown as TestInfo)

    expect(testInfo.attachments).toHaveLength(1)
    const text = await readFile(testInfo.attachments[0].path, "utf8")
    expect(text).toContain("url: https://admin.test/en/sign-in")
    expect(text).toContain("console error: load failed https://api.test/orgs")
    expect(text).toContain(
      "request failed: GET https://api.test/orgs net::ERR_FAILED",
    )
    expect(text).toContain("response 401: GET https://api.test/me")
    expect(text).toContain("Loading...")
    expect(text).not.toMatch(/secret|token|state|ignored|\/ok/)
  })

  it("attaches nothing when the test passes", async () => {
    const attachOnFailure = recordFailureEvidence(fakePage() as unknown as Page)
    const testInfo = await fakeTestInfo("passed")
    await attachOnFailure(testInfo as unknown as TestInfo)
    expect(testInfo.attachments).toHaveLength(0)
  })
})
