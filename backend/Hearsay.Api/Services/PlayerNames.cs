namespace Hearsay.Api.Services;

public static class PlayerNames
{
    // The same limit as the name fields in the frontend
    public const int MaxLength = 20;

    /// <summary>Returns the name, or for example "Emil 2" if it is taken. Upper and lower case count as the same.</summary>
    public static string MakeUnique(string name, IReadOnlyCollection<string> taken)
    {
        var unique = name;
        for (var number = 2; taken.Contains(unique, StringComparer.OrdinalIgnoreCase); number++)
        {
            var suffix = $" {number}";
            unique = Shorten(name, MaxLength - suffix.Length) + suffix;
        }
        return unique;
    }

    // An emoji can take up several characters and must not be cut in half
    private static string Shorten(string name, int maxLength)
    {
        if (name.Length <= maxLength) return name;

        var length = 0;
        while (length < name.Length)
        {
            var next = System.Globalization.StringInfo.GetNextTextElementLength(name, length);
            if (length + next > maxLength) break;
            length += next;
        }
        return name[..length].TrimEnd();
    }
}
