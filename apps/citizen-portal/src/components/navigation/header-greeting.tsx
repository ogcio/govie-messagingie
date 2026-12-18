"use client"

import { useTranslations } from "next-intl"
import type { ReactNode } from "react"
import styles from "./page-header.module.css"

/**
 * The span inside a `HeaderMenuItemSlot`. The slot has to stay a direct
 * child of `HeaderSecondaryMenu`; that menu drops any other child.
 * Without a name (an account with no name or email) it reads "Hi (Logout)".
 * The top bar never wraps, so a long name or email is cut short with an
 * ellipsis on narrow screens and kept whole in the tooltip.
 */
export function HeaderGreeting({
  name,
  onSignOut,
}: {
  name?: ReactNode
  onSignOut: () => void
}) {
  const t = useTranslations("navigation.header")
  const userMenuT = useTranslations("navigation.userMenu")

  return (
    <span className={styles.greeting}>
      {name ? (
        <>
          {t("greetingPrefix")}{" "}
          <span
            className={styles.greetingName}
            title={typeof name === "string" ? name : undefined}
          >
            {name}
          </span>
        </>
      ) : (
        t("greeting")
      )}
      {" ("}
      <button type='button' className={styles.logout} onClick={onSignOut}>
        {userMenuT("logout")}
      </button>
      {")"}
    </span>
  )
}
