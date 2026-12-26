using Hearsay.Api.Models;
using Hearsay.Api.Services;
using Microsoft.Extensions.Configuration;

namespace Hearsay.Api.Tests;

public class BlobStorageServiceTests
{
    private readonly BlobStorageService _blob = new(new ConfigurationBuilder()
        .AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["LOCAL_BLOB_PATH"] = Path.Combine(Path.GetTempPath(), "hearsay-test-uploads")
        })
        .Build());

    [Theory]
    [InlineData(ChainEntry.MissingDrawing)]
    [InlineData("")]
    [InlineData(null)]
    public void GetSasUrl_WithoutDrawing_ReturnsNull(string? content)
    {
        Assert.Null(_blob.GetSasUrl(content, TimeSpan.FromHours(1)));
    }

    [Fact]
    public void GetSasUrl_WithLocalDrawing_ReturnsUrl()
    {
        const string url = "/api/drawings/room/chain/round-1.png";
        Assert.Equal(url, _blob.GetSasUrl(url, TimeSpan.FromHours(1)));
    }
}
