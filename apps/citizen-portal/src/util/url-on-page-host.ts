/**
 * One static export is served by every portal host. Proxy addresses baked
 * against another host are called on the host that served the page.
 */
const PAGE_PROXY_PREFIXES = ["/_next/analytics-api", "/_next/ff"]

export function urlOnPageHost(configured: string): string {
  let url: URL
  try {
    url = new URL(configured)
  } catch {
    return configured
  }
  const proxied = PAGE_PROXY_PREFIXES.some(
    (prefix) =>
      url.pathname === prefix || url.pathname.startsWith(`${prefix}/`),
  )
  if (!proxied || typeof window === "undefined") {
    return configured
  }
  return `${window.location.origin}${url.pathname}${url.search}`
}
