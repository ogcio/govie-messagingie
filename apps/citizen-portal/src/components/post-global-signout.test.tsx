import { render, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@citizen-portal/shared", () => ({
  getEnv: () => ({
    hosts: {
      messages: "https://messages.uat.test",
      profile: "https://profile.uat.test",
      dashboard: "https://dashboard.uat.test",
    },
  }),
}))

const envHolder = vi.hoisted(() => ({
  value: {
    NEXT_PUBLIC_BASE_URL: "https://citizen.uat.test",
    NEXT_PUBLIC_JOURNEY_URL: "https://journey.uat.services.gov.ie",
    NEXT_PUBLIC_MYGOVID_END_SESSION_URL: undefined as string | undefined,
    NEXT_PUBLIC_ENABLE_FORMS_INTEGRATION: false,
    NEXT_PUBLIC_FORMS_URL: "https://forms.uat.test",
  },
}))

vi.mock("@/env/env.client", () => ({
  get env() {
    return envHolder.value
  },
}))

vi.mock("@ogcio/design-system-react", () => ({
  Spinner: () => <div />,
}))

const MYGOVID_END_SESSION_URL =
  "https://nonprod-account.mygovid-nonprod.ie/policy/oauth2/v2.0/logout"
const DESTINATION = "https://journey.uat.services.gov.ie/journey/abc-123"
const FORMS_RETURN =
  "https://citizen.uat.test/post-global-signout?formsSignedOut=1"

import { PostGlobalSignout } from "./post-global-signout"

let replaced = ""
let locationSearch = ""

