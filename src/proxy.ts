import { NextRequest, NextResponse } from "next/server";

const buckets = {
  public: { count: 0, resetsAt: 0, max: 100, windowMs: 15 * 60_000 },
  strict: { count: 0, resetsAt: 0, max: 5, windowMs: 60 * 60_000 },
};

export function proxy(request: NextRequest) {
  const origin = request.headers.get("origin");
  const allowedOrigin = process.env.FRONTEND_URL ?? request.nextUrl.origin;
  if (origin && origin !== allowedOrigin) {
    return NextResponse.json({ error: "Origin not allowed." }, { status: 403 });
  }

  const headers = new Headers({ Vary: "Origin" });
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  }

  if (request.method === "OPTIONS") {
    return new NextResponse(null, { status: 204, headers });
  }

  if (process.env.FRONTEND_URL === "http://localhost:5000") {
    const isPropertyWrite =
      request.method === "POST" && request.nextUrl.pathname === "/api/properties";
    const bucket = isPropertyWrite ? buckets.strict : buckets.public;
    const now = Date.now();

    if (now >= bucket.resetsAt) {
      bucket.count = 0;
      bucket.resetsAt = now + bucket.windowMs;
    }

    if (bucket.count >= bucket.max) {
      headers.set("Retry-After", String(Math.ceil((bucket.resetsAt - now) / 1000)));
      return NextResponse.json({ error: "Too many requests." }, { status: 429, headers });
    }

    bucket.count++;
  }

  return NextResponse.next({ headers });
}

export const config = { matcher: "/api/:path*" };