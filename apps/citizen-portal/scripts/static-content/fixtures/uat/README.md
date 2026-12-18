# UAT pages

Responses recorded from the UAT CMS through the Information Mediator
(landing page 207788) on 2026-11-25: one `GET /v2/pages/<id>/` response per
page in `<locale>/<id>.json`, and each GA page names its EN page in
`_translation_of`, as in the mock fixtures. That's the EN and GA landing
pages and 27 life events with their GA translations. No service links to a
CMS page outside the life events.

The content builds as recorded, with no edits by hand:

- Ten life events are in no category, so the build leaves them out of the
  list with a warning. Five are the pages the `-demo` and newer pages
  replaced: `207792` (birth of a child), `208319` (child starting school),
  `208325` (accessing social housing), `208339` (marriage) and `208353`
  (death of a loved one).
- The other five are only linked from a service of another life event, and
  each becomes that service's `/discovery/<life-event>/<service>` page:
  `214305` (order a birth certificate), `214393` (apply for a school place),
  `214553` (order a death certificate), `214557` (order a marriage
  certificate) and `214561` (apply for social housing support).

## Re-recording

On the VPN, with the proxy-mode variables set (see `../../README.md`):

```bash
pnpm record:static-content-uat
```

It replaces `pages/` with what the pipeline requests from UAT, landing page
207788: the landing page, its life events, the CMS pages their services link
to, and the GA translation of each. It warns when no service links to a
page with a body that no category lists, since `next build` then generates
no `/discovery/<life-event>/<service>` page and `output: "export"` fails a
dynamic route with none: add such a service to a life event by hand and
note it here. Then update the date and notes here.

## Lifetime

A stopgap: mock mode (`pnpm dev`, and `pnpm build` without proxy settings)
serves them until UAT is flagged as stable. Then resolve the `TODO`s in
`config.ts`, `fetch.ts` and `test/static-content/write.test.ts`, delete
`record-uat-fixtures.ts` and its `record:static-content-uat` script in
`package.json`, and delete this directory.
