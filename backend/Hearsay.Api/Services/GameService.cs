using Hearsay.Api.Models;

namespace Hearsay.Api.Services;

public class GameService
{
    private readonly DuckDbService _db;
    private readonly BlobStorageService _blob;
    private static readonly char[] CodeChars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789".ToCharArray();

    public GameService(DuckDbService db, BlobStorageService blob)
    {
        _db = db;
        _blob = blob;
    }

    public async Task<(Room Room, Player Player)> CreateRoom(string hostName, bool isPublic = false, int? minPlayers = null, int? maxPlayers = null)
    {
        var roomId = Guid.NewGuid().ToString("N");
        var playerId = Guid.NewGuid().ToString("N");
        var code = await GenerateUniqueCode();

        var room = new Room
        {
            Id = roomId,
            Code = code,
            HostId = playerId,
            Status = "LOBBY",
            NumPlayers = 0,
            CreatedAt = DateTime.UtcNow,
            IsPublic = isPublic,
            MinPlayers = minPlayers,
            MaxPlayers = maxPlayers
        };

        var player = new Player
        {
            Id = playerId,
            RoomId = roomId,
            Name = hostName,
            LastSeenAt = DateTime.UtcNow,
            JoinedAt = DateTime.UtcNow
        };

        await _db.CreateRoom(room);
        await _db.AddPlayer(player);

        return (room, player);
    }

    /// <summary>Whether the id has the same format as the ones made here.</summary>
    public static bool IsPlayerId(string id) =>
        Guid.TryParseExact(id, "N", out var guid) && guid.ToString("N") == id;

    public async Task<(Room Room, Player Player)?> JoinRoom(string code, string playerName, string? playerId = null)
    {
        var room = await _db.GetRoomByCode(code);
        if (room == null || room.Status != "LOBBY")
            return null;

        // Check max capacity
        if (room.MaxPlayers.HasValue)
        {
            var currentPlayers = await _db.GetPlayersByRoom(room.Id);
            if (currentPlayers.Count >= room.MaxPlayers.Value)
                return null;
        }

        var player = new Player
        {
            Id = playerId ?? Guid.NewGuid().ToString("N"),
            RoomId = room.Id,
            Name = playerName,
            LastSeenAt = DateTime.UtcNow,
            JoinedAt = DateTime.UtcNow
        };

        if (await _db.AddPlayer(player, onlyInLobby: true))
            return (room, player);

        // The game has just started, or the same join arrived twice at once and the other one was first
        var existing = await _db.GetPlayerById(player.Id);
        return existing?.RoomId == room.Id ? (room, existing) : null;
    }

    public async Task<bool> StartGame(string roomId, string playerId, int? drawTimer = null, int? guessTimer = null, string? wordPackId = null)
    {
        var room = await _db.GetRoomById(roomId);
        if (room == null || room.Status != "LOBBY" || room.HostId != playerId)
            return false;

        var hasTimers = drawTimer.HasValue && guessTimer.HasValue;
        return await _db.StartRoom(roomId, minPlayers: 2,
            hasTimers ? drawTimer : null, hasTimers ? guessTimer : null,
            string.IsNullOrWhiteSpace(wordPackId) ? null : wordPackId);
    }

    /// <summary>Returns an error for the host, or null if the player was removed.</summary>
    public async Task<string?> RemovePlayer(string roomId, string hostId, string playerId)
    {
        var room = await _db.GetRoomById(roomId);
        if (room == null || room.HostId != hostId)
            return "Kun værten kan fjerne spillere.";
        if (playerId == hostId)
            return "Værten kan ikke fjerne sig selv.";

        var (inLobby, removed) = await _db.RemovePlayerFromLobby(roomId, playerId);
        if (!inLobby) return "Spillet er allerede startet.";
        return removed ? null : "Spilleren er ikke i rummet.";
    }

