import {
  NextRequest,
  NextResponse,
} from "next/server";

import { getSafeSponsorDestination } from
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

export async function GET(request: NextRequest) {
  const sponsorId =
    request.nextUrl.searchParams.get("sponsorId");

  const placement =
    request.nextUrl.searchParams.get("placement");

  const pageContext =
    request.nextUrl.searchParams.get("pageContext");

  if (!sponsorId || !placement || !pageContext) {
    return NextResponse.json(
      {
        error:
          "Sponsor, placement, and page context are required.",
      },
      { status: 400 },
    );
  }

  const destination =
    getSafeSponsorDestination(
      sponsorId,
      placement,
    );

  const zipCode =
    zipCodeFromContext(pageContext);

  if (!destination || !zipCode) {
    return NextResponse.json(
      {
        error:
          "Approved sponsor destination not found.",
      },
      { status: 404 },
    );
  }

  const sessionKey =
    request.cookies.get("telemetry_session")?.value;

  if (
    sessionKey &&
    UUID_PATTERN.test(sessionKey)
  ) {
    const dedupeKey = [
      "sponsor_click",
      sponsorId,
      zipCode,
      sessionKey,
    ].join(":");

    try {
      const supabase =
        createSupabaseAdminClient();

      const { error } = await supabase
        .from("analytics_events")
        .upsert(
          {
            event_type: "sponsor_click",
            sponsor_id: sponsorId,
            zip_code: zipCode,
            session_key: sessionKey,
            placement,
            dedupe_key: dedupeKey,
          },
          {
            onConflict: "dedupe_key",
            ignoreDuplicates: true,
          },
        );

      if (error) {
        console.error(
          "sponsor_click_insert_failed",
          { code: error.code },
        );
      }
    } catch {
      console.error(
        "sponsor_click_configuration_failed",
      );
    }
  } else {
    console.warn(
      "sponsor_click_session_unavailable",
    );
  }

  return NextResponse.redirect(destination, 302);
}