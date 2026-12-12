# Chaos & Resilience Testing Evidence

Date: December 11, 2026  
Branch: `feature/chaos-resilience-testing`

## Architecture Adaptation

The assignment examples assume a Vite client, separate Node API,
Docker Compose, local PostgreSQL, Redis, BullMQ, and a RESO ingestion
worker. This repository uses Next.js App Router, Supabase, and Vercel.

| Assignment example | Project implementation |
| --- | --- |
| `client/src/App.tsx` | `src/app/page.tsx` |
| `client/src/components/PropertyCard.tsx` | `src/components/PropertyCard.tsx` |
| Local PostgreSQL shutdown | Controlled `CHAOS_PROPERTIES_API_FAILURE` switch |
| SQL image poisoning | Controlled `CHAOS_PROPERTY_IMAGE_FAILURE` response injection |
| Docker logs | Next.js development/runtime logs |
| BullMQ/RESO worker | Not present in this repository |

BullMQ retry configuration and RESO synchronization were not fabricated
because this repository contains no queue, Redis connection, RESO client,
or ingestion worker. The equivalent failure boundaries were tested at
the real `/api/properties` route.

## Chaos & Resilience Drill Log

### Drill 1: Property Database Interruption

Controlled configuration:

```env
CHAOS_PROPERTIES_API_FAILURE=true

```

Observed result:

- `/api/properties` returned HTTP `503`.
- Response included `Cache-Control: no-store`.
- Response included `Retry-After: 5`.
- The page header, search controls, and sponsor placement remained visible.
- An assertive `role="alert"` announced **Service Temporarily Unavailable**.
- A keyboard-focusable **Retry Connection** button appeared.
- The page did not crash, turn white, or remain on an infinite spinner.

Recovery procedure:

1. Changed `CHAOS_PROPERTIES_API_FAILURE` to `false`.
2. Restarted the local Next.js server.
3. Activated **Retry Connection** without refreshing the browser.

Recovery result:

- The alert disappeared.
- Property data loaded again.
- The application recovered without a browser refresh.

Status: **PASS**

### Drill 2: Malformed and Missing Property Media

Controlled configuration:

```env
CHAOS_PROPERTY_IMAGE_FAILURE=true
```

The API changed only the first response object's `image_path` to:

```text
/intentionally-missing-chaos-image.jpg
```

Observed result:

- The property card displayed **Property Photo Unavailable**.
- The fallback retained a 16:9 area.
- The grid remained aligned.
- The fallback exposed an accessible image label.
- No broken-image icon or application crash appeared.
- The underlying Supabase record was never modified.

The drill also exposed existing records with empty `image_path` and
`details_url` values. The card was hardened to:

- Treat an empty image path as a missing image.
- Render **Property details unavailable** when the details URL is absent.
- Avoid passing empty image sources or null links to Next.js components.

Status: **PASS**

### Upstream Queue/RESO Drill

Status: **NOT APPLICABLE TO THIS ARCHITECTURE**

The repository has no Docker Compose production stack, Redis instance,
BullMQ queue, RESO API URL, administrator sync endpoint, or ingestion
worker. Adding fake infrastructure only to imitate the example would
not test the deployed system. Existing property data remained untouched
during all controlled failure tests.

## Blindfolded Keyboard and Screen Reader Defense

Screen reader: Windows Narrator  
Browser: Google Chrome  
Input method: Keyboard only

| Task | Required result in this project | Result |
| --- | --- | --- |
| Landmark navigation | Announces the level-one platform heading, Search properties landmark, sponsored complementary content, listings heading, and property headings | PASS |
| Filter form | Announces Property type, Minimum price, Minimum bedrooms, and Search properties with usable labels | PASS |
| Sponsor identification | Announces Sponsored, Neighborhood Hardware, and Visit Neighborhood Hardware link | PASS |
| Property facts | Announces title, address, price, bedrooms, bathrooms, square footage, and the unavailable-photo label without raw HTML | PASS |
| Favorite toggle | Announces the Save control as not pressed, then pressed after Space, with the updated accessible name | PASS |

No mouse was required to operate the search form, sponsor navigation,
property-card reading, or favorite toggle.

## Automated Verification

Commands:

```bash
npm run lint
npm test
npm run build
```

Results:

- ESLint passed.
- 41 automated tests passed.
- TypeScript passed.
- Next.js production build passed.
- `/api/properties` remained a dynamic server route.
- Five new resilience contract tests passed:
  - Accessible outage alert and retry control
  - Missing and failed image handling
  - Missing details URL handling
  - Controlled API chaos switches
  - Main and search landmarks

## Safety and Cleanup

Normal local configuration was restored:

```env
CHAOS_PROPERTIES_API_FAILURE=false
CHAOS_PROPERTY_IMAGE_FAILURE=false
```

Neither chaos switch will be enabled in Vercel Production. No Supabase
records, sponsor records, secrets, or user data were changed during the
drills.

## Technical Implementation Verification

The Neighborhood Listing Platform uses a Next.js production container for
the frontend and API, with managed Supabase PostgreSQL for persistence.

- Docker Compose built the production image and started the app on port 5000.
- `GET /health` returned HTTP 200 and `{"status":"healthy","database":"connected"}`.
- `GET /api/properties` returned the seeded Pinecrest Modern Villa listing.
- The browser showed one of four listings after applying a search filter.
- After restarting the app container, the health check passed and the same
  seeded listing was still available.
- Prior Lighthouse accessibility testing scored 100. See
  [accessibility test notes](docs/accessibility-test-notes.md).
- The keyboard and Windows Narrator test is documented above.
- ChatGPT's semantic review and Gemini's accessibility review are documented
  in the [AI review log](docs/ai-log.md).
  - Axe Core 4.13.0 scanned the Docker-served homepage from Windows and reported 0 automated violations across 1 page.