beforeEach(() => {
  replaced = ""
  locationSearch = ""
  envHolder.value.NEXT_PUBLIC_MYGOVID_END_SESSION_URL = undefined
  envHolder.value.NEXT_PUBLIC_ENABLE_FORMS_INTEGRATION = false
  for (const name of ["postGlobalSignoutUrl", "postGlobalSignoutMyGovId"]) {
    // biome-ignore lint/suspicious/noDocumentCookie: reset between tests
    document.cookie = `${name}=; Max-Age=0; path=/`
  }
  Object.defineProperty(window, "location", {
    configurable: true,
    value: {
      replace: (value: string) => {
        replaced = value
      },
      hostname: "citizen.uat.test",
      origin: "https://citizen.uat.test",
      get search() {
        return locationSearch
      },
    },
  })
})

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("PostGlobalSignout (AB#39676)", () => {
  // The convergence point: a flagged citizen must be sent through a TOP-LEVEL
  // MyGovID (Azure B2C) end-session before being forwarded to the destination.
  it("ends the MyGovID session when the flag cookie is set", () => {
    envHolder.value.NEXT_PUBLIC_MYGOVID_END_SESSION_URL =
      MYGOVID_END_SESSION_URL
    // biome-ignore lint/suspicious/noDocumentCookie: test setup
    document.cookie = `postGlobalSignoutMyGovId=1; path=/`
    // biome-ignore lint/suspicious/noDocumentCookie: test setup
    document.cookie = `postGlobalSignoutUrl=${encodeURIComponent(DESTINATION)}; path=/`

    render(<PostGlobalSignout />)

    const target = new URL(replaced)
    expect(target.origin + target.pathname).toBe(
      "https://nonprod-account.mygovid-nonprod.ie/policy/oauth2/v2.0/logout",
    )
    expect(target.searchParams.get("post_logout_redirect_uri")).toBe(
      "https://citizen.uat.test/post-global-signout",
    )
    expect(document.cookie).not.toContain("postGlobalSignoutMyGovId=1")
    expect(document.cookie).toContain("postGlobalSignoutUrl=")
  })

  it("forwards to the destination when no MyGovID step is pending", () => {
    envHolder.value.NEXT_PUBLIC_MYGOVID_END_SESSION_URL =
      MYGOVID_END_SESSION_URL
    // biome-ignore lint/suspicious/noDocumentCookie: test setup
    document.cookie = `postGlobalSignoutUrl=${encodeURIComponent(DESTINATION)}; path=/`

    render(<PostGlobalSignout />)

    expect(replaced).toBe(DESTINATION)
  })

  it("falls back to the base URL when nothing is stashed", () => {
    render(<PostGlobalSignout />)

    expect(replaced).toBe("https://citizen.uat.test")
  })

  it("sends a reachable Forms session to application signout and returns here once", async () => {
    envHolder.value.NEXT_PUBLIC_ENABLE_FORMS_INTEGRATION = true
    // biome-ignore lint/suspicious/noDocumentCookie: test setup
    document.cookie = `postGlobalSignoutUrl=${encodeURIComponent(DESTINATION)}; path=/`
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 204 })),
    )

    render(<PostGlobalSignout />)

    await waitFor(() => {
      expect(replaced).not.toBe("")
    })
    const target = new URL(replaced)
    expect(`${target.origin}${target.pathname}`).toBe(
      "https://forms.uat.test/api/application-signout",
    )
    expect(target.searchParams.get("returnUrl")).toBe(FORMS_RETURN)
    expect(document.cookie).toContain("postGlobalSignoutUrl=")
    expect(vi.mocked(fetch).mock.calls[0]?.[0]?.toString()).toBe(
      "https://forms.uat.test/api/health",
    )
  })

  it("finishes at the destination when Forms does not answer", async () => {
    envHolder.value.NEXT_PUBLIC_ENABLE_FORMS_INTEGRATION = true
    // biome-ignore lint/suspicious/noDocumentCookie: test setup
    document.cookie = `postGlobalSignoutUrl=${encodeURIComponent(DESTINATION)}; path=/`
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("unreachable")
      }),
    )

    render(<PostGlobalSignout />)

    await waitFor(() => {
      expect(replaced).toBe(DESTINATION)
    })
  })

  it("gives up on Forms after 3 seconds", async () => {
    envHolder.value.NEXT_PUBLIC_ENABLE_FORMS_INTEGRATION = true
    // biome-ignore lint/suspicious/noDocumentCookie: test setup
    document.cookie = `postGlobalSignoutUrl=${encodeURIComponent(DESTINATION)}; path=/`
    const started = Date.now()
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: URL, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason)
          })
        })
      }),
    )

    render(<PostGlobalSignout />)

    await waitFor(
      () => {
        expect(replaced).toBe(DESTINATION)
      },
      { timeout: 4_000 },
    )
    expect(Date.now() - started).toBeGreaterThanOrEqual(3_000)
  })

  it("does not visit Forms again after Forms has sent the browser back", () => {
    envHolder.value.NEXT_PUBLIC_ENABLE_FORMS_INTEGRATION = true
    locationSearch = "?formsSignedOut=1"
    // biome-ignore lint/suspicious/noDocumentCookie: test setup
    document.cookie = `postGlobalSignoutUrl=${encodeURIComponent(DESTINATION)}; path=/`
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)

    render(<PostGlobalSignout />)

    expect(replaced).toBe(DESTINATION)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("ends the MyGovID session before considering Forms", () => {
    envHolder.value.NEXT_PUBLIC_ENABLE_FORMS_INTEGRATION = true
    envHolder.value.NEXT_PUBLIC_MYGOVID_END_SESSION_URL =
      MYGOVID_END_SESSION_URL
    // biome-ignore lint/suspicious/noDocumentCookie: test setup
    document.cookie = `postGlobalSignoutMyGovId=1; path=/`
    // biome-ignore lint/suspicious/noDocumentCookie: test setup
    document.cookie = `postGlobalSignoutUrl=${encodeURIComponent(DESTINATION)}; path=/`
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)

    render(<PostGlobalSignout />)

    expect(new URL(replaced).origin).toBe(
      "https://nonprod-account.mygovid-nonprod.ie",
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
