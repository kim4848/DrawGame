# Backend Error Tracking and Monitoring

This document describes the error tracking and monitoring infrastructure for the Hearsay backend API.

## Structured Logging

The backend uses ASP.NET Core's built-in `ILogger` for structured logging throughout all endpoints.

### Log Levels

- **Debug**: Health check requests (filtered by default in production)
- **Information**: Successful operations (room creation, player joins, game starts, submissions)
- **Warning**: Failed operations (room not found, invalid requests, failed game starts)
- **Error**: Unhandled exceptions and critical failures

### Logged Events

All critical endpoints include structured logging:

- **Room creation** (`/api/rooms`)
  - Logs room code and host name on success
  
- **Join room** (`/api/rooms/{code}/join`)
  - Logs player name and room code on success
  - Logs warning when room not found or game already started
  
- **Start game** (`/api/rooms/{id}/start`)
  - Logs room ID on successful game start
  - Logs warning on failure
  
- **Submit entry** (`/api/rooms/{id}/submit`)
  - Logs room ID, player ID, and entry type on success
  - Logs warning on failed submission
  
- **Health check** (`/health`)
  - Logs overall health status after each check

## Error Tracking with Sentry

Sentry integration provides automatic error tracking, performance monitoring, and alerting.

### Configuration

Sentry is **optional** and only enabled when the `SENTRY_DSN` environment variable is set.

```bash
# Required
SENTRY_DSN=https://your-sentry-dsn@sentry.io/project-id

# Automatic from ASP.NET Core
ASPNETCORE_ENVIRONMENT=Production  # Used to tag Sentry events
```

### Sentry Settings

- **Traces Sample Rate**: 100% (captures all transactions for performance monitoring)
- **PII**: Disabled (no personally identifiable information sent)
- **Stack Traces**: Enabled
- **Breadcrumbs**: Captures Information level and above
- **Event Level**: Captures Warning level and above

### Captured Data

Sentry automatically captures:
- Unhandled exceptions with full stack traces
- HTTP request context (URL, method, status code)
- User context (if authenticated)
- Breadcrumbs (recent log messages leading up to error)
- Performance metrics (transaction duration, database queries)

## Health Checks

The `/health` endpoint provides structured health information for all critical dependencies.

### Endpoint

```
GET /health
```

### Response Format

```json
{
  "status": "healthy",  // or "degraded"
  "components": {
    "duckdb": {
      "status": "healthy",
      "message": "Connection successful"
    },
    "azure_blob_storage": {
      "status": "healthy",
      "message": "Connected to Azure Blob Storage"
    }
  }
}
```

### Component Status

- **healthy**: Component is operational
- **unhealthy**: Component has failed health check
- **degraded**: Overall status when one or more components are unhealthy

### Monitoring

External monitoring tools (e.g., UptimeRobot, Pingdom, DataDog) should:
1. Poll `/health` every 1-5 minutes
2. Alert if response is not 200 OK
3. Alert if overall status is "degraded"
4. Alert if any component status is "unhealthy"

## Alerting Configuration

### Sentry Alerts

Configure in Sentry dashboard:

1. **Critical Errors** (immediate notification)
   - Any error with 5+ occurrences in 5 minutes
   - Any error affecting authenticated users
   - Database connection failures

2. **Performance Degradation**
   - Average response time > 2 seconds for 5 minutes
   - Database query time > 500ms

3. **Error Rate**
   - Error rate > 1% of requests
   - 4xx error rate > 10% of requests

### Notification Channels

- **Email**: Send to ops team
- **Slack**: Post to #alerts channel (if configured)
- **PagerDuty**: Page on-call for critical alerts

## Error Categorization

Errors are automatically categorized by:

1. **Exception Type**: `DuckDBException`, `BlobStorageException`, etc.
2. **HTTP Status**: 400 (client error), 500 (server error)
3. **Endpoint**: Which API endpoint generated the error
4. **Severity**: Based on log level (Warning, Error, Critical)

### Custom Error Context

All error logs include structured properties for better categorization:
- `RoomCode` or `RoomId`
- `PlayerId`
- `EntryType` (for submissions)
- Request path and method

## Testing

### Unit Tests

- `LoggingTests.cs`: Verifies structured logging is working
- `ErrorTrackingTests.cs`: Verifies error handling and logging

### Integration Tests

Run all tests:
```bash
cd backend
dotnet test
```

### Manual Testing

1. **Test logging** - Check console output shows structured logs
2. **Test Sentry** (with SENTRY_DSN configured):
   - Trigger an error (e.g., invalid room code)
   - Verify error appears in Sentry dashboard within 30 seconds

## Production Deployment

### Environment Variables

Add to production environment:

```bash
# Sentry (optional but recommended)
SENTRY_DSN=https://your-project-dsn@sentry.io/project-id

# Logging (optional, defaults shown)
Logging__LogLevel__Default=Information
Logging__LogLevel__Microsoft.AspNetCore=Warning
```

### Docker

No changes needed - Sentry and logging work automatically in containers.

### Verification

After deployment:
1. Check `/health` returns healthy status
2. Trigger a test error and verify it appears in Sentry
3. Verify logs are being written (check container logs with `docker logs`)

## Troubleshooting

### Logs not appearing

- Check `ASPNETCORE_ENVIRONMENT` is set correctly
- Verify log level configuration
- Check container logs: `docker logs hearsay-backend`

### Sentry not capturing errors

- Verify `SENTRY_DSN` is set correctly
- Check Sentry project ID matches your DSN
- Ensure errors meet minimum event level (Warning or above)
- Check Sentry dashboard quotas

### Health check fails

- Check DuckDB file path and permissions
- Verify Azure Blob Storage connection string
- Review component-specific error messages in health check response
