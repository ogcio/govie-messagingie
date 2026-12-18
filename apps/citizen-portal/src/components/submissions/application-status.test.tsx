import { describe, expect, it, vi } from "vitest"
import { applicationStatus } from "./application-status"

vi.mock("@ogcio/design-system-react", () => ({
  TagTypeEnum: {
    Default: "default",
    Info: "info",
    Warning: "warning",
    Success: "success",
    Error: "error",
  },
  Tag: () => null,
}))

const LEA_JOURNEY = "lea-journey"
const OTHER_JOURNEY = "other-journey"
const leaJourneyIds = new Set([LEA_JOURNEY])

describe("applicationStatus", () => {
  it.each([
    ["initiated", "initiated", "warning"],
    ["submitted", "submitted", "default"],
    ["processing", "processing", "info"],
    ["completed", "approved", "success"],
    ["cancelled", "rejected", "error"],
  ] as const)(
    "an LEA journey's %s run reads %s (%s)",
    (status, label, type) => {
      expect(
        applicationStatus({ status, journeyId: LEA_JOURNEY }, leaJourneyIds),
      ).toEqual({ label, type })
    },
  )

  it.each([
    ["initiated", "initiated", "warning"],
    ["submitted", "submitted", "default"],
    ["processing", "processing", "info"],
    ["completed", "completed", "default"],
    ["cancelled", "cancelled", "default"],
  ] as const)(
    "another journey's %s run reads %s (%s)",
    (status, label, type) => {
      expect(
        applicationStatus({ status, journeyId: OTHER_JOURNEY }, leaJourneyIds),
      ).toEqual({ label, type })
    },
  )

  it("matches a journey ID whatever its letter case", () => {
    expect(
      applicationStatus(
        { status: "completed", journeyId: "LEA-Journey" },
        leaJourneyIds,
      ),
    ).toEqual({ label: "approved", type: "success" })
  })
})
