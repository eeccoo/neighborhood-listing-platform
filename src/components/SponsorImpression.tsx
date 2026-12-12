"use client";

import { useEffect } from "react";

interface SponsorImpressionProps {
  sponsorId: string;
  placement: string;
  pageContext: string;
}

const SESSION_STORAGE_KEY = "telemetry_session";
const SESSION_COOKIE_NAME = "telemetry_session";

function getTelemetrySession(): string {
  const existingSession =
    window.sessionStorage.getItem(SESSION_STORAGE_KEY);

  if (existingSession) {
    return existingSession;
  }

  const sessionKey = crypto.randomUUID();

  window.sessionStorage.setItem(
    SESSION_STORAGE_KEY,
    sessionKey,
  );

  return sessionKey;
}

export default function SponsorImpression({
  sponsorId,
  placement,
  pageContext,
}: SponsorImpressionProps) {
  useEffect(() => {
    const sessionKey = getTelemetrySession();

    document.cookie =
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionKey)}; ` +
      "Path=/; SameSite=Lax; Secure";

    const body = JSON.stringify({
      sponsorId,
      placement,
      pageContext,
      sessionKey,
    });

    if (navigator.sendBeacon) {
      navigator.sendBeacon(
        "/api/sponsor-impressions",
        new Blob([body], {
          type: "application/json",
        }),
      );

      return;
    }

    void fetch("/api/sponsor-impressions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body,
      keepalive: true,
    });
  }, [pageContext, placement, sponsorId]);

  return null;
}