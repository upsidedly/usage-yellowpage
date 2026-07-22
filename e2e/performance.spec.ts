import { expect, test, type Page } from "@playwright/test";

const SEARCH_NAME = "Search Python APIs and tasks";

const LOCAL_LAB_PROXY_THRESHOLDS = {
  lcpMs: 2_500,
  cls: 0.1,
  headSearchLongTaskMs: 50,
} as const;

type LocalLabMetrics = {
  lcpMs: number | null;
  cls: number;
  longTasks: Array<{ startTime: number; duration: number }>;
  supported: {
    lcp: boolean;
    cls: boolean;
    longTask: boolean;
  };
};

type MetricsWindow = Window & {
  __usageYellowpageLocalLabMetrics?: LocalLabMetrics;
};

async function installMetricsObservers(page: Page) {
  await page.addInitScript(() => {
    const supportedEntryTypes = new Set(PerformanceObserver.supportedEntryTypes);
    const metrics: LocalLabMetrics = {
      lcpMs: null,
      cls: 0,
      longTasks: [],
      supported: {
        lcp: supportedEntryTypes.has("largest-contentful-paint"),
        cls: supportedEntryTypes.has("layout-shift"),
        longTask: supportedEntryTypes.has("longtask"),
      },
    };

    (window as MetricsWindow).__usageYellowpageLocalLabMetrics = metrics;

    if (metrics.supported.lcp) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          metrics.lcpMs = entry.startTime;
        }
      }).observe({ type: "largest-contentful-paint", buffered: true });
    }

    if (metrics.supported.cls) {
      let sessionValue = 0;
      let sessionStart = 0;
      let previousShift = 0;

      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
          };

          if (shift.hadRecentInput) continue;

          const continuesSession =
            sessionValue > 0 &&
            shift.startTime - previousShift < 1_000 &&
            shift.startTime - sessionStart < 5_000;

          if (continuesSession) {
            sessionValue += shift.value;
          } else {
            sessionValue = shift.value;
            sessionStart = shift.startTime;
          }

          previousShift = shift.startTime;
          metrics.cls = Math.max(metrics.cls, sessionValue);
        }
      }).observe({ type: "layout-shift", buffered: true });
    }

    if (metrics.supported.longTask) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          metrics.longTasks.push({
            startTime: entry.startTime,
            duration: entry.duration,
          });
        }
      }).observe({ type: "longtask", buffered: true });
    }
  });
}

async function settleRendering(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    await new Promise<void>((resolve) => {
      if ("requestIdleCallback" in window) {
        window.requestIdleCallback(() => resolve(), { timeout: 500 });
      } else {
        setTimeout(resolve, 0);
      }
    });
  });
}

async function readMetrics(page: Page) {
  return page.evaluate(() => {
    const metrics = (window as MetricsWindow).__usageYellowpageLocalLabMetrics;
    if (!metrics) throw new Error("Local lab performance observers were not installed.");
    return structuredClone(metrics);
  });
}

test("meets the Chromium local lab proxy performance gate", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "PerformanceObserver results are gated in Chromium only.");

  await installMetricsObservers(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByText("Index ready", { exact: true })).toBeAttached();
  await settleRendering(page);
  await page.waitForFunction(
    () => (window as MetricsWindow).__usageYellowpageLocalLabMetrics?.lcpMs !== null,
  );

  const loadMetrics = await readMetrics(page);
  expect(loadMetrics.supported, "Required Chromium PerformanceObserver entry types").toEqual({
    lcp: true,
    cls: true,
    longTask: true,
  });
  expect(loadMetrics.lcpMs, "Local lab proxy LCP was not observed").not.toBeNull();

  const searchStart = await page.evaluate(() => performance.now());
  await page.getByRole("searchbox", { name: SEARCH_NAME }).fill("head");
  await expect(page.locator("#search-visual-status")).toContainText(/results? in \d+ ms/);
  await expect(page.locator(".result-path").first()).toHaveText("pandas.DataFrame.head");
  await settleRendering(page);
  const searchEnd = await page.evaluate(() => performance.now());

  // PerformanceObserver delivery is asynchronous. A short task lets the
  // observer publish entries that overlap the already-finished search window.
  await page.waitForTimeout(100);
  const finalMetrics = await readMetrics(page);
  const headSearchLongTasks = finalMetrics.longTasks.filter(
    (entry) => entry.startTime < searchEnd && entry.startTime + entry.duration > searchStart,
  );
  const maxHeadSearchLongTaskMs = Math.max(0, ...headSearchLongTasks.map((entry) => entry.duration));

  const report = {
    label: "local lab proxy",
    lcpMs: Number((loadMetrics.lcpMs ?? 0).toFixed(1)),
    cls: Number(loadMetrics.cls.toFixed(4)),
    headSearchWindowMs: Number((searchEnd - searchStart).toFixed(1)),
    maxHeadSearchLongTaskMs: Number(maxHeadSearchLongTaskMs.toFixed(1)),
    thresholds: LOCAL_LAB_PROXY_THRESHOLDS,
  };

  test.info().annotations.push({
    type: "local lab proxy",
    description: `LCP ${report.lcpMs} ms; CLS ${report.cls}; head-search max long task ${report.maxHeadSearchLongTaskMs} ms`,
  });
  await test.info().attach("local-lab-proxy-metrics.json", {
    body: JSON.stringify(report, null, 2),
    contentType: "application/json",
  });
  console.info(
    `[local lab proxy] LCP=${report.lcpMs}ms CLS=${report.cls} head-search-window=${report.headSearchWindowMs}ms max-long-task=${report.maxHeadSearchLongTaskMs}ms`,
  );

  expect(report.lcpMs, "Local lab proxy LCP").toBeLessThanOrEqual(
    LOCAL_LAB_PROXY_THRESHOLDS.lcpMs,
  );
  expect(report.cls, "Local lab proxy CLS").toBeLessThanOrEqual(LOCAL_LAB_PROXY_THRESHOLDS.cls);
  expect(report.maxHeadSearchLongTaskMs, "Head-search main-thread long task").toBeLessThanOrEqual(
    LOCAL_LAB_PROXY_THRESHOLDS.headSearchLongTaskMs,
  );
});
