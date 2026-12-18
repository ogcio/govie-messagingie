"use client"

import { useCrossZoneLink } from "@citizen-portal/shared"
import {
  HeaderLogo,
  HeaderMenuItemButton,
  HeaderMenuItemLink,
  HeaderMenuItemSlot,
  HeaderNext,
  HeaderPrimaryMenu,
  HeaderSecondaryMenu,
  HeaderTitle,
  Icon,
  ListItem,
} from "@ogcio/design-system-react"
import { LogoHarpWhite, LogoWhite } from "@ogcio/design-system-react/logos"
import { usePathname } from "next/navigation"
import { useTranslations } from "next-intl"
import { type ReactNode, useEffect, useId, useState } from "react"
import { InboxUnreadBadge } from "@/components/messages/inbox-unread-badge"
import { useInboxUnreadCount } from "@/components/messages/use-inbox-unread-count"
import { LANG_EN, LANG_GA } from "@/const"
import { useActiveLocale } from "@/hooks/use-active-locale"
import { useShowApplicationLinks } from "@/hooks/use-show-application-links"
import type { Locale } from "@/i18n/locale"
import { isLeaEnabled } from "@/lib/feature-config"
import { ZONE_CONFIG } from "@/lib/zone-config"
import { getZoneFromPath } from "@/util/get-zone-from-path"
import { clearNavSnapshot } from "@/util/nav-snapshot"
import { HeaderGreeting } from "./header-greeting"
import { HeaderMenuDrawer } from "./header-menu-drawer"
import styles from "./page-header.module.css"
import { type AppNavItem, useAppNavItems } from "./use-app-nav-items"
import { useClientHref } from "./use-client-href"

/**
 * Shared header for every authenticated zone.
 *
 * LEA on (desktop): greeting and language in the top bar, Profile in the
 * primary slot, destinations in the side nav. LEA off: language only in
 * the top bar, with a Menu button that opens the drawer.
 *
 * The onboarding variant serves citizens who are not onboarded yet, so it
 * offers nothing they cannot use: with LEA on, only the greeting and
 * language in the top bar (in the Menu below 1024px, where the bar is
 * hidden); with LEA off, the "Onboarding" service title and the Menu.
 */
