# Telemetry Pipeline & Decision-Support Metrics Audit

Date: December 12, 2026  
Branch: `feature/telemetry-metrics-audit`

## Project Data Model Grounding

This audit is based on the Neighborhood Listing Platform’s actual Supabase schema and application routes.

The relevant existing and newly added data models are:

- `properties`: approved property listing records.
- `inquiries`: property inquiries and their workflow status.
- `sponsors` and `property_sponsors`: approved sponsor campaigns and listing relationships.
- `twilio_webhook_events`: deduplicated inbound calls identified by Twilio `CallSid`.
- `analytics_events`: privacy-minimized operational events.
- `analytics_metric_rollups`: retained aggregate metric values.

Raw analytics access is restricted to the Supabase `service_role`. The application does not store telephone numbers, transcripts, IP addresses, user-agent strings, exact street addresses, or persistent user identities in `analytics_events`.

## Five Core System Metrics

| Metric | Definition |
|---|---|
| 1. Sponsor CTR by Neighborhood | Percentage of distinct anonymous sponsor sessions that clicked after receiving a sponsor impression, grouped by sponsor and five-digit ZIP code. |
| 2. First-Call Resolution Rate | Percentage of distinct completed voice calls whose approved outcome is `resolved` or `inquiry-completed`. |
| 3. Webhook Fallback Rate | Percentage of distinct inbound voice calls that required the safe Twilio/Vapi fallback response. |
| 4. Property Inquiry Conversion Rate | Percentage of distinct anonymous property-view sessions that submitted an inquiry for the same property. |
| 5. Voice Latency SLA Adherence | Percentage of completed voice pipeline events whose recorded latency is less than 1,000 milliseconds. |

## Metric Specification Table

| Metric | Trigger Event | Numerator | Denominator | Data Grain | Deduplication Rule | Access Role (RBAC) | Retention and Compliance | Operational Decision Supported |
|---|---|---|---|---|---|---|---|---|
| Sponsor CTR by Neighborhood | `sponsor_impression` and `sponsor_click` | `COUNT(DISTINCT sponsor_id + zip_code + session_key)` for click events | `COUNT(DISTINCT sponsor_id + zip_code + session_key)` for impression events | `sponsor_id + zip_code + reporting period` | One impression and one click per `sponsor_id + zip_code + session_key`; database `dedupe_key` is unique | Raw events: Supabase `service_role`; aggregate endpoint: holder of server-only `ANALYTICS_API_KEY` | Raw events: 30 days; aggregate rollups: 365 days; no direct personal identifiers | Pause or reposition low-performing campaigns and compare sponsor relevance by neighborhood |
| First-Call Resolution Rate | `voice_call_completed` | Distinct `call_sid` values with outcome `resolved` or `inquiry-completed` | All distinct `call_sid` values with `voice_call_completed` | `day + call outcome` | Unique by `call_sid + event_type`; Twilio’s existing `twilio_webhook_events.call_sid` primary key also prevents repeated inbound processing | Raw events: `service_role`; aggregate operational results: system administrator and authorized listing staff | Raw events: 30 days; rollups: 365 days; no transcript or telephone number stored | Revise assistant prompts, tool behavior, or human-handoff rules when resolution falls |
| Webhook Fallback Rate | `voice_webhook_fallback` | Distinct `call_sid` values producing the safe fallback | Distinct `call_sid` values represented by `voice_call_started` | `day + voice provider` | Unique by `call_sid + event_type`; replayed Twilio requests reuse the stored response | Raw events: `service_role`; aggregates: system administrator | Raw events: 30 days; rollups: 365 days; masked call identifiers in logs | Investigate Vapi availability, adjust timeout thresholds, or activate a contingency route |
| Property Inquiry Conversion Rate | `property_view` and `property_inquiry_submitted` | Distinct `property_id + session_key` pairs that submitted an inquiry | Distinct `property_id + session_key` pairs that viewed a property | `property_id + day` | Unique by `property_id + session_key + event_type`; authoritative submitted inquiries are also stored in `inquiries` | Raw events: `service_role`; property-level aggregates: authorized listing realtor; all-property aggregates: system administrator | Raw events: 30 days; rollups: 365 days; anonymous session key instead of a persistent user identity | Improve property content or calls to action for listings with views but few inquiries |
| Voice Latency SLA Adherence | `voice_pipeline_completed` | Distinct completed voice calls with `latency_ms < 1000` | All distinct completed voice calls with a non-null latency | `day + voice pipeline` | Unique by `call_sid + event_type`; latency constraint permits only 0–600,000 ms | Raw events: `service_role`; aggregate infrastructure metrics: system administrator | Raw events: 30 days; rollups: 365 days; no audio or transcript stored | Tune the Twilio/Vapi pipeline or investigate provider degradation when SLA adherence falls |

