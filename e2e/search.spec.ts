import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const SEARCH_NAME = "Search Python APIs and tasks";

async function waitForCatalog(page: Page) {
  await expect(page.getByText("Index ready", { exact: true })).toBeAttached();
}

async function searchFor(page: Page, query: string) {
  const input = page.getByRole("searchbox", { name: SEARCH_NAME });
  await input.fill(query);
  await expect(page.locator("#search-visual-status")).toContainText(/results? in \d+ ms/);
  return input;
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await waitForCatalog(page);
});

test("states what the reference contains and publishes specific metadata", async ({ page }) => {
  await expect(page).toHaveTitle("AI Usage Yellowpage — Python API and task reference");
  await expect(page.getByText("Versioned Python APIs and executed usage recipes.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Find the Python API or task you need." })).toBeVisible();
  await expect(page.getByText(SEARCH_NAME, { exact: true })).toBeVisible();
  await expect(page.getByText(/Search 43,147 versioned core APIs and 51 executed recipes/)).toBeVisible();
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /Search versioned Python APIs and copy tested usage recipes/,
  );
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    "content",
    "AI Usage Yellowpage — Python API and task reference",
  );
});

test("ranks head canonically and exposes upstream and verified usage @cross-browser", async ({ page }) => {
  await searchFor(page, "head");

  const paths = page.locator(".result-path");
  await expect(paths.first()).toHaveText("pandas.DataFrame.head");
  await expect(paths.filter({ hasText: "pandas.Series.head" })).toBeVisible();

  await page.locator(".result").filter({ hasText: "pandas.DataFrame.head" }).click();
  await expect(page.getByRole("heading", { name: "head", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Verified usage" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Signature", exact: true })).toBeVisible();
  await expect(page.locator(".signature .shiki").first()).toBeVisible();
  await expect(page.locator(".markdown-content code").filter({ hasText: "df[:n]" }).first()).toBeVisible();
  await expect(page.locator(".markdown-content").first()).not.toContainText("``");
  await expect(page.getByRole("heading", { name: "Parameters", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Returns", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Examples", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Copy usage" }).click();
  await expect(page.getByRole("button", { name: "Copied" }).first()).toBeVisible();
  await page.getByRole("button", { name: "Copy example" }).click();
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByRole("button", { name: "Link copied" })).toBeVisible();
  await expect(page).toHaveURL(/q=head.*symbol=334155a4d2e4832fdade/);
});

test("searches the expanded scientific and utility corpus", async ({ page }) => {
  await searchFor(page, "Tokenizer");
  await expect(page.getByText("tokenizers.Tokenizer", { exact: true })).toBeVisible();

  await searchFor(page, "scipy.optimize.minimize");
  await expect(page.locator(".result-path").first()).toHaveText("scipy.optimize.minimize");

  await searchFor(page, "hf_hub_download");
  await expect(page.locator(".result-path").filter({ hasText: "huggingface_hub.hf_hub_download" })).toBeVisible();

  await searchFor(page, "lru_cache");
  await expect(page.locator(".result-path").filter({ hasText: "functools.lru_cache" })).toBeVisible();
});

test("opens an executed task, copies it, and follows its API links", async ({ page }) => {
  await searchFor(page, "librosa load audio");
  const first = page.locator(".result").first();
  await expect(first).toContainText("Load a WAV file");
  await expect(first).toContainText("Verified task");
  await first.click();

  await expect(page.getByRole("heading", { name: "Load a WAV file" })).toBeVisible();
  await expect(page.getByText(/Verified 15 Jul 2026/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Usage", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Context", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "APIs used", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Copy usage" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  await expect(page).toHaveURL(/task=task%3Aload-wav/);

  await page.getByRole("button", { name: "librosa.load" }).click();
  await expect(page.getByRole("heading", { name: "load", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Back/ }).click();
  await expect(page.getByRole("heading", { name: "Load a WAV file" })).toBeVisible();
});

test("filters tasks by library, input, output, and device and restores the URL", async ({ page }) => {
  await searchFor(page, "audio features");
  await page.locator(".filters > summary").click();
  await page.getByRole("radio", { name: /^Tasks/ }).check();
  await page.getByRole("checkbox", { name: /librosa/i }).check();
  await page.getByRole("group", { name: "Input" }).getByRole("checkbox", { name: "audio" }).check();
  await page.getByRole("group", { name: "Output" }).getByRole("checkbox", { name: "spectrogram" }).check();
  await page.getByRole("group", { name: "Device" }).getByRole("checkbox", { name: "cpu" }).check();

  await expect(page.locator(".result").first()).toContainText("Compute a mel spectrogram");
  await expect(page).toHaveURL(/type=task/);
  await expect(page).toHaveURL(/libraries=librosa/);
  await expect(page).toHaveURL(/inputs=audio/);
  await expect(page).toHaveURL(/outputs=spectrogram/);
  await expect(page).toHaveURL(/devices=cpu/);

  await page.reload();
  await waitForCatalog(page);
  await page.locator(".filters > summary").click();
  await expect(page.getByRole("radio", { name: /^Tasks/ })).toBeChecked();
  await expect(page.getByRole("group", { name: "Output" }).getByRole("checkbox", { name: "spectrogram" })).toBeChecked();
});

test("supports complete-object API search, typo recovery, filters, and progressive results", async ({ page }) => {
  await searchFor(page, "heda");
  await expect(page.locator(".result-path").filter({ hasText: "pandas.DataFrame.head" })).toBeVisible();

  await searchFor(page, "pandas.DataFrame.head");
  await expect(page.locator(".result-path").first()).toHaveText("pandas.DataFrame.head");

  await page.locator(".filters > summary").click();
  await page.getByRole("radio", { name: "APIs", exact: true }).check();
  await page.getByRole("radio", { name: /Every object/ }).check();
  await page.getByRole("checkbox", { name: /pandas/ }).check();
  await page.getByRole("checkbox", { name: /Methods/ }).check();
  await expect(page).toHaveURL(/type=api/);
  await expect(page).toHaveURL(/scope=all/);
  await expect(page).toHaveURL(/libraries=pandas/);
  await expect(page).toHaveURL(/kinds=method/);
  await expect(page.locator(".result-library").first()).toContainText("pandas 3.0.3");

  await page.getByRole("button", { name: "Clear filters" }).click();
  await searchFor(page, "data");
  const loadMore = page.getByRole("button", { name: /Load 100 more/ });
  await expect(loadMore).toBeVisible();
  const initialCount = await page.locator(".result").count();
  await loadMore.dblclick();
  await expect(page.locator(".result")).toHaveCount(initialCount + 100);
});

test("persists saved and recent references without mixing their controls", async ({ page }) => {
  await searchFor(page, "head");
  await page.locator(".result").filter({ hasText: "pandas.DataFrame.head" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove saved" })).toBeVisible();

  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(page.getByRole("region", { name: "Saved" })).toContainText("head");
  await expect(page.getByRole("region", { name: "Recent" })).toContainText("head");

  await page.reload();
  await waitForCatalog(page);
  await expect(page.getByRole("region", { name: "Saved" })).toContainText("head");
  await page.getByRole("region", { name: "Saved" }).getByRole("button", { name: /head/ }).click();
  await expect(page.getByRole("heading", { name: "head", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Remove saved" }).click();
  await page.getByRole("button", { name: /^Back/ }).click();
  await expect(page.getByRole("region", { name: "Saved" })).not.toBeVisible();
  await page.getByRole("region", { name: "Recent" }).getByRole("button", { name: "Clear" }).click();
  await expect(page.getByRole("region", { name: "Recent" })).not.toBeVisible();
});

test("restores API and task URL state and provides keyboard navigation", async ({ page }) => {
  await page.goto("/?q=head&type=api&libraries=pandas&kinds=method&symbol=334155a4d2e4832fdade");
  await waitForCatalog(page);
  await expect(page.getByRole("searchbox", { name: SEARCH_NAME })).toHaveValue("head");
  await expect(page.getByRole("heading", { name: "head", exact: true })).toBeVisible();
  await page.getByRole("heading", { name: "head", exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "head", exact: true })).not.toBeVisible();

  await page.locator(".filters > summary").click();
  await page.getByRole("button", { name: "Clear filters" }).click();

  await page.locator("body").press("/");
  const input = page.getByRole("searchbox", { name: SEARCH_NAME });
  await expect(input).toBeFocused();
  await input.fill("DataLoader");
  await expect(page.locator("#search-visual-status")).toContainText(/results? in \d+ ms/);
  await expect(page.locator(".result-path").first()).toHaveText("torch.utils.data.DataLoader");
  await input.press("ArrowDown");
  await expect(page.locator(".result").first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "DataLoader", exact: true })).toBeFocused();

  await page.goto("/?q=librosa+load+audio&type=task&task=task%3Aload-wav");
  await waitForCatalog(page);
  await expect(page.getByRole("heading", { name: "Load a WAV file" })).toBeVisible();
});

test("provides a reproducible missing-result report without a server", async ({ page }) => {
  await searchFor(page, "a-result-that-does-not-exist-zzzz");
  await expect(page.getByText("No matches", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Copy missing-result report" }).click();
  await expect(page.getByRole("button", { name: "Report copied" })).toBeVisible();
});

test("publishes factual library coverage and metadata files", async ({ page }) => {
  await page.goto("/about/");
  await expect(page).toHaveTitle("About — AI Usage Yellowpage");
  await expect(page.getByRole("heading", { name: "About", exact: true })).toBeVisible();
  await expect(page.getByText(/searches versioned Python APIs and tested usage recipes/)).toBeVisible();
  await expect(page.getByText("70,241", { exact: true })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "Transformers" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "5.13.1" })).toBeVisible();

  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);

  const [robots, sitemap, manifest, changes] = await Promise.all([
    page.request.get("/robots.txt"),
    page.request.get("/sitemap.xml"),
    page.request.get("/manifest.webmanifest"),
    page.request.get("/catalog/manifest.json").then(async (response) => {
      const catalog = await response.json();
      return page.request.get(catalog.changesUrl);
    }),
  ]);
  expect(robots.ok()).toBe(true);
  expect(sitemap.ok()).toBe(true);
  expect(manifest.ok()).toBe(true);
  expect((await changes.json()).status).toBe("baseline");
});

test("keeps the about page legible across viewports and themes", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "The rendering matrix is exercised once in Chromium.");
  const matrix = [
    { width: 390, height: 844, colorScheme: "dark" as const },
    { width: 768, height: 1024, colorScheme: "light" as const },
    { width: 1600, height: 1000, colorScheme: "dark" as const },
  ];
  for (const state of matrix) {
    await page.setViewportSize({ width: state.width, height: state.height });
    await page.emulateMedia({ colorScheme: state.colorScheme, reducedMotion: "reduce" });
    await page.goto("/about/");
    await expect(page.getByRole("heading", { name: "About", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await expect(page.locator("html")).toHaveCSS("color-scheme", state.colorScheme);
  }
});

test("explains an uncached offline reference and reopens a visited one", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "Offline recovery is verified once in Chromium.");
  await searchFor(page, "Tokenizer");
  await context.setOffline(true);
  await page.locator(".result").filter({ hasText: "tokenizers.Tokenizer" }).first().click();
  await expect(page.getByRole("alert").getByRole("heading", { name: "Reference unavailable offline" })).toBeVisible();
  await expect(page.getByText(/has not been cached on this device/)).toBeVisible();
  await page.getByRole("button", { name: /^Back/ }).click();
  await context.setOffline(false);

  await searchFor(page, "head");
  await page.locator(".result").filter({ hasText: "pandas.DataFrame.head" }).click();
  await expect(page.getByRole("heading", { name: "head", exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Offline cache", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "head", exact: true })).toBeVisible();
  await context.setOffline(false);
});

test("keeps task search available offline and does not poison root navigation cache", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "Service-worker navigation behavior is verified once.");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto("/about/");
  await page.goto("/?q=librosa+load+audio&type=task&task=task%3Aload-wav");
  await expect(page.getByRole("heading", { name: "Load a WAV file" })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Load a WAV file" })).toBeVisible();
  await context.setOffline(false);
});

test("has no serious accessibility violations", async ({ page }) => {
  await searchFor(page, "head");
  await page.locator(".result").filter({ hasText: "pandas.DataFrame.head" }).click();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);
});

test("reflows at 320px and preserves contrast modes, zoom, and touch targets", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "The full rendering matrix is exercised once in Chromium.");
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce", forcedColors: "active" });
  await searchFor(page, "head");
  await page.locator(".result").filter({ hasText: "pandas.DataFrame.head" }).click();
  await expect(page.getByRole("button", { name: /^Back/ })).toBeVisible();

  const signatureBox = await page.locator(".signature .shiki").first().boundingBox();
  const signatureCopyBox = await page.locator(".signature .copy-button").first().boundingBox();
  expect(signatureBox).not.toBeNull();
  expect(signatureCopyBox).not.toBeNull();
  expect(signatureCopyBox!.y).toBeGreaterThanOrEqual(signatureBox!.y + signatureBox!.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

  const undersizedTargets = await page.locator(
    "button:visible, summary:visible, a:visible:not(.skip-link), input[type='search']:visible",
  ).evaluateAll((elements) => elements
    .map((element) => ({
      label: element.getAttribute("aria-label") || element.textContent?.trim() || element.tagName,
      height: element.getBoundingClientRect().height,
    }))
    .filter(({ height }) => height < 43.5));
  expect(undersizedTargets).toEqual([]);

  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce", forcedColors: "none" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => { document.body.style.zoom = "2"; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("uses a back-controlled detail view below 800px @mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await searchFor(page, "librosa load audio");
  await page.locator(".result").first().click();
  await expect(page.getByRole("button", { name: /^Back/ })).toBeVisible();
  await expect(page.locator(".results-panel")).toBeHidden();
  await page.getByRole("button", { name: /^Back/ }).click();
  await expect(page.locator(".results-panel")).toBeVisible();
});
