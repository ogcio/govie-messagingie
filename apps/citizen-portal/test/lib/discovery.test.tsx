import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { NextIntlClientProvider } from "next-intl"
import type { ReactNode } from "react"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { ContentBlocks } from "@/components/discovery/content-blocks"
import {
  LifeEventsIndexView,
  LifeEventView,
  ServiceView,
} from "@/components/discovery/discovery-views"
import styles from "@/components/discovery/discovery-views.module.css"
import { LoadMaterialSymbols } from "@/components/load-material-symbols"
import pageTitleStyles from "@/components/page-title.module.css"
import type { ContentBlock, DiscoveryContent, LifeEvent } from "@/lib/discovery"
import {
  DISCOVERY_CONTENT_SCHEMA_VERSION,
  getDashboardLifeEvents,
  getDiscovery,
  getLeaJourneyIds,
  getLifeEvent,
  getServicePageParams,
  SERVICE_PAGE_PLACEHOLDER,
} from "@/lib/discovery"
import en from "@/messages/en.json"
import ga from "@/messages/ga.json"
import {
  MOCK_FIXTURES_DIR,
  MOCK_INDEX_PAGE_ID,
} from "../../scripts/static-content/config.ts"
import { buildDiscoveryContent } from "../../scripts/static-content/pipeline/index.ts"
import { createMockTransport } from "../../scripts/static-content/wagtail/index.ts"
import { writeStaticContent } from "../../scripts/static-content/write.ts"
import ServicePage from "../../src/app/[locale]/(authenticated)/discovery/[lifeEvent]/[service]/page.lea.tsx"
import { fakeAnalytics } from "../utils/analytics"

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND")
  },
  usePathname: () => "/en/discovery",
  useRouter: () => ({ push: vi.fn() }),
}))

const SCHOOL_PLACE_JOURNEY_URL =
  "https://journey.uat.services.gov.ie/journey/d48b8b19-7c36-4f90-b9a0-94daaf9e73a4"

vi.mock("@citizen-portal/shared", () => ({
  useEnv: () => ({
    hosts: {
      messages: "http://messaging.local.test:8080",
      profile: "http://profile.local.test:8080",
      dashboard: "http://dashboard.local.test:8080",
    },
  }),
}))

let outDir: string

beforeAll(async () => {
  const { content } = await buildDiscoveryContent({
    transport: createMockTransport(MOCK_FIXTURES_DIR),
    indexPageId: MOCK_INDEX_PAGE_ID,
  })
  if (!content) throw new Error("mock content should build")
  outDir = join(await mkdtemp(join(tmpdir(), "discovery-")), ".static-content")
  await writeStaticContent({ outputDir: outDir, mode: "mock", content })
})

afterAll(async () => {
  await rm(join(outDir, ".."), { recursive: true, force: true })
})

function renderIn(locale: "en" | "ga", ui: ReactNode) {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "en" ? en : ga}
    >
      {ui}
    </NextIntlClientProvider>,
  )
}

describe("getDiscovery", () => {
  it("reads the content written by fetch:static-content", () => {
    for (const locale of ["en", "ga"]) {
      const discovery = getDiscovery(locale, outDir)
      expect(discovery.locale).toBe(locale)
      expect(discovery.categories).toHaveLength(9)
      expect(discovery.lifeEvents).toHaveLength(21)
    }
  })

  it("rejects stale or foreign output, and unknown locales", async () => {
    const dir = await mkdtemp(join(tmpdir(), "discovery-stale-"))
    await writeFile(
      join(dir, "discovery.en.json"),
      JSON.stringify({ locale: "en", intro: [] }),
    )
    expect(() => getDiscovery("en", dir)).toThrow()
    expect(() => getDiscovery("fr", outDir)).toThrow()
    await rm(dir, { recursive: true, force: true })
  })

  it("throws on an unknown life event", () => {
    expect(() => getLifeEvent(getDiscovery("en", outDir), "nope")).toThrow(
      'Unknown life event "nope"',
    )
  })
})

