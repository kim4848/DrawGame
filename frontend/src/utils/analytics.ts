/**
 * Plausible Analytics utility
 * Privacy-focused, GDPR-compliant analytics tracking
 */

// Declare Plausible global function (injected by script)
declare global {
  interface Window {
    plausible?: (eventName: string, options?: { props?: Record<string, string | number | boolean> }) => void;
  }
}

/**
 * Track a custom event in Plausible
 * All event names are in Danish per project requirements
 */
export function trackEvent(
  eventName: string,
  props?: Record<string, string | number | boolean>
): void {
  if (typeof window !== 'undefined' && window.plausible) {
    try {
      window.plausible(eventName, props ? { props } : undefined);
    } catch (error) {
      // Silently fail - analytics should never break the app
      console.warn('Analytics tracking failed:', error);
    }
  }
}

/**
 * Predefined event tracking functions for key user actions
 * Danish event names with consistent naming convention
 */

export const analytics = {
  /** Track when a user creates a new room */
  rumOprettet: (playerCount?: number) => {
    trackEvent('Rum Oprettet', playerCount ? { spillere: playerCount } : undefined);
  },

  /** Track when a user joins an existing room */
  rumTiltrådt: () => {
    trackEvent('Rum Tiltrådt');
  },

  /** Track when host starts the game */
  spilStartet: (playerCount: number, roundCount: number) => {
    trackEvent('Spil Startet', {
      spillere: playerCount,
      runder: roundCount,
    });
  },

  /** Track when game completes successfully */
  spilGennemført: (playerCount: number, roundCount: number, durationMinutes?: number) => {
    trackEvent('Spil Gennemført', {
      spillere: playerCount,
      runder: roundCount,
      ...(durationMinutes ? { varighed_minutter: durationMinutes } : {}),
    });
  },

  /** Track when user drops off (leaves during active game) */
  spillerForlod: (atRound: number) => {
    trackEvent('Spiller Forlod', { ved_runde: atRound });
  },

  /** Track subscription conversion (premium signup) */
  abonnementOprettet: (plan: string) => {
    trackEvent('Abonnement Oprettet', { plan });
  },

  /** Track subscription cancellation */
  abonnementAnnulleret: () => {
    trackEvent('Abonnement Annulleret');
  },

  /** Track when user views pricing page */
  prisingSide: () => {
    trackEvent('Prising Side Vist');
  },

  /** Track when user clicks "upgrade" CTA */
  opgradérKlik: (location: string) => {
    trackEvent('Opgradér Klik', { placering: location });
  },

  /** Track page views (handled automatically by Plausible, but custom for SPA navigation) */
  sideVisning: (path: string) => {
    trackEvent('pageview', { side: path });
  },
};
