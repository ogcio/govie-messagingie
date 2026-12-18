import sanitizeHtml from "sanitize-html"
import styles from "./message-detail.module.css"

// Keep in step with messaging-api parseRichText. A new tab is target="_blank"
// only; rel is replaced so the sender cannot set opener.
function anchorForNewTab(
  tagName: string,
  attribs: sanitizeHtml.Attributes,
): sanitizeHtml.Tag {
  const next = { ...attribs }
  const opensNewTab = next.target?.trim().toLowerCase() === "_blank"
  delete next.target
  delete next.rel
  if (opensNewTab) {
    next.target = "_blank"
    next.rel = "noopener noreferrer"
  }
  return { tagName, attribs: next }
}

// Same allowlist as messaging-api parseRichText. Applied again here so the
// innerHTML sink only receives HTML this function just sanitized.
const RICH_TEXT_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "br",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "ul",
    "ol",
    "li",
    "blockquote",
    "a",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "pre",
    "code",
    "hr",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "img",
  ],
  allowedAttributes: {
    a: ["href", "title", "target", "rel"],
    img: ["src", "alt", "title", "width", "height"],
    th: ["colspan", "rowspan"],
    td: ["colspan", "rowspan"],
  },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesByTag: {
    img: ["http", "https", "data"],
  },
  allowProtocolRelative: false,
  transformTags: { a: anchorForNewTab },
}

export function SecureEmailViewer({ content }: { content: string }) {
  return (
    <div
      className={styles.richText}
      dangerouslySetInnerHTML={{
        __html: sanitizeHtml(content, RICH_TEXT_OPTIONS),
      }}
    />
  )
}
