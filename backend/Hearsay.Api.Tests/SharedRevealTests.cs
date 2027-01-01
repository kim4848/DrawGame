using System.Net;
using System.Net.Http.Json;
using DuckDB.NET.Data;
using Hearsay.Api.Models;
using Hearsay.Api.Services;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Hearsay.Api.Tests;

public class SharedRevealTests : IClassFixture<TestWebApplicationFactory>
{
    private const int CardCount = 6; // Two players with three cards each
    private readonly DuckDbService _db;
    private readonly HttpClient _client;

    public SharedRevealTests(TestWebApplicationFactory factory)
    {
        _client = factory.CreateClient();
        _db = factory.Services.GetRequiredService<DuckDbService>();
    }

    [Fact]
    public async Task Next_ByHost_MovesEveryoneToTheEndAndNoFurther()
    {
        var game = await CreateFinishedGame();
        for (var step = 0; step < CardCount; step++)
        {
            Assert.Equal(step + 1, await Advance(game, game.HostId, step));
            Assert.Equal(step + 1, (await Poll(game, game.OtherId)).RevealStep);
        }

        Assert.Equal(CardCount, await Advance(game, game.HostId, CardCount));
    }

    [Fact]
    public async Task Next_WhenPressedManyTimesAtOnce_MovesOneCard()
    {
        for (var i = 0; i < 25; i++)
        {
            var game = await CreateFinishedGame(hostSeen: TimeSpan.FromMinutes(5), otherPlayers: 2);
            await Task.WhenAll(Enumerable.Range(0, 8).Select(n => Next(game, n % 2 == 0 ? game.OtherId : game.OtherId + "-2", 0)));
            Assert.Equal(1, (await Poll(game, game.OtherId)).RevealStep);
        }
    }

    [Fact]
    public async Task Next_WhileHostIsActive_IsRejectedForTheOthers()
    {
        var game = await CreateFinishedGame(hostSeen: TimeSpan.FromSeconds(25));

        Assert.False((await Poll(game, game.OtherId)).CanAdvanceReveal);
        await AssertRejected(await Next(game, game.OtherId, 0), "Kun værten kan bladre lige nu.");
        Assert.Equal(0, (await Poll(game, game.OtherId)).RevealStep);
    }

    [Fact]
    public async Task Next_WhenHostIsGone_IsAllowedUntilTheHostReturns()
    {
        var game = await CreateFinishedGame(hostSeen: TimeSpan.FromSeconds(35));
        Assert.True((await Poll(game, game.OtherId)).CanAdvanceReveal);
        Assert.Equal(1, await Advance(game, game.OtherId, 0));

        Assert.True((await Poll(game, game.HostId)).CanAdvanceReveal);

        Assert.False((await Poll(game, game.OtherId)).CanAdvanceReveal);
        await AssertRejected(await Next(game, game.OtherId, 1), "Kun værten kan bladre lige nu.");
        Assert.Equal(2, await Advance(game, game.HostId, 1));
    }

    [Fact]
    public async Task HostIsBack_StaysKnownWhileLastSeenIsSaved()
    {
        var game = await CreateFinishedGame(hostSeen: TimeSpan.FromMinutes(5));
        // The player list is now cached with the time from before the host came back
        Assert.True((await Poll(game, game.OtherId)).CanAdvanceReveal);
        await Poll(game, game.HostId);

        var saving = Task.Run(() => _db.FlushLastSeen(DateTime.UtcNow));
        do
        {
            Assert.False((await Poll(game, game.OtherId)).CanAdvanceReveal);
        } while (!saving.IsCompleted);
        await saving;

        Assert.False((await Poll(game, game.OtherId)).CanAdvanceReveal);
        await AssertRejected(await Next(game, game.OtherId, 0), "Kun værten kan bladre lige nu.");
    }

    [Fact]
    public async Task LastSeen_IsSavedAndThenForgotten()
    {
        var game = await CreateFinishedGame(hostSeen: TimeSpan.FromMinutes(5));
        var before = (await _db.GetPlayerById(game.HostId))!;
        await _db.UpdateLastSeen(game.HostId);
        var seen = _db.GetLastSeen(before);

        await _db.FlushLastSeen(DateTime.UtcNow);
        Assert.Equal(seen, (await _db.GetPlayerById(game.HostId))!.LastSeenAt, TimeSpan.FromMilliseconds(1));
        Assert.Equal(seen, _db.GetLastSeen(before));

        // Nothing is kept in memory, so only the old value the caller already has is left
        await _db.FlushLastSeen(DateTime.UtcNow.AddMinutes(1));
        Assert.Equal(before.LastSeenAt, _db.GetLastSeen(before));
    }

