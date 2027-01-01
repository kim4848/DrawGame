using System.Diagnostics;
using System.Net.Http.Json;
using Hearsay.Api.Models;
using Hearsay.Api.Services;
using Microsoft.Extensions.Configuration;

namespace Hearsay.Api.Tests;

public class DatabaseRecoveryTests : IDisposable
{
    private static readonly TimeSpan StartTimeout = TimeSpan.FromSeconds(60);
    private static readonly TimeSpan UnlockTimeout = TimeSpan.FromSeconds(10);

    private readonly string _directory = Directory.CreateTempSubdirectory("hearsay-recovery-").FullName;

    [Fact]
    public async Task Database_CanBeOpenedAgain_AfterTheProcessIsKilled()
    {
        // The second start runs the migrations on an existing database, as in production
        var database = Path.Combine(_directory, "hearsay.duckdb");
        using (var firstStart = Open(database))
            await firstStart.InitializeAsync();

        var roomCode = await CreateRoomInKilledProcess(database);
        Assert.True(new FileInfo(database + ".wal").Length > 0, "The killed process should leave a log to replay");

        using var recovered = Open(database);
        await recovered.InitializeAsync();
        Assert.NotNull(await recovered.GetRoomByCode(roomCode));
    }

    // Runs the real API in its own process, because Windows locks the database file while it is open
    private async Task<string> CreateRoomInKilledProcess(string database)
    {
        var startInfo = new ProcessStartInfo("dotnet")
        {
            ArgumentList = { typeof(DuckDbService).Assembly.Location, "--urls", "http://127.0.0.1:0" },
            WorkingDirectory = _directory,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            Environment =
            {
                ["ASPNETCORE_ENVIRONMENT"] = "Production",
                ["DB_PATH"] = database,
                ["LOCAL_BLOB_PATH"] = Path.Combine(_directory, "uploads"),
                ["AZURE_BLOB_CONNECTION_STRING"] = "",
                ["SENTRY_DSN"] = "",
                ["JWT_SECRET"] = ""
            }
        };

        using var process = Process.Start(startInfo)!;
        try
        {
            var errors = process.StandardError.ReadToEndAsync();
            var address = await ReadAddress(process, errors);

            using var client = new HttpClient { BaseAddress = new Uri(address) };
            var response = await client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Test"));
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<CreateRoomResponse>())!.RoomCode;
        }
        finally
        {
            process.Kill();
            await process.WaitForExitAsync();
            await WaitUntilUnlocked(database);
        }
    }

    private static async Task<string> ReadAddress(Process process, Task<string> errors)
    {
        const string marker = "Now listening on: ";
        using var timeout = new CancellationTokenSource(StartTimeout);
        while (await process.StandardOutput.ReadLineAsync(timeout.Token) is { } line)
        {
            var index = line.IndexOf(marker, StringComparison.Ordinal);
            if (index < 0) continue;

            // Keep reading, so the process never blocks on a full output buffer
            _ = process.StandardOutput.ReadToEndAsync();
            return line[(index + marker.Length)..].Trim();
        }

        throw new InvalidOperationException("The API stopped before it was ready: " + await errors);
    }

    // Windows can keep the file locked for a moment after the process has stopped
    private static async Task WaitUntilUnlocked(string path)
    {
        var waited = Stopwatch.StartNew();
        while (true)
        {
            try
            {
                using var file = new FileStream(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None);
                return;
            }
            catch (IOException) when (waited.Elapsed < UnlockTimeout)
            {
                await Task.Delay(50);
            }
        }
    }

    private static DuckDbService Open(string path) =>
        new(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["DB_PATH"] = path }).Build());

    public void Dispose() => Directory.Delete(_directory, recursive: true);
}
