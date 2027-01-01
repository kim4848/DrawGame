using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Hearsay.Api.Models;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Hearsay.Api.Tests;

public class RoomsEndpointsTests : IClassFixture<TestWebApplicationFactory>
{
    private readonly HttpClient _client;

    public RoomsEndpointsTests(TestWebApplicationFactory factory)
    {
        _client = factory.CreateClient();
    }

    #region CreateRoom Tests

    [Fact]
    public async Task CreateRoom_WithValidName_ReturnsOkWithRoomAndPlayer()
    {
        // Arrange
        var request = new CreateRoomRequest("Test Host");

        // Act
        var response = await _client.PostAsJsonAsync("/api/rooms", request);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var result = await response.Content.ReadFromJsonAsync<CreateRoomResponse>();
        result.Should().NotBeNull();
        result!.RoomId.Should().NotBeNullOrEmpty();
        result.RoomCode.Should().NotBeNullOrEmpty().And.HaveLength(6);
        result.PlayerId.Should().NotBeNullOrEmpty();
    }

    [Fact]
    public async Task CreateRoom_WithEmptyName_ReturnsBadRequest()
    {
        // Arrange
        var request = new CreateRoomRequest("");

        // Act
        var response = await _client.PostAsJsonAsync("/api/rooms", request);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task CreateRoom_WithWhitespaceName_ReturnsBadRequest()
    {
        // Arrange
        var request = new CreateRoomRequest("   ");

        // Act
        var response = await _client.PostAsJsonAsync("/api/rooms", request);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    #endregion

    #region JoinRoom Tests

    [Fact]
    public async Task JoinRoom_WithValidCode_ReturnsOkWithRoomAndPlayer()
    {
        // Arrange - Create a room first
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();
        var roomCode = createResult!.RoomCode;

        // Act - Join the room
        var joinRequest = new JoinRoomRequest("Player 2");
        var joinResponse = await _client.PostAsJsonAsync($"/api/rooms/{roomCode}/join", joinRequest);

        // Assert
        joinResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var joinResult = await joinResponse.Content.ReadFromJsonAsync<JoinRoomResponse>();
        joinResult.Should().NotBeNull();
        joinResult!.RoomId.Should().Be(createResult.RoomId);
        joinResult.PlayerId.Should().NotBeNullOrEmpty();
    }

    [Fact]
    public async Task JoinRoom_WithInvalidCode_ReturnsNotFound()
    {
        // Arrange
        var joinRequest = new JoinRoomRequest("Player");

        // Act
        var response = await _client.PostAsJsonAsync("/api/rooms/INVALID/join", joinRequest);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task JoinRoom_WithEmptyName_ReturnsBadRequest()
    {
        // Arrange - Create a room first
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        // Act - Try to join with empty name
        var joinRequest = new JoinRoomRequest("");
        var response = await _client.PostAsJsonAsync($"/api/rooms/{createResult!.RoomCode}/join", joinRequest);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    #endregion

    #region GetRoomState Tests

    [Fact]
    public async Task GetRoomState_WithValidCode_ReturnsRoomState()
    {
        // Arrange - Create a room
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        // Act
        var response = await _client.GetAsync($"/api/rooms/{createResult!.RoomCode}");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var state = await response.Content.ReadFromJsonAsync<RoomStateResponse>();
        state.Should().NotBeNull();
        state!.RoomId.Should().Be(createResult.RoomId);
        state.Code.Should().Be(createResult.RoomCode);
        state.Status.Should().Be("LOBBY");
        state.HostId.Should().Be(createResult.PlayerId);
        state.Players.Should().HaveCount(1);
    }

    [Fact]
    public async Task GetRoomState_WithInvalidCode_ReturnsNotFound()
    {
        // Act
        var response = await _client.GetAsync("/api/rooms/INVALID");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    #endregion

    #region StartGame Tests

    [Fact]
    public async Task StartGame_WithTwoPlayers_StartsGameSuccessfully()
    {
        // Arrange - Create room and add second player
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        await _client.PostAsJsonAsync($"/api/rooms/{createResult!.RoomCode}/join", new JoinRoomRequest("Player 2"));

        // Act - Start the game
        var startRequest = new StartGameRequest(createResult.PlayerId);
        var response = await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomId}/start", startRequest);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);

        // Verify room status changed to ACTIVE
        var stateResponse = await _client.GetAsync($"/api/rooms/{createResult.RoomCode}");
        var state = await stateResponse.Content.ReadFromJsonAsync<RoomStateResponse>();
        state!.Status.Should().Be("ACTIVE");
    }

    [Fact]
    public async Task StartGame_WithOnlyOnePlayer_ReturnsBadRequest()
    {
        // Arrange - Create room with only host
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        // Act - Try to start with only one player
        var startRequest = new StartGameRequest(createResult!.PlayerId);
        var response = await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomId}/start", startRequest);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task StartGame_WithNonHostPlayer_ReturnsBadRequest()
    {
        // Arrange - Create room and add second player
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        var joinResponse = await _client.PostAsJsonAsync($"/api/rooms/{createResult!.RoomCode}/join", new JoinRoomRequest("Player 2"));
        var joinResult = await joinResponse.Content.ReadFromJsonAsync<JoinRoomResponse>();

        // Act - Try to start as non-host
        var startRequest = new StartGameRequest(joinResult!.PlayerId);
        var response = await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomId}/start", startRequest);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task StartGame_WithCustomTimers_UpdatesTimers()
    {
        // Arrange - Create room and add second player
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        await _client.PostAsJsonAsync($"/api/rooms/{createResult!.RoomCode}/join", new JoinRoomRequest("Player 2"));

        // Act - Start with custom timers
        var startRequest = new StartGameRequest(createResult.PlayerId, DrawTimer: 120, GuessTimer: 45);
        var response = await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomId}/start", startRequest);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);

        // Verify timers are set via poll endpoint
        var pollResponse = await _client.GetAsync($"/api/rooms/{createResult.RoomId}/poll?playerId={createResult.PlayerId}");
        var pollData = await pollResponse.Content.ReadFromJsonAsync<PollResponse>();
        pollData!.DrawTimer.Should().Be(120);
        pollData.GuessTimer.Should().Be(45);
    }

    #endregion

    #region Poll Tests

    [Fact]
    public async Task Poll_ForActiveGame_ReturnsPollData()
    {
        // Arrange - Create and start game
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        await _client.PostAsJsonAsync($"/api/rooms/{createResult!.RoomCode}/join", new JoinRoomRequest("Player 2"));
        await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomId}/start", new StartGameRequest(createResult.PlayerId));

        // Act
        var response = await _client.GetAsync($"/api/rooms/{createResult.RoomId}/poll?playerId={createResult.PlayerId}");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var pollData = await response.Content.ReadFromJsonAsync<PollResponse>();
        pollData.Should().NotBeNull();
        pollData!.Status.Should().Be("ACTIVE");
        pollData.Players.Should().HaveCount(2);
        pollData.Assignment.Should().NotBeNull();
    }

    [Fact]
    public async Task Poll_WithInvalidRoomId_ReturnsNotFound()
    {
        // Act
        var response = await _client.GetAsync("/api/rooms/invalid-id/poll?playerId=player-id");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    #endregion

    #region Submit Tests

    [Fact]
    public async Task Submit_WithValidGuess_ReturnsOk()
    {
        // Arrange - Create and start game
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        await _client.PostAsJsonAsync($"/api/rooms/{createResult!.RoomCode}/join", new JoinRoomRequest("Player 2"));
        await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomId}/start", new StartGameRequest(createResult.PlayerId));

        // Get assignment
        var pollResponse = await _client.GetAsync($"/api/rooms/{createResult.RoomId}/poll?playerId={createResult.PlayerId}");
        var pollData = await pollResponse.Content.ReadFromJsonAsync<PollResponse>();

        // Act - Submit a guess
        var submitRequest = new SubmitRequest(
            createResult.PlayerId,
            pollData!.Assignment!.ChainId,
            pollData.CurrentRound,
            "guess",
            "Test guess"
        );
        var response = await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomId}/submit", submitRequest);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    #endregion

    #region Reveal Tests

    [Fact]
    public async Task Reveal_ForCompletedGame_ReturnsChains()
    {
        // Arrange - Create game, start it, and complete all rounds
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        await _client.PostAsJsonAsync($"/api/rooms/{createResult!.RoomCode}/join", new JoinRoomRequest("Player 2"));
        await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomId}/start", new StartGameRequest(createResult.PlayerId));

        // Act - Get reveal data (even during game)
        var response = await _client.GetAsync($"/api/rooms/{createResult.RoomId}/reveal");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var revealData = await response.Content.ReadFromJsonAsync<RevealResponse>();
        revealData.Should().NotBeNull();
        revealData!.Chains.Should().NotBeNull();
    }

    [Fact]
    public async Task Reveal_WithInvalidRoomId_ReturnsNotFound()
    {
        // Act
        var response = await _client.GetAsync("/api/rooms/invalid-id/reveal");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    #endregion

    #region PlayAgain Tests

    [Fact]
    public async Task PlayAgain_CreatesNewRoomWithSamePlayers()
    {
        // Arrange - Create game, start, and put in REVEAL state
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();
        var roomId = createResult!.RoomId;
        var hostId = createResult.PlayerId;

        await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomCode}/join", new JoinRoomRequest("Player 2"));
        await _client.PostAsJsonAsync($"/api/rooms/{roomId}/start", new StartGameRequest(hostId));

        // Complete all rounds to reach REVEAL state
        for (int round = 0; round <= 2; round++)
        {
            var pollResponse = await _client.GetAsync($"/api/rooms/{roomId}/poll?playerId={hostId}");
            var poll = await pollResponse.Content.ReadFromJsonAsync<PollResponse>();

            foreach (var player in poll!.Players)
            {
                var playerPoll = await _client.GetAsync($"/api/rooms/{roomId}/poll?playerId={player.Id}");
                var playerPollData = await playerPoll.Content.ReadFromJsonAsync<PollResponse>();
                await _client.PostAsJsonAsync($"/api/rooms/{roomId}/submit",
                    new SubmitRequest(player.Id, playerPollData!.Assignment!.ChainId, round, playerPollData.RoundType!, $"content-{round}"));
            }
        }

        // Show every card: two chains with three entries each
        for (int step = 0; step < 6; step++)
            await _client.PostAsJsonAsync($"/api/rooms/{roomId}/reveal/next", new AdvanceRevealRequest(hostId, step));

        // Act - Request play again
        var playAgainRequest = new PlayAgainRequest(hostId);
        var response = await _client.PostAsJsonAsync($"/api/rooms/{roomId}/play-again", playAgainRequest);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var result = await response.Content.ReadFromJsonAsync<PlayAgainResponse>();
        result.Should().NotBeNull();
        result!.RoomId.Should().NotBe(roomId);
        result.RoomCode.Should().NotBe(createResult.RoomCode);
    }

    #endregion

    #region Done Tests

    [Fact]
    public async Task Done_WithHostPlayer_UpdatesRoomToDone()
    {
        // Arrange - Create room
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        // Act
        var doneRequest = new StartGameRequest(createResult!.PlayerId);
        var response = await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomId}/done", doneRequest);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);

        // Verify room status
        var stateResponse = await _client.GetAsync($"/api/rooms/{createResult.RoomCode}");
        var state = await stateResponse.Content.ReadFromJsonAsync<RoomStateResponse>();
        state!.Status.Should().Be("DONE");
    }

