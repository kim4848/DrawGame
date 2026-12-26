using System.Net;
using System.Net.Http.Json;
using Hearsay.Api.Models;
using Hearsay.Api.Services;
using Microsoft.Extensions.DependencyInjection;

namespace Hearsay.Api.Tests;

public class ConcurrentSubmitTests : IClassFixture<TestWebApplicationFactory>
{
    private const int PlayerCount = 4;
    private readonly TestWebApplicationFactory _factory;
    private readonly HttpClient _client;

    public ConcurrentSubmitTests(TestWebApplicationFactory factory)
    {
        _factory = factory;
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task Submit_WhenAllPlayersSubmitAtOnce_AdvancesExactlyOneRound()
    {
        for (var game = 0; game < 25; game++)
        {
            var (roomId, playerIds) = await StartGame();
            for (var round = 0; round < 3; round++)
            {
                var responses = await Task.WhenAll(await PrepareSubmits(roomId, playerIds, round));

                Assert.All(responses, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
                Assert.Equal(round + 1, (await Poll(roomId, playerIds[0])).CurrentRound);
            }
        }
    }

    [Fact]
    public async Task Submit_WhenSentTwiceAtOnce_IsAcceptedOnce()
    {
        for (var game = 0; game < 25; game++)
        {
            var (roomId, playerIds) = await StartGame();
            var assignment = (await Poll(roomId, playerIds[0])).Assignment!;

            var responses = await Task.WhenAll(Enumerable.Range(0, 2)
                .Select(_ => Submit(roomId, playerIds[0], assignment.ChainId, 0, "WORD")));

            Assert.Equal(
                new[] { HttpStatusCode.OK, HttpStatusCode.BadRequest },
                responses.Select(r => r.StatusCode).Order());
        }
    }

    [Fact]
    public async Task Poll_WhenManyPollAfterTimeout_AutoSubmitsOnceAndAdvancesOneRound()
    {
        for (var game = 0; game < 25; game++)
        {
            // A negative timer means that the round has already timed out
            var (roomId, playerIds) = await StartGame(guessTimer: -60, withInactivePlayer: true);
            await Task.WhenAll(await PrepareSubmits(roomId, playerIds, 0));

            var responses = await Task.WhenAll(Enumerable.Range(0, 8)
                .Select(i => _client.GetAsync($"/api/rooms/{roomId}/poll?playerId={playerIds[i % PlayerCount]}")));

            Assert.All(responses, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
            Assert.Equal(1, (await Poll(roomId, playerIds[0])).CurrentRound);
        }
    }

    private async Task<(string RoomId, List<string> PlayerIds)> StartGame(int guessTimer = 60, bool withInactivePlayer = false)
    {
        var created = await Post<CreateRoomResponse>("/api/rooms", new { name = "Host" });
        var playerIds = new List<string> { created.PlayerId };
        for (var i = 1; i < PlayerCount; i++)
            playerIds.Add((await Post<JoinRoomResponse>($"/api/rooms/{created.RoomCode}/join", new { name = $"P{i}" })).PlayerId);

        if (withInactivePlayer)
        {
            await _factory.Services.GetRequiredService<DuckDbService>().AddPlayer(new Player
            {
                Id = Guid.NewGuid().ToString("N"),
                RoomId = created.RoomId,
                Name = "Inactive",
                LastSeenAt = DateTime.UtcNow.AddMinutes(-5)
            });
        }

        var start = await _client.PostAsJsonAsync($"/api/rooms/{created.RoomId}/start",
            new { playerId = created.PlayerId, drawTimer = 60, guessTimer });
        start.EnsureSuccessStatusCode();
        return (created.RoomId, playerIds);
    }

    private async Task<List<Task<HttpResponseMessage>>> PrepareSubmits(string roomId, List<string> playerIds, int round)
    {
        // Chains are read directly, since polling could auto-submit and advance the round
        var chains = await _factory.Services.GetRequiredService<DuckDbService>().GetChainsByRoom(roomId);
        var type = round == 0 ? "WORD" : round % 2 == 1 ? "DRAW" : "GUESS";
        return playerIds
            .Select(id => Submit(roomId, id, chains.Single(c => c.OriginPlayerId == id).Id, round, type))
            .ToList();
    }

    private Task<HttpResponseMessage> Submit(string roomId, string playerId, string chainId, int round, string type) =>
        _client.PostAsJsonAsync($"/api/rooms/{roomId}/submit", new { playerId, chainId, round, type, content = "test" });

    private async Task<PollResponse> Poll(string roomId, string playerId) =>
        (await _client.GetFromJsonAsync<PollResponse>($"/api/rooms/{roomId}/poll?playerId={playerId}"))!;

    private async Task<T> Post<T>(string url, object body)
    {
        var response = await _client.PostAsJsonAsync(url, body);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<T>())!;
    }
}
