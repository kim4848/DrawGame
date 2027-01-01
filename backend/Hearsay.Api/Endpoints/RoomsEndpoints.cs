using Hearsay.Api.Models;
using Hearsay.Api.Services;

namespace Hearsay.Api.Endpoints;

public static class RoomsEndpoints
{
    public static void MapRoomEndpoints(this WebApplication app)
    {
        app.MapPost("/api/rooms", async (CreateRoomRequest req, GameService game, ILogger<GameService> logger) =>
        {
            if (string.IsNullOrWhiteSpace(req.Name))
                return Results.BadRequest(new { error = "Name is required" });

            var (room, player) = await game.CreateRoom(req.Name.Trim(), req.IsPublic ?? false, req.MinPlayers, req.MaxPlayers);
            logger.LogInformation("Room created: {RoomCode} by host {HostName}", room.Code, req.Name);
            return Results.Ok(new CreateRoomResponse(room.Id, room.Code, player.Id));
        });

        app.MapPost("/api/rooms/{code}/join", async (string code, JoinRoomRequest req, GameService game, DuckDbService db, ILogger<GameService> logger) =>
        {
            if (string.IsNullOrWhiteSpace(req.Name))
                return Results.BadRequest(new { error = "Name is required" });

            if (req.PlayerId != null && !GameService.IsPlayerId(req.PlayerId))
                return Results.BadRequest(new { error = "Ugyldigt spiller-id." });

            var room = await db.GetRoomByCode(code.ToUpperInvariant());

            // The player may have joined already without getting the answer, and the game may have started since
            var joined = req.PlayerId == null ? null : await db.GetPlayerById(req.PlayerId);
            if (joined != null)
            {
                if (joined.RoomId != room?.Id)
                    return Results.BadRequest(new { error = "Spilleren er allerede med i et andet rum." });

                await db.UpdateLastSeen(joined.Id);
                return Results.Ok(new JoinRoomResponse(joined.RoomId, joined.Id));
            }

            // Check if room exists and is in LOBBY state
            if (room == null || room.Status != "LOBBY")
            {
                logger.LogWarning("Room not found or game in progress: {RoomCode}", code);
                return Results.NotFound(new { error = "Rummet blev ikke fundet eller spillet er allerede i gang." });
            }

            // Check max capacity before joining
            if (room.MaxPlayers.HasValue)
            {
                var currentPlayers = await db.GetPlayersByRoom(room.Id);
                if (currentPlayers.Count >= room.MaxPlayers.Value)
                {
                    logger.LogWarning("Room at max capacity: {RoomCode}", code);
                    return Results.BadRequest(new { error = "Rummet er fuldt." });
                }
            }

            var result = await game.JoinRoom(code.ToUpperInvariant(), req.Name.Trim(), req.PlayerId);
            if (result == null)
            {
                logger.LogWarning("Failed to join room: {RoomCode}", code);
                return Results.BadRequest(new { error = "Kunne ikke deltage i rummet." });
            }

            logger.LogInformation("Player {PlayerName} joined room {RoomCode}", req.Name, code);
            return Results.Ok(new JoinRoomResponse(result.Value.Room.Id, result.Value.Player.Id));
        });

        app.MapPost("/api/rooms/{code}/rejoin", async (string code, RejoinRequest req, GameService game) =>
        {
            var result = await game.RejoinRoom(code.ToUpperInvariant(), req.PlayerId);
            if (result == null)
                return Results.NotFound(new { error = "Kunne ikke genoprette forbindelsen." });

            return Results.Ok(new RejoinResponse(result.Value.Room.Id, result.Value.Room.Status));
        });

        app.MapGet("/api/rooms/public", async (DuckDbService db) =>
        {
            var rooms = await db.GetPublicRooms();
            return Results.Ok(new PublicRoomsResponse(rooms));
        });

        app.MapGet("/api/rooms/{code}", async (string code, GameService game) =>
        {
            var state = await game.GetRoomState(code.ToUpperInvariant());
            if (state == null)
                return Results.NotFound(new { error = "Rummet blev ikke fundet." });

            return Results.Ok(state);
        });

        app.MapPost("/api/rooms/{id}/remove-player", async (string id, RemovePlayerRequest req, GameService game) =>
        {
            var error = await game.RemovePlayer(id, req.HostId, req.PlayerId);
            return error == null ? Results.Ok(new { ok = true }) : Results.BadRequest(new { error });
        });

        app.MapPost("/api/rooms/{id}/start", async (string id, StartGameRequest req, GameService game, ILogger<GameService> logger) =>
        {
            var success = await game.StartGame(id, req.PlayerId, req.DrawTimer, req.GuessTimer, req.WordPackId);
            if (!success)
            {
                logger.LogWarning("Failed to start game for room {RoomId}", id);
                return Results.BadRequest(new { error = "Kunne ikke starte spillet." });
            }

            logger.LogInformation("Game started for room {RoomId}", id);
            return Results.Ok(new { ok = true });
        });

        app.MapGet("/api/rooms/{id}/poll", async (string id, string playerId, GameService game) =>
        {
            var data = await game.GetPollData(id, playerId);
            if (data == null)
                return Results.NotFound(new { error = "Room not found" });

            return Results.Ok(data);
        });

        app.MapPost("/api/rooms/{id}/submit", async (string id, SubmitRequest req, GameService game, ILogger<GameService> logger) =>
        {
            var success = await game.Submit(id, req.PlayerId, req.ChainId, req.Round, req.Type, req.Content);
            if (!success)
            {
                logger.LogWarning("Failed submission for room {RoomId}, player {PlayerId}, type {Type}", id, req.PlayerId, req.Type);
                return Results.BadRequest(new { error = "Kunne ikke indsende." });
            }

            logger.LogInformation("Submission received for room {RoomId}, player {PlayerId}, type {Type}", id, req.PlayerId, req.Type);
            return Results.Ok(new { ok = true });
        });

        app.MapGet("/api/rooms/{id}/reveal", async (string id, GameService game) =>
        {
            var data = await game.GetRevealData(id);
            if (data == null)
                return Results.NotFound(new { error = "Room not found" });

            return Results.Ok(data);
        });

        app.MapPost("/api/rooms/{id}/reveal/next", async (string id, AdvanceRevealRequest req, GameService game) =>
        {
            var (step, error) = await game.AdvanceReveal(id, req.PlayerId, req.Step);
            return error == null
                ? Results.Ok(new AdvanceRevealResponse(step))
                : Results.BadRequest(new { error });
        });

        app.MapPost("/api/rooms/{id}/play-again", async (string id, PlayAgainRequest req, GameService game) =>
        {
            var result = await game.PlayAgain(id, req.PlayerId);
            if (result == null)
                return Results.BadRequest(new { error = "Kunne ikke starte nyt spil." });

            return Results.Ok(new PlayAgainResponse(result.Value.NewRoom.Id, result.Value.NewRoom.Code, result.Value.NewHostPlayer.Id));
        });

        app.MapPost("/api/rooms/{id}/done", async (string id, StartGameRequest req, DuckDbService db) =>
        {
            var room = await db.GetRoomById(id);
            if (room == null || room.HostId != req.PlayerId)
                return Results.BadRequest(new { error = "Unauthorized" });

            await db.UpdateRoomStatus(id, "DONE");
            return Results.Ok(new { ok = true });
        });
    }
}
