import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const pageSource = readFileSync(
  "src/app/page.tsx",
  "utf8",
);

const propertyCardSource = readFileSync(
  "src/components/PropertyCard.tsx",
  "utf8",
);

const searchFiltersSource = readFileSync(
  "src/components/SearchFilters.tsx",
  "utf8",
);

const propertiesRouteSource = readFileSync(
  "src/app/api/properties/route.ts",
  "utf8",
);

test("page exposes an accessible outage alert and retry control", () => {
  assert.match(pageSource, /role="alert"/);
  assert.match(pageSource, /aria-live="assertive"/);
  assert.match(pageSource, /Retry Connection/);
  assert.match(pageSource, /handleRetryConnection/);
});

test("property card handles missing and failed images", () => {
  assert.match(
    propertyCardSource,
    /hasImageError \|\| !property\.imagePath/,
  );
  assert.match(propertyCardSource, /onError=/);
  assert.match(
    propertyCardSource,
    /Property Photo Unavailable/,
  );
  assert.match(propertyCardSource, /aspect-video/);
});

test("property card handles a missing details URL", () => {
  assert.match(
    propertyCardSource,
    /property\.detailsUrl \?/,
  );
  assert.match(
    propertyCardSource,
    /Property details unavailable/,
  );
  assert.match(propertyCardSource, /aria-disabled="true"/);
});

test("property API has controlled chaos switches", () => {
  assert.match(
    propertiesRouteSource,
    /CHAOS_PROPERTIES_API_FAILURE/,
  );
  assert.match(
    propertiesRouteSource,
    /CHAOS_PROPERTY_IMAGE_FAILURE/,
  );
  assert.match(propertiesRouteSource, /status: 503/);
  assert.match(propertiesRouteSource, /"Retry-After": "5"/);
});

test("main content and filters expose landmarks", () => {
  assert.match(pageSource, /id="main-content"/);
  assert.match(searchFiltersSource, /role="search"/);
});