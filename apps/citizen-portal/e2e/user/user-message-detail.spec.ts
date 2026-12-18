import { expect, type Locator, type Page, test } from "@playwright/test"
import { ids, urls, users } from "../fixtures"
import { createAuthenticatedPage } from "../helpers/user-auth.helper"
import { isFoldersFeatureEnabled } from "../utils/folder-helper"

const ATTACHMENT_ONLY_MESSAGE = {
  id: "e2e-msg-attachment-only",
  subject: "",
  createdAt: "2026-04-17T10:00:00Z",
  threadName: "Department of Education",
  organisationId: ids.organisationEducation,
  recipientUserId: users.peterParker.username,
  excerpt: "",
  plainText: "",
  richText: null,
  isSeen: false,
  attachments: ["att-1"],
}

const REGULAR_MESSAGE = {
  id: "e2e-msg-regular",
  subject: "Payslip for Mark Murphy",
  createdAt: "2026-04-17T10:00:00Z",
  threadName: "Department of Education",
  organisationId: ids.organisationEducation,
  recipientUserId: users.peterParker.username,
  excerpt: "Please find attached",
  plainText: "Mark Murphy,\n\nPlease find attached your payslip.",
  isSeen: false,
  attachments: ["att-1"],
}

type StubOptions = {
  onDelete?: (ids: string[]) => void
  deleteFails?: boolean
  detailStatus?: number
  metadataStatus?: number
}

async function stubDetailApis(
  page: Awaited<ReturnType<typeof createAuthenticatedPage>>,
  message: typeof REGULAR_MESSAGE,
  options: StubOptions = {},
) {
  const {
    onDelete,
    deleteFails = false,
    detailStatus = 200,
    metadataStatus = 200,
  } = options

  await page.route("**/messaging/api/v1/messages**", async (route, request) => {
    const url = request.url()
    if (request.method() === "GET" && url.includes(message.id)) {
      await route.fulfill({
        status: detailStatus,
        contentType: "application/json",
        body: JSON.stringify(
          detailStatus >= 400
            ? {
                data: null,
                error: {
                  statusCode: detailStatus,
                  message:
                    detailStatus === 404
                      ? "Message not found"
                      : "Unable to load message",
                },
              }
            : { data: message, error: null },
        ),
      })
      return
    }
    if (request.method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [message],
          metadata: { totalCount: 1 },
          error: null,
        }),
      })
      return
    }
    if (request.method() === "DELETE") {
      const body = request.postDataJSON() as { ids: string[] } | null
      onDelete?.(body?.ids ?? [])
      if (deleteFails) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: { message: "Delete failed" } }),
        })
        return
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: { ids: body?.ids ?? [] }, error: null }),
      })
      return
    }
    await route.continue()
  })

  await page.route("**/profile/api/v1/organisations/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: {
          id: ids.organisationEducation,
          translations: {
            en: { name: "Department of Education", shortName: "DoE" },
            ga: { name: "An Roinn Oideachais", shortName: "ARO" },
          },
        },
        error: null,
      }),
    })
  })

  await page.route("**/profile/api/v1/profiles/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: { publicName: "Mark Murphy" },
        error: null,
      }),
    })
  })

  await page.route("**/upload/api/v1/metadata/**", async (route) => {
    await route.fulfill({
      status: metadataStatus,
      contentType: "application/json",
      body: JSON.stringify(
        metadataStatus >= 400
          ? {
              data: null,
              error: {
                statusCode: metadataStatus,
                message: "Attachment not found",
              },
            }
          : {
              data: {
                id: "att-1",
                fileName: "Payslip - Mark Murphy - 26-03-2026.pdf",
                fileSize: 230000,
                mimeType: "application/pdf",
                key: "k",
                ownerId: "o",
                createdAt: "2026-04-17T10:00:00Z",
              },
              error: null,
            },
      ),
    })
  })
}

/** Below the 767px mobile breakpoint, where the header shows the Menu button. */
const NARROW_VIEWPORT = { width: 390, height: 844 }

/**
 * The message actions row at a narrow viewport: every control is visible with
 * its label, nothing sits on top of it, the whole row sits below the header
 * (and so clear of the Menu), and Back is on the left with the actions on the
 * right of the same row.
 */
