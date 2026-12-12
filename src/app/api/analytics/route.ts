import { timingSafeEqual } from "node:crypto";

import {
  NextRequest,
  NextResponse,
} from "next/server";

import { createSupabaseAdminClient } from
  "@/lib/supabase/admin";

/*
Exact SQL executed by the sponsor_ctr_by_neighborhood RPC:

select
  sponsor_id,
  zip_code,
  count(distinct concat_ws(
    ':',
    sponsor_id,
    zip_code,
    session_key::text
  )) filter (
    where event_type = 'sponsor_click'
  ) as distinct_clicks,
  count(distinct concat_ws(
    ':',
    sponsor_id,
    zip_code,
    session_key::text
  )) filter (
    where event_type = 'sponsor_impression'
  ) as distinct_impressions,
  round(
    100.0 *
    count(distinct concat_ws(
      ':',
      sponsor_id,
      zip_code,
      session_key::text
    )) filter (
      where event_type = 'sponsor_click'
    ) /
    nullif(
      count(distinct concat_ws(
        ':',
        sponsor_id,
        zip_code,
        session_key::text
      )) filter (
        where event_type = 'sponsor_impression'
      ),
      0
    ),
    2
  ) as ctr_percent
from public.analytics_events
where occurred_at >= p_start_at
  and occurred_at < p_end_at
  and event_type in (
    'sponsor_impression',
    'sponsor_click'
  )
  and sponsor_id is not null
  and zip_code is not null
  and session_key is not null
group by sponsor_id, zip_code
having count(distinct concat_ws(
  ':',
  sponsor_id,
  zip_code,
  session_key::text
)) filter (
  where event_type = 'sponsor_impression'
) > 0;
*/

function authorized(request: NextRequest): boolean {
  const expectedKey =
    process.env.ANALYTICS_API_KEY;

  const authorization =
    request.headers.get("authorization");

  if (
    !expectedKey ||
    !authorization?.startsWith("Bearer ")
  ) {
    return false;
  }

  const suppliedKey =
    authorization.slice("Bearer ".length);

  const expectedBuffer =
    Buffer.from(expectedKey);

  const suppliedBuffer =
    Buffer.from(suppliedKey);

  return (
    expectedBuffer.length === suppliedBuffer.length &&
    timingSafeEqual(
      expectedBuffer,
      suppliedBuffer,
    )
  );
}

export async function GET(
  request: NextRequest,
) {
  if (!authorized(request)) {
    return NextResponse.json(
      { error: "Unauthorized." },
      { status: 401 },
    );
  }

  const requestedDays = Number(
    request.nextUrl.searchParams.get("days") ?? "30",
  );

  if (
    !Number.isInteger(requestedDays) ||
    requestedDays < 1 ||
    requestedDays > 365
  ) {
    return NextResponse.json(
      {
        error:
          "Days must be a whole number from 1 through 365.",
      },
      { status: 400 },
    );
  }

  const endAt = new Date();
  const startAt = new Date(
    endAt.getTime() -
      requestedDays * 24 * 60 * 60 * 1000,
  );

  try {
    const supabase =
      createSupabaseAdminClient();

    const { data, error } = await supabase.rpc(
      "sponsor_ctr_by_neighborhood",
      {
        p_start_at: startAt.toISOString(),
        p_end_at: endAt.toISOString(),
      },
    );

    if (error) {
      console.error(
        "analytics_metric_query_failed",
        { code: error.code },
      );

      return NextResponse.json(
        { error: "Unable to compute analytics." },
        { status: 500 },
      );
    }

    return NextResponse.json(
      {
        metric:
          "sponsor_ctr_by_neighborhood",
        periodStart: startAt.toISOString(),
        periodEnd: endAt.toISOString(),
        rows: data ?? [],
      },
      {
        status: 200,
        headers: {
          "Cache-Control":
            "private, no-store, max-age=0",
        },
      },
    );
  } catch {
    console.error(
      "analytics_metric_configuration_failed",
    );

    return NextResponse.json(
      { error: "Unable to compute analytics." },
      { status: 500 },
    );
  }
}