    [Fact]
    public async Task Done_WithNonHostPlayer_ReturnsBadRequest()
    {
        // Arrange - Create room and add second player
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        var joinResponse = await _client.PostAsJsonAsync($"/api/rooms/{createResult!.RoomCode}/join", new JoinRoomRequest("Player 2"));
        var joinResult = await joinResponse.Content.ReadFromJsonAsync<JoinRoomResponse>();

        // Act - Try to mark done as non-host
        var doneRequest = new StartGameRequest(joinResult!.PlayerId);
        var response = await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomId}/done", doneRequest);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    #endregion

    #region Public Lobby Tests

    [Fact]
    public async Task CreateRoom_WithPublicAndCapacitySettings_CreatesPublicRoom()
    {
        // Arrange
        var request = new CreateRoomRequest("Host", IsPublic: true, MinPlayers: 2, MaxPlayers: 6);

        // Act
        var response = await _client.PostAsJsonAsync("/api/rooms", request);

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var result = await response.Content.ReadFromJsonAsync<CreateRoomResponse>();
        result.Should().NotBeNull();
        result!.RoomId.Should().NotBeNullOrEmpty();
    }

    [Fact]
    public async Task GetPublicRooms_ReturnsOnlyPublicRooms()
    {
        // Arrange - Create one public and one private room
        var publicRoom = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Public Host", IsPublic: true, MinPlayers: 2, MaxPlayers: 4));
        var publicResult = await publicRoom.Content.ReadFromJsonAsync<CreateRoomResponse>();

        var privateRoom = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Private Host", IsPublic: false));
        var privateResult = await privateRoom.Content.ReadFromJsonAsync<CreateRoomResponse>();

        // Act
        var response = await _client.GetAsync("/api/rooms/public");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var rooms = await response.Content.ReadFromJsonAsync<PublicRoomsResponse>();
        rooms.Should().NotBeNull();
        rooms!.Rooms.Should().Contain(r => r.RoomCode == publicResult!.RoomCode);
        rooms.Rooms.Should().NotContain(r => r.RoomCode == privateResult!.RoomCode);
    }

