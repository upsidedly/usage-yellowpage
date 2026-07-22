"use strict";

function normalizeBaseUrl(rawValue) {
  const value = String(rawValue ?? "").trim();
  if (!value) {
    throw new Error("Enter the Usage Yellowpage site URL.");
  }

  const url = new URL(value);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("The site URL must use http or https.");
  }

  url.hash = "";
  url.search = "";
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url;
}

function createSearchUrl(baseUrl, query) {
  const normalizedQuery = String(query ?? "").trim();
  if (!normalizedQuery) {
    throw new Error("Enter an API name or task to search for.");
  }

  const url = normalizeBaseUrl(baseUrl);
  url.searchParams.set("q", normalizedQuery);
  return url.toString();
}

module.exports = { createSearchUrl, normalizeBaseUrl };
