using Microsoft.AspNetCore.Hosting;

namespace Hearsay.Api.Tests;

public class BackendPortTests
{
    [Theory]
    [InlineData("abc")]
    [InlineData(" ")]
    [InlineData("0")]
    [InlineData("-1")]
    [InlineData("70000")]
    public void InvalidPort_StopsTheStartup(string port)
    {
        using var factory = new TestWebApplicationFactory();
        using var withPort = factory.WithWebHostBuilder(b => b.UseSetting("BACKEND_PORT", port));

        var error = Assert.Throws<InvalidOperationException>(() => withPort.CreateClient());
        Assert.Contains("BACKEND_PORT", error.Message);
    }

    [Theory]
    [InlineData("")]
    [InlineData("8401")]
    public void EmptyOrValidPort_Starts(string port)
    {
        using var factory = new TestWebApplicationFactory();
        using var withPort = factory.WithWebHostBuilder(b => b.UseSetting("BACKEND_PORT", port));

        withPort.CreateClient();
    }
}
