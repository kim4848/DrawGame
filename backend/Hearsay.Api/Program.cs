using System.Globalization;
using System.Text;
using Hearsay.Api.Endpoints;
using Hearsay.Api.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

// Add environment variables as configuration
builder.Configuration.AddEnvironmentVariables();

// Local development only: lets several working copies run side by side
var backendPort = builder.Configuration["BACKEND_PORT"];
if (builder.Environment.IsDevelopment() && !string.IsNullOrEmpty(backendPort))
{
    // An invalid port in the URL would make the server listen on port 80 on all network interfaces
    if (!ushort.TryParse(backendPort, NumberStyles.None, CultureInfo.InvariantCulture, out var port) || port == 0)
        throw new InvalidOperationException($"BACKEND_PORT must be a number from 1 to 65535, but is '{backendPort}'.");
    builder.WebHost.UseUrls($"http://localhost:{port}");
}

// Configure Sentry for error tracking (optional)
var sentryDsn = builder.Configuration["SENTRY_DSN"];
if (!string.IsNullOrEmpty(sentryDsn))
{
    builder.WebHost.UseSentry(options =>
    {
        options.Dsn = sentryDsn;
        options.Environment = builder.Environment.EnvironmentName;
        options.TracesSampleRate = 1.0; // Capture 100% of transactions for performance monitoring
        options.SendDefaultPii = false; // Don't send personally identifiable information
        options.AttachStacktrace = true;
        options.MinimumBreadcrumbLevel = LogLevel.Information;
        options.MinimumEventLevel = LogLevel.Warning;
    });
}

// Services
builder.Services.AddSingleton<DuckDbService>();
builder.Services.AddSingleton<BlobStorageService>();
builder.Services.AddSingleton<AuthService>();
builder.Services.AddSingleton<PaymentService>();
builder.Services.AddSingleton<WordPackService>();
builder.Services.AddSingleton<OgImageService>();
builder.Services.AddScoped<GameService>();

// JWT Authentication
builder.Services.AddAuthorization();
var jwtSecret = builder.Configuration["JWT_SECRET"];
if (!string.IsNullOrEmpty(jwtSecret))
{
    var authService = new AuthService(builder.Configuration);
    builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
        .AddJwtBearer(options =>
        {
            options.TokenValidationParameters = new TokenValidationParameters
            {
                ValidateIssuer = true,
                ValidateAudience = true,
                ValidateLifetime = true,
                ValidateIssuerSigningKey = true,
                ValidIssuer = authService.GetIssuer(),
                ValidAudience = authService.GetAudience(),
                IssuerSigningKey = authService.GetSigningKey()
            };
        });
}

// CORS
var allowedOrigins = builder.Configuration["ALLOWED_ORIGINS"]?.Split(',')
    ?? new[] { "https://draw.apps.kjsoft.dk", "http://localhost:3000", "http://localhost:8083" };

builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
    {
        policy.WithOrigins(allowedOrigins)
              .AllowAnyMethod()
              .AllowAnyHeader();
    });
});

var app = builder.Build();

// Initialize DB
var db = app.Services.GetRequiredService<DuckDbService>();
await db.InitializeAsync();

// Seed word packs
var wordPackService = app.Services.GetRequiredService<WordPackService>();
await wordPackService.SeedDefaultPacks();

app.UseCors();

// Only use authentication if JWT is configured
if (!string.IsNullOrEmpty(jwtSecret))
{
    app.UseAuthentication();
}

app.UseAuthorization();

// Map endpoints
app.MapAuthEndpoints();
app.MapPaymentEndpoints();
app.MapWordPackEndpoints();
app.MapRoomEndpoints();
app.MapDrawingEndpoints();
app.MapOgImageEndpoints();
app.MapSitemapEndpoints();
app.MapGet("/health", async (DuckDbService duckDb, BlobStorageService blobStorage, ILogger<Program> logger) =>
{
    logger.LogDebug("Health check requested");

    var (duckDbHealthy, duckDbMessage) = await duckDb.CheckHealthAsync();
    var (blobHealthy, blobMessage) = await blobStorage.CheckHealthAsync();

    var components = new Dictionary<string, Hearsay.Api.Models.ComponentHealth>
    {
        ["duckdb"] = new(duckDbHealthy ? "healthy" : "unhealthy", duckDbMessage),
        ["azure_blob_storage"] = new(blobHealthy ? "healthy" : "unhealthy", blobMessage)
    };

    var healthy = duckDbHealthy && blobHealthy;
    var overallStatus = healthy ? "healthy" : "degraded";
    logger.LogInformation("Health check result: {Status}", overallStatus);

    return Results.Json(
        new Hearsay.Api.Models.HealthCheckResponse(overallStatus, components),
        statusCode: healthy ? StatusCodes.Status200OK : StatusCodes.Status503ServiceUnavailable);
});

app.Run();

// Make Program accessible to tests
public partial class Program { }
