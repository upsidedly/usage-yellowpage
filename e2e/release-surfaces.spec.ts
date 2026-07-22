import { expect, test } from "@playwright/test";

test("publishes browser search and install metadata", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.locator('link[rel="search"]')).toHaveAttribute(
    "type",
    "application/opensearchdescription+xml",
  );
  await expect(page.locator('link[rel="search"]')).toHaveAttribute("href", "/opensearch.xml");
  await expect(page.locator('link[rel="search"]')).toHaveAttribute("title", "Usage Yellowpage");

  const [openSearch, applicationManifest, icon192, icon512] = await Promise.all([
    request.get("/opensearch.xml"),
    request.get("/manifest.webmanifest"),
    request.get("/icon-192.png"),
    request.get("/icon-512.png"),
  ]);

  expect(openSearch.ok()).toBe(true);
  expect(await openSearch.text()).toContain("?q={searchTerms}");

  expect(applicationManifest.ok()).toBe(true);
  const manifest = await applicationManifest.json();
  expect(manifest.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: "192x192", type: "image/png" }),
      expect.objectContaining({ sizes: "512x512", type: "image/png" }),
    ]),
  );
  expect(manifest.shortcuts).toEqual(
    expect.arrayContaining([expect.objectContaining({ url: "/?q=head" })]),
  );

  expect(icon192.ok()).toBe(true);
  expect(icon512.ok()).toBe(true);
  expect(icon192.headers()["content-type"]).toBe("image/png");
  expect(icon512.headers()["content-type"]).toBe("image/png");
});