    public async Task<PollResponse?> GetPollData(string roomId, string playerId)
    {
        var room = await _db.GetRoomById(roomId);
        if (room == null) return null;

        await _db.UpdateLastSeen(playerId);

        var players = await _db.GetPlayersByRoom(roomId);
        var chains = await _db.GetChainsByRoom(roomId);

        int currentRound = chains.Count > 0 ? chains[0].CurrentRound : 0;
        string? roundType = null;
        AssignmentDto? assignment = null;
        bool allSubmitted = false;
        bool hasSubmitted = false;

        if (room.Status == "ACTIVE" && chains.Count > 0)
        {
            roundType = GetRoundType(currentRound);

            // Find this player's assignment
            int playerIndex = players.FindIndex(p => p.Id == playerId);
            if (playerIndex >= 0)
            {
                int n = players.Count;
                // R0+R1: own chain (write word, then draw it). R≥2: rotate so every chain passes through all players.
                int chainOwnerIndex = currentRound <= 1
                    ? playerIndex
                    : (playerIndex + (currentRound - 1)) % n;
                var assignedChain = chains.FirstOrDefault(c => c.OriginPlayerId == players[chainOwnerIndex].Id);

                if (assignedChain != null)
                {
                    string? content = null;
                    if (currentRound > 0)
                    {
                        var entries = await _db.GetEntriesByChainId(assignedChain.Id);
                        var prevEntry = entries.FirstOrDefault(e => e.RoundNumber == currentRound - 1);
                        content = prevEntry?.Content;

                        // For GUESS rounds, the previous entry is a drawing — generate a readable URL
                        if (roundType == "GUESS" && content != null)
                        {
                            content = _blob.GetSasUrl(content, TimeSpan.FromHours(1));
                        }
                    }
                    assignment = new AssignmentDto(assignedChain.Id, content);
                }

                hasSubmitted = await _db.HasPlayerSubmittedForRound(roomId, playerId, currentRound);
            }

            int submittedCount = await _db.CountEntriesForRound(roomId, currentRound);
            allSubmitted = submittedCount >= room.NumPlayers;

            // Server-side timeout: auto-submit for inactive players
            if (!allSubmitted && room.RoundStartedAt.HasValue)
            {
                int timeoutSeconds = roundType == "DRAW" ? room.DrawTimer + 5 : room.GuessTimer + 5;
                if ((DateTime.UtcNow - room.RoundStartedAt.Value).TotalSeconds > timeoutSeconds)
                {
                    foreach (var p in players)
                    {
                        bool isInactive = (DateTime.UtcNow - p.LastSeenAt).TotalSeconds > 30;
                        if (!isInactive) continue;

                        bool pSubmitted = await _db.HasPlayerSubmittedForRound(roomId, p.Id, currentRound);
                        if (pSubmitted) continue;

                        // Find this player's assigned chain
                        int pIndex = players.FindIndex(pl => pl.Id == p.Id);
                        int n = players.Count;
                        int chainOwnerIndex = currentRound <= 1
                            ? pIndex
                            : (pIndex + (currentRound - 1)) % n;
                        var pChain = chains.FirstOrDefault(c => c.OriginPlayerId == players[chainOwnerIndex].Id);
                        if (pChain == null) continue;

                        string autoContent = roundType switch
                        {
                            "WORD" => "(intet ord)",
                            "DRAW" => ChainEntry.MissingDrawing,
                            _ => "(intet gæt)"
                        };

                        var entry = new ChainEntry
                        {
                            Id = Guid.NewGuid().ToString("N"),
                            ChainId = pChain.Id,
                            RoundNumber = currentRound,
                            PlayerId = p.Id,
                            Type = roundType ?? "GUESS",
                            Content = autoContent,
                            SubmittedAt = DateTime.UtcNow
                        };
                        await _db.AddChainEntry(entry);
                    }

                    // Check if round should advance after auto-submits
                    submittedCount = await _db.CountEntriesForRound(roomId, currentRound);
                    if (submittedCount >= room.NumPlayers)
                    {
                        await _db.CompleteRound(roomId, currentRound, isLastRound: currentRound >= room.NumPlayers);
                        room = (await _db.GetRoomById(roomId))!;
                        allSubmitted = true;
                    }
                }
            }
        }

        // Batch query: get all submitted player IDs for current round in one query
        var submittedPlayerIds = room.Status == "ACTIVE"
            ? await _db.GetSubmittedPlayerIdsForRound(roomId, currentRound)
            : new HashSet<string>();

        var playerDtos = new List<PlayerDto>();
        foreach (var p in players)
        {
            bool pSubmitted = submittedPlayerIds.Contains(p.Id);
            bool isActive = (DateTime.UtcNow - p.LastSeenAt).TotalSeconds < 30;
            playerDtos.Add(new PlayerDto(p.Id, p.Name, pSubmitted, isActive));
        }

        return new PollResponse(
            room.Status,
            currentRound,
            players.Count + 1,
            roundType,
            playerDtos,
            assignment,
            allSubmitted,
            hasSubmitted,
            room.DrawTimer,
            room.GuessTimer,
            room.NextRoomCode,
            room.WordPackId,
            players.Count,
            room.MinPlayers,
            room.MaxPlayers,
            room.RevealStep,
            CanAdvanceReveal(room, players, playerId),
            // The list can be a few seconds old, so look the player up before saying that they are gone
            Removed: !players.Any(p => p.Id == playerId) && await _db.GetPlayerById(playerId) == null
        );
    }

