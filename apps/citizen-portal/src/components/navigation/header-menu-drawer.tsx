"use client"

import { DrawerBody, DrawerWrapper } from "@ogcio/design-system-react"
import { useTranslations } from "next-intl"
import type { ComponentProps } from "react"
import { UserMenuDrawer } from "./user-menu-drawer"

/** The drawer the header Menu opens, shared by the page and loading headers. */
export function HeaderMenuDrawer({
  isOpen,
  onClose,
  ...menu
}: ComponentProps<typeof UserMenuDrawer> & {
  isOpen: boolean
  onClose: () => void
}) {
  const t = useTranslations("navigation.header")

  return (
    <DrawerWrapper
      isOpen={isOpen}
      onClose={onClose}
      position='right'
      closeButtonLabel={t("drawer.close")}
      closeButtonSize='large'
    >
      <DrawerBody>
        <UserMenuDrawer {...menu} />
      </DrawerBody>
    </DrawerWrapper>
  )
}