async function expectOneRowClearOfMenu(
  page: Page,
  back: Locator,
  actions: Locator[],
) {
  const menu = page.getByRole("button", { name: "Menu" })
  await expect(menu).toBeVisible()
  const header = page.getByRole("banner")
  const controls = [back, ...actions]
  for (const control of controls) {
    await expect(control).toBeVisible()
    await expect(control).toContainText(/\S/)
  }

  // The icon font loads late and briefly widens the labels, so re-measure
  // until the layout settles.
  await expect(async () => {
    const headerBox = await header.boundingBox()
    const boxes = []
    for (const control of controls) {
      const box = await control.boundingBox()
      expect(box).not.toBeNull()
      boxes.push(box as NonNullable<typeof box>)

      // The element at the control's centre is the control itself.
      const topmost = await control.evaluate((el) => {
        const r = el.getBoundingClientRect()
        const hit = document.elementFromPoint(
          r.left + r.width / 2,
          r.top + r.height / 2,
        )
        return hit !== null && el.contains(hit)
      })
      expect(topmost).toBe(true)

      // No part of the control sits inside the header band, Menu included.
      expect(headerBox).not.toBeNull()
      expect(box?.y).toBeGreaterThanOrEqual(
        (headerBox?.y ?? 0) + (headerBox?.height ?? 0),
      )
    }

    const [backBox, ...actionBoxes] = boxes
    expect(backBox.x + backBox.width).toBeLessThanOrEqual(
      NARROW_VIEWPORT.width / 2,
    )
    for (const box of actionBoxes) {
      expect(box.x).toBeGreaterThanOrEqual(backBox.x + backBox.width)
      expect(box.x + box.width).toBeLessThanOrEqual(NARROW_VIEWPORT.width)
      // Same row: vertical centres line up.
      expect(
        Math.abs(box.y + box.height / 2 - (backBox.y + backBox.height / 2)),
      ).toBeLessThanOrEqual(4)
    }
  }).toPass({ timeout: 10_000 })
}

