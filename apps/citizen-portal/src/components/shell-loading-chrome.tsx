"use client"

import {
  HeaderLogo,
  HeaderMenuItemButton,
  HeaderMenuItemLink,
  HeaderMenuItemSlot,
  HeaderNext,
  HeaderPrimaryMenu,
  HeaderSecondaryMenu,
  Icon,
} from "@ogcio/design-system-react"
import { LogoHarpWhite, LogoWhite } from "@ogcio/design-system-react/logos"
import { useAuth } from "@ogcio/sag-client/react"
import { usePathname } from "next/navigation"
import { useTranslations } from "next-intl"
import { useState } from "react"
import { ApplicationFooter } from "@/components/layout/application-footer"
import { AppMainContent } from "@/components/layout/containers"
import { AppSideNav } from "@/components/navigation/app-side-nav"
import { HeaderGreeting } from "@/components/navigation/header-greeting"
import { HeaderMenuDrawer } from "@/components/navigation/header-menu-drawer"
import styles from "@/components/navigation/page-header.module.css"
import { PageLoading } from "@/components/page-loading"
import { LANG_EN, LANG_GA } from "@/const"
import { useActiveLocale } from "@/hooks/use-active-locale"
import { isLeaEnabled } from "@/lib/feature-config"
import { ZONE_CONFIG } from "@/lib/zone-config"
import type { Zone } from "@/util/get-zone-from-path"
import { clearNavSnapshot, useNavName } from "@/util/nav-snapshot"

/**
 * Lightweight authenticated chrome shown while auth/onboarding resolves.
 * Renders the static header bar + footer immediately so refresh never feels
 * like a blank page, with only the main content area showing a spinner.
 *
 * Intentionally avoids `PageHeader` (and its profile SAFE fetch) until the
 * session is ready. The Menu holds the language switch and Logout and, like
 * the page header's, shows only below 1024px with LEA on.
 */
export function ShellLoadingChrome({ zone }: { zone: Zone }) {
  const locale = useActiveLocale()
  const path = usePathname()
  const t = useTranslations("navigation.header")
  const titleT = useTranslations("navigation.title")
  const name = useNavName()
  const { signOut } = useAuth()
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const zoneRootPath = ZONE_CONFIG[zone].rootPath
  const isApplicationsSurface = path.includes("/my-submissions")

  const headerTitle =
    isApplicationsSurface && isLeaEnabled()
      ? titleT("submissions")
      : titleT(zone)
  const headerLogoHref = isApplicationsSurface
    ? `/${locale}/my-submissions`
    : `/${locale}${zoneRootPath}`

  const isEnglish = locale === LANG_EN
  const oppositeLocale = isEnglish ? LANG_GA : LANG_EN
  const oppositeLabel = isEnglish ? t("language.irish") : t("language.english")
  const languageHref = path.includes(`/${locale}/`)
    ? path.replace(`/${locale}/`, `/${oppositeLocale}/`)
    : `/${oppositeLocale}`

  const handleSignOut = () => {
    clearNavSnapshot()
    void signOut()
  }

  return (
    <>
      <HeaderNext variant='default'>
        <HeaderLogo>
          <a href={headerLogoHref} aria-label={headerTitle}>
            <LogoHarpWhite className='gi-h-10 sm:gi-hidden' />
            <LogoWhite className='gi-hidden sm:gi-block gi-h-14' />
          </a>
        </HeaderLogo>
        <HeaderSecondaryMenu>
          {isLeaEnabled() && name ? (
            <HeaderMenuItemSlot>
              <HeaderGreeting name={name} onSignOut={handleSignOut} />
            </HeaderMenuItemSlot>
          ) : null}
          <HeaderMenuItemLink href={languageHref}>
            {oppositeLabel}
          </HeaderMenuItemLink>
        </HeaderSecondaryMenu>
        <HeaderPrimaryMenu>
          <HeaderMenuItemButton
            showItemMode={isLeaEnabled() ? "mobile-only" : "always"}
            onClick={(e) => {
              e.currentTarget.blur()
              setIsDrawerOpen(true)
            }}
          >
            {t("menu")}
            <span className={styles.menuIcon}>
              <Icon icon='menu' ariaHidden />
            </span>
          </HeaderMenuItemButton>
        </HeaderPrimaryMenu>
      </HeaderNext>
      <HeaderMenuDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        name={name || headerTitle}
        onSignOut={handleSignOut}
        languageHref={languageHref}
        languageLabel={oppositeLabel}
        showProfileLink={false}
      />
      <AppMainContent aside={<AppSideNav placeholder />}>
        <PageLoading minHeight='50vh' />
      </AppMainContent>
      <ApplicationFooter />
    </>
  )
}
