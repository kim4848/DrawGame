import * as Sentry from '@sentry/react';

/**
 * Initialize Sentry error tracking
 * Only initializes if VITE_SENTRY_DSN is configured
 */
export function initializeSentry() {
  const dsn = import.meta.env.VITE_SENTRY_DSN;

  // Skip initialization if no DSN is configured (development mode)
  if (!dsn) {
    console.info('Sentry DSN not configured - error tracking disabled');
    return;
  }

  Sentry.init({
    dsn,
    environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || 'production',

    // Performance monitoring (optional)
    tracesSampleRate: import.meta.env.PROD ? 0.1 : 1.0,

    // Capture unhandled promise rejections
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.replayIntegration({
        maskAllText: true,
        blockAllMedia: true,
      }),
    ],

    // Session replay sample rates
    replaysSessionSampleRate: 0.1,
    replaysOnErrorSampleRate: 1.0,

    // Filter out localhost errors in development
    beforeSend(event) {
      if (!import.meta.env.PROD && event.request?.url?.includes('localhost')) {
        return null;
      }
      return event;
    },
  });
}

/**
 * Set user context for error reports
 */
export function setUserContext(user: { id: string; email?: string; displayName?: string } | null) {
  if (user) {
    Sentry.setUser({
      id: user.id,
      email: user.email,
      username: user.displayName,
    });
  } else {
    Sentry.setUser(null);
  }
}

/**
 * Set game context for error reports
 */
export function setGameContext(roomId?: string, roomCode?: string, playerId?: string) {
  Sentry.setContext('game', {
    roomId,
    roomCode,
    playerId,
  });
}

/**
 * Manually capture an error
 */
export function captureError(error: Error, context?: Record<string, unknown>) {
  Sentry.captureException(error, {
    extra: context,
  });
}
