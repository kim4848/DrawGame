using Microsoft.AspNetCore.Mvc;
using System.Text;

namespace Hearsay.Api.Endpoints;

public static class SitemapEndpoints
{
    public static void MapSitemapEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/sitemap.xml", GetSitemap)
            .Produces<string>(200, "application/xml")
            .WithTags("SEO");
    }

    private static IResult GetSitemap(HttpContext context, IConfiguration config)
    {
        // Get the base URL from configuration or request
        var baseUrl = config["VITE_PUBLIC_SITE_URL"]
            ?? $"{context.Request.Scheme}://{context.Request.Host}";

        // Ensure no trailing slash
        baseUrl = baseUrl.TrimEnd('/');

        var sitemap = new StringBuilder();
        sitemap.AppendLine("<?xml version=\"1.0\" encoding=\"UTF-8\"?>");
        sitemap.AppendLine("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">");

        // Add main pages
        AddUrl(sitemap, baseUrl, "/", "daily", "1.0");
        AddUrl(sitemap, baseUrl, "/premium", "monthly", "0.8");
        AddUrl(sitemap, baseUrl, "/privacy", "monthly", "0.5");
        AddUrl(sitemap, baseUrl, "/terms", "monthly", "0.5");

        sitemap.AppendLine("</urlset>");

        return Results.Content(sitemap.ToString(), "application/xml", Encoding.UTF8);
    }

    private static void AddUrl(StringBuilder sitemap, string baseUrl, string path, string changeFreq, string priority)
    {
        sitemap.AppendLine("  <url>");
        sitemap.AppendLine($"    <loc>{baseUrl}{path}</loc>");
        sitemap.AppendLine($"    <changefreq>{changeFreq}</changefreq>");
        sitemap.AppendLine($"    <priority>{priority}</priority>");
        sitemap.AppendLine("  </url>");
    }
}
