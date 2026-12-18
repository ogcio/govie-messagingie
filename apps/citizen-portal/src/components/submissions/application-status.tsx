"use client"

import { Tag, type TagType, TagTypeEnum } from "@ogcio/design-system-react"
import { useTranslations } from "next-intl"
import { createContext, type ReactNode, useContext, useMemo } from "react"
import type { Submission } from "@/types"

/** Key of an Application status label under `submissions.status`. */
export type ApplicationStatusLabel =
  | Submission["status"]
  | "approved"
  | "rejected"

/** What an Application's status depends on. */
export type ApplicationRun = Pick<Submission, "status" | "journeyId">

export interface ApplicationStatus {
  label: ApplicationStatusLabel
  type: TagType
}

/**
 * The citizen-facing status of an Application. Only an LEA journey ends in a
 * decision: its completed run reads Approved and its cancelled run Rejected.
 * Any other journey keeps Completed and Cancelled in a neutral colour, so no
 * outcome is implied.
 */
export function applicationStatus(
  { status, journeyId }: ApplicationRun,
  leaJourneyIds: ReadonlySet<string>,
): ApplicationStatus {
  const isLeaJourney = leaJourneyIds.has(journeyId.toLowerCase())
  switch (status) {
    case "initiated":
      return { label: "initiated", type: TagTypeEnum.Warning }
    case "submitted":
      return { label: "submitted", type: TagTypeEnum.Default }
    case "processing":
      return { label: "processing", type: TagTypeEnum.Info }
    case "completed":
      return isLeaJourney
        ? { label: "approved", type: TagTypeEnum.Success }
        : { label: "completed", type: TagTypeEnum.Default }
    case "cancelled":
      return isLeaJourney
        ? { label: "rejected", type: TagTypeEnum.Error }
        : { label: "cancelled", type: TagTypeEnum.Default }
    default: {
      const _exhaustive: never = status
      return _exhaustive
    }
  }
}

const NO_LEA_JOURNEYS: ReadonlySet<string> = new Set()

const LeaJourneysContext = createContext<ReadonlySet<string>>(NO_LEA_JOURNEYS)

/** Supplies the IDs of the journeys that life events link to. */
export function LeaJourneysProvider({
  journeyIds,
  children,
}: {
  journeyIds: readonly string[]
  children: ReactNode
}) {
  const value = useMemo(
    () => new Set(journeyIds.map((id) => id.toLowerCase())),
    [journeyIds],
  )
  return (
    <LeaJourneysContext.Provider value={value}>
      {children}
    </LeaJourneysContext.Provider>
  )
}

/** The Application status, read against the LEA journeys in context. */
export function useApplicationStatus(
  submission: ApplicationRun,
): ApplicationStatus {
  return applicationStatus(submission, useContext(LeaJourneysContext))
}

export function ApplicationStatusTag({
  submission,
}: {
  submission: ApplicationRun
}) {
  const t = useTranslations("submissions.status")
  const { label, type } = useApplicationStatus(submission)
  return <Tag text={t(label)} type={type} />
}
