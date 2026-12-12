import {
  NextRequest,
  NextResponse,
} from "next/server";

import { findApprovedSponsor } from
  "@/data/sponsor-campaigns";
import { createSupabaseAdminClient } from
  "@/lib/supabase/admin";

const ALLOWED_CONTEXTS = new Set([
  "property-search:90026",
  "property-search:90012",
  "property-search:90039",
]);

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function zipCodeFromContext(
  pageContext: string,
): string | null {
  if (!ALLOWED_CONTEXTS.has(pageContext)) {
    return null;
  }

  const zipCode = pageContext.split(":")[1];

  return /^\d{5}$/.test(zipCode)
    ? zipCode
    : null;
}

export async function POST(
  request: NextRequest,
) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON." },
      { status: 400 },
    );
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("sponsorId" in body) ||
    !("placement" in body) ||
    !("pageContext" in body) ||
    !("sessionKey" in body) ||
    typeof body.sponsorId !== "string" ||
    typeof body.placement !== "string" ||
    typeof body.pageContext !== "string" ||
    typeof body.sessionKey !== "string" ||
    !UUID_PATTERN.test(body.sessionKey) ||
    !findApprovedSponsor(
      body.sponsorId,
      body.placement,
    )
  ) {
    return NextResponse.json(
      { error: "Invalid impression event." },
      { status: 400 },
    );
  }

  const zipCode =
    zipCodeFromContext(body.pageContext);

  if (!zipCode) {
    return NextResponse.json(
      { error: "Invalid impression event." },
      { status: 400 },
    );
  }

  const dedupeKey = [
    "sponsor_impression",
    body.sponsorId,
    zipCode,
    body.sessionKey,
  ].join(":");

  try {
    const supabase = createSupabaseAdminClient();

    const { error } = await supabase
      .from("analytics_events")
      .upsert(
        {
          event_type: "sponsor_impression",
          sponsor_id: body.sponsorId,
          zip_code: zipCode,
          session_key: body.sessionKey,
          placement: body.placement,
          dedupe_key: dedupeKey,
        },
        {
          onConflict: "dedupe_key",
          ignoreDuplicates: true,
        },
      );

    if (error) {
      console.error(
        "sponsor_impression_insert_failed",
        { code: error.code },
      );

      return NextResponse.json(
        { error: "Unable to record impression." },
        { status: 500 },
      );
    }
  } catch {
    console.error(
      "sponsor_impression_configuration_failed",
    );

    return NextResponse.json(
      { error: "Unable to record impression." },
      { status: 500 },
    );
  }

  console.info("sponsor_impression", {
    sponsorId: body.sponsorId,
    placement: body.placement,
    zipCode,
    outcome: "recorded",
  });

  return new NextResponse(null, {
    status: 204,
  });
}