-- Privacy-minimized telemetry for operational metrics.
-- No phone numbers, transcripts, IP addresses, user agents,
-- exact street addresses, or persistent user identities.

create table public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  sponsor_id text,
  property_id uuid
    references public.properties(id) on delete set null,
  call_sid text,
  zip_code text,
  session_key uuid,
  placement text,
  outcome text,
  latency_ms integer,
  dedupe_key text not null unique,
  occurred_at timestamptz not null default now(),

  constraint analytics_event_type_allowed
    check (
      event_type in (
        'sponsor_impression',
        'sponsor_click',
        'voice_call_started',
        'voice_call_completed',
        'voice_webhook_fallback',
        'property_view',
        'property_inquiry_submitted',
        'voice_pipeline_completed'
      )
    ),

  constraint analytics_zip_code_format
    check (
      zip_code is null
      or zip_code ~ '^[0-9]{5}$'
    ),

  constraint analytics_call_sid_format
    check (
      call_sid is null
      or call_sid ~ '^CA[a-fA-F0-9]{32}$'
    ),

  constraint analytics_placement_length
    check (
      placement is null
      or char_length(placement) between 2 and 80
    ),

  constraint analytics_outcome_length
    check (
      outcome is null
      or char_length(outcome) between 2 and 80
    ),

  constraint analytics_latency_range
    check (
      latency_ms is null
      or latency_ms between 0 and 600000
    ),

  constraint analytics_dedupe_key_length
    check (
      char_length(dedupe_key) between 16 and 200
    )
);

create index analytics_events_time_idx
  on public.analytics_events (occurred_at desc);

create index analytics_events_sponsor_metric_idx
  on public.analytics_events (
    event_type,
    sponsor_id,
    zip_code,
    occurred_at desc
  );

create index analytics_events_voice_metric_idx
  on public.analytics_events (
    event_type,
    call_sid,
    occurred_at desc
  );

create index analytics_events_property_metric_idx
  on public.analytics_events (
    event_type,
    property_id,
    occurred_at desc
  );

alter table public.analytics_events
  enable row level security;

alter table public.analytics_events
  force row level security;

revoke all
  on public.analytics_events
  from anon, authenticated;

create table public.analytics_metric_rollups (
  metric_name text not null,
  grain_key text not null,
  period_start date not null,
  numerator bigint not null,
  denominator bigint not null,
  metric_value numeric(10, 4),
  created_at timestamptz not null default now(),

  primary key (
    metric_name,
    grain_key,
    period_start
  ),

  constraint analytics_rollup_counts_nonnegative
    check (
      numerator >= 0
      and denominator >= 0
    )
);

alter table public.analytics_metric_rollups
  enable row level security;

alter table public.analytics_metric_rollups
  force row level security;

revoke all
  on public.analytics_metric_rollups
  from anon, authenticated;

create or replace function public.sponsor_ctr_by_neighborhood(
  p_start_at timestamptz,
  p_end_at timestamptz
)
returns table (
  sponsor_id text,
  zip_code text,
  distinct_clicks bigint,
  distinct_impressions bigint,
  ctr_percent numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select
    events.sponsor_id,
    events.zip_code,
    count(
      distinct concat_ws(
        ':',
        events.sponsor_id,
        events.zip_code,
        events.session_key::text
      )
    ) filter (
      where events.event_type = 'sponsor_click'
    ) as distinct_clicks,
    count(
      distinct concat_ws(
        ':',
        events.sponsor_id,
        events.zip_code,
        events.session_key::text
      )
    ) filter (
      where events.event_type = 'sponsor_impression'
    ) as distinct_impressions,
    round(
      100.0
      * count(
          distinct concat_ws(
            ':',
            events.sponsor_id,
            events.zip_code,
            events.session_key::text
          )
        ) filter (
          where events.event_type = 'sponsor_click'
        )
      / nullif(
          count(
            distinct concat_ws(
              ':',
              events.sponsor_id,
              events.zip_code,
              events.session_key::text
            )
          ) filter (
            where events.event_type = 'sponsor_impression'
          ),
          0
        ),
      2
    ) as ctr_percent
  from public.analytics_events as events
  where events.occurred_at >= p_start_at
    and events.occurred_at < p_end_at
    and events.event_type in (
      'sponsor_impression',
      'sponsor_click'
    )
    and events.sponsor_id is not null
    and events.zip_code is not null
    and events.session_key is not null
  group by
    events.sponsor_id,
    events.zip_code
  having count(*) filter (
    where events.event_type = 'sponsor_impression'
  ) > 0
  order by
    events.zip_code,
    events.sponsor_id;
$$;

revoke all
  on function public.sponsor_ctr_by_neighborhood(
    timestamptz,
    timestamptz
  )
  from public;

comment on table public.analytics_events is
  'Raw privacy-minimized operational events; retain for 30 days.';

comment on table public.analytics_metric_rollups is
  'Aggregated metric rollups; retain for 365 days.';

  grant select, insert, delete
  on public.analytics_events
  to service_role;

grant select, insert, update, delete
  on public.analytics_metric_rollups
  to service_role;

grant execute
  on function public.sponsor_ctr_by_neighborhood(
    timestamptz,
    timestamptz
  )
  to service_role;