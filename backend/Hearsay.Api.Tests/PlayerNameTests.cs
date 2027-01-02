using System.Net.Http.Json;
using Hearsay.Api.Models;
using Hearsay.Api.Services;

namespace Hearsay.Api.Tests;

public class PlayerNameTests : IClassFixture<TestWebApplicationFactory>
{
    private readonly HttpClient _client;

    public PlayerNameTests(TestWebApplicationFactory factory) => _client = factory.CreateClient();

    [Theory]
    [InlineData("Emil", "Emil")]
    [InlineData("Emil", "Emil 2", "Emil")]
    [InlineData("emil", "emil 2", "EMIL")]
    [InlineData("Emil", "Emil 3", "Emil", "Emil 2")]
    [InlineData("Emil", "Emil 2", "Emil", "Emil 3")]
    [InlineData("Emil", "Emil", "Emil 2")] // Emil 2 was first into the next game
    [InlineData("Nora Nørgaard-Ågesen", "Nora Nørgaard-Åges 2", "Nora Nørgaard-Ågesen")]
    [InlineData("Anne Marie Louise Bo", "Anne Marie Louise 2", "Anne Marie Louise Bo")]
    [InlineData("123456789012345👩‍🎨", "123456789012345 2", "123456789012345👩‍🎨")]
    public void MakeUnique_AddsTheFirstFreeNumberWithinTheMaxLength(string name, string expected, params string[] taken)
    {
        Assert.Equal(expected, PlayerNames.MakeUnique(name, taken));
        Assert.InRange(expected.Length, 1, PlayerNames.MaxLength);
    }

    [Fact]
    public async Task Join_WithTheHostsName_GetsANumberAndKeepsItWhenRepeated()
    {
        var room = await CreateRoom();
        var id = Guid.NewGuid().ToString("N");

        for (var i = 0; i < 3; i++) await Join(room, id);

        Assert.Equal(new[] { "Emil", "Emil 2" }, await Names(room));
        Assert.Equal("Emil", (await Poll(room)).Players.Single(p => p.Id == room.PlayerId).Name);
    }

    [Fact]
    public async Task Join_ManyAtOnceWithTheSameName_GivesEachTheirOwn()
    {
        for (var i = 0; i < 25; i++)
        {
            var room = await CreateRoom();
            var ids = Enumerable.Range(0, 4).Select(_ => Guid.NewGuid().ToString("N")).ToList();

            // Every player's request arrives twice
            await Task.WhenAll(ids.Concat(ids).Select(id => Join(room, id)));

            Assert.Equal(new[] { "Emil", "Emil 2", "Emil 3", "Emil 4", "Emil 5" }, (await Names(room)).Order());
        }
    }

    private async Task<CreateRoomResponse> CreateRoom()
    {
        var response = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Emil"));
        return (await response.Content.ReadFromJsonAsync<CreateRoomResponse>())!;
    }

    private async Task Join(CreateRoomResponse room, string id)
    {
        var response = await _client.PostAsJsonAsync($"/api/rooms/{room.RoomCode}/join", new JoinRoomRequest("Emil", id));
        Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
    }

    private async Task<PollResponse> Poll(CreateRoomResponse room) =>
        (await _client.GetFromJsonAsync<PollResponse>($"/api/rooms/{room.RoomId}/poll?playerId={room.PlayerId}"))!;

    private async Task<IEnumerable<string>> Names(CreateRoomResponse room) => (await Poll(room)).Players.Select(p => p.Name);
}
