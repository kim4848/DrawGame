# Analytics Implementation

## Overview

Hearsay uses **Plausible Analytics** for privacy-focused, GDPR-compliant analytics tracking. Plausible was chosen for:

- ✅ Privacy-first approach (no cookies, no PII tracking)
- ✅ GDPR/CCPA compliant by default
- ✅ Lightweight script (~1KB)
- ✅ Simple event tracking API
- ✅ Open-source and transparent

## Configuration

### Environment Variables

Add these variables to your `.env` file (or production environment):

```bash
# Plausible Analytics
VITE_PLAUSIBLE_DOMAIN=draw.apps.kjsoft.dk          # Your site domain
VITE_PLAUSIBLE_API_HOST=https://plausible.io  # Optional, defaults to plausible.io
```

If `VITE_PLAUSIBLE_DOMAIN` is **not set**, analytics will be disabled (graceful degradation).

### Plausible Account Setup

1. Create account at [plausible.io](https://plausible.io)
2. Add your domain (e.g., `draw.apps.kjsoft.dk`)
3. Copy the domain name to `VITE_PLAUSIBLE_DOMAIN`
4. Deploy and verify tracking in Plausible dashboard

## Tracked Events

All event names are in **Danish** per project requirements:

| Event Name | Trigger | Properties |
|---|---|---|
| **Rum Oprettet** | User creates a new room | - |
| **Rum Tiltrådt** | User joins an existing room | - |
| **Spil Startet** | Host starts the game | `spillere` (player count)<br>`runder` (round count) |
| **Spil Gennemført** | Game completes successfully | `spillere` (player count)<br>`runder` (round count)<br>`varighed_minutter` (duration, optional) |
| **Spiller Forlod** | User leaves during active game | `ved_runde` (round number) |
| **Abonnement Oprettet** | User proceeds to Stripe checkout | `plan` (subscription plan) |
| **Abonnement Annulleret** | User cancels subscription | - |
| **Prising Side Vist** | User views pricing/upgrade page | - |
| **Opgradér Klik** | User clicks upgrade CTA | `placering` (location of CTA) |

## Implementation

### Files Created

- **`frontend/src/config/plausible.ts`** - Plausible initialization (injects script)
- **`frontend/src/utils/analytics.ts`** - Event tracking utilities and helper functions

### Files Modified

- **`frontend/src/main.tsx`** - Initialize Plausible on app startup
- **`frontend/.env.example`** - Document environment variables
- **`frontend/index.html`** - Add analytics comment placeholder
- **`frontend/src/pages/Home.tsx`** - Track room creation/join
- **`frontend/src/pages/Lobby.tsx`** - Track game start
- **`frontend/src/pages/Reveal.tsx`** - Track game completion
- **`frontend/src/pages/Premium.tsx`** - Track upgrade CTA clicks
- **`frontend/src/pages/PremiumUpgrade.tsx`** - Track pricing page views
- **`frontend/src/components/StripeCheckoutForm.tsx`** - Track subscription checkout

### Usage Example

```typescript
import { analytics } from '../utils/analytics';

// Track room creation
analytics.rumOprettet();

// Track game start with properties
analytics.spilStartet(playerCount, roundCount);

// Track custom event
trackEvent('Custom Event Name', { property: 'value' });
```

## Privacy & GDPR Compliance

✅ **No cookies** - Plausible doesn't use cookies

✅ **No PII** - No personally identifiable information is tracked

✅ **No cross-site tracking** - Analytics are scoped to your domain only

✅ **GDPR compliant** - No consent banner required with Plausible

❌ **No IP tracking** - Plausible anonymizes IPs by default

❌ **No user fingerprinting** - No device/browser fingerprinting

## Funnel Analysis

Plausible supports **Goals** which can be used for funnel analysis:

### Recommended Funnel Setup

In your Plausible dashboard, create these goals:

1. **Rum Oprettet** - Track room creation rate
2. **Spil Startet** - Track game start conversion
3. **Spil Gennemført** - Track completion rate
4. **Abonnement Oprettet** - Track subscription conversion

### Key Metrics

- **Room → Game Start**: Measures lobby abandonment
- **Game Start → Game Complete**: Measures mid-game drop-off
- **Visit → Room → Game → Complete**: Full user journey
- **Pricing Page → Checkout**: Premium conversion funnel

## Dashboard Metrics

Monitor these KPIs in Plausible:

- **Daily Active Users (DAU)** - Unique visitors per day
- **Room Creation Rate** - How many rooms are created
- **Game Completion Rate** - % of started games that complete
- **Average Players per Game** - From `spillere` property
- **Subscription Conversion** - % of visitors who subscribe
- **Drop-off Points** - Where users leave (Spiller Forlod events)

## Testing

To test analytics in development:

1. Set `VITE_PLAUSIBLE_DOMAIN=localhost` (or use a test domain in Plausible)
2. Run `npm run dev`
3. Open browser DevTools → Network tab
4. Perform actions (create room, start game, etc.)
5. Verify POST requests to `plausible.io/api/event`
6. Check Plausible dashboard for real-time events

## Troubleshooting

**Events not appearing?**

- Check that `VITE_PLAUSIBLE_DOMAIN` is set correctly
- Verify Plausible script loaded (check Network tab)
- Check browser console for errors
- Verify domain is added in Plausible dashboard

**Script blocked by ad-blocker?**

- Plausible is blocked by some ad-blockers
- Consider using a [custom domain proxy](https://plausible.io/docs/proxy/introduction) for production

**Events tracked multiple times?**

- React StrictMode may cause double renders in development
- Events are deduplicated by Plausible on their end
- Production builds won't have this issue

## Cost

Plausible pricing (as of 2026):

- **Growth plan**: €19/month (up to 10k monthly pageviews)
- **Business plan**: €49/month (up to 100k monthly pageviews)
- [Full pricing](https://plausible.io/#pricing)

Estimate your needs:

- 1000 daily active users ≈ 30k pageviews/month
- + Custom events (room creation, game completion, etc.)
- Monitor your usage in Plausible dashboard

## Alternative: Self-hosted Plausible

For more control, you can [self-host Plausible](https://plausible.io/docs/self-hosting):

1. Deploy Plausible Community Edition (open-source)
2. Update `VITE_PLAUSIBLE_API_HOST` to your self-hosted instance
3. No monthly fee, but requires server maintenance

## Migration to Other Analytics

If you need to switch to Google Analytics or another provider:

1. Create new config file (e.g., `frontend/src/config/google-analytics.ts`)
2. Update `analytics.ts` to call your new provider
3. Update `main.tsx` to initialize new provider
4. Event names and structure remain the same

The abstraction in `analytics.ts` makes provider switching straightforward.
