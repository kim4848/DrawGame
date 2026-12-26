using Hearsay.Api.Models;
using Hearsay.Api.Services;
using Microsoft.Extensions.Configuration;

namespace Hearsay.Api.Tests;

public class DatabaseRecoveryTests : IDisposable
{
    private readonly string _directory = Directory.CreateTempSubdirectory("hearsay-recovery-").FullName;

    [Fact]
    public async Task Database_CanBeOpenedAgain_AfterTheProcessIsKilled()
    {
        // The second start runs the migrations on an existing database, as in production
        var original = PathTo("original");
        using (var firstStart = Open(original))
            await firstStart.InitializeAsync();

        using var running = Open(original);
        await running.InitializeAsync();
        await running.CreateRoom(new Room { Id = "room1", Code = "ABCDEF", HostId = "host", Status = "LOBBY", CreatedAt = DateTime.UtcNow });

        // Copying the files while the database is open gives the state a killed process leaves behind
        var afterCrash = PathTo("after-crash");
        File.Copy(original, afterCrash);
        File.Copy(original + ".wal", afterCrash + ".wal");

        using var recovered = Open(afterCrash);
        await recovered.InitializeAsync();
        Assert.NotNull(await recovered.GetRoomByCode("ABCDEF"));
    }

    private string PathTo(string name) => Path.Combine(_directory, name + ".duckdb");

    private static DuckDbService Open(string path) =>
        new(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["DB_PATH"] = path }).Build());

    public void Dispose() => Directory.Delete(_directory, recursive: true);
}
