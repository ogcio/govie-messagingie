import { render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

type FetchState = {
  data?: unknown
  error?: unknown
  isLoading: boolean
}

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  searchParams: new URLSearchParams("id=message-id"),
  fetchStates: [] as FetchState[],
  fetchCalls: [] as unknown[][],
  fetchIndex: 0,
  recordLanding: vi.fn(),
  mutationCalls: [] as unknown[][],
}))

vi.mock("next/navigation", () => ({
  usePathname: () => "/en/secure-messages",
  useRouter: () => ({ replace: mocks.replace }),
  useSearchParams: () => mocks.searchParams,
}))
vi.mock("@ogcio/sag-client/react", () => ({
  useAuth: () => ({ user: { sub: "current-user-id" } }),
  useGatewayMutation: (...args: unknown[]) => {
    mocks.mutationCalls.push(args)
    return { trigger: mocks.recordLanding }
  },
  useGatewayFetch: (...args: unknown[]) => {
    mocks.fetchCalls.push(args)
    return (
      mocks.fetchStates[mocks.fetchIndex++] ?? {
        data: undefined,
        error: undefined,
        isLoading: false,
      }
    )
  },
}))
vi.mock("./account-linking-view", () => ({
  AccountLinkingView: ({
    currentProfile,
    linkedProfile,
    messageId,
  }: {
    currentProfile: { id: string }
    linkedProfile: { id: string }
    messageId: string
  }) => (
    <div data-testid='account-linking'>
      {currentProfile.id}:{linkedProfile.id}:{messageId}
    </div>
  ),
}))
vi.mock("./service-error", () => ({
  ServiceError: () => <div role='alert'>service error</div>,
}))

import { SecureMessagePage } from "./secure-message-page"

const idle = (): FetchState => ({ isLoading: false })
const profile = (id: string, primaryUserId = id) => ({
  id,
  primaryUserId,
  email: `${id}@example.ie`,
})

