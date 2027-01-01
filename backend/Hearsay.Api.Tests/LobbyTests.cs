using System.Net;
using System.Net.Http.Json;
using Hearsay.Api.Models;
using Hearsay.Api.Services;
using Microsoft.Extensions.DependencyInjection;

namespace Hearsay.Api.Tests;

public class LobbyTests : IClassFixture<TestWebApplicationFactory>
{
    private const int Repeats = 25;
    private readonly DuckDbService _db;
    private readonly HttpClient _client;

    public LobbyTests(TestWebApplicationFactory factory)
    {
        _client = factory.CreateClient();
        _db = factory.Services.GetRequiredService<DuckDbService>();
    }

    [Fact]
    public async Task RemovePlayer_RemovesOnlyTheChosenOneOfTwoWithTheSameName()
    {
        var room = await CreateRoom();
        var first = await Join(room, "Emil");
        var second = await Join(room, "Emil");
        Assert.Equal(3, (await Poll(room, room.PlayerId)).Players.Count);

        await AssertOk(await Remove(room, room.PlayerId, first));

        Assert.Equal(new[] { room.PlayerId, second }, (await Poll(room, room.PlayerId)).Players.Select(p => p.Id));
        Assert.True((await Poll(room, first)).Removed);
        Assert.False((await Poll(room, second)).Removed);
    }

    [Fact]
    public async Task RemovedPlayer_CannotRejoinTheOldPlaceButCanJoinAgainOnce()
    {
        var room = await CreateRoom();
        var nora = await Join(room, "Nora");
        await Poll(room, nora);
        await AssertOk(await Remove(room, room.PlayerId, nora));
        await Poll(room, nora);
        await _db.FlushLastSeen(DateTime.UtcNow); // The delayed write must not bring the player back

        var rejoin = await _client.PostAsJsonAsync($"/api/rooms/{room.RoomCode}/rejoin", new RejoinRequest(nora));
        Assert.Equal(HttpStatusCode.NotFound, rejoin.StatusCode);

        var again = await Join(room, "Nora");
        Assert.Equal(new[] { room.PlayerId, again }, (await Poll(room, room.PlayerId)).Players.Select(p => p.Id));
    }

    [Fact]
    public async Task RemovePlayer_IsRejectedInDanish()
    {
        var room = await CreateRoom();
        var player = await Join(room, "Ali");
        var elsewhere = await Join(await CreateRoom(), "Sofie");

        await AssertRejected(await Remove(room, player, room.PlayerId), "Kun værten kan fjerne spillere.");
        await AssertRejected(await Remove(room, "unknown", player), "Kun værten kan fjerne spillere.");
        await AssertRejected(await Remove(room, room.PlayerId, room.PlayerId), "Værten kan ikke fjerne sig selv.");
        await AssertRejected(await Remove(room, room.PlayerId, elsewhere), "Spilleren er ikke i rummet.");

        await AssertOk(await Start(room));
        await AssertRejected(await Remove(room, room.PlayerId, player), "Spillet er allerede startet.");
        Assert.Equal(2, (await Poll(room, room.PlayerId)).Players.Count);
    }

    [Fact]
    public async Task RemoveAndStart_AtTheSameTime_GiveAGameThatCanBeFinished()
    {
        for (var i = 0; i < Repeats; i++)
        {
            var room = await CreateRoom();
            await Join(room, "Ali");
            var nora = await Join(room, "Nora");
            await Poll(room, room.PlayerId); // Fills the player cache

            var calls = new List<Func<Task<HttpResponseMessage>>> { () => Start(room), () => Remove(room, room.PlayerId, nora) };
            if (i % 2 == 0) calls.Reverse();
            var responses = await Task.WhenAll(calls.Select(call => call()));
            if (i % 2 == 0) Array.Reverse(responses);

            await AssertOk(responses[0]);
            var removed = responses[1].StatusCode == HttpStatusCode.OK;
            await AssertEveryPlayerHasAChain(room, removed ? 2 : 3);
            await PlayToReveal(room, removed ? 2 : 3);
        }
    }

    [Fact]
    public async Task JoinAndStart_AtTheSameTime_NeverGiveAPlayerWithoutAChain()
    {
        for (var i = 0; i < Repeats; i++)
        {
            var room = await CreateRoom();
            await Join(room, "Ali");

            var responses = await Task.WhenAll(
                _client.PostAsJsonAsync($"/api/rooms/{room.RoomCode}/join", new JoinRoomRequest("Nora")), Start(room));

            await AssertOk(responses[1]);
            await AssertEveryPlayerHasAChain(room, responses[0].StatusCode == HttpStatusCode.OK ? 3 : 2);
        }
    }

    [Fact]
    public async Task Start_WhenPressedTwiceAtOnce_GivesOneChainForEachPlayer()
    {
        for (var i = 0; i < Repeats; i++)
        {
            var room = await CreateRoom();
            await Join(room, "Ali");

            var responses = await Task.WhenAll(Start(room), Start(room));

            Assert.Single(responses, r => r.StatusCode == HttpStatusCode.OK);
            await AssertEveryPlayerHasAChain(room, 2);
        }
    }