## Implemented Telemetry Pipeline

The sponsor metric is implemented end to end:

1. `SponsorImpression` creates an anonymous per-tab UUID in `sessionStorage`.
2. The browser sends the sponsor ID, placement, approved page context, and session key to `/api/sponsor-impressions`.
3. The impression route validates the campaign and page context before inserting `sponsor_impression`.
4. The approved sponsor link sends the same context to `/api/sponsor-click`.
5. The click route obtains the anonymous session key from a same-site cookie and inserts `sponsor_click`.
6. Both routes use a unique `dedupe_key` and `ignoreDuplicates: true`.
7. `/api/analytics` calls the protected `sponsor_ctr_by_neighborhood` Supabase RPC.
8. The analytics endpoint requires a server-only bearer secret and returns `Cache-Control: private, no-store`.

Telemetry failure does not block the sponsor’s approved redirect.

## Executable Metric Query: Sponsor CTR by Neighborhood

The following SQL is documented directly in `/api/analytics` and executed by the `sponsor_ctr_by_neighborhood` Supabase RPC:

```sql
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
```

This query demonstrates:

- Explicit `COUNT(DISTINCT ...)` aggregation.
- Half-open timestamp filtering with `>= p_start_at` and `< p_end_at`.
- `WHERE` filtering to the two required event types.
- Exclusion of incomplete events.
- Session-level deduplication.
- Protection against division by zero with `NULLIF`.

## Live Verification Result

An unauthenticated request to `/api/analytics?days=30` returned:

```json
{
  "error": "Unauthorized."
}
```

After generating real sponsor impressions and one real sponsor click, the authenticated endpoint returned:

```json
{
  "metric": "sponsor_ctr_by_neighborhood",
  "periodStart": "2026-11-12T05:12:38.153Z",
  "periodEnd": "2026-12-12T05:12:38.153Z",
  "rows": [
    {
      "sponsor_id": "sponsor-neighborhood-hardware",
      "zip_code": "90026",
      "distinct_clicks": 1,
      "distinct_impressions": 4,
      "ctr_percent": 25
    }
  ]
}
```

Therefore:

\[
\text{CTR} =
\frac{1\text{ distinct click}}
{4\text{ distinct impressions}}
\times 100 = 25\%
\]

## Data Governance and Retention

- Supabase Row Level Security is enabled and forced on both telemetry tables.
- `anon` and `authenticated` roles cannot directly read or modify raw telemetry.
- Only the server-side `service_role` can write or query raw events.
- The analytics route uses constant-time secret comparison.
- Raw event retention is 30 days.
- Aggregate rollup retention is 365 days.
- The event model excludes phone numbers, transcripts, IP addresses, user agents, exact addresses, and persistent user identities.
- Reporting uses ZIP-level neighborhood grouping instead of exact property addresses.

## Current Scope and Honest Limitations

Sponsor CTR is the selected fully executable metric for this audit. The schema defines event contracts for the other four required operational metrics, and existing project models support their future instrumentation:

- `twilio_webhook_events` supports voice-call deduplication by `CallSid`.
- The Twilio route already exposes accepted, replayed, and fallback outcomes.
- `inquiries` stores authoritative property inquiry records.
- `analytics_events` supports voice outcomes, property views, inquiry submissions, fallbacks, and pipeline latency.

The project does not claim that the remaining four metrics are already populated. Their specifications describe how they will be measured without fabricating production data.