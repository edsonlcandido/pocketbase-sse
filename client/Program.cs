using Microsoft.AspNetCore.Components.Web;
using Microsoft.AspNetCore.Components.WebAssembly.Hosting;
using PocketBaseSse.Client;
using PocketBaseSse.Client.Services;

var builder = WebAssemblyHostBuilder.CreateDefault(args);
builder.RootComponents.Add<App>("#app");
builder.RootComponents.Add<HeadOutlet>("head::after");

var pocketBaseUrl = builder.Configuration["PocketBase:BaseUrl"];
var apiBaseAddress = string.IsNullOrWhiteSpace(pocketBaseUrl)
    ? builder.HostEnvironment.BaseAddress
    : pocketBaseUrl;

builder.Services.AddScoped(_ => new HttpClient { BaseAddress = new Uri(apiBaseAddress) });
builder.Services.AddScoped<PocketBaseAuthService>();
builder.Services.AddScoped<PocketBaseMessagesService>();

await builder.Build().RunAsync();