    public async Task<bool> Submit(string roomId, string playerId, string chainId, int round, string type, string content)
    {
        var room = await _db.GetRoomById(roomId);
        if (room == null || room.Status != "ACTIVE")
            return false;

        // Check if already submitted
        if (await _db.HasPlayerSubmittedForRound(roomId, playerId, round))
            return false;

        var entry = new ChainEntry
        {
            Id = Guid.NewGuid().ToString("N"),
            ChainId = chainId,
            RoundNumber = round,
            PlayerId = playerId,
            Type = type,
            Content = content,
            SubmittedAt = DateTime.UtcNow
        };

        if (!await _db.AddChainEntry(entry))
            return false;

        // Check if all players submitted
        int submittedCount = await _db.CountEntriesForRound(roomId, round);
        if (submittedCount >= room.NumPlayers)
            await _db.CompleteRound(roomId, round, isLastRound: round >= room.NumPlayers);

        return true;
    }

    public async Task<(Room Room, Player Player)?> RejoinRoom(string code, string playerId)
    {
        var room = await _db.GetRoomByCode(code);
        if (room == null || room.Status == "DONE")
            return null;

        var player = await _db.GetPlayerById(playerId);
        if (player == null || player.RoomId != room.Id)
            return null;

        await _db.UpdateLastSeen(playerId);
        return (room, player);
    }

    public async Task<RevealResponse?> GetRevealData(string roomId)
    {
        var room = await _db.GetRoomById(roomId);
        if (room == null) return null;

        var players = await _db.GetPlayersByRoom(roomId);
        // Everyone must see the chains in the same order, since they share one position
        var chains = (await _db.GetChainsByRoom(roomId)).OrderBy(c => players.FindIndex(p => p.Id == c.OriginPlayerId));
        var playerMap = players.ToDictionary(p => p.Id, p => p.Name);

        var chainReveals = new List<ChainRevealDto>();
        foreach (var chain in chains)
        {
            var entries = await _db.GetEntriesByChainId(chain.Id);
            var entryDtos = entries.Select(e => new ChainEntryRevealDto(
                e.RoundNumber,
                e.Type,
                e.Type == "DRAW" ? _blob.GetSasUrl(e.Content, TimeSpan.FromHours(1)) : e.Content,
                playerMap.GetValueOrDefault(e.PlayerId, "???")
            )).ToList();

            var originName = playerMap.GetValueOrDefault(chain.OriginPlayerId, "???");
            chainReveals.Add(new ChainRevealDto(originName, entryDtos));
        }

        return new RevealResponse(chainReveals);
    }

