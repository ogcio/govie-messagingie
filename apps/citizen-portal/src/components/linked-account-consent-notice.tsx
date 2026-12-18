"use client"

import type { ConsentStatementLanguages } from "@ogcio/consent"
import {
  MESSAGING_CONSENT_SUBJECT,
  useConsentGuard,
} from "@ogcio/consent/react"
import {
  Button,
  ModalBody,
  ModalFooter,
  ModalTitle,
  ModalWrapper,
  Paragraph,
} from "@ogcio/design-system-react"
import { useAuth } from "@ogcio/sag-client/react"
import { useTranslations } from "next-intl"

/**
 * Shown instead of the consent prompt to a signed-in linked account. Consent
 * is recorded on the main account, so Accept and Decline would always fail;
 * the person is asked to sign in with the main account instead.
 *
 * Opens under the same conditions as the consent prompt.
 */
export function LinkedAccountConsentNotice({
  locale,
}: {
  locale: ConsentStatementLanguages
}) {
  const t = useTranslations("consent.linkedAccount")
  const { signOut } = useAuth()
  const { showModal } = useConsentGuard({
    subject: MESSAGING_CONSENT_SUBJECT,
    locale,
  })

  return (
    <ModalWrapper
      isOpen={showModal}
      onClose={signOut}
      position='center'
      closeOnClick={false}
      closeOnOverlayClick={false}
      closeOnEscape={false}
      closeButtonLabel={t("signOut")}
      dataTestId='linked-account-consent-notice'
    >
      <ModalTitle>{t("title")}</ModalTitle>
      <ModalBody>
        <Paragraph>{t("message")}</Paragraph>
      </ModalBody>
      <ModalFooter orientation='horizontal'>
        <Button variant='primary' appearance='default' onClick={signOut}>
          {t("signOut")}
        </Button>
      </ModalFooter>
    </ModalWrapper>
  )
}
