namespace Hearsay.Api.Models;

public class Room
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string HostId { get; set; } = "";
    public string Status { get; set; } = "LOBBY";
    public int NumPlayers { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? RoundStartedAt { get; set; }
    public int DrawTimer { get; set; } = 90;
    public int GuessTimer { get; set; } = 30;
    public string? NextRoomCode { get; set; }
    public string? WordPackId { get; set; }
    public bool IsPublic { get; set; } = false;
    public int? MinPlayers { get; set; }
    public int? MaxPlayers { get; set; }
    // Number of cards everyone has moved past in the reveal, counted across all chains
    public int RevealStep { get; set; }
}
