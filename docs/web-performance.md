# Web performance and reader journeys

Track 0677 keeps timing comparison out of required pull request checks. Timing
is measured by hand in a manually started GitHub Actions job. Pull requests
check deterministic script weight and run three short reader journeys and one
dashboard picture check.

## Manual comparison job

Start the `CI` workflow from GitHub Actions with **Run workflow**. Set
`measure_baseline` to the 40-character lowercase commit SHA to compare
against. For the pre-redesign baseline use
`300bdb8ec19401528b599409b2e2f423f9cec7ea`. Leave the input empty for normal
runs: the `web-performance` job is skipped for pull requests, pushes and
schedules.

The job uses one `ubuntu-24.04` runner with read-only repository access and no
secrets or environment. It checks out the baseline and candidate commits into
separate folders, runs `npm ci` and `npm run build` in each with its own
lockfile, starts both sites on loopback ports, waits for both to answer, and
runs the candidate's `scripts/measure-web-performance.mjs` with the candidate's
Playwright Chromium. Results upload as the `web-performance-results` artifact
even when a visit or step does not finish.

The job reports:

- `/`, `/docs`, `/install` and `/architecture` for the baseline and candidate.
- `/docs/change-review` for the candidate only. The baseline predates that
  page, so the report shows **no counterpart** for it instead of zero.
- Two fixed profiles: 375 x 812 at scale 2 with touch, and 1440 x 900 at scale
  1. Theme, network speed, delay and CPU slowdown are set through the Chrome
  DevTools protocol and written into `raw-samples.json` and `report.md`.
- Five cold visits per page, profile and site, each in a new browser context,
  cache disabled, service workers blocked, baseline and candidate alternating,
  one visit at a time.
- Largest paint and its element, layout shift grouped into 1 s gap and 5 s cap
  session windows, long tasks from navigation start until 3,000 ms after the
  load event, transferred script bytes, image bytes, font requests, every
  request URL with its size, and requests that did not complete. The first
  load is measured before scrolling. Then the page scrolls slowly and records
  what loads.
- `raw-samples.json` with every visit, `report.md`, and one viewport screenshot
  per candidate page and profile under `screenshots/`.

- `script-weight.txt` with the initial script weight of every listed page
  that exists in each build, measured the same way as the pull request budget below. Use
  these baseline numbers for the limits. Transferred bytes in `report.md` are a
  different measure.

The job exits nonzero if a page does not load or the browser does not report
its largest paint, layout shift, long tasks or load time. Every
sample is kept. A cancelled or refused request is listed with the visit and
counted in the report, but does not void its timings.

## Hand comparison rules

The rules are data in `scripts/lib/web-performance.mjs`:

- Largest paint: look into this when the candidate median is worse by more
  than 15% and more than 300 ms.
- Layout shift: look into this when the candidate median is above 0.10 or more
  than 0.03 above the baseline. The 0.10 limit also applies to a page without
  a baseline.
- Long-task time: look into this when the candidate median is worse by more
  than 20% and more than 50 ms.

The report says **look into this**, **within rules** or **no counterpart**.
It reports measured long-task time directly and does not turn the samples into
a score. Scripted journeys and timing samples are not field data or conversion
rates.

## Pull request script budget

`scripts/check-page-weight.mjs` runs in `npm run check:truth` after the build.
For each page in `scripts/data/page-weight.json` it reads the built HTML, finds
the scripts loaded first, counts each distinct script file once per page and
sums gzip level 9 compressed bytes. It prints the measured size. It
fails if a page is over its limit or has none, if no page is listed, or if a
listed page or script file is missing.

The limits in `scripts/data/page-weight.json` come from the first hosted
comparison, run 50936622694 on December 21, 2026. To set them again, use the baseline total from
`script-weight.txt` plus the greater of 10% or 15 KiB (15,360 bytes) for shared
routes. For `/docs/change-review`, use the larger of the `/docs` and
`/architecture` baselines plus 15 KiB, reviewed before adoption. `/demo` was
added later with the same limit as `/docs/change-review`; it has not been
measured in a hosted run yet.

## Reader journeys

`tests/e2e/reader-journeys.spec.ts` runs three journeys and one picture check
(number 4) at 1440 px by keyboard and at 375 px by touch:

1. Home to the worked example in one step, open one path and see the recorded
   result.
2. Worked example to `/install` in one step from `#try`, copy the command and
   see the refused-copy message.
3. Home to `/docs/coding-agents` in one step, reach `#connect` and its
   commands.
4. On a first visit to the home page and a full scroll, each dashboard picture
   downloads in one format at most and no raw PNG downloads.

The journeys block requests that leave the test server, fail if one is
attempted, and never submit a form. They show that the paths work. They do not
measure adoption or real visitor behavior. The CrUX field-data item stays open
until a dated query returns data.
