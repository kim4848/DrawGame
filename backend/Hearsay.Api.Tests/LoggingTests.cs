using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Xunit;
using Xunit.Abstractions;

namespace Hearsay.Api.Tests;

public class LoggingTests : IClassFixture<TestWebApplicationFactory>
{
    private readonly HttpClient _client;
    private readonly TestLoggerProvider _loggerProvider;

    public LoggingTests(TestWebApplicationFactory factory, ITestOutputHelper output)
    {
        _loggerProvider = new TestLoggerProvider(output);

        var customFactory = factory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureServices(services =>
            {
                services.AddSingleton<ILoggerProvider>(_loggerProvider);
            });
        });

        _client = customFactory.CreateClient();
    }

    [Fact]
    public async Task CreateRoom_LogsRoomCreation()
    {
        // Arrange
        var request = new { Name = "TestHost" };

        // Act
        var response = await _client.PostAsJsonAsync("/api/rooms", request);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        _loggerProvider.Logs.Should().Contain(log =>
            log.LogLevel == LogLevel.Information &&
            log.Message.Contains("Room created"));
    }

    [Fact]
    public async Task JoinRoom_WithInvalidCode_LogsWarning()
    {
        // Arrange
        var request = new { Name = "TestPlayer" };

        // Act
        var response = await _client.PostAsJsonAsync("/api/rooms/INVALID/join", request);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        _loggerProvider.Logs.Should().Contain(log =>
            log.LogLevel == LogLevel.Warning &&
            log.Message.Contains("Room not found"));
    }

    [Fact]
    public async Task HealthCheck_LogsHealthCheckResult()
    {
        // Act
        var response = await _client.GetAsync("/health");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        _loggerProvider.Logs.Should().Contain(log =>
            log.LogLevel == LogLevel.Information &&
            log.Message.Contains("Health check result"));
    }
}

// Test logger provider to capture logs for assertions
public class TestLoggerProvider : ILoggerProvider
{
    private readonly ITestOutputHelper _output;
    public List<LogEntry> Logs { get; } = new();

    public TestLoggerProvider(ITestOutputHelper output)
    {
        _output = output;
    }

    public ILogger CreateLogger(string categoryName)
    {
        return new TestLogger(categoryName, this, _output);
    }

    public void Dispose() { }
}

public class TestLogger : ILogger
{
    private readonly string _categoryName;
    private readonly TestLoggerProvider _provider;
    private readonly ITestOutputHelper _output;

    public TestLogger(string categoryName, TestLoggerProvider provider, ITestOutputHelper output)
    {
        _categoryName = categoryName;
        _provider = provider;
        _output = output;
    }

    public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

    public bool IsEnabled(LogLevel logLevel) => true;

    public void Log<TState>(
        LogLevel logLevel,
        EventId eventId,
        TState state,
        Exception? exception,
        Func<TState, Exception?, string> formatter)
    {
        var message = formatter(state, exception);
        var entry = new LogEntry(logLevel, _categoryName, message, exception);

        _provider.Logs.Add(entry);
        try
        {
            _output.WriteLine($"[{logLevel}] {_categoryName}: {message}");
        }
        catch (InvalidOperationException)
        {
            // The host also logs during shutdown, when no test is active
        }
    }
}

public record LogEntry(
    LogLevel LogLevel,
    string CategoryName,
    string Message,
    Exception? Exception = null
);
