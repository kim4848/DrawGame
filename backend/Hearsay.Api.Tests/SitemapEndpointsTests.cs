using System.Net;
using Xunit;

namespace Hearsay.Api.Tests;

public class SitemapEndpointsTests : IClassFixture<TestWebApplicationFactory>
{
    private readonly HttpClient _client;

    public SitemapEndpointsTests(TestWebApplicationFactory factory)
    {
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task GetSitemap_ReturnsXmlContentType()
    {
        // Act
        var response = await _client.GetAsync("/sitemap.xml");

        // Assert
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/xml", response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task GetSitemap_ReturnsValidXml()
    {
        // Act
        var response = await _client.GetAsync("/sitemap.xml");
        var content = await response.Content.ReadAsStringAsync();

        // Assert
        Assert.Contains("<?xml version=\"1.0\" encoding=\"UTF-8\"?>", content);
        Assert.Contains("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">", content);
        Assert.Contains("</urlset>", content);
    }

    [Fact]
    public async Task GetSitemap_ContainsMainPages()
    {
        // Act
        var response = await _client.GetAsync("/sitemap.xml");
        var content = await response.Content.ReadAsStringAsync();

        // Assert - Check for main pages
        Assert.Contains("<loc>", content);
        Assert.Contains("/premium", content);
        Assert.Contains("/privacy", content);
        Assert.Contains("/terms", content);
    }

    [Fact]
    public async Task GetSitemap_ContainsChangeFreqAndPriority()
    {
        // Act
        var response = await _client.GetAsync("/sitemap.xml");
        var content = await response.Content.ReadAsStringAsync();

        // Assert - Check for SEO metadata
        Assert.Contains("<changefreq>", content);
        Assert.Contains("</changefreq>", content);
        Assert.Contains("<priority>", content);
        Assert.Contains("</priority>", content);
    }

    [Fact]
    public async Task GetSitemap_UsesCorrectUrlStructure()
    {
        // Act
        var response = await _client.GetAsync("/sitemap.xml");
        var content = await response.Content.ReadAsStringAsync();

        // Assert - Each URL should be properly wrapped
        Assert.Contains("<url>", content);
        Assert.Contains("</url>", content);
    }
}
