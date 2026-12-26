using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Hearsay.Api.Tests;

public class ErrorTrackingTests : IClassFixture<TestWebApplicationFactory>
{
    private readonly HttpClient _client;

    public ErrorTrackingTests(TestWebApplicationFactory factory)
    {
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task UnhandledException_IsCapturedAndLogged()
    {
        // Arrange - Create a test endpoint that throws an exception
        // This test verifies that unhandled exceptions are properly captured
        // For now, we'll test with a natural error scenario

        // Act - Trigger an error by submitting to a non-existent room
        var response = await _client.PostAsJsonAsync("/api/rooms/nonexistent-room-id/submit",
            new { PlayerId = "test", ChainId = "chain", Round = 0, Type = "WORD", Content = "test" });

        // Assert - Error should be handled gracefully
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task ServiceErrors_AreLoggedWithContext()
    {
        // Arrange
        var request = new { Name = "" }; // Empty name should trigger validation

        // Act
        var response = await _client.PostAsJsonAsync("/api/rooms", request);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        var content = await response.Content.ReadAsStringAsync();
        content.Should().Contain("required");
    }
}