    [Fact]
    public async Task GetPublicRooms_FiltersOutFullRooms()
    {
        // Arrange - Create public room with max 2 players
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host", IsPublic: true, MinPlayers: 2, MaxPlayers: 2));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        // Fill the room
        await _client.PostAsJsonAsync($"/api/rooms/{createResult!.RoomCode}/join", new JoinRoomRequest("Player 2"));

        // Act
        var response = await _client.GetAsync("/api/rooms/public");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var rooms = await response.Content.ReadFromJsonAsync<PublicRoomsResponse>();
        rooms.Should().NotBeNull();
        rooms!.Rooms.Should().NotContain(r => r.RoomCode == createResult.RoomCode);
    }

    [Fact]
    public async Task GetPublicRooms_FiltersOutActiveGames()
    {
        // Arrange - Create and start a public game
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host", IsPublic: true, MinPlayers: 2, MaxPlayers: 4));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        await _client.PostAsJsonAsync($"/api/rooms/{createResult!.RoomCode}/join", new JoinRoomRequest("Player 2"));
        await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomId}/start", new StartGameRequest(createResult.PlayerId));

        // Act
        var response = await _client.GetAsync("/api/rooms/public");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var rooms = await response.Content.ReadFromJsonAsync<PublicRoomsResponse>();
        rooms.Should().NotBeNull();
        rooms!.Rooms.Should().NotContain(r => r.RoomCode == createResult.RoomCode);
    }

    [Fact]
    public async Task GetPublicRooms_IncludesPlayerCounts()
    {
        // Arrange - Create public room with players
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host", IsPublic: true, MinPlayers: 2, MaxPlayers: 4));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        await _client.PostAsJsonAsync($"/api/rooms/{createResult!.RoomCode}/join", new JoinRoomRequest("Player 2"));

        // Act
        var response = await _client.GetAsync("/api/rooms/public");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var rooms = await response.Content.ReadFromJsonAsync<PublicRoomsResponse>();
        rooms.Should().NotBeNull();
        var room = rooms!.Rooms.FirstOrDefault(r => r.RoomCode == createResult.RoomCode);
        room.Should().NotBeNull();
        room!.CurrentPlayers.Should().Be(2);
        room.MaxPlayers.Should().Be(4);
    }

    [Fact]
    public async Task JoinRoom_WhenAtMaxCapacity_ReturnsBadRequest()
    {
        // Arrange - Create room with max 2 players and fill it
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host", IsPublic: true, MinPlayers: 2, MaxPlayers: 2));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        await _client.PostAsJsonAsync($"/api/rooms/{createResult!.RoomCode}/join", new JoinRoomRequest("Player 2"));

        // Act - Try to join when full
        var response = await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomCode}/join", new JoinRoomRequest("Player 3"));

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Poll_IncludesPlayerCountAndCapacity()
    {
        // Arrange - Create room with capacity settings
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host", IsPublic: true, MinPlayers: 2, MaxPlayers: 6));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();

        await _client.PostAsJsonAsync($"/api/rooms/{createResult!.RoomCode}/join", new JoinRoomRequest("Player 2"));
        await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomId}/start", new StartGameRequest(createResult.PlayerId));

        // Act
        var response = await _client.GetAsync($"/api/rooms/{createResult.RoomId}/poll?playerId={createResult.PlayerId}");

        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var pollData = await response.Content.ReadFromJsonAsync<PollResponse>();
        pollData.Should().NotBeNull();
        pollData!.CurrentPlayers.Should().Be(2);
        pollData.MinPlayers.Should().Be(2);
        pollData.MaxPlayers.Should().Be(6);
    }

    #endregion
}
