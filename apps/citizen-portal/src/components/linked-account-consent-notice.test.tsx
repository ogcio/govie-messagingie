import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const guard = vi.hoisted(() => ({ showModal: false }))
const signOut = vi.hoisted(() => vi.fn())

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}))

vi.mock("@ogcio/consent/react", () => ({
  MESSAGING_CONSENT_SUBJECT: "messaging",
  useConsentGuard: () => ({ resolved: true, showModal: guard.showModal }),
}))

vi.mock("@ogcio/sag-client/react", () => ({
  useAuth: () => ({ signOut }),
}))

vi.mock("@ogcio/design-system-react", () => ({
  Button: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type='button' {...props}>
      {children}
    </button>
  ),
  ModalBody: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  ModalFooter: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  ModalTitle: ({ children }: React.PropsWithChildren) => <h2>{children}</h2>,
  ModalWrapper: ({
    children,
    isOpen,
  }: React.PropsWithChildren<{ isOpen: boolean }>) =>
    isOpen ? <div role='dialog'>{children}</div> : null,
  Paragraph: ({ children }: React.PropsWithChildren) => <p>{children}</p>,
}))

import { LinkedAccountConsentNotice } from "./linked-account-consent-notice"

describe("LinkedAccountConsentNotice", () => {
  beforeEach(() => {
    guard.showModal = false
    signOut.mockClear()
  })

  it("asks for the main account when consent is needed", () => {
    guard.showModal = true
    render(<LinkedAccountConsentNotice locale='en' />)

    expect(screen.getByRole("heading")).toHaveTextContent("title")
    expect(screen.getByText("message")).toBeInTheDocument()
    expect(screen.queryByText("accept")).not.toBeInTheDocument()
    expect(screen.queryByText("decline")).not.toBeInTheDocument()
  })

  it("signs the person out so they can sign in with the main account", () => {
    guard.showModal = true
    render(<LinkedAccountConsentNotice locale='en' />)

    fireEvent.click(screen.getByRole("button", { name: "signOut" }))

    expect(signOut).toHaveBeenCalledOnce()
  })

  it("stays out of the way when consent is already current", () => {
    render(<LinkedAccountConsentNotice locale='en' />)

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })
})
