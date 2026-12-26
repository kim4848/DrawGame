using System.Net;
using System.Net.Http.Json;
using Xunit;

namespace Hearsay.Api.Tests;

public class OgImageEndpointsTests : IClassFixture<TestWebApplicationFactory>
{
    private readonly HttpClient _client;

    public OgImageEndpointsTests(TestWebApplicationFactory factory)
    {
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task GenerateOgImage_WithValidGameData_ReturnsImageUrl()
    {
        // Arrange
        var gameData = new
        {
            roomCode = "ABCD",
            playerCount = 5,
            roundCount = 3
        };

        // Act
        var response = await _client.PostAsJsonAsync("/api/og-images/generate", gameData);

        // Assert
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var result = await response.Content.ReadFromJsonAsync<OgImageResponse>();
        Assert.NotNull(result);
        Assert.NotNull(result.ImageUrl);
        Assert.NotEmpty(result.ImageUrl);
    }

    [Fact]
    public async Task GenerateOgImage_StoresImageInBlobStorage()
    {
        // Arrange
        var gameData = new
        {
            roomCode = "TEST",
            playerCount = 4,
            roundCount = 2
        };

        // Act
        var response = await _client.PostAsJsonAsync("/api/og-images/generate", gameData);
        var result = await response.Content.ReadFromJsonAsync<OgImageResponse>();

        // Assert
        Assert.NotNull(result);
        Assert.StartsWith("/api/og-images/", result.ImageUrl); // Local storage path
    }

    [Fact]
    public async Task GenerateOgImage_CreatesValidPngImage()
    {
        // Arrange
        var gameData = new
        {
            roomCode = "GAME",
            playerCount = 6,
            roundCount = 4
        };

        // Act
        var response = await _client.PostAsJsonAsync("/api/og-images/generate", gameData);
        var result = await response.Content.ReadFromJsonAsync<OgImageResponse>();

        // Assert - Fetch the generated image
        Assert.NotNull(result);
        var imageResponse = await _client.GetAsync(result.ImageUrl);
        Assert.Equal(HttpStatusCode.OK, imageResponse.StatusCode);
        Assert.Equal("image/png", imageResponse.Content.Headers.ContentType?.MediaType);

        // Verify it's a valid PNG by checking header
        var imageBytes = await imageResponse.Content.ReadAsByteArrayAsync();
        Assert.True(imageBytes.Length > 8, "Image should have content");
        Assert.Equal(137, imageBytes[0]); // PNG magic number
        Assert.Equal(80, imageBytes[1]);  // P
        Assert.Equal(78, imageBytes[2]);  // N
        Assert.Equal(71, imageBytes[3]);  // G
    }

    private record OgImageResponse(string ImageUrl);
}
