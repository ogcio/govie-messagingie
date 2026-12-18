"use client"

import { useAuth, useGatewayFetch } from "@ogcio/sag-client/react"
import { type Profile, profileApi } from "@/api/profile"

export interface LinkedAccountState {
  /** False until the profile lookup settles. */
  resolved: boolean
  /** The signed-in account is linked to a main account. */
  isLinked: boolean
}

/**
 * Whether the signed-in account is linked to a main account. Consent is
 * recorded on the main account only, so a linked account cannot answer the
 * consent prompt.
 *
 * A failed lookup resolves as "not linked", so the usual prompt still appears
 * rather than the gate being skipped.
 */
export function useLinkedAccount(): LinkedAccountState {
  const sub = useAuth().user?.sub
  const { data, error } = useGatewayFetch<Profile>(
    sub ? profileApi.detailKey(sub) : null,
  )

  return {
    resolved: !sub || Boolean(data) || Boolean(error),
    isLinked: data !== undefined && data.id !== data.primaryUserId,
  }
}