    [Fact]
    public async Task Next_ByPlayerOutsideTheRoom_IsRejectedEvenWhenHostIsGone()
    {
        var game = await CreateFinishedGame(hostSeen: TimeSpan.FromMinutes(5));
        var elsewhere = await CreateFinishedGame();

        await AssertRejected(await Next(game, elsewhere.HostId, 0), "Du er ikke med i dette rum.");
    }

    [Fact]
    public async Task Next_BeforeTheReveal_IsRejected()
    {
        var game = await CreateFinishedGame(status: "ACTIVE");

        await AssertRejected(await Next(game, game.HostId, 0), "Afsløringen er ikke i gang.");
    }

    [Fact]
    public async Task PlayAgain_IsRejectedUntilTheLastCardHasBeenShown()
    {
        var game = await CreateFinishedGame();
        for (var step = 0; step < CardCount; step++)
        {
            Assert.Equal(HttpStatusCode.BadRequest, (await PlayAgain(game)).StatusCode);
            await Advance(game, game.HostId, step);
        }

        Assert.Equal(HttpStatusCode.OK, (await PlayAgain(game)).StatusCode);
    }

    [Fact]
    public async Task PlayAgain_WhenRepeated_GivesTheSameRoomAndPlayer()
    {
        var game = await CreateFinishedGame(cardsShown: true);
        var first = await ReadPlayAgain(await PlayAgain(game));

        Assert.Equal(first, await ReadPlayAgain(await PlayAgain(game)));
        Assert.Equal(first.RoomCode, (await Poll(game, game.OtherId)).NextRoomCode);

        var asOther = await _client.PostAsJsonAsync($"/api/rooms/{game.RoomId}/play-again", new PlayAgainRequest(game.OtherId));
        await AssertRejected(asOther, "Kunne ikke starte nyt spil.");
    }

    [Fact]
    public async Task PlayAgain_WhenPressedManyTimesAtOnce_GivesOneRoom()
    {
        for (var i = 0; i < 25; i++)
        {
            var game = await CreateFinishedGame(cardsShown: true);

            var responses = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => PlayAgain(game)));

