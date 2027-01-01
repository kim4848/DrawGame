using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Hearsay.Api.Models;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Hearsay.Api.Tests;

/// <summary>
/// Integration tests for complete game flow scenarios
/// Tests the full user journey from room creation to reveal
/// </summary>
public class GameFlowIntegrationTests : IClassFixture<TestWebApplicationFactory>
{
    private readonly HttpClient _client;

    public GameFlowIntegrationTests(TestWebApplicationFactory factory)
    {
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task FullGameFlow_TwoPlayers_CompletesSuccessfully()
    {
        // Step 1: Host creates room
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        createResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();
        createResult.Should().NotBeNull();

        var roomId = createResult!.RoomId;
        var roomCode = createResult.RoomCode;
        var hostId = createResult.PlayerId;

        // Step 2: Second player joins
        var joinResponse = await _client.PostAsJsonAsync($"/api/rooms/{roomCode}/join", new JoinRoomRequest("Player 2"));
        joinResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var joinResult = await joinResponse.Content.ReadFromJsonAsync<JoinRoomResponse>();
        var player2Id = joinResult!.PlayerId;

        // Step 3: Verify room state in LOBBY
        var stateResponse = await _client.GetAsync($"/api/rooms/{roomCode}");
        var state = await stateResponse.Content.ReadFromJsonAsync<RoomStateResponse>();
        state!.Status.Should().Be("LOBBY");
        state.Players.Should().HaveCount(2);

        // Step 4: Host starts game
        var startResponse = await _client.PostAsJsonAsync($"/api/rooms/{roomId}/start", new StartGameRequest(hostId));
        startResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        // Step 5: Verify room is now ACTIVE
        stateResponse = await _client.GetAsync($"/api/rooms/{roomCode}");
        state = await stateResponse.Content.ReadFromJsonAsync<RoomStateResponse>();
        state!.Status.Should().Be("ACTIVE");

        // Step 6: Both players poll and get their assignments (Round 0: WORD)
        var hostPollResponse = await _client.GetAsync($"/api/rooms/{roomId}/poll?playerId={hostId}");
        var hostPoll = await hostPollResponse.Content.ReadFromJsonAsync<PollResponse>();
        hostPoll!.Status.Should().Be("ACTIVE");
        hostPoll.CurrentRound.Should().Be(0);
        hostPoll.RoundType.Should().Be("WORD");
        hostPoll.Assignment.Should().NotBeNull();
        hostPoll.HasSubmitted.Should().BeFalse();

        var player2PollResponse = await _client.GetAsync($"/api/rooms/{roomId}/poll?playerId={player2Id}");
        var player2Poll = await player2PollResponse.Content.ReadFromJsonAsync<PollResponse>();
        player2Poll!.Assignment.Should().NotBeNull();

        // Step 7: Both players submit words (Round 0)
        var hostSubmitResponse = await _client.PostAsJsonAsync($"/api/rooms/{roomId}/submit",
            new SubmitRequest(hostId, hostPoll.Assignment!.ChainId, 0, "WORD", "Kat"));
        hostSubmitResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        var player2SubmitResponse = await _client.PostAsJsonAsync($"/api/rooms/{roomId}/submit",
            new SubmitRequest(player2Id, player2Poll.Assignment!.ChainId, 0, "WORD", "Hund"));
        player2SubmitResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        // Step 8: Verify round advanced to Round 1 (DRAW)
        hostPollResponse = await _client.GetAsync($"/api/rooms/{roomId}/poll?playerId={hostId}");
        hostPoll = await hostPollResponse.Content.ReadFromJsonAsync<PollResponse>();
        hostPoll!.CurrentRound.Should().Be(1);
        hostPoll.RoundType.Should().Be("DRAW");
        hostPoll.Assignment.Should().NotBeNull();
        hostPoll.Assignment.Content.Should().NotBeNullOrEmpty(); // Should have the word to draw

        // Step 9: Both players submit drawings (Round 1)
        // Note: In a real scenario, drawings would be uploaded to blob storage first
        var hostDrawSubmit = await _client.PostAsJsonAsync($"/api/rooms/{roomId}/submit",
            new SubmitRequest(hostId, hostPoll.Assignment.ChainId, 1, "DRAW", "drawing-url-1"));
        hostDrawSubmit.StatusCode.Should().Be(HttpStatusCode.OK);

        player2PollResponse = await _client.GetAsync($"/api/rooms/{roomId}/poll?playerId={player2Id}");
        player2Poll = await player2PollResponse.Content.ReadFromJsonAsync<PollResponse>();
        var player2DrawSubmit = await _client.PostAsJsonAsync($"/api/rooms/{roomId}/submit",
            new SubmitRequest(player2Id, player2Poll!.Assignment!.ChainId, 1, "DRAW", "drawing-url-2"));
        player2DrawSubmit.StatusCode.Should().Be(HttpStatusCode.OK);

        // Step 10: Verify round advanced to Round 2 (GUESS)
        hostPollResponse = await _client.GetAsync($"/api/rooms/{roomId}/poll?playerId={hostId}");
        hostPoll = await hostPollResponse.Content.ReadFromJsonAsync<PollResponse>();
        hostPoll!.CurrentRound.Should().Be(2);
        hostPoll.RoundType.Should().Be("GUESS");

        // Step 11: Both players submit guesses (Round 2 - final round for 2 players)
        var hostGuessSubmit = await _client.PostAsJsonAsync($"/api/rooms/{roomId}/submit",
            new SubmitRequest(hostId, hostPoll.Assignment!.ChainId, 2, "GUESS", "Min gæt"));
        hostGuessSubmit.StatusCode.Should().Be(HttpStatusCode.OK);

        player2PollResponse = await _client.GetAsync($"/api/rooms/{roomId}/poll?playerId={player2Id}");
        player2Poll = await player2PollResponse.Content.ReadFromJsonAsync<PollResponse>();
        var player2GuessSubmit = await _client.PostAsJsonAsync($"/api/rooms/{roomId}/submit",
            new SubmitRequest(player2Id, player2Poll!.Assignment!.ChainId, 2, "GUESS", "Mit gæt"));
        player2GuessSubmit.StatusCode.Should().Be(HttpStatusCode.OK);

        // Step 12: Verify game transitioned to REVEAL
        stateResponse = await _client.GetAsync($"/api/rooms/{roomCode}");
        state = await stateResponse.Content.ReadFromJsonAsync<RoomStateResponse>();
        state!.Status.Should().Be("REVEAL");

        // Step 13: Get reveal data
        var revealResponse = await _client.GetAsync($"/api/rooms/{roomId}/reveal");
        revealResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var revealData = await revealResponse.Content.ReadFromJsonAsync<RevealResponse>();
        revealData.Should().NotBeNull();
        revealData!.Chains.Should().HaveCount(2); // One chain per player

        // Verify each chain has all rounds
        foreach (var chain in revealData.Chains)
        {
            chain.Entries.Should().HaveCount(3); // Round 0, 1, 2
            chain.Entries[0].Type.Should().Be("WORD");
            chain.Entries[1].Type.Should().Be("DRAW");
            chain.Entries[2].Type.Should().Be("GUESS");
        }
    }

    [Fact]
    public async Task FullGameFlow_ThreePlayers_CompletesWithCorrectRoundAssignments()
    {
        // Step 1: Create room and add 3 players
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();
        var roomId = createResult!.RoomId;
        var roomCode = createResult.RoomCode;
        var hostId = createResult.PlayerId;

        var join2Response = await _client.PostAsJsonAsync($"/api/rooms/{roomCode}/join", new JoinRoomRequest("Player 2"));
        var join2Result = await join2Response.Content.ReadFromJsonAsync<JoinRoomResponse>();
        var player2Id = join2Result!.PlayerId;

        var join3Response = await _client.PostAsJsonAsync($"/api/rooms/{roomCode}/join", new JoinRoomRequest("Player 3"));
        var join3Result = await join3Response.Content.ReadFromJsonAsync<JoinRoomResponse>();
        var player3Id = join3Result!.PlayerId;

        // Step 2: Start game
        await _client.PostAsJsonAsync($"/api/rooms/{roomId}/start", new StartGameRequest(hostId));

        // Step 3: Verify 3 chains created
        var revealResponse = await _client.GetAsync($"/api/rooms/{roomId}/reveal");
        var revealData = await revealResponse.Content.ReadFromJsonAsync<RevealResponse>();
        revealData!.Chains.Should().HaveCount(3);

        // Step 4: Complete all rounds (0, 1, 2, 3 for 3 players)
        for (int round = 0; round <= 3; round++)
        {
            // Get poll data for all players
            var hostPoll = await GetPollData(roomId, hostId);
            var player2Poll = await GetPollData(roomId, player2Id);
            var player3Poll = await GetPollData(roomId, player3Id);

            // Verify correct round
            hostPoll.CurrentRound.Should().Be(round);
            player2Poll.CurrentRound.Should().Be(round);
            player3Poll.CurrentRound.Should().Be(round);

            // Verify round type
            var expectedType = round switch
            {
                0 => "WORD",
                1 => "DRAW",
                2 => "GUESS",
                3 => "DRAW",
                _ => throw new InvalidOperationException()
            };
            hostPoll.RoundType.Should().Be(expectedType);

            // All players submit
            await SubmitEntry(roomId, hostId, hostPoll.Assignment!.ChainId, round, expectedType, $"host-{expectedType}-{round}");
            await SubmitEntry(roomId, player2Id, player2Poll.Assignment!.ChainId, round, expectedType, $"p2-{expectedType}-{round}");
            await SubmitEntry(roomId, player3Id, player3Poll.Assignment!.ChainId, round, expectedType, $"p3-{expectedType}-{round}");
        }

        // Step 5: Verify game completed and is in REVEAL
        var stateResponse = await _client.GetAsync($"/api/rooms/{roomCode}");
        var state = await stateResponse.Content.ReadFromJsonAsync<RoomStateResponse>();
        state!.Status.Should().Be("REVEAL");

        // Step 6: Verify final reveal data
        revealResponse = await _client.GetAsync($"/api/rooms/{roomId}/reveal");
        revealData = await revealResponse.Content.ReadFromJsonAsync<RevealResponse>();
        revealData!.Chains.Should().HaveCount(3);

        foreach (var chain in revealData.Chains)
        {
            chain.Entries.Should().HaveCount(4); // Rounds 0, 1, 2, 3
        }
    }

    [Fact]
    public async Task GameFlow_PlayAgain_CreatesNewRoomWithCorrectState()
    {
        // Step 1: Complete a full game
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();
        var roomId = createResult!.RoomId;
        var hostId = createResult.PlayerId;

        await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomCode}/join", new JoinRoomRequest("Player 2"));
        await _client.PostAsJsonAsync($"/api/rooms/{roomId}/start", new StartGameRequest(hostId));

        // Complete all rounds
        for (int round = 0; round <= 2; round++)
        {
            var hostPoll = await GetPollData(roomId, hostId);
            var players = hostPoll.Players;

            foreach (var player in players)
            {
                var playerPoll = await GetPollData(roomId, player.Id);
                var roundType = playerPoll.RoundType!;
                await SubmitEntry(roomId, player.Id, playerPoll.Assignment!.ChainId, round, roundType, $"content-{round}");
            }
        }

        // Show every card: two chains with three entries each
        for (int step = 0; step < 6; step++)
            await _client.PostAsJsonAsync($"/api/rooms/{roomId}/reveal/next", new AdvanceRevealRequest(hostId, step));

        // Step 2: Request play again
        var playAgainResponse = await _client.PostAsJsonAsync($"/api/rooms/{roomId}/play-again", new PlayAgainRequest(hostId));
        playAgainResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var playAgainResult = await playAgainResponse.Content.ReadFromJsonAsync<PlayAgainResponse>();

        playAgainResult.Should().NotBeNull();
        playAgainResult!.RoomId.Should().NotBe(roomId);
        playAgainResult.RoomCode.Should().NotBe(createResult.RoomCode);

        // Step 3: Verify new room is in LOBBY state
        var newRoomState = await _client.GetAsync($"/api/rooms/{playAgainResult.RoomCode}");
        var state = await newRoomState.Content.ReadFromJsonAsync<RoomStateResponse>();
        state!.Status.Should().Be("LOBBY");
        state.Players.Should().HaveCount(1); // Only host
    }

