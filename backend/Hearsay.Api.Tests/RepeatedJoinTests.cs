using System.Net;
using System.Net.Http.Json;
using Hearsay.Api.Models;

namespace Hearsay.Api.Tests;

public class RepeatedJoinTests : IClassFixture<TestWebApplicationFactory>
{
    private readonly HttpClient _client;

    public RepeatedJoinTests(TestWebApplicationFactory factory)
    {
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task Join_AgainWithTheSameId_ReturnsTheSamePlayer_AlsoAfterTheGameStarted()
    {
        var room = await CreateRoom();
        var id = Guid.NewGuid().ToString("N");

        Assert.Equal(id, await JoinedId(await Join(room, id)));
        Assert.Equal(id, await JoinedId(await Join(room, id)));
        Assert.Equal(2, await PlayerCount(room));

        var start = await _client.PostAsJsonAsync($"/api/rooms/{room.RoomId}/start", new StartGameRequest(room.PlayerId));
        start.EnsureSuccessStatusCode();
        Assert.Equal(id, await JoinedId(await Join(room, id)));
        Assert.Equal(2, await PlayerCount(room));

        // A new player is still too late
        Assert.Equal(HttpStatusCode.NotFound, (await Join(room, Guid.NewGuid().ToString("N"))).StatusCode);
    }

    [Fact]
    public async Task Join_ManyTimesAtOnceWithTheSameId_AddsOnePlayer()
    {
        for (var i = 0; i < 25; i++)
        {
            var room = await CreateRoom();
            var id = Guid.NewGuid().ToString("N");

            var responses = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => Join(room, id)));

            foreach (var response in responses) Assert.Equal(id, await JoinedId(response));
            Assert.Equal(2, await PlayerCount(room));
        }
    }

    [Fact]
    public async Task Join_WithAnIdFromAnotherRoom_IsRejected()
    {
        var (first, second) = (await CreateRoom(), await CreateRoom());
        var id = Guid.NewGuid().ToString("N");
        await JoinedId(await Join(first, id));

        await AssertRejected(await Join(second, id), "Spilleren er allerede med i et andet rum.");
        Assert.Equal(1, await PlayerCount(second));
    }

    [Theory]
    [InlineData("")]
    [InlineData("jonas")]
    [InlineData("0F8FAD5BD9CB469FA16570867728950E")]
    [InlineData("0f8fad5b-d9cb-469f-a165-70867728950e")]
    [InlineData(" 0f8fad5bd9cb469fa16570867728950e")]
    public async Task Join_WithAnInvalidId_IsRejected(string id)
    {
        var room = await CreateRoom();

        await AssertRejected(await Join(room, id), "Ugyldigt spiller-id.");
        Assert.Equal(1, await PlayerCount(room));
    }

    [Fact]
    public async Task Join_WithoutAnId_AddsANewPlayerEachTime()
    {
        var room = await CreateRoom();

        Assert.NotEqual(await JoinedId(await Join(room, null)), await JoinedId(await Join(room, null)));
        Assert.Equal(3, await PlayerCount(room));
    }

    private async Task<CreateRoomResponse> CreateRoom()
    {
        var response = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Mette"));
        return (await response.Content.ReadFromJsonAsync<CreateRoomResponse>())!;
    }

    private Task<HttpResponseMessage> Join(CreateRoomResponse room, string? id) =>
        _client.PostAsJsonAsync($"/api/rooms/{room.RoomCode}/join", new JoinRoomRequest("Jonas", id));

    private static async Task<string> JoinedId(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<JoinRoomResponse>())!.PlayerId;
    }

    private async Task<int> PlayerCount(CreateRoomResponse room) =>
        (await _client.GetFromJsonAsync<RoomStateResponse>($"/api/rooms/{room.RoomCode}"))!.Players.Count;

    private static async Task AssertRejected(HttpResponseMessage response, string error)
    {
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains(error, await response.Content.ReadAsStringAsync());
    }
}
