using Hearsay.Api.Models;
using Hearsay.Api.Services;

namespace Hearsay.Api.Endpoints;

public static class OgImageEndpoints
{
    public static void MapOgImageEndpoints(this WebApplication app)
    {
        app.MapPost("/api/og-images/generate", async (GenerateOgImageRequest request, OgImageService ogImageService) =>
        {
            var imageUrl = await ogImageService.GenerateGameResultImage(
                request.RoomCode,
                request.PlayerCount,
                request.RoundCount
            );
            return Results.Ok(new { imageUrl });
        });

        // Serve local OG images in dev mode
        app.MapGet("/api/og-images/{**path}", (string path, BlobStorageService blob) =>
        {
            var filePath = blob.GetLocalFilePath($"og-images/{path}");
            if (filePath == null)
                return Results.NotFound();

            return Results.File(filePath, "image/png");
        });
    }
}

public record GenerateOgImageRequest(string RoomCode, int PlayerCount, int RoundCount);
