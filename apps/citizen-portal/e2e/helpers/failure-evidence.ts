import { writeFile } from "node:fs/promises"
import type { Page, TestInfo } from "@playwright/test"

// Sign-in redirects carry codes and state in the query string.
const withoutQueries = (text: string) => text.replace(/[?#][^\s"'<>]*/g, "")

/**
 * Listens to the page's console errors and failed requests and returns a hook
 * that, when the test failed, writes them with the page's URL and visible text
 * to a `page-state` attachment. Only methods, URLs and statuses are kept: no
 * headers or bodies.
 */
export function recordFailureEvidence(page: Page) {
  const problems: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") {
      problems.push(`console error: ${message.text()}`)
    }
  })
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`))
  page.on("requestfailed", (request) =>
    problems.push(
      `request failed: ${request.method()} ${request.url()} ${request.failure()?.errorText ?? ""}`,
    ),
  )
  page.on("response", (response) => {
    if (response.status() >= 400) {
      problems.push(
        `response ${response.status()}: ${response.request().method()} ${response.url()}`,
      )
    }
  })

  return async (testInfo: TestInfo) => {
    if (testInfo.status === testInfo.expectedStatus) return
    const body = await page
      .locator("body")
      .innerText({ timeout: 5_000 })
      .catch((error: Error) => `(no body text: ${error.message})`)
    const file = testInfo.outputPath("page-state.txt")
    const state = [`url: ${page.url()}`, "", "problems:", ...problems, "", "body text:"]
    await writeFile(file, `${withoutQueries(state.join("\n"))}\n${body}\n`)
    await testInfo.attach("page-state", { path: file, contentType: "text/plain" })
  }
}