export function PageHeader({
  publicName,
  onSignOut,
  variant = "default",
  logoHref,
  languageHref: languageHrefOverride,
  locale: localeOverride,
}: {
  /** Usually `<PublicName>`; a plain string for pre-profile surfaces. */
  publicName: ReactNode
  onSignOut: () => void
  variant?: "default" | "onboarding"
  logoHref?: string
  languageHref?: string
  /**
   * The language the page is shown in, for pages whose URL has no language
   * segment. The saved language can still hold the previous choice there.
   */
  locale?: Locale
}) {
  const activeLocale = useActiveLocale()
  const locale = localeOverride ?? activeLocale
  const path = usePathname()
  const t = useTranslations("navigation.header")
  const titleT = useTranslations("navigation.title")
  const unreadT = useTranslations("home.folders")
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  // The header stays mounted across client navigations, so a drawer
  // opened on the dashboard would still be open on Life Events.
  useEffect(() => {
    setIsDrawerOpen(false)
  }, [path])
  const showApplicationLinks = useShowApplicationLinks()
  const lea = isLeaEnabled()
  const navItems = useAppNavItems(localeOverride)
  const { count: unreadCount, isLoading: unreadLoading } =
    useInboxUnreadCount(showApplicationLinks)
  const menuUnreadId = useId()

  const zone = getZoneFromPath(path)
  const zoneRootPath = ZONE_CONFIG[zone].rootPath

  const onboarding = variant === "onboarding"
  const isApplicationsSurface = path.includes("/my-submissions")
  const headerTitle = onboarding
    ? t("onboarding")
    : isApplicationsSurface
      ? titleT("submissions")
      : titleT(zone)
  const headerLogoHref =
    logoHref ??
    (isApplicationsSurface
      ? `/${locale}/my-submissions`
      : `/${locale}${zoneRootPath}`)
  const logo = useClientHref(headerLogoHref)

  const crossZone = useCrossZoneLink()
  const profileHref = crossZone("profile", `/${locale}/my-profile`)

  const isEnglish = locale === LANG_EN
  const oppositeLocale = isEnglish ? LANG_GA : LANG_EN
  const oppositeLabel = isEnglish ? t("language.irish") : t("language.english")
  const languageHref =
    languageHrefOverride ??
    (path.includes(`/${locale}/`)
      ? path.replace(`/${locale}/`, `/${oppositeLocale}/`)
      : `/${oppositeLocale}`)

  const handleSignOut = () => {
    clearNavSnapshot()
    onSignOut()
  }

  const showTitle = onboarding && !lea
  const showProfileCta = lea && !onboarding && showApplicationLinks
  const menuMobileOnly = showProfileCta || (onboarding && lea)
  const messagesLabel = t("drawer.messages")
  const messagesAriaLabel =
    !unreadLoading && unreadCount > 0
      ? `${messagesLabel}, ${unreadT("unreadBadge", { count: unreadCount })}`
      : messagesLabel
  // The menu only flags unread mail when its drawer links to Messages.
  const menuHasUnread =
    !unreadLoading &&
    unreadCount > 0 &&
    showApplicationLinks &&
    navItems.some((item) => item.id === "messages")

  return (
    <>
      <HeaderNext variant='default'>
        <HeaderLogo>
          <a href={logo.href} aria-label={headerTitle} onClick={logo.onClick}>
            <LogoHarpWhite className='gi-h-10 sm:gi-hidden' />
            <LogoWhite className='gi-hidden sm:gi-block gi-h-14' />
          </a>
        </HeaderLogo>
        {showTitle ? <HeaderTitle>{headerTitle}</HeaderTitle> : null}
        <HeaderSecondaryMenu>
          {lea ? (
            <HeaderMenuItemSlot>
              <HeaderGreeting name={publicName} onSignOut={handleSignOut} />
            </HeaderMenuItemSlot>
          ) : null}
          <HeaderMenuItemLink href={languageHref}>
            {oppositeLabel}
          </HeaderMenuItemLink>
        </HeaderSecondaryMenu>
        <HeaderPrimaryMenu>
          {showProfileCta ? (
            <HeaderMenuItemLink
              href={profileHref}
              icon='person'
              showItemMode='desktop-only'
            >
              {t("profile")}
            </HeaderMenuItemLink>
          ) : null}
          <HeaderMenuItemButton
            showItemMode={menuMobileOnly ? "mobile-only" : "always"}
            aria-describedby={menuHasUnread ? menuUnreadId : undefined}
            onClick={(e) => {
              e.currentTarget.blur()
              setIsDrawerOpen(true)
            }}
          >
            {t("menu")}
            <span className={styles.menuIcon}>
              <Icon icon='menu' ariaHidden />
              {menuHasUnread ? (
                <span
                  className={styles.menuDot}
                  data-testid='menu-unread-dot'
                />
              ) : null}
            </span>
            {/* Hidden keeps it out of the button name ("Menu"); the
              description still reads it. */}
            {menuHasUnread ? (
              <span id={menuUnreadId} hidden>
                {unreadT("unreadBadge", { count: unreadCount })}
              </span>
            ) : null}
          </HeaderMenuItemButton>
        </HeaderPrimaryMenu>
      </HeaderNext>
      <HeaderMenuDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        // A nameless account must not leave the drawer heading empty.
        name={publicName || headerTitle}
        profileHref={profileHref}
        onSignOut={handleSignOut}
        languageHref={languageHref}
        languageLabel={oppositeLabel}
        showProfileLink={showApplicationLinks}
      >
        {showApplicationLinks
          ? navItems.map((item) =>
              item.id === "messages" ? (
                <li key={item.id} className={styles.messagesItem}>
                  <DrawerNavItem item={item} ariaLabel={messagesAriaLabel} />
                  <span className={styles.badgeSlot}>
                    <InboxUnreadBadge />
                  </span>
                </li>
              ) : (
                <li key={item.id}>
                  <DrawerNavItem item={item} />
                </li>
              ),
            )
          : null}
      </HeaderMenuDrawer>
    </>
  )
}

function DrawerNavItem({
  item,
  ariaLabel,
}: {
  item: AppNavItem
  ariaLabel?: string
}) {
  const client = useClientHref(item.href)
  return (
    <ListItem
      href={client.href}
      label={item.label}
      aria-label={ariaLabel}
      bold
      onClick={client.onClick}
    />
  )
}