    public async Task<(int Step, string? Error)> AdvanceReveal(string roomId, string playerId, int step)
    {
        var room = await _db.GetRoomById(roomId);
        if (room == null || (room.Status != "REVEAL" && room.Status != "DONE"))
            return (0, "Afsløringen er ikke i gang.");

        var players = await _db.GetPlayersByRoom(roomId);
        if (!players.Any(p => p.Id == playerId))
            return (0, "Du er ikke med i dette rum.");

        if (!CanAdvanceReveal(room, players, playerId))
            return (0, "Kun værten kan bladre lige nu.");

        await _db.UpdateLastSeen(playerId);

        if (step < await _db.CountEntriesByRoom(roomId) && await _db.AdvanceReveal(roomId, step))
            return (step + 1, null);

        // Someone else was first, so the player just gets the current position
        return ((await _db.GetRoomById(roomId))!.RevealStep, null);
    }

    // The host turns the cards, but the others take over if the host is gone
    private bool CanAdvanceReveal(Room room, List<Player> players, string playerId)
    {
        if (!players.Any(p => p.Id == playerId)) return false;
        if (room.HostId == playerId) return true;

        var host = players.FirstOrDefault(p => p.Id == room.HostId);
        return host == null || (DateTime.UtcNow - _db.GetLastSeen(host)).TotalSeconds > 30;
    }

    // Static because each request has its own GameService
    private static readonly SemaphoreSlim PlayAgainLock = new(1, 1);

    /// <summary>
    /// Creates the room for the next game. Repeated calls give the same room, so the group is not split
    /// when the host tries again.
    /// </summary>
    public async Task<(Room NewRoom, Player NewHostPlayer)?> PlayAgain(string oldRoomId, string playerId)
    {
        var oldRoom = await _db.GetRoomById(oldRoomId);
        if (oldRoom == null || oldRoom.HostId != playerId)
            return null;

        if (oldRoom.Status != "REVEAL" && oldRoom.Status != "DONE")
            return null;

        // The others are moved to the new room, so they must have seen every chain first
        if (oldRoom.RevealStep < await _db.CountEntriesByRoom(oldRoomId))
            return null;

        // Get host player name
        var hostPlayer = await _db.GetPlayerById(playerId);
        if (hostPlayer == null) return null;

        await PlayAgainLock.WaitAsync();
        try
        {
            // Read by code, since GetRoomById can return a cached room from before the next one was created
            var nextRoomCode = (await _db.GetRoomByCode(oldRoom.Code))?.NextRoomCode;
            if (nextRoomCode != null)
            {
                var nextRoom = await _db.GetRoomByCode(nextRoomCode);
                var nextHost = nextRoom == null ? null : await _db.GetPlayerById(nextRoom.HostId);
                return nextHost == null ? null : (nextRoom!, nextHost);
            }

            // Create new room
            var (newRoom, newHostPlayer) = await CreateRoom(hostPlayer.Name);

            // Link old room to new room and mark done
            await _db.UpdateNextRoomCode(oldRoomId, newRoom.Code);
            if (oldRoom.Status != "DONE")
                await _db.UpdateRoomStatus(oldRoomId, "DONE");

            return (newRoom, newHostPlayer);
        }
        finally
        {
            PlayAgainLock.Release();
        }
    }

    public async Task<RoomStateResponse?> GetRoomState(string code)
    {
        var room = await _db.GetRoomByCode(code);
        if (room == null) return null;

        var players = await _db.GetPlayersByRoom(room.Id);
        var playerDtos = players.Select(p => new PlayerDto(
            p.Id, p.Name, false,
            (DateTime.UtcNow - p.LastSeenAt).TotalSeconds < 30
        )).ToList();

        return new RoomStateResponse(room.Id, room.Code, room.Status, room.HostId, playerDtos);
    }

    private static string GetRoundType(int round)
    {
        if (round == 0) return "WORD";
        return round % 2 == 1 ? "DRAW" : "GUESS";
    }

    private async Task<string> GenerateUniqueCode()
    {
        var random = Random.Shared;
        string code;
        do
        {
            code = new string(Enumerable.Range(0, 6).Select(_ => CodeChars[random.Next(CodeChars.Length)]).ToArray());
        } while (!await _db.IsCodeUnique(code));
        return code;
    }
}