            var room = Assert.Single((await Task.WhenAll(responses.Select(ReadPlayAgain))).Distinct());
            Assert.Equal(room.PlayerId, Assert.Single(await _db.GetPlayersByRoom(room.RoomId)).Id);
        }
    }

    [Fact]
    public async Task Reveal_ReturnsChainsInPlayerOrder()
    {
        var game = await CreateFinishedGame(otherPlayers: 3, reverseChains: true);

        var reveal = await _client.GetFromJsonAsync<RevealResponse>($"/api/rooms/{game.RoomId}/reveal");

        Assert.Equal(new[] { "Host", "P1", "P2", "P3" }, reveal!.Chains.Select(c => c.OriginPlayerName));
    }

    [Fact]
    public async Task DatabaseFromBeforeTheSharedReveal_CanBeOpenedAndRevealed()
    {
        var directory = Directory.CreateTempSubdirectory("hearsay-old-db-").FullName;
        try
        {
            var path = Path.Combine(directory, "old.duckdb");
            using (var connection = new DuckDBConnection($"Data Source={path}"))
            {
                connection.Open();
                using var cmd = connection.CreateCommand();
                cmd.CommandText = @"
                    CREATE TABLE rooms (id VARCHAR PRIMARY KEY, code VARCHAR UNIQUE NOT NULL, host_id VARCHAR NOT NULL,
                        status VARCHAR NOT NULL, num_players INTEGER DEFAULT 0, created_at TIMESTAMP DEFAULT current_timestamp,
                        round_started_at TIMESTAMP, draw_timer INTEGER DEFAULT 90, guess_timer INTEGER DEFAULT 30,
                        next_room_code VARCHAR, word_pack_id VARCHAR, is_public BOOLEAN DEFAULT FALSE,
                        min_players INTEGER, max_players INTEGER);
                    CREATE INDEX idx_rooms_public_status ON rooms(is_public, status);
                    INSERT INTO rooms (id, code, host_id, status, num_players) VALUES ('room', 'ABCDEF', 'host', 'REVEAL', 1);";
                cmd.ExecuteNonQuery();
            }

            var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["DB_PATH"] = path,
                ["LOCAL_BLOB_PATH"] = Path.Combine(directory, "uploads")
            }).Build();
            using var db = new DuckDbService(config);
            await db.InitializeAsync();
            await db.AddPlayer(new Player { Id = "host", RoomId = "room", Name = "Host" });
            await AddChain(db, "room", "host");

            var blob = ActivatorUtilities.CreateInstance<BlobStorageService>(
                new ServiceCollection().AddLogging().BuildServiceProvider(), config);
            var service = new GameService(db, blob);
            Assert.Equal(0, (await service.GetPollData("room", "host"))!.RevealStep);
            for (var step = 0; step < 3; step++)
                Assert.Equal((step + 1, null), await service.AdvanceReveal("room", "host", step));
            Assert.NotNull(await service.PlayAgain("room", "host"));
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    private record Game(string RoomId, string HostId, string OtherId);

    private async Task<Game> CreateFinishedGame(
        TimeSpan hostSeen = default, int otherPlayers = 1, string status = "REVEAL", bool reverseChains = false,
        bool cardsShown = false)
    {
        var id = Guid.NewGuid().ToString("N");
        var game = new Game(id, id + "-host", id + "-p");
        await _db.CreateRoom(new Room { Id = id, Code = id[..6], HostId = game.HostId, Status = status, NumPlayers = otherPlayers + 1 });

        var joined = DateTime.UtcNow.AddMinutes(-10);
        var playerIds = new List<string> { game.HostId };
        await _db.AddPlayer(new Player { Id = game.HostId, RoomId = id, Name = "Host", LastSeenAt = DateTime.UtcNow - hostSeen, JoinedAt = joined });
        for (var i = 1; i <= otherPlayers; i++)
        {
            playerIds.Add(i == 1 ? game.OtherId : $"{game.OtherId}-{i}");
            await _db.AddPlayer(new Player { Id = playerIds[i], RoomId = id, Name = $"P{i}", JoinedAt = joined.AddSeconds(i) });
        }

        if (reverseChains) playerIds.Reverse();
        foreach (var playerId in playerIds)
            await AddChain(_db, id, playerId);
        for (var step = 0; cardsShown && step < CardCount; step++)
            await _db.AdvanceReveal(id, step);
        return game;
    }

    private static async Task AddChain(DuckDbService db, string roomId, string playerId)
    {
        var chainId = Guid.NewGuid().ToString("N");
        await db.CreateChain(new Chain { Id = chainId, RoomId = roomId, OriginPlayerId = playerId });
        foreach (var (type, round) in new[] { ("WORD", 0), ("DRAW", 1), ("GUESS", 2) })
        {
            await db.AddChainEntry(new ChainEntry
            {
                Id = Guid.NewGuid().ToString("N"), ChainId = chainId, RoundNumber = round, PlayerId = playerId, Type = type,
                Content = type == "DRAW" ? ChainEntry.MissingDrawing : "test"
            });
        }
    }

    private Task<HttpResponseMessage> Next(Game game, string playerId, int step) =>
        _client.PostAsJsonAsync($"/api/rooms/{game.RoomId}/reveal/next", new AdvanceRevealRequest(playerId, step));

    private async Task<int> Advance(Game game, string playerId, int step)
    {
        var response = await Next(game, playerId, step);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<AdvanceRevealResponse>())!.RevealStep;
    }

    private Task<HttpResponseMessage> PlayAgain(Game game) =>
        _client.PostAsJsonAsync($"/api/rooms/{game.RoomId}/play-again", new PlayAgainRequest(game.HostId));

    private static async Task<PlayAgainResponse> ReadPlayAgain(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<PlayAgainResponse>())!;
    }

    private async Task<PollResponse> Poll(Game game, string playerId) =>
        (await _client.GetFromJsonAsync<PollResponse>($"/api/rooms/{game.RoomId}/poll?playerId={playerId}"))!;

    private static async Task AssertRejected(HttpResponseMessage response, string error)
    {
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(error, (await response.Content.ReadFromJsonAsync<Dictionary<string, string>>())!["error"]);
    }
}
