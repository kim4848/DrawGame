using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace Hearsay.Api.Tests;

public class HealthEndpointTests : IClassFixture<TestWebApplicationFactory>
{
    private readonly HttpClient _client;

    public HealthEndpointTests(TestWebApplicationFactory factory)
    {
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task GetHealth_ReturnsOk()
    {
        // Act
        var response = await _client.GetAsync("/health");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task GetHealth_WhenStorageIsUnavailable_ReturnsServiceUnavailable()
    {
        // Arrange
        var storagePath = Path.Combine(Path.GetTempPath(), $"hearsay-test-{Guid.NewGuid():N}");
        using var factory = new TestWebApplicationFactory().WithWebHostBuilder(builder =>
            builder.ConfigureAppConfiguration((_, config) =>
                config.AddInMemoryCollection(new Dictionary<string, string?> { ["LOCAL_BLOB_PATH"] = storagePath })));
        var client = factory.CreateClient();
        (await client.GetAsync("/health")).StatusCode.Should().Be(HttpStatusCode.OK);

        // Act
        Directory.Delete(storagePath);
        var response = await client.GetAsync("/health");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);
    }

    [Fact]
    public async Task GetHealth_ReturnsStructuredHealthStatus()
    {
        // Act
        var response = await _client.GetAsync("/health");
        var health = await response.Content.ReadFromJsonAsync<HealthResponse>();

        // Assert
        health.Should().NotBeNull();
        health!.Status.Should().NotBeNullOrEmpty();
        health.Components.Should().NotBeNull();
    }

    [Fact]
    public async Task GetHealth_IncludesDuckDbStatus()
    {
        // Act
        var response = await _client.GetAsync("/health");
        var health = await response.Content.ReadFromJsonAsync<HealthResponse>();

        // Assert
        health!.Components.Should().ContainKey("duckdb");
        health.Components["duckdb"].Should().NotBeNull();
        health.Components["duckdb"].Status.Should().NotBeNullOrEmpty();
    }

    [Fact]
    public async Task GetHealth_IncludesAzureBlobStorageStatus()
    {
        // Act
        var response = await _client.GetAsync("/health");
        var health = await response.Content.ReadFromJsonAsync<HealthResponse>();

        // Assert
        health!.Components.Should().ContainKey("azure_blob_storage");
        health.Components["azure_blob_storage"].Should().NotBeNull();
        health.Components["azure_blob_storage"].Status.Should().NotBeNullOrEmpty();
    }
}

public record HealthResponse(
    string Status,
    Dictionary<string, ComponentHealth> Components
);

public record ComponentHealth(
    string Status,
    string? Message = null
);
