import { fireEvent, render, screen, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const auth = vi.hoisted(() => ({
  user: null as { name?: string; email?: string; sub?: string } | null,
  signOut: vi.fn(),
}))

// Only the auth hook is used at runtime; the role-name constants keep
// ZONE_CONFIG importable.
vi.mock("@ogcio/sag-client/react", () => ({
  useAuth: () => auth,
  MESSAGING_PUBLIC_SERVANT_ROLE_NAME: "Messaging Public Servant",
  PROFILE_PUBLIC_SERVANT_ROLE_NAME: "Profile Public Servant",
  DASHBOARD_PUBLIC_SERVANT_ROLE_NAME: "Dashboard Public Servant",
}))

let mockSearch = ""
let mockLocale: "en" | "ga" = "en"

vi.mock("next/navigation", () => ({
  usePathname: () => "/onboarding",
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(mockSearch),
}))

vi.mock("next-intl", () => ({
  useLocale: () => mockLocale,
  useTranslations: (namespace: string) => (key: string) => {
    const STRINGS: Record<string, string> = {
      "navigation.header.menu": "Menu",
      "navigation.header.onboarding": "Onboarding",
      "navigation.header.greeting": "Hi",
      "navigation.header.greetingPrefix": "Hi,",
      "navigation.header.profile": "Profile",
      "navigation.header.language.english": "English",
      "navigation.header.language.irish": "Gaeilge",
      "navigation.header.drawer.close": "Close",
      "navigation.userMenu.logout": "Logout",
    }
    return STRINGS[`${namespace}.${key}`] ?? `${namespace}.${key}`
  },
}))

const flags = vi.hoisted(() => ({ lea: true }))
vi.mock("@/lib/feature-config", () => ({
  isZoneEnabled: () => true,
  getEnabledLandingZone: (zone: string) => zone,
  isLeaEnabled: () => flags.lea,
  isJourneyIntegrationEnabled: () => true,
}))

// A citizen who is not onboarded has no application links.
vi.mock("@/hooks/use-show-application-links", () => ({
  useShowApplicationLinks: () => false,
}))

vi.mock("@/components/messages/use-inbox-unread-count", () => ({
  useInboxUnreadCount: () => ({ count: 0, isLoading: false }),
}))

vi.mock("@/components/messages/inbox-unread-badge", () => ({
  InboxUnreadBadge: () => null,
}))

const navSnapshot = vi.hoisted(() => ({ clearNavSnapshot: vi.fn() }))
vi.mock("@/util/nav-snapshot", () => navSnapshot)

vi.mock("@citizen-portal/shared", () => ({
  CitizenSagProvider: ({ children }: { children: ReactNode }) => children,
  useCrossZoneLink: () => (_zone: string, p: string) => p,
  useEnv: () => ({
    hosts: {
      messages: "http://messaging.local.test:8080",
      profile: "http://profile.local.test:8080",
      dashboard: "http://dashboard.local.test:8080",
    },
  }),
}))

vi.mock("@/components/layout/application-footer", () => ({
  ApplicationFooter: () => null,
}))

vi.mock("@/components/layout/containers", () => ({
  AppMainContent: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}))

// Design-system primitives as plain elements: the test reads roles,
// names and hrefs, and only the showItemMode DS prop. The real secondary menu
// drops any child that is not a menu link or slot; these stand-ins render
// everything, so that rule is not covered here.
vi.mock("@ogcio/design-system-react", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Container: Pass,
    HeaderNext: Pass,
    HeaderLogo: Pass,
    HeaderTitle: ({ children }: { children?: ReactNode }) => (
      <h1>{children}</h1>
    ),
    HeaderPrimaryMenu: Pass,
    HeaderSecondaryMenu: Pass,
    HeaderMenuItemSlot: Pass,
    HeaderMenuItemButton: ({
      children,
      onClick,
      showItemMode,
    }: {
      children: ReactNode
      onClick?: () => void
      showItemMode?: string
    }) => (
      <button
        type='button'
        onClick={onClick}
        data-show-item-mode={showItemMode}
      >
        {children}
      </button>
    ),
    HeaderMenuItemLink: ({
      href,
      children,
    }: {
      href: string
      children: ReactNode
    }) => <a href={href}>{children}</a>,
    Icon: () => null,
    Heading: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
    DrawerWrapper: ({
      children,
      isOpen,
    }: {
      children?: ReactNode
      isOpen?: boolean
    }) => (
      <div data-testid='drawer' hidden={!isOpen}>
        {children}
      </div>
    ),
    DrawerBody: Pass,
    ListItem: ({ href, label }: { href: string; label: string }) => (
      <a href={href}>{label}</a>
    ),
  }
})

vi.mock("@ogcio/design-system-react/logos", () => ({
  LogoHarpWhite: () => null,
  LogoWhite: () => null,
}))

import { OnboardingShell } from "@/components/onboarding-shell"

function renderShell() {
  return render(
    <OnboardingShell>
      <p>Upgrade your MyGovID account</p>
    </OnboardingShell>,
  )
}