    [Fact]
    public async Task Start_AfterEveryoneElseWasRemoved_IsRejected()
    {
        var room = await CreateRoom();
        var player = await Join(room, "Ali");
        await Poll(room, room.PlayerId);
        await AssertOk(await Remove(room, room.PlayerId, player));

        Assert.Equal(HttpStatusCode.BadRequest, (await Start(room)).StatusCode);
    }

    [Fact]
    public async Task PublicRooms_HideARoomWhileTheHostIsAway()
    {
        var id = Guid.NewGuid().ToString("N");
        var code = id[..6].ToUpperInvariant();
        await _db.CreateRoom(new Room { Id = id, Code = code, HostId = id + "-host", Status = "LOBBY", IsPublic = true, CreatedAt = DateTime.UtcNow });
        await _db.AddPlayer(new Player { Id = id + "-host", RoomId = id, Name = "Host", LastSeenAt = DateTime.UtcNow.AddSeconds(-31), JoinedAt = DateTime.UtcNow.AddMinutes(-2) });
        Assert.DoesNotContain(code, await PublicRoomCodes());

        // The room can still be joined with the code, and the guest being there does not bring it back
        var room = new CreateRoomResponse(id, code, id + "-host");
        var guest = await Join(room, "Amina");
        Assert.True((await Poll(room, guest)).CanAdvanceReveal);
        Assert.DoesNotContain(code, await PublicRoomCodes());

        // Back at once, before the time is saved in the database
        await Poll(room, room.PlayerId);
        Assert.Contains(code, await PublicRoomCodes());
        Assert.False((await Poll(room, guest)).CanAdvanceReveal);
        await _db.FlushLastSeen(DateTime.UtcNow);
        Assert.Contains(code, await PublicRoomCodes());
    }

    private async Task<IEnumerable<string>> PublicRoomCodes() =>
        (await _client.GetFromJsonAsync<PublicRoomsResponse>("/api/rooms/public"))!.Rooms.Select(r => r.RoomCode);

    private async Task AssertEveryPlayerHasAChain(CreateRoomResponse room, int playerCount)
    {
        var chains = await _db.GetChainsByRoom(room.RoomId);
        var saved = (await _db.GetRoomByCode(room.RoomCode))!;
        Assert.Equal("ACTIVE", saved.Status);
        Assert.Equal(playerCount, saved.NumPlayers);
        Assert.Equal(playerCount, chains.Count);
        foreach (var chain in chains)
            Assert.Equal(room.RoomId, (await _db.GetPlayerById(chain.OriginPlayerId))?.RoomId);
    }

    private async Task PlayToReveal(CreateRoomResponse room, int playerCount)
    {
        var playerIds = (await _db.GetChainsByRoom(room.RoomId)).Select(c => c.OriginPlayerId).ToList();
        for (var round = 0; round <= playerCount; round++)
        {
            foreach (var playerId in playerIds)
            {
                var poll = await Poll(room, playerId);
                Assert.Equal(round, poll.CurrentRound);
                await AssertOk(await _client.PostAsJsonAsync($"/api/rooms/{room.RoomId}/submit",
                    new SubmitRequest(playerId, poll.Assignment!.ChainId, round, poll.RoundType!, "test")));
            }
        }
        Assert.Equal("REVEAL", (await Poll(room, room.PlayerId)).Status);
    }

    private async Task<CreateRoomResponse> CreateRoom() => await Read<CreateRoomResponse>(
        await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host")));

    private async Task<string> Join(CreateRoomResponse room, string name) => (await Read<JoinRoomResponse>(
        await _client.PostAsJsonAsync($"/api/rooms/{room.RoomCode}/join", new JoinRoomRequest(name)))).PlayerId;

    private Task<HttpResponseMessage> Start(CreateRoomResponse room) =>
        _client.PostAsJsonAsync($"/api/rooms/{room.RoomId}/start", new StartGameRequest(room.PlayerId));

    private Task<HttpResponseMessage> Remove(CreateRoomResponse room, string hostId, string playerId) =>
        _client.PostAsJsonAsync($"/api/rooms/{room.RoomId}/remove-player", new RemovePlayerRequest(hostId, playerId));

    private async Task<PollResponse> Poll(CreateRoomResponse room, string playerId) =>
        (await _client.GetFromJsonAsync<PollResponse>($"/api/rooms/{room.RoomId}/poll?playerId={playerId}"))!;

    private static async Task<T> Read<T>(HttpResponseMessage response)
    {
        await AssertOk(response);
        return (await response.Content.ReadFromJsonAsync<T>())!;
    }

    private static async Task AssertOk(HttpResponseMessage response) =>
        Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());

    private static async Task AssertRejected(HttpResponseMessage response, string error)
    {
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(error, (await response.Content.ReadFromJsonAsync<Dictionary<string, string>>())!["error"]);
    }
}
