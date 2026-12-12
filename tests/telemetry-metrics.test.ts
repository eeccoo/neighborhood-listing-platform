import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  "supabase/migrations/20261212000100_analytics_events.sql",
  "utf8",
);

const analyticsRoute = readFileSync(
  "src/app/api/analytics/route.ts",
  "utf8",
);

const impressionRoute = readFileSync(
  "src/app/api/sponsor-impressions/route.ts",
  "utf8",
);

const clickRoute = readFileSync(
  "src/app/api/sponsor-click/route.ts",
  "utf8",
);

const analyticsTableDefinition =
  migration.match(
    /create table public\.analytics_events\s*\(([\s\S]*?)\r?\n\);/i,
  )?.[1] ?? "";

test("analytics schema enforces privacy-minimized events", () => {
  assert.match(
    migration,
    /create table public\.analytics_events/i,
  );
  assert.match(
    migration,
    /dedupe_key text not null unique/i,
  );
  assert.match(
    migration,
    /enable row level security/i,
  );
  assert.doesNotMatch(
    analyticsTableDefinition,
    /phone_number|transcript|ip_address|user_agent/i,
  );
});

test("CTR query uses distinct sessions and a bounded period", () => {
  assert.match(
    migration,
    /count\s*\(\s*distinct\s+concat_ws/i,
  );
  assert.match(
    migration,
    /occurred_at\s*>=\s*p_start_at/i,
  );
  assert.match(
    migration,
    /occurred_at\s*<\s*p_end_at/i,
  );
  assert.match(
    migration,
    /event_type\s+in\s*\(\s*'sponsor_impression',\s*'sponsor_click'/i,
  );
});

test("analytics endpoint requires authorization", () => {
  assert.match(
    analyticsRoute,
    /ANALYTICS_API_KEY/,
  );
  assert.match(
    analyticsRoute,
    /timingSafeEqual/,
  );
  assert.match(
    analyticsRoute,
    /status:\s*401/,
  );
  assert.match(
    analyticsRoute,
    /sponsor_ctr_by_neighborhood/,
  );
});

test("impressions persist deduplicated telemetry", () => {
  assert.match(
    impressionRoute,
    /analytics_events/,
  );
  assert.match(
    impressionRoute,
    /event_type:\s*"sponsor_impression"/,
  );
  assert.match(
    impressionRoute,
    /ignoreDuplicates:\s*true/,
  );
  assert.match(
    impressionRoute,
    /session_key/,
  );
});

test("clicks persist telemetry without blocking redirects", () => {
  assert.match(
    clickRoute,
    /analytics_events/,
  );
  assert.match(
    clickRoute,
    /event_type:\s*"sponsor_click"/,
  );
  assert.match(
    clickRoute,
    /NextResponse\.redirect/,
  );
  assert.match(
    clickRoute,
    /telemetry_session/,
  );
});

test("retention periods are documented in the schema", () => {
  assert.match(
    migration,
    /retain for 30 days/i,
  );
  assert.match(
    migration,
    /retain for 365 days/i,
  );
});