    [Fact]
    public async Task GameFlow_ConcurrentSubmissions_HandlesCorrectly()
    {
        // Setup: Create game with 3 players
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();
        var roomId = createResult!.RoomId;
        var hostId = createResult.PlayerId;

        var join2 = await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomCode}/join", new JoinRoomRequest("P2"));
        var player2Id = (await join2.Content.ReadFromJsonAsync<JoinRoomResponse>())!.PlayerId;

        var join3 = await _client.PostAsJsonAsync($"/api/rooms/{createResult.RoomCode}/join", new JoinRoomRequest("P3"));
        var player3Id = (await join3.Content.ReadFromJsonAsync<JoinRoomResponse>())!.PlayerId;

        await _client.PostAsJsonAsync($"/api/rooms/{roomId}/start", new StartGameRequest(hostId));

        // Test: All players submit simultaneously
        var hostPoll = await GetPollData(roomId, hostId);
        var player2Poll = await GetPollData(roomId, player2Id);
        var player3Poll = await GetPollData(roomId, player3Id);

        // Submit all at once
        var submitTasks = new[]
        {
            SubmitEntry(roomId, hostId, hostPoll.Assignment!.ChainId, 0, "WORD", "word1"),
            SubmitEntry(roomId, player2Id, player2Poll.Assignment!.ChainId, 0, "WORD", "word2"),
            SubmitEntry(roomId, player3Id, player3Poll.Assignment!.ChainId, 0, "WORD", "word3")
        };

