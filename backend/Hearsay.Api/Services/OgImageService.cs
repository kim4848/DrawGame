using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Drawing.Processing;
using SixLabors.ImageSharp.PixelFormats;
using SixLabors.ImageSharp.Processing;
using SixLabors.ImageSharp.Drawing;
using SixLabors.Fonts;

namespace Hearsay.Api.Services;

public class OgImageService
{
    private readonly BlobStorageService _blobStorage;

    public OgImageService(BlobStorageService blobStorage)
    {
        _blobStorage = blobStorage;
    }

    public async Task<string> GenerateGameResultImage(string roomCode, int playerCount, int roundCount)
    {
        // Create image (1200x630 is standard OG image size)
        using var image = new Image<Rgba32>(1200, 630);

        // Fill background with gradient-like solid color
        image.Mutate(ctx => ctx.Fill(Color.ParseHex("#4F46E5"))); // Indigo background

        // Try to load a system font, fall back to default if unavailable
        Font? font = null;
        Font? titleFont = null;
        try
        {
            FontFamily fontFamily;
            if (SystemFonts.TryGet("Arial", out fontFamily))
            {
                titleFont = fontFamily.CreateFont(72, FontStyle.Bold);
                font = fontFamily.CreateFont(48, FontStyle.Regular);
            }
            else if (SystemFonts.TryGet("DejaVu Sans", out fontFamily))
            {
                titleFont = fontFamily.CreateFont(72, FontStyle.Bold);
                font = fontFamily.CreateFont(48, FontStyle.Regular);
            }
            else if (SystemFonts.Families.Any())
            {
                fontFamily = SystemFonts.Families.First();
                titleFont = fontFamily.CreateFont(72, FontStyle.Bold);
                font = fontFamily.CreateFont(48, FontStyle.Regular);
            }
        }
        catch
        {
            // If font loading fails, skip text rendering
        }

        // Draw text if font is available
        if (titleFont != null && font != null)
        {
            var textColor = Color.White;

            // Title
            var titleText = "Rygtet Går";
            var titleSize = TextMeasurer.MeasureSize(titleText, new TextOptions(titleFont));
            var titleX = (1200 - titleSize.Width) / 2;

            image.Mutate(ctx => ctx.DrawText(
                titleText,
                titleFont,
                textColor,
                new PointF(titleX, 150)
            ));

            // Room code
            var roomText = $"Rum: {roomCode}";
            var roomSize = TextMeasurer.MeasureSize(roomText, new TextOptions(font));
            var roomX = (1200 - roomSize.Width) / 2;

            image.Mutate(ctx => ctx.DrawText(
                roomText,
                font,
                textColor,
                new PointF(roomX, 280)
            ));

            // Player count
            var playersText = $"{playerCount} spillere · {roundCount} runder";
            var playersSize = TextMeasurer.MeasureSize(playersText, new TextOptions(font));
            var playersX = (1200 - playersSize.Width) / 2;

            image.Mutate(ctx => ctx.DrawText(
                playersText,
                font,
                textColor,
                new PointF(playersX, 380)
            ));
        }

        // Generate a unique filename (without og-images prefix - that's in the URL)
        // All players generate an image for the same room at nearly the same time, so a timestamp is not enough
        var fileName = $"{roomCode}-{Guid.NewGuid():N}.png";

        // Save to blob storage
        using var memoryStream = new MemoryStream();
        await image.SaveAsPngAsync(memoryStream);
        memoryStream.Position = 0;

        var imageUrl = await UploadToBlob(fileName, memoryStream);
        return imageUrl;
    }

    private async Task<string> UploadToBlob(string blobPath, Stream imageStream)
    {
        return await _blobStorage.UploadOgImage(blobPath, imageStream);
    }
}
