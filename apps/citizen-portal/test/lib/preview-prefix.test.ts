import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { parse } from "yaml"

const REPO_ROOT = resolve(__dirname, "../../../..")
const APP_ROOT = resolve(__dirname, "../..")
const STATIC_EXPORT_STEPS =
  "/.azure/steps/citizen-portal-static-export.yml@self"

function dockerfileNextPublicEnvNames() {
  const dockerfile = readFileSync(resolve(APP_ROOT, "Dockerfile"), "utf8")
  const names = new Set<string>()
  for (const line of dockerfile.split("\n")) {
    const match = line.match(/^ENV\s+(NEXT_PUBLIC_[A-Z0-9_]+)=/)
    if (match) names.add(match[1])
  }
  return [...names].sort()
}

describe("citizen-portal pull request preview automation", () => {
  it("passes the preview-prefix shell tests", () => {
    const out = execFileSync("sh", ["scripts/preview-prefix.test.sh"], {
      cwd: APP_ROOT,
      encoding: "utf8",
    })
    expect(out.trim()).toBe("ok")
  })

  it("passes every Dockerfile NEXT_PUBLIC_ variable to the PR static export build", () => {
    const pipeline = parse(
      readFileSync(
        resolve(REPO_ROOT, ".azure/pipeline-citizen-portal.yml"),
        "utf8",
      ),
    ) as {
      extends: {
        parameters: {
          preBuildJobs: Array<{
            job?: string
            steps?: Array<{
              template?: string
              parameters?: Record<string, string>
            }>
          }>
        }
      }
    }

    const previewJob = pipeline.extends.parameters.preBuildJobs.find(
      (job) => job.job === "publishPullRequestPreview",
    )
    expect(previewJob?.steps?.[0]).toEqual({
      template: STATIC_EXPORT_STEPS,
      parameters: { enableLea: "$(nextPublicEnableLea)" },
    })

    const steps = parse(
      readFileSync(
        resolve(REPO_ROOT, STATIC_EXPORT_STEPS.replace(/^\/|@self$/g, "")),
        "utf8",
      ),
    ) as {
      steps: Array<{ displayName?: string; env?: Record<string, string> }>
    }
    const buildStep = steps.steps.find(
      (step) => step.displayName === "Build the static export",
    )
    const configuredEnv = new Set(Object.keys(buildStep?.env ?? {}))

    // Topology flags and error form ID have static defaults in env.client.ts
    // and are not passed in the Dockerfile either unless needed.
    const requiredFromDockerfile = dockerfileNextPublicEnvNames().filter(
      (name) =>
        ![
          "NEXT_PUBLIC_ENABLE_DASHBOARD",
          "NEXT_PUBLIC_ENABLE_MESSAGING",
          "NEXT_PUBLIC_ENABLE_JOURNEY_INTEGRATION",
          "NEXT_PUBLIC_ENABLE_PAYMENTS_INTEGRATION",
          "NEXT_PUBLIC_ENABLE_FORMS_INTEGRATION",
        ].includes(name),
    )

    for (const name of requiredFromDockerfile) {
      expect(
        configuredEnv.has(name),
        `missing ${name} in publishPullRequestPreview Build the static export env`,
      ).toBe(true)
    }
  })

  it("reconciles closed previews on main outside smoke-test-gated postDeploymentJobs", () => {
    const pipeline = parse(
      readFileSync(
        resolve(REPO_ROOT, ".azure/pipeline-citizen-portal.yml"),
        "utf8",
      ),
    ) as {
      extends: {
        parameters: {
          preBuildJobs: Array<{ job?: string; condition?: string }>
          postDeploymentJobs: Array<{
            job?: string
            steps?: Array<{ displayName?: string }>
          }>
        }
      }
    }

    const cleanupJob = pipeline.extends.parameters.preBuildJobs.find(
      (job) => job.job === "cleanupClosedPreviews",
    )
    expect(cleanupJob).toBeDefined()
    expect(cleanupJob?.condition).toContain("PullRequest")

    const publishJob = pipeline.extends.parameters.postDeploymentJobs.find(
      (job) => job.job === "publishStaticExport",
    )
    const stepNames = (publishJob?.steps ?? []).map((s) => s.displayName)
    expect(stepNames).not.toContain("Drop merged and stale previews")
  })

  it("publishes the LEA image export under lea/ and a build without LEA under main/ on UAT", () => {
    type Job = {
      job?: string
      steps?: Array<{
        template?: string
        parameters?: Record<string, string>
        inputs?: { inlineScript?: string }
      }>
    }
    const pipeline = parse(
      readFileSync(
        resolve(REPO_ROOT, ".azure/pipeline-citizen-portal.yml"),
        "utf8",
      ),
    ) as {
      variables: Array<Record<string, Array<{ name?: string; value?: string }>>>
      extends: {
        parameters: {
          postDeploymentJobs: Array<Job | Record<string, Job[]>>
        }
      }
    }

    const prefixes = pipeline.variables
      .filter((entry) => !("group" in entry) && !("template" in entry))
      .map((branch) => Object.values(branch)[0])
      .map((vars) => vars.find((v) => v.name === "staticExportPrefix")?.value)
    expect(prefixes).toEqual(["main", "lea", "main"])

    const [condition, [withoutLea]] =
      pipeline.extends.parameters.postDeploymentJobs
        .flatMap((entry) => Object.entries(entry))
        .find(
          ([, jobs]) =>
            Array.isArray(jobs) &&
            jobs[0]?.job === "publishStaticExportWithoutLea",
        ) as [string, Job[]]
    expect(condition).toContain("eq(variables.targetEnv, 'uat')")
    expect(withoutLea.steps?.[0]).toEqual({
      template: STATIC_EXPORT_STEPS,
      parameters: { enableLea: "false" },
    })
    expect(withoutLea.steps?.[1].inputs?.inlineScript).toMatch(/ main$/)
  })

  it("registers main as a preview on UAT once main/ is published", () => {
    type Step = {
      condition?: string
      inputs?: { inlineScript?: string }
    }
    type Job = { job?: string; steps?: Step[] }
    const pipeline = parse(
      readFileSync(
        resolve(REPO_ROOT, ".azure/pipeline-citizen-portal.yml"),
        "utf8",
      ),
    ) as {
      extends: {
        parameters: {
          postDeploymentJobs: Array<Job | Record<string, unknown[]>>
        }
      }
    }

    const jobs = pipeline.extends.parameters.postDeploymentJobs
      .flatMap((entry) => ("job" in entry ? [entry] : Object.values(entry)))
      .flat()
      .filter((job): job is Job => typeof job === "object" && "job" in job)
    const [, sync, register] =
      jobs.find((job) => job.job === "publishStaticExportWithoutLea")?.steps ??
      []

    expect(sync?.inputs?.inlineScript).toMatch(/ main$/)
    expect(register?.condition).toContain(
      "ne(variables['citizenPortalPreviewStore'], '')",
    )
    expect(register?.inputs?.inlineScript).toBe(
      'sh apps/citizen-portal/scripts/preview-prefix.sh put "$(citizenPortalPreviewStore)" main',
    )
    expect(
      JSON.stringify(jobs.find((job) => job.job === "publishStaticExport")),
    ).not.toContain("preview-prefix.sh put")
  })

  it("runs the hourly cleanup pipeline with reconcile", () => {
    const cleanupPipelinePath = resolve(
      REPO_ROOT,
      ".azure/pipeline-citizen-portal-preview-cleanup.yml",
    )
    expect(existsSync(cleanupPipelinePath)).toBe(true)

    const raw = readFileSync(cleanupPipelinePath, "utf8")
    const cleanupPipeline = parse(raw) as {
      schedules: Array<{ cron: string }>
    }
    expect(cleanupPipeline.schedules.length).toBeGreaterThan(0)
    expect(raw).toContain("preview-prefix.sh reconcile")
  })
})