        var results = await Task.WhenAll(submitTasks);

        // Verify: All submissions succeeded
        results.Should().AllSatisfy(r => r.Should().BeTrue());

        // Verify: Round advanced (may be 1 or higher depending on timing)
        var newPoll = await GetPollData(roomId, hostId);
        newPoll.CurrentRound.Should().BeGreaterThan(0);
    }

    [Fact]
    public async Task GameFlow_RejoinDuringGame_RestoresPlayerState()
    {
        // Setup: Create and start game
        var createResponse = await _client.PostAsJsonAsync("/api/rooms", new CreateRoomRequest("Host"));
        var createResult = await createResponse.Content.ReadFromJsonAsync<CreateRoomResponse>();
        var roomCode = createResult!.RoomCode;
        var roomId = createResult.RoomId;
        var hostId = createResult.PlayerId;

        await _client.PostAsJsonAsync($"/api/rooms/{roomCode}/join", new JoinRoomRequest("Player 2"));
        await _client.PostAsJsonAsync($"/api/rooms/{roomId}/start", new StartGameRequest(hostId));

        // Test: Host "disconnects" and rejoins
        var rejoinResponse = await _client.PostAsJsonAsync($"/api/rooms/{roomCode}/rejoin", new RejoinRequest(hostId));
        rejoinResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var rejoinResult = await rejoinResponse.Content.ReadFromJsonAsync<RejoinResponse>();

        rejoinResult.Should().NotBeNull();
        rejoinResult!.RoomId.Should().Be(roomId);
        rejoinResult.Status.Should().Be("ACTIVE");

        // Verify: Can still poll and play
        var pollResponse = await _client.GetAsync($"/api/rooms/{roomId}/poll?playerId={hostId}");
        pollResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var poll = await pollResponse.Content.ReadFromJsonAsync<PollResponse>();
        poll!.Assignment.Should().NotBeNull();
    }

    #region Helper Methods

    private async Task<PollResponse> GetPollData(string roomId, string playerId)
    {
        var response = await _client.GetAsync($"/api/rooms/{roomId}/poll?playerId={playerId}");
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var poll = await response.Content.ReadFromJsonAsync<PollResponse>();
        poll.Should().NotBeNull();
        return poll!;
    }

    private async Task<bool> SubmitEntry(string roomId, string playerId, string chainId, int round, string type, string content)
    {
        var response = await _client.PostAsJsonAsync($"/api/rooms/{roomId}/submit",
            new SubmitRequest(playerId, chainId, round, type, content));
        return response.StatusCode == HttpStatusCode.OK;
    }

    #endregion
}
