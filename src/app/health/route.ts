import { NextResponse } from "next/server";

import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.from("properties").select("id").limit(1);

    if (!error) {
      return NextResponse.json(
        { status: "healthy", database: "connected" },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
  } catch {
    // Keep database connection details out of the public response.
  }

  return NextResponse.json(
    { status: "unhealthy", database: "unavailable" },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}