# Error Tracking with Sentry

The DrawGame frontend includes integrated error tracking using Sentry to capture and monitor production errors.

## Setup

### 1. Get a Sentry DSN

1. Create a free account at [sentry.io](https://sentry.io)
2. Create a new project for "React"
3. Copy your DSN (Data Source Name) from the project settings

### 2. Configure Environment Variables

Add the following to your `.env` file (copy from `.env.example`):

```bash
# Sentry error tracking (optional)
VITE_SENTRY_DSN=https://your-dsn@sentry.io/your-project-id
VITE_SENTRY_ENVIRONMENT=production  # or development, staging, etc.
```

**Note**: If `VITE_SENTRY_DSN` is not configured, error tracking will be disabled gracefully. The app will still work normally.

## Features

### Error Boundary

A React Error Boundary component wraps the entire application to catch component rendering errors:

- Captures errors in any component
- Displays a user-friendly fallback UI in Danish
- Automatically reports errors to Sentry
- Shows technical details in development mode

### User Context

When users are authenticated, their information is automatically attached to error reports:

- User ID
- Email
- Display name

This helps identify which users are affected by specific errors.

### Game Context

Game session information is automatically attached to error reports:

- Room ID
- Room Code
- Player ID

This helps debug errors specific to certain game sessions.

### Unhandled Errors

The Sentry integration automatically captures:

- Unhandled JavaScript errors
- Unhandled promise rejections
- React component errors

### Performance Monitoring (Optional)

The integration includes optional performance monitoring:

- Page load performance
- Component render performance
- API request tracking

Sample rate is set to 10% in production to reduce overhead.

### Session Replay

Session replay is enabled to help debug issues:

- 10% of normal sessions are recorded
- 100% of sessions with errors are recorded
- All text and media are masked for privacy

## Manual Error Reporting

You can manually capture errors from anywhere in the code:

```typescript
import { captureError } from '../config/sentry';

try {
  // Some risky operation
} catch (error) {
  captureError(error as Error, {
    component: 'DrawCanvas',
    action: 'save-drawing',
  });
}
```

## Testing

### Local Testing

1. Set `VITE_SENTRY_DSN` in your `.env` file
2. Run `npm run dev`
3. Trigger an error (e.g., by modifying a component to throw)
4. Check your Sentry dashboard for the captured error

### Production Testing

Errors are automatically captured in production when:

1. `VITE_SENTRY_DSN` is configured
2. `VITE_SENTRY_ENVIRONMENT` is set to `production`

## Privacy Considerations

- Session replay masks all text and media by default
- User emails are only sent when users are authenticated
- Game context (room codes, IDs) helps with debugging but doesn't contain sensitive data

## Development vs Production

- **Development**: Errors are logged to console and sent to Sentry if configured
- **Production**: Errors are silently captured and reported to Sentry, user sees friendly error UI

## Disabling Error Tracking

To disable error tracking completely:

1. Remove `VITE_SENTRY_DSN` from your `.env` file
2. Rebuild the frontend with `npm run build`

The app will continue to work normally with console-only error logging.