test.describe("Message detail page @local", () => {
  test("shows a not-found state when the message API returns 404", async ({
    browser,
  }) => {
    const page = await createAuthenticatedPage(browser, "peter.parker@mail.ie")
    await stubDetailApis(page, REGULAR_MESSAGE, { detailStatus: 404 })

    await page.goto(`/en/messages?id=${REGULAR_MESSAGE.id}`)

    await expect(page.getByText("Message not found")).toBeVisible()
    await expect(page.getByTestId("detail-delete-button")).toHaveCount(0)

    await page.close()
  })

  test("shows an error state when the message API returns 500", async ({
    browser,
  }) => {
    const page = await createAuthenticatedPage(browser, "peter.parker@mail.ie")
    await stubDetailApis(page, REGULAR_MESSAGE, { detailStatus: 500 })

    await page.goto(`/en/messages?id=${REGULAR_MESSAGE.id}`)

    await expect(page.getByText("Unable to load message")).toBeVisible()
    await expect(page.getByTestId("detail-delete-button")).toHaveCount(0)

    await page.close()
  })

  test("hides attachment actions when metadata cannot be loaded", async ({
    browser,
  }) => {
    const page = await createAuthenticatedPage(browser, "peter.parker@mail.ie")
    await stubDetailApis(page, REGULAR_MESSAGE, { metadataStatus: 404 })

    await page.goto(`/en/messages?id=${REGULAR_MESSAGE.id}`)

    await expect(
      page.getByRole("heading", { name: "Payslip for Mark Murphy" }),
    ).toBeVisible()
    await expect(page.getByTestId("attachment-download-action")).toHaveCount(0)
    await expect(page.getByTestId("attachment-preview-action")).toHaveCount(0)

    await page.close()
  })

  test("renders From, To, Date, body, and attachment on a regular message", async ({
    browser,
  }) => {
    const page = await createAuthenticatedPage(browser, users.peterParker.email)
    await stubDetailApis(page, REGULAR_MESSAGE)

    await page.goto(`/en/messages?id=${REGULAR_MESSAGE.id}`)

    await expect(
      page.getByRole("heading", { name: "Payslip for Mark Murphy" }),
    ).toBeVisible()
    await expect(page.getByText("From", { exact: true })).toBeVisible()
    await expect(page.getByText("Department of Education")).toBeVisible()
    await expect(page.getByText("Date", { exact: true })).toBeVisible()
    await expect(page.getByText("17 April 2026")).toBeVisible()
    await expect(
      page.getByText("Please find attached your payslip."),
    ).toBeVisible()
    await expect(
      page.getByText("Payslip - Mark Murphy - 26-03-2026.pdf"),
    ).toBeVisible()
    await expect(page.getByTestId("attachment-download-action")).toBeVisible()

    await page.close()
  })

  test("detail delete: confirm and show success toast", async ({ browser }) => {
    const page = await createAuthenticatedPage(browser, users.peterParker.email)
    const deletedIds: string[][] = []
    await stubDetailApis(page, REGULAR_MESSAGE, {
      onDelete: (ids) => deletedIds.push(ids),
    })

    await page.goto(`/en/messages?id=${REGULAR_MESSAGE.id}`)
    await page.getByTestId("detail-delete-button").click()
    await page.getByTestId("delete-confirmation-confirm").click()

    await expect(page.getByTestId("delete-success-toast")).toBeVisible()
    expect(deletedIds.flat()).toContain(REGULAR_MESSAGE.id)

    await page.close()
  })

  test("detail delete: cancel keeps the user on the detail page", async ({
    browser,
  }) => {
    const page = await createAuthenticatedPage(browser, users.peterParker.email)
    await stubDetailApis(page, REGULAR_MESSAGE)

    await page.goto(`/en/messages?id=${REGULAR_MESSAGE.id}`)
    await page.getByTestId("detail-delete-button").click()
    await expect(page.getByTestId("delete-confirmation-modal")).toBeVisible()
    await page.getByTestId("delete-confirmation-cancel").click()

    await expect(page.getByTestId("delete-confirmation-modal")).toHaveCount(0)
    await expect(
      page.getByRole("heading", { name: "Payslip for Mark Murphy" }),
    ).toBeVisible()

    await page.close()
  })

  test("detail delete: failure shows danger toast", async ({ browser }) => {
    const page = await createAuthenticatedPage(browser, users.peterParker.email)
    await stubDetailApis(page, REGULAR_MESSAGE, { deleteFails: true })

    await page.goto(`/en/messages?id=${REGULAR_MESSAGE.id}`)
    await page.getByTestId("detail-delete-button").click()
    await page.getByTestId("delete-confirmation-confirm").click()

    await expect(page.getByTestId("delete-failure-toast")).toBeVisible()

    await page.close()
  })

  test("detail move: pick folder and show success toast", async ({
    browser,
  }) => {
    test.skip(
      !isFoldersFeatureEnabled(),
      "Folder e2e runs only when NEXT_PUBLIC_ENABLE_FOLDERS is on (AB#42582).",
    )
    const page = await createAuthenticatedPage(browser, users.peterParker.email)
    await stubDetailApis(page, REGULAR_MESSAGE)

    await page.goto(`/en/messages?id=${REGULAR_MESSAGE.id}`)
    await page.getByTestId("detail-move-button").click()
    await expect(page.getByTestId("move-message-modal")).toBeVisible()
    await page
      .getByTestId("move-folder-select")
      .selectOption("mock-folder-ehic")
    await page.getByTestId("move-confirmation-confirm").click()

    await expect(page.getByTestId("move-success-toast")).toBeVisible()

    await page.close()
  })

  test("detail move: cancel closes the modal without redirecting", async ({
    browser,
  }) => {
    test.skip(
      !isFoldersFeatureEnabled(),
      "Folder e2e runs only when NEXT_PUBLIC_ENABLE_FOLDERS is on (AB#42582).",
    )
    const page = await createAuthenticatedPage(browser, users.peterParker.email)
    await stubDetailApis(page, REGULAR_MESSAGE)

    await page.goto(`/en/messages?id=${REGULAR_MESSAGE.id}`)
    await page.getByTestId("detail-move-button").click()
    await expect(page.getByTestId("move-message-modal")).toBeVisible()
    await page.getByTestId("move-confirmation-cancel").click()

    await expect(page.getByTestId("move-message-modal")).toHaveCount(0)
    await expect(page).toHaveURL(new RegExp(`id=${REGULAR_MESSAGE.id}`))

    await page.close()
  })

  test("mobile move: selecting a folder from the list shows success toast", async ({
    browser,
  }) => {
    test.skip(
      !isFoldersFeatureEnabled(),
      "Folder e2e runs only when NEXT_PUBLIC_ENABLE_FOLDERS is on (AB#42582).",
    )
    const page = await createAuthenticatedPage(browser, users.peterParker.email)
    await page.setViewportSize({ width: 390, height: 844 })
    await stubDetailApis(page, REGULAR_MESSAGE)

    await page.goto(`/en/messages?id=${REGULAR_MESSAGE.id}`)
    await page.getByTestId("detail-move-button").click()
    await page.getByTestId("move-folder-option-mock-folder-ehic").click()

    await expect(page.getByTestId("move-success-toast")).toBeVisible()

    await page.close()
  })

  test("narrow viewport: Back, Move and Delete share one row clear of the Menu", async ({
    browser,
  }) => {
    const page = await createAuthenticatedPage(browser, users.peterParker.email)
    await page.setViewportSize(NARROW_VIEWPORT)
    await stubDetailApis(page, REGULAR_MESSAGE)

    await page.goto(`/en/messages?id=${REGULAR_MESSAGE.id}`)

    const row = page.getByRole("navigation", { name: "Message actions" })
    const back = row.getByRole("link", { name: "Back" })
    const del = row.getByRole("link", { name: "Delete" })
    const actions = isFoldersFeatureEnabled()
      ? [row.getByRole("link", { name: "Move" }), del]
      : [del]
    await expectOneRowClearOfMenu(page, back, actions)
    await expect(del).toContainText("Delete")

    await del.click()
    await expect(page.getByTestId("delete-confirmation-modal")).toBeVisible()
    await page.getByTestId("delete-confirmation-cancel").click()

    if (isFoldersFeatureEnabled()) {
      await actions[0].click()
      await expect(page.getByTestId("move-message-modal")).toBeVisible()
      await page.getByTestId("move-confirmation-cancel").click()
    }

    await back.click()
    await expect(page).not.toHaveURL(/id=/)

    await page.close()
  })

  test("narrow viewport: a Deleted message shows Restore and Erase on the right of one row", async ({
    browser,
  }) => {
    const page = await createAuthenticatedPage(browser, users.peterParker.email)
    await page.setViewportSize(NARROW_VIEWPORT)
    await stubDetailApis(page, REGULAR_MESSAGE)

    await page.route("**/messaging/api/v1/messages/restore", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: { ids: [REGULAR_MESSAGE.id] },
          error: null,
        }),
      }),
    )

    await page.goto(`/en/messages?id=${REGULAR_MESSAGE.id}&folder=deleted`)

    const row = page.getByRole("navigation", { name: "Message actions" })
    const back = row.getByRole("link", { name: "Back" })
    const restore = row.getByRole("link", { name: "Restore" })
    const erase = row.getByRole("link", { name: "Erase" })
    await expectOneRowClearOfMenu(page, back, [restore, erase])
    await expect(restore).toContainText("Restore")
    await expect(erase).toContainText("Erase")

    await erase.click()
    await expect(page.getByTestId("erase-confirmation-modal")).toBeVisible()
    await page.getByTestId("erase-confirmation-cancel").click()

    await back.click()
    await expect(page).not.toHaveURL(/id=/)
    await page.goBack()
    await expect(restore).toBeVisible()

    const restoreRequest = page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        request.url().includes("/messaging/api/v1/messages/restore"),
    )
    await restore.click()
    await restoreRequest

    await page.close()
  })

  test("attachment-only message shows fallback text", async ({ browser }) => {
    const page = await createAuthenticatedPage(browser, users.peterParker.email)
    await stubDetailApis(page, ATTACHMENT_ONLY_MESSAGE)

    await page.goto(`/en/messages?id=${ATTACHMENT_ONLY_MESSAGE.id}`)
    await expect(
      page.getByText(
        "Please select the attachment(s) to preview your message content",
      ),
    ).toBeVisible()
    await expect(page.getByText("(no subject)")).toBeVisible()

    await page.close()
  })
})

test.describe("Application detail page @local", () => {
  test("narrow viewport: Back is clear of the Menu and returns to the list", async ({
    browser,
  }) => {
    const page = await createAuthenticatedPage(browser, users.peterParker.email)
    await page.setViewportSize(NARROW_VIEWPORT)
    await page.route(
      "**/journey-builder/api/v1/external/user-submissions/*",
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            data: {
              id: "e2e-submission-1",
              title: { en: "Apply for a licence" },
              description: { en: "Licence application" },
              organizationId: ids.organisationEducation,
              journeyId: "e2e-journey",
              status: "submitted",
              createdAt: "2026-04-17T10:00:00Z",
              updatedAt: "2026-04-17T10:00:00Z",
              submittedAt: "2026-04-17T10:00:00Z",
            },
            error: null,
          }),
        })
      },
    )

    await page.goto(`${urls.dashboard}/en/my-submissions?id=e2e-submission-1`)

    const back = page
      .getByRole("navigation", { name: "Application actions" })
      .getByRole("link", { name: "Back" })
    await expectOneRowClearOfMenu(page, back, [])

    await back.click()
    await expect(page).not.toHaveURL(/id=/)

    await page.close()
  })
})