describe("OnboardingShell header", () => {
  beforeEach(() => {
    auth.user = { name: "Jane Citizen", email: "jane@example.com", sub: "u1" }
    auth.signOut.mockReset()
    navSnapshot.clearNavSnapshot.mockReset()
    flags.lea = true
    mockSearch = ""
    mockLocale = "en"
  })

  describe("with LEA on", () => {
    it("greets the citizen by name with a Logout button", () => {
      renderShell()

      expect(
        screen.getByRole("button", { name: "Logout" }).parentElement,
      ).toHaveTextContent("Hi, Jane Citizen (Logout)")
      expect(screen.getByRole("button", { name: "Logout" })).toBeVisible()
    })

    it("shows no title or Profile", () => {
      renderShell()

      expect(screen.queryByRole("heading", { name: "Onboarding" })).toBeNull()
      expect(screen.queryByRole("link", { name: "Profile" })).toBeNull()
    })

    it("offers Logout and the language switch from a narrow-screen Menu", () => {
      renderShell()

      const menu = screen.getByRole("button", { name: /Menu/ })
      expect(menu).toHaveAttribute("data-show-item-mode", "mobile-only")
      fireEvent.click(menu)

      const drawer = within(screen.getByTestId("drawer"))
      expect(drawer.getByRole("link", { name: "Gaeilge" })).toBeVisible()
      expect(drawer.getByRole("button", { name: "Logout" })).toBeVisible()
    })

    it("switches language without leaving onboarding or losing the source", () => {
      mockSearch = "source=journey"
      renderShell()

      expect(screen.getByRole("link", { name: "Gaeilge" })).toHaveAttribute(
        "href",
        "/onboarding?lng=ga&source=journey",
      )
    })

    it("keeps the logo on the onboarding page, named Onboarding", () => {
      renderShell()

      expect(screen.getByRole("link", { name: "Onboarding" })).toHaveAttribute(
        "href",
        "/onboarding",
      )
    })

    it("clears the stored navigation state and signs out on Logout", () => {
      renderShell()

      fireEvent.click(screen.getByRole("button", { name: "Logout" }))

      expect(navSnapshot.clearNavSnapshot).toHaveBeenCalledOnce()
      expect(auth.signOut).toHaveBeenCalledOnce()
    })

    it("greets by email when the account has no name", () => {
      auth.user = { email: "jane@example.com", sub: "u1" }
      renderShell()

      expect(
        screen.getByRole("button", { name: "Logout" }).parentElement,
      ).toHaveTextContent("Hi, jane@example.com (Logout)")
    })

    it("keeps the full name as a tooltip when a narrow screen cuts it short", () => {
      auth.user = { email: "bartholomew.featherstonehaugh@example.com" }
      renderShell()

      expect(
        screen.getByTitle("bartholomew.featherstonehaugh@example.com"),
      ).toHaveTextContent("bartholomew.featherstonehaugh@example.com")
    })

    it("greets without a name when the account has no name or email", () => {
      auth.user = { sub: "u1" }
      renderShell()

      const logout = screen.getByRole("button", { name: "Logout" })
      expect(logout.parentElement).toHaveTextContent(/^Hi \(Logout\)$/)
      expect(screen.queryByText(/u1/)).toBeNull()
    })
  })

  describe.each([
    ["on", true],
    ["off", false],
  ])("language switch with LEA %s", (_label, lea) => {
    beforeEach(() => {
      flags.lea = lea
    })

    afterEach(() => {
      document.cookie = "NEXT_LOCALE=; max-age=0; path=/"
    })

    it("offers English on an Irish page even when English was saved before", () => {
      document.cookie = "NEXT_LOCALE=en; path=/"
      mockLocale = "ga"
      mockSearch = "lng=ga"
      renderShell()

      // With LEA off the drawer repeats the switch.
      for (const link of screen.getAllByRole("link", { name: "English" })) {
        expect(link).toHaveAttribute("href", "/onboarding?lng=en")
      }
      expect(screen.queryByRole("link", { name: "Gaeilge" })).toBeNull()
    })

    it("offers Gaeilge on an English page even when Irish was saved before", () => {
      document.cookie = "NEXT_LOCALE=ga; path=/"
      mockLocale = "en"
      mockSearch = "lng=en&source=journey"
      renderShell()

      for (const link of screen.getAllByRole("link", { name: "Gaeilge" })) {
        expect(link).toHaveAttribute(
          "href",
          "/onboarding?lng=ga&source=journey",
        )
      }
      expect(screen.queryByRole("link", { name: "English" })).toBeNull()
    })
  })

  describe("with LEA off", () => {
    beforeEach(() => {
      flags.lea = false
    })

    it("keeps the Onboarding title and the Menu, with no greeting", () => {
      renderShell()

      expect(screen.getByRole("heading", { name: "Onboarding" })).toBeVisible()
      expect(screen.getByRole("button", { name: /Menu/ })).toBeVisible()
      expect(screen.queryByTitle("Jane Citizen")).toBeNull()
    })

    it("heads the drawer Onboarding when the account has no name or email", () => {
      auth.user = { sub: "u1" }
      renderShell()
      fireEvent.click(screen.getByRole("button", { name: /Menu/ }))

      expect(
        screen.getByRole("heading", { level: 2, name: "Onboarding" }),
      ).toBeInTheDocument()
    })
  })
})
