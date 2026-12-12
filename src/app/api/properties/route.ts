import { NextRequest, NextResponse } from "next/server";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CreatePropertySchema } from "@/schemas/property-input";

const PUBLIC_PROPERTY_COLUMNS = [
  "id",
  "title",
  "street_address",
  "city",
  "state",
  "zip_code",
  "price",
  "bedrooms",
  "bathrooms",
  "square_feet",
  "property_type",
  "image_path",
  "details_url",
  "amenities",
  "created_at",
].join(",");

const ALLOWED_PROPERTY_TYPES = new Set([
  "all",
  "single-family",
  "condo",
  "townhouse",
  "multi-family",
  "apartment",
]);

const MAX_PROPERTY_BODY_BYTES = 10 * 1024;

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const minPrice = params.get("minPrice") ?? "";
  const propertyType = (params.get("propertyType") ?? "").toLowerCase();
  const price = Number(minPrice);

  if (
    params.getAll("minPrice").length > 1 ||
    (minPrice !== "" &&
      (!/^\d+$/.test(minPrice) ||
        !Number.isSafeInteger(price) ||
        price > 100_000_000))
  ) {
    return NextResponse.json(
      { error: "Invalid minPrice parameter." },
      { status: 400 },
    );
  }

  if (
    params.getAll("propertyType").length > 1 ||
    (propertyType !== "" && !ALLOWED_PROPERTY_TYPES.has(propertyType))
  ) {
    return NextResponse.json(
      { error: "Invalid propertyType parameter." },
      { status: 400 },
    );
  }

  if (process.env.CHAOS_PROPERTIES_API_FAILURE === "true") {
    console.warn("Chaos drill: simulated property database outage.");

    return NextResponse.json(
      { error: "Simulated database service interruption." },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": "5",
        },
      },
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    let query = supabase.from("properties").select(PUBLIC_PROPERTY_COLUMNS);

    if (minPrice !== "") {
      query = query.gte("price", price);
    }

    if (propertyType !== "" && propertyType !== "all") {
      query = query.eq("property_type", propertyType);
    }

    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      console.error("Property query failed:", error.code);

      return NextResponse.json(
        { error: "Unable to load properties." },
        { status: 500 },
      );
    }

    const properties = (data ?? []).map((property, index) => {
      if (
        index === 0 &&
        process.env.CHAOS_PROPERTY_IMAGE_FAILURE === "true"
      ) {
        return {
          ...(property as unknown as Record<string, unknown>),
          image_path: "/intentionally-missing-chaos-image.jpg",
        };
      }

      return property;
    });

    return NextResponse.json(
      { properties },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch {
    return NextResponse.json(
      { error: "Database service is unavailable." },
      { status: 503 },
    );
  }
}

export async function POST(request: NextRequest) {
  let requestBody: unknown;

  try {
    const reader = request.body?.getReader();
    if (!reader) {
      throw new Error("Missing request body.");
    }

    const decoder = new TextDecoder("utf-8", { fatal: true });
    let bytes = 0;
    let json = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        bytes += value.byteLength;

        if (bytes > MAX_PROPERTY_BODY_BYTES) {
          await reader.cancel().catch(() => undefined);

          return NextResponse.json(
            { error: "Request body exceeds 10 KB." },
            { status: 413 },
          );
        }

        json += decoder.decode(value, { stream: true });
      }
    } finally {
      reader.releaseLock();
    }

    requestBody = JSON.parse(json + decoder.decode());
  } catch {
    return NextResponse.json(
      { error: "Request body must contain valid JSON." },
      { status: 400 },
    );
  }

  const validationResult = CreatePropertySchema.safeParse(requestBody);

  if (!validationResult.success) {
    return NextResponse.json(
      {
        error: "Property data failed validation.",
        issues: validationResult.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 },
    );
  }

  try {
    const supabase = await createSupabaseServerClient();

    const {
      data: { user },
      error: authenticationError,
    } = await supabase.auth.getUser();

    if (authenticationError || !user) {
      return NextResponse.json(
        { error: "Authentication is required." },
        { status: 401 },
      );
    }

    const { data, error } = await supabase
      .from("properties")
      .insert({
        ...validationResult.data,
        owner_id: user.id,
        is_approved: false,
      })
      .select(PUBLIC_PROPERTY_COLUMNS)
      .single();

    if (error) {
      console.error("Property creation failed:", error.code);

      return NextResponse.json(
        { error: "Unable to create property." },
        { status: error.code === "42501" ? 403 : 500 },
      );
    }

    return NextResponse.json({ property: data }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Database service is unavailable." },
      { status: 503 },
    );
  }
}