describe("getServicePageParams", () => {
  it("lists one route per service with a page", () => {
    const discovery = getDiscovery("en", outDir)
    const lifeEvent = getLifeEvent(discovery, "child-starting-school")
    const [first, ...others] = lifeEvent.services
    const withPage = {
      ...discovery,
      lifeEvents: [
        {
          ...lifeEvent,
          services: [
            {
              ...first,
              detail: { slug: "school-place", title: "School place", body: [] },
            },
            ...others,
          ],
        },
      ],
    }
    expect(getServicePageParams(withPage)).toEqual([
      { lifeEvent: "child-starting-school", service: "school-place" },
    ])
  })

  it("returns a placeholder route when no service has a page", () => {
    const discovery = getDiscovery("en", outDir)
    const withoutPages = {
      ...discovery,
      lifeEvents: discovery.lifeEvents.map((le) => ({
        ...le,
        services: le.services.map(({ detail: _, ...service }) => service),
      })),
    }
    expect(getServicePageParams(withoutPages)).toEqual([
      SERVICE_PAGE_PLACEHOLDER,
    ])
  })

  it("renders the placeholder route as not found", async () => {
    await expect(
      ServicePage({
        params: Promise.resolve({ locale: "en", ...SERVICE_PAGE_PLACEHOLDER }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND")
  })
})

describe("getDashboardLifeEvents", () => {
  it("puts highlighted first, then one per category, four in total", () => {
    const discovery = getDiscovery("en", outDir)
    const [first, ...rest] = discovery.categories
    const highlighted = rest[2].lifeEventSlugs[1]
    const lifeEvents = discovery.lifeEvents.map((le) => ({
      ...le,
      highlighted: le.slug === highlighted,
    }))

    const picked = getDashboardLifeEvents({ ...discovery, lifeEvents })

    expect(picked.map((le) => le.slug)).toEqual([
      highlighted,
      first.lifeEventSlugs[0],
      rest[0].lifeEventSlugs[0],
      rest[1].lifeEventSlugs[0],
    ])
    expect(picked[1]).toMatchObject({
      category: first.title,
      icon: first.icon,
    })
  })
})

describe("ContentBlocks", () => {
  it("opens email links in the mail app, not a new tab", () => {
    renderIn(
      "en",
      <ContentBlocks
        blocks={[
          {
            type: "richText",
            nodes: [
              {
                type: "paragraph",
                children: [
                  {
                    type: "link",
                    href: "mailto:jobseekersforms@welfare.ie",
                    internal: false,
                    children: [
                      { type: "text", value: "jobseekersforms@welfare.ie" },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: "buttonLinks",
            links: [
              {
                text: "Email us",
                href: "mailto:jobseekersforms@welfare.ie",
                internal: false,
              },
            ],
          },
        ]}
      />,
    )
    for (const name of ["jobseekersforms@welfare.ie", "Email us"]) {
      const link = screen.getByRole("link", { name })
      expect(link).toHaveAttribute("href", "mailto:jobseekersforms@welfare.ie")
      expect(link).not.toHaveAttribute("target", "_blank")
    }
  })

  it("renders headings, lists and CTAs", () => {
    const blocks: ContentBlock[] = [
      {
        type: "richText",
        nodes: [
          {
            type: "paragraph",
            children: [{ type: "text", value: "Before you start" }],
          },
          {
            type: "list",
            ordered: false,
            children: [
              { type: "listItem", children: [{ type: "text", value: "PPSN" }] },
              {
                type: "listItem",
                children: [{ type: "text", value: "Birth certificate" }],
              },
            ],
          },
        ],
      },
      {
        type: "buttonLinks",
        links: [
          {
            text: "Start application",
            href: SCHOOL_PLACE_JOURNEY_URL,
            internal: false,
          },
        ],
      },
      { type: "heading", text: "How long it takes" },
      {
        type: "richText",
        nodes: [
          {
            type: "heading",
            level: 3,
            children: [{ type: "text", value: "Sort out work leave" }],
          },
        ],
      },
    ]

    renderIn("en", <ContentBlocks blocks={blocks} />)

    const article = screen
      .getByRole("heading", { level: 2, name: "How long it takes" })
      .closest("article")
    expect(article).toHaveClass("gi-prose")
    expect(
      screen.getByRole("heading", { level: 2, name: "How long it takes" }),
    ).not.toHaveAttribute("class")
    expect(
      screen.getByRole("heading", { level: 3, name: "Sort out work leave" }),
    ).not.toHaveAttribute("class")
    expect(
      screen.getByText("Before you start").closest("p"),
    ).not.toHaveAttribute("class")
    expect(screen.getAllByRole("listitem")).toHaveLength(2)
    const start = screen.getByRole("link", { name: "Start application" })
    expect(start).toHaveAttribute("href", SCHOOL_PLACE_JOURNEY_URL)
    expect(start).toHaveAttribute("target", "_blank")
  })

  it.each(["en", "ga"] as const)(
    "prefixes internal links with the current locale (%s)",
    (locale) => {
      const school = getLifeEvent(
        getDiscovery(locale, outDir),
        "child-starting-school",
      )

      renderIn(locale, <ContentBlocks blocks={school.body} />)

      expect(
        screen.getByRole("link", {
          name: "Transition from Secondary to Tertiary Education",
        }),
      ).toHaveAttribute(
        "href",
        `/${locale}/discovery/transition-from-secondary-to-tertiary-education`,
      )
    },
  )
})

describe("discovery views", () => {
  it("loads the CMS category icons and falls back for an unknown name", () => {
    const { container } = render(<LoadMaterialSymbols />)
    const stylesheet = container.querySelector('link[rel="stylesheet"]')
    for (const icon of [
      "elderly",
      "family_restroom",
      "medical_services",
      "volunteer_activism",
    ]) {
      expect(stylesheet).toHaveAttribute("href", expect.stringContaining(icon))
    }
    cleanup()

    const discovery = getDiscovery("en", outDir)
    discovery.categories[0].icon = "not_a_material_symbol"
    renderIn("en", <LifeEventsIndexView discovery={discovery} />)

    expect(screen.queryByText("not_a_material_symbol")).not.toBeInTheDocument()
    expect(screen.getByTestId("info")).toHaveClass(styles.categoryIcon)
  })

  it("renders the index and life event pages", () => {
    const discovery = getDiscovery("en", outDir)
    const school = getLifeEvent(discovery, "child-starting-school")

    renderIn("en", <LifeEventsIndexView discovery={discovery} />)
    expect(screen.getByText("9 categories · 21 life events")).toHaveClass(
      "gi-text-md",
      "gi-text-color-text-system-neutral-muted",
    )
    expect(
      screen.getByRole("link", { name: "Child starting school" }),
    ).toHaveAttribute("href", "/en/discovery/child-starting-school")
    cleanup()

    renderIn(
      "en",
      <LifeEventView lifeEvent={school} categoryTitle='Education & Learning' />,
    )
    expect(screen.getByText("5 services in this life event")).toHaveClass(
      "gi-text-md",
      "gi-text-color-text-system-neutral-muted",
    )
    const back = screen.getByRole("link", { name: "Back" })
    expect(back).toHaveAttribute("href", "/en/discovery")
    expect(back).not.toHaveClass("gi-link-no-visited")
    cleanup()

    renderIn(
      "en",
      <LifeEventView
        lifeEvent={getLifeEvent(discovery, "pension")}
        categoryTitle='Later Life'
      />,
    )
    expect(
      screen.getByText("There are no services in this life event yet"),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("heading", { name: "Guidance" }),
    ).not.toBeInTheDocument()
  })

  it("opens services and guidance on their own site, unless they're discovery pages", () => {
    const school = getLifeEvent(
      getDiscovery("en", outDir),
      "child-starting-school",
    )

    renderIn(
      "en",
      <LifeEventView lifeEvent={school} categoryTitle='Education & Learning' />,
    )
    const apply = screen.getByRole("link", { name: "Apply for a school place" })
    expect(apply).toHaveAttribute("href", SCHOOL_PLACE_JOURNEY_URL)
    expect(apply).toHaveAttribute("target", "_blank")
    expect(apply.closest("li")).toHaveTextContent(
      "Apply for a primary school place in one of the five pilot regions.",
    )
    expect(
      screen.getByRole("link", {
        name: "https://www.gov.ie/en/publication/appeal-a-refusal-of-admission/",
      }),
    ).toHaveAttribute(
      "href",
      "https://www.gov.ie/en/publication/appeal-a-refusal-of-admission/",
    )

    const guidance = screen.getByRole("heading", { level: 2, name: "Guidance" })
    const section = guidance.closest("section")
    expect(section).toHaveClass("gi-w-full")
    const choosing = screen.getByRole("link", {
      name: "Choosing a primary school",
    })
    expect(choosing).toHaveAttribute("target", "_blank")
    expect(section).toContainElement(choosing)
    const transition = screen.getAllByRole("link", {
      name: "Transition from Secondary to Tertiary Education",
    })
    const inGuidance = transition.find((link) => section?.contains(link))
    expect(inGuidance).toHaveAttribute(
      "href",
      "/en/discovery/transition-from-secondary-to-tertiary-education",
    )
    expect(inGuidance).not.toHaveAttribute("target", "_blank")
  })

  it("renders a service page and links back to its life event", () => {
    renderIn(
      "en",
      <ServiceView
        lifeEvent={{
          slug: "child-starting-school",
          title: "Child starting school",
        }}
        service={{
          slug: "apply-for-a-school-place",
          title: "Apply for a school place",
          body: [
            {
              type: "richText",
              nodes: [
                {
                  type: "paragraph",
                  children: [
                    { type: "text", value: "Use this service to apply." },
                  ],
                },
              ],
            },
            {
              type: "buttonLinks",
              links: [
                {
                  text: "Start application",
                  href: SCHOOL_PLACE_JOURNEY_URL,
                  internal: false,
                },
              ],
            },
          ],
        }}
      />,
    )

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Apply for a school place",
      }),
    ).toBeInTheDocument()
    expect(screen.getByText("Child starting school")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute(
      "href",
      "/en/discovery/child-starting-school",
    )
    const start = screen.getByRole("link", { name: "Start application" })
    expect(start).toHaveAttribute("href", SCHOOL_PLACE_JOURNEY_URL)
    expect(start).toHaveAttribute("target", "_blank")
  })

  it("lists life events by title, without a synthesised description", () => {
    const discovery = getDiscovery("en", outDir)
    renderIn("en", <LifeEventsIndexView discovery={discovery} />)

    const school = screen.getByRole("link", { name: "Child starting school" })
    expect(school.closest("li")?.querySelector("p")).toBeNull()
    expect(school.closest("li")).not.toHaveTextContent(
      "Enrolling a child in primary school",
    )
    expect(
      screen.getByRole("link", { name: "Birth of a Child" }).closest("li"),
    ).not.toHaveTextContent("Registering a birth")
  })

  it("uses the life-events type scale, muted eyebrow, and card divider", () => {
    const discovery = getDiscovery("en", outDir)
    const school = getLifeEvent(discovery, "child-starting-school")

    renderIn("en", <LifeEventsIndexView discovery={discovery} />)
    expect(screen.getByRole("heading", { level: 1 })).toHaveClass(
      pageTitleStyles.pageTitle,
    )
    const intro = screen.getByText(/Choose the moment you are dealing with/)
    expect(intro.closest("p")).not.toHaveAttribute("class")
    expect(intro.closest("article")).toHaveClass("gi-prose")
    expect(
      screen.getByRole("heading", { level: 2, name: "Education & Learning" }),
    ).toHaveClass("gi-text-lg", "xl:gi-text-xl")
    expect(screen.getByText("school")).toHaveClass(styles.categoryIcon)
    expect(screen.getByText("blind")).toHaveClass(styles.categoryIcon)
    expect(screen.getByText("local_florist")).toHaveClass(styles.categoryIcon)
    expect(
      screen.getByRole("link", { name: "Child starting school" }).closest("li"),
    ).toHaveClass("gi-border-b", "gi-border-color-border-system-neutral-muted")
    for (const el of [
      screen.getByRole("link", { name: "Child starting school" }).closest("ul"),
      screen
        .getByRole("link", { name: "Child starting school" })
        .closest("section"),
    ]) {
      expect(el).toHaveClass("gi-w-full")
    }
    expect(
      screen.getByRole("link", { name: "Child starting school" }),
    ).toHaveClass("gi-font-bold", "gi-text-md")
    cleanup()

    renderIn(
      "en",
      <LifeEventView lifeEvent={school} categoryTitle='Education & Learning' />,
    )
    expect(screen.getByText("Life event · Education & Learning")).toHaveClass(
      "gi-font-bold",
      "gi-text-color-text-system-neutral-muted",
    )
    expect(
      screen.getByRole("heading", { level: 1, name: "Child starting school" }),
    ).toHaveClass(pageTitleStyles.pageTitle)
    const lead = screen.getByText(/Enrolling a child in primary school/)
    expect(lead.closest("p")).not.toHaveAttribute("class")
    expect(lead.closest("article")).toHaveClass("gi-prose")
    for (const name of ["Services", "Guidance"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toHaveClass(
        "gi-text-lg",
        "xl:gi-text-xl",
      )
    }
    const apply = screen.getByRole("link", { name: "Apply for a school place" })
    expect(apply).toHaveClass("gi-font-bold", "gi-text-md")
    expect(apply.closest("li")).toHaveClass(
      "gi-border-b",
      "gi-border-color-border-system-neutral-muted",
    )
    for (const el of [apply.closest("ul"), apply.closest("section")]) {
      expect(el).toHaveClass("gi-w-full")
    }
  })

  it("renders no intro lead when the first block is not a paragraph", () => {
    const discovery = getDiscovery("en", outDir)
    const school = getLifeEvent(discovery, "child-starting-school")

    renderIn(
      "en",
      <LifeEventsIndexView
        discovery={{
          ...discovery,
          body: [{ type: "heading", text: "No lead paragraph" }],
        }}
      />,
    )
    expect(
      screen.getByRole("heading", { level: 2, name: "No lead paragraph" }),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/Choose the moment you are dealing with/),
    ).not.toBeInTheDocument()
    cleanup()

    renderIn(
      "en",
      <LifeEventView
        lifeEvent={{
          ...school,
          body: [
            {
              type: "richText",
              nodes: [
                {
                  type: "list",
                  ordered: false,
                  children: [
                    {
                      type: "listItem",
                      children: [{ type: "text", value: "Only a list" }],
                    },
                  ],
                },
              ],
            },
          ],
        }}
        categoryTitle='Education & Learning'
      />,
    )
    expect(screen.queryByText(/Enrolling a child/)).not.toBeInTheDocument()
    expect(screen.getByText("Only a list")).toBeInTheDocument()
    cleanup()

    renderIn(
      "en",
      <LifeEventView
        lifeEvent={{
          ...school,
          body: [
            {
              type: "richText",
              nodes: [
                {
                  type: "paragraph",
                  children: [{ type: "text", value: "Lead sentence." }],
                },
                {
                  type: "paragraph",
                  children: [{ type: "text", value: "Following paragraph." }],
                },
              ],
            },
          ],
        }}
        categoryTitle='Education & Learning'
      />,
    )
    expect(screen.getByText("Lead sentence.").closest("p")).not.toHaveAttribute(
      "class",
    )
    expect(
      screen.getByText("Following paragraph.").closest("p"),
    ).not.toHaveAttribute("class")
    expect(screen.getByText("Lead sentence.").closest("article")).toHaveClass(
      "gi-prose",
    )
  })
})

describe("discovery analytics", () => {
  function renderTracked(ui: ReactNode) {
    const analytics = fakeAnalytics()
    analytics.render(
      <NextIntlClientProvider locale='en' messages={en}>
        {ui}
      </NextIntlClientProvider>,
    )
    return analytics
  }

  it("reports the life events overview view", () => {
    const analytics = renderTracked(
      <LifeEventsIndexView discovery={getDiscovery("en", outDir)} />,
    )
    expect(analytics.event.mock.calls).toEqual([
      [
        {
          event: {
            category: "Life Event",
            name: "discovery-view",
            action: "Life Events Overview Viewed",
          },
        },
      ],
    ])
  })

  it("reports a life event view without saying which life event", () => {
    const analytics = renderTracked(
      <LifeEventView
        lifeEvent={getLifeEvent(
          getDiscovery("en", outDir),
          "child-starting-school",
        )}
        categoryTitle='Education & Learning'
      />,
    )
    expect(analytics.event.mock.calls).toEqual([
      [
        {
          event: {
            category: "Life Event",
            name: "life-event-view",
            action: "Life Event Viewed",
          },
        },
      ],
    ])
    expect(JSON.stringify(analytics.event.mock.calls)).not.toMatch(/school/i)
  })

  const journeyStarted = [
    {
      event: {
        category: "Life Event",
        name: "journey-start",
        action: "Journey Started",
      },
    },
  ]

  it("reports a journey start for an external service, not for guidance", () => {
    const analytics = renderTracked(
      <LifeEventView
        lifeEvent={getLifeEvent(
          getDiscovery("en", outDir),
          "child-starting-school",
        )}
        categoryTitle='Education & Learning'
      />,
    )
    analytics.event.mockClear()

    fireEvent.click(
      screen.getByRole("link", { name: "Choosing a primary school" }),
    )
    expect(analytics.event).not.toHaveBeenCalled()

    fireEvent.click(
      screen.getByRole("link", { name: "Apply for a school place" }),
    )
    expect(analytics.event.mock.calls).toEqual([journeyStarted])
    expect(JSON.stringify(analytics.event.mock.calls)).not.toMatch(
      /school|journey\.uat/i,
    )
  })

  it("reports a journey start from an external button on a service page", () => {
    const analytics = renderTracked(
      <ServiceView
        lifeEvent={{
          slug: "child-starting-school",
          title: "Child starting school",
        }}
        service={{
          slug: "apply-for-a-school-place",
          title: "Apply for a school place",
          body: [
            {
              type: "buttonLinks",
              links: [
                {
                  text: "Start application",
                  href: SCHOOL_PLACE_JOURNEY_URL,
                  internal: false,
                },
                {
                  text: "Read the guide",
                  href: "/discovery/child-starting-school",
                  internal: true,
                },
              ],
            },
          ],
        }}
      />,
    )

    fireEvent.click(screen.getByRole("link", { name: "Read the guide" }))
    expect(analytics.event).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("link", { name: "Start application" }))
    expect(analytics.event.mock.calls).toEqual([journeyStarted])
  })
})

const SCHOOL = "72aedb34-b95a-4fd8-8e7d-2ad749e2a8e5"
const MARRIAGE = "c6ec9f96-903d-4610-b830-f66f9cb69602"
const BEREAVEMENT = "0a1e7dc1-e37c-471e-ab9d-48580681712d"
const BIRTH_CERT = "3ad76467-2979-4efd-bd80-93b0613c2bf0"

const journeyLink = (id: string, env = "uat.") =>
  `https://journey.${env}services.gov.ie/journey/${id}`

const lifeEvent = (overrides: Partial<LifeEvent>): LifeEvent => ({
  id: 1,
  slug: "life-event",
  title: "Life event",
  body: [],
  highlighted: false,
  services: [],
  guidance: [],
  ...overrides,
})

const discovery = (lifeEvents: LifeEvent[]): DiscoveryContent => ({
  schemaVersion: DISCOVERY_CONTENT_SCHEMA_VERSION,
  locale: "en",
  title: "Life events",
  body: [],
  categories: [],
  lifeEvents,
})

describe("getLeaJourneyIds", () => {
  it("collects every Journey Builder journey a life event links to", () => {
    const content = discovery([
      lifeEvent({
        slug: "school",
        services: [
          {
            link: {
              text: "Apply for a school place",
              href: journeyLink(SCHOOL),
              internal: false,
            },
          },
          {
            link: {
              text: "Read more",
              href: "/discovery/school/more",
              internal: true,
            },
            detail: {
              slug: "more",
              title: "More",
              body: [
                {
                  type: "buttonLinks",
                  links: [
                    {
                      text: "Order",
                      href: journeyLink(BIRTH_CERT, ""),
                      internal: false,
                    },
                  ],
                },
              ],
            },
          },
        ],
      }),
      lifeEvent({
        slug: "marriage",
        body: [
          {
            type: "richText",
            nodes: [
              {
                type: "paragraph",
                children: [
                  {
                    type: "link",
                    href: journeyLink(MARRIAGE),
                    internal: false,
                    children: [{ type: "text", value: "Give notice" }],
                  },
                ],
              },
            ],
          },
        ],
      }),
      lifeEvent({
        slug: "bereaved",
        guidance: [
          {
            text: "Register a death",
            href: journeyLink(BEREAVEMENT, "dev."),
            internal: false,
          },
          {
            text: "Divorce guide",
            href: "https://www.courts.ie/guides/divorce",
            internal: false,
          },
          {
            text: "Social housing form",
            href: "https://forms.uat.services.gov.ie/en/68d2aeea4b6823719dfa81f6-form",
            internal: false,
          },
        ],
      }),
      lifeEvent({ slug: "no-links" }),
    ])

    expect(getLeaJourneyIds(content).toSorted()).toEqual(
      [SCHOOL, MARRIAGE, BEREAVEMENT, BIRTH_CERT].toSorted(),
    )
  })

  it("lists a journey once when several life events link to it", () => {
    const service = {
      link: { text: "Apply", href: journeyLink(SCHOOL), internal: false },
    }
    const content = discovery([
      lifeEvent({ slug: "a", services: [service] }),
      lifeEvent({ slug: "b", services: [service] }),
    ])
    expect(getLeaJourneyIds(content)).toEqual([SCHOOL])
  })

  it("reads any journey ID shape and letter case from the link", () => {
    const content = discovery([
      lifeEvent({
        guidance: [
          {
            text: "Apply",
            href: "https://journey.services.gov.ie/journey/Passport-Renewal?step=1",
            internal: false,
          },
        ],
      }),
    ])
    expect(getLeaJourneyIds(content)).toEqual(["passport-renewal"])
  })

  it("finds no LEA journeys in content without life events", () => {
    expect(getLeaJourneyIds(discovery([]))).toEqual([])
  })
})