describe("SecureMessagePage", () => {
  beforeEach(() => {
    mocks.replace.mockReset()
    mocks.searchParams = new URLSearchParams("id=message-id")
    mocks.fetchStates = []
    mocks.fetchCalls = []
    mocks.fetchIndex = 0
    mocks.recordLanding.mockReset().mockResolvedValue(null)
    mocks.mutationCalls = []
  })

  it("shows an error without a message id", () => {
    mocks.searchParams = new URLSearchParams()
    mocks.fetchStates = [idle(), idle(), idle(), idle()]

    render(<SecureMessagePage />)

    expect(screen.getByRole("alert")).toHaveTextContent("service error")
    expect(mocks.fetchCalls[0]).toEqual([null])
    expect(mocks.replace).not.toHaveBeenCalled()
  })

  it("redirects directly when the current user can access the message", async () => {
    mocks.fetchStates = [
      {
        data: { recipientUserId: "current-user-id", subject: "Hello" },
        isLoading: false,
      },
      idle(),
      idle(),
      idle(),
    ]

    render(<SecureMessagePage />)

    expect(screen.getByLabelText("Loading")).toBeInTheDocument()
    await waitFor(() => {
      expect(mocks.replace).toHaveBeenCalledWith("/en/messages?id=message-id")
    })
    expect(mocks.fetchCalls[0]).toEqual([
      "/messaging/api/v1/messages/message-id",
    ])
    expect(mocks.fetchCalls[1]).toEqual([null, { actorType: "m2m" }])
  })

  // AB#45455: the own-token fetch can succeed (200) with the redacted
  // onboarding shape (no `subject`) when the citizen has onboarding
  // permission but doesn't own the message. That must still show the
  // account-linking confirmation, not redirect straight to the inbox.
  it("shows account linking when the own-token fetch returns the redacted message", () => {
    mocks.fetchStates = [
      { data: { recipientUserId: "linked-user-id" }, isLoading: false },
      idle(),
      { data: profile("linked-user-id"), isLoading: false },
      { data: profile("current-profile-id"), isLoading: false },
    ]

    render(<SecureMessagePage />)

    expect(screen.getByTestId("account-linking")).toHaveTextContent(
      "current-profile-id:linked-user-id:message-id",
    )
    expect(mocks.fetchCalls[1]).toEqual([null, { actorType: "m2m" }])
    expect(mocks.replace).not.toHaveBeenCalled()
  })

  it("uses the M2M fallback and presents unlinked profiles", () => {
    mocks.fetchStates = [
      { error: { status: 403 }, isLoading: false },
      {
        data: { recipientUserId: "linked-user-id" },
        isLoading: false,
      },
      { data: profile("linked-user-id"), isLoading: false },
      { data: profile("current-profile-id"), isLoading: false },
    ]

    render(<SecureMessagePage />)

    expect(screen.getByTestId("account-linking")).toHaveTextContent(
      "current-profile-id:linked-user-id:message-id",
    )
    expect(mocks.fetchCalls).toEqual([
      ["/messaging/api/v1/messages/message-id"],
      ["/messaging/api/v1/messages/message-id", { actorType: "m2m" }],
      [
        "/profile/api/v1/profiles/linked-user-id?messageId=message-id",
        { actorType: "m2m" },
      ],
      ["/profile/api/v1/profiles/current-user-id"],
    ])
    expect(mocks.replace).not.toHaveBeenCalled()
  })

  it("redirects home when the recipient profile is already linked", async () => {
    mocks.fetchStates = [
      { error: { status: 404 }, isLoading: false },
      {
        data: { recipientUserId: "linked-user-id" },
        isLoading: false,
      },
      {
        data: profile("linked-user-id", "different-primary-id"),
        isLoading: false,
      },
      { data: profile("current-profile-id"), isLoading: false },
    ]

    render(<SecureMessagePage />)

    await waitFor(() => {
      expect(mocks.replace).toHaveBeenCalledWith("/en/messages")
    })
    expect(screen.getByLabelText("Loading")).toBeInTheDocument()
  })

  it("shows an error without attempting M2M for other gateway failures", () => {
    mocks.fetchStates = [
      { error: { status: 500 }, isLoading: false },
      idle(),
      idle(),
      idle(),
    ]

    render(<SecureMessagePage />)

    expect(screen.getByRole("alert")).toHaveTextContent("service error")
    expect(mocks.fetchCalls[1]).toEqual([null, { actorType: "m2m" }])
    expect(mocks.replace).not.toHaveBeenCalled()
  })

  describe("Link landing", () => {
    // Fetch states of a message the current user owns
    const ownedMessage = (): FetchState[] => [
      {
        data: { recipientUserId: "current-user-id", subject: "Hello" },
        isLoading: false,
      },
      idle(),
      idle(),
      idle(),
    ]

    it("records one landing before redirecting when the link is marked", async () => {
      mocks.searchParams = new URLSearchParams(
        "id=message-id&landing=secure_message",
      )
      mocks.fetchStates = ownedMessage()

      render(<SecureMessagePage />)

      await waitFor(() => {
        expect(mocks.replace).toHaveBeenCalledWith("/en/messages?id=message-id")
      })
      expect(mocks.recordLanding).toHaveBeenCalledOnce()
      expect(mocks.recordLanding.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.replace.mock.invocationCallOrder[0],
      )
      expect(mocks.mutationCalls.at(-1)).toEqual([
        "/messaging/api/v1/message-actions/message-id/landings",
        { method: "POST" },
      ])
    })

    it("records no landing when the link is not marked", async () => {
      mocks.fetchStates = ownedMessage()

      render(<SecureMessagePage />)

      await waitFor(() => {
        expect(mocks.replace).toHaveBeenCalledWith("/en/messages?id=message-id")
      })
      expect(mocks.recordLanding).not.toHaveBeenCalled()
    })

    it("still redirects to the message when recording the landing fails", async () => {
      mocks.recordLanding.mockRejectedValue(new Error("gateway down"))
      mocks.searchParams = new URLSearchParams(
        "id=message-id&landing=secure_message",
      )
      mocks.fetchStates = ownedMessage()

      render(<SecureMessagePage />)

      await waitFor(() => {
        expect(mocks.replace).toHaveBeenCalledWith("/en/messages?id=message-id")
      })
    })

    it.each([
      [
        "account linking",
        [
          { data: { recipientUserId: "linked-user-id" }, isLoading: false },
          idle(),
          { data: profile("linked-user-id"), isLoading: false },
          { data: profile("current-profile-id"), isLoading: false },
        ],
      ],
      [
        "an already linked profile",
        [
          { error: { status: 404 }, isLoading: false },
          { data: { recipientUserId: "linked-user-id" }, isLoading: false },
          {
            data: profile("linked-user-id", "different-primary-id"),
            isLoading: false,
          },
          { data: profile("current-profile-id"), isLoading: false },
        ],
      ],
      ["a gateway error", [{ error: { status: 500 }, isLoading: false }]],
    ])("records no landing for %s", (_branch, fetchStates) => {
      mocks.searchParams = new URLSearchParams(
        "id=message-id&landing=secure_message",
      )
      mocks.fetchStates = fetchStates as FetchState[]

      render(<SecureMessagePage />)

      expect(mocks.recordLanding).not.toHaveBeenCalled()
    })
  })
})
