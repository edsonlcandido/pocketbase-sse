using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.JSInterop;

namespace PocketBaseSse.Client.Services;

public sealed class PocketBaseAuthService(HttpClient httpClient, IJSRuntime jsRuntime)
{
    private const string CollectionName = "users";
    private const string SessionStorageKey = "pocketbase.auth";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private bool _initialized;

    public PocketBaseAuthResponse? Session { get; private set; }
    public bool IsAuthenticated => Session is not null;

    public event Action? AuthenticationStateChanged;

    public async Task InitializeAsync()
    {
        if (_initialized)
        {
            return;
        }

        var storedSession = await jsRuntime.InvokeAsync<string?>("sessionStorage.getItem", SessionStorageKey);
        if (string.IsNullOrWhiteSpace(storedSession))
        {
            _initialized = true;
            return;
        }

        PocketBaseAuthResponse? cachedSession;
        try
        {
            cachedSession = JsonSerializer.Deserialize<PocketBaseAuthResponse>(storedSession, JsonOptions);
        }
        catch (JsonException)
        {
            await ClearSessionAsync();
            _initialized = true;
            return;
        }

        if (cachedSession is null || string.IsNullOrWhiteSpace(cachedSession.Token))
        {
            await ClearSessionAsync();
            _initialized = true;
            return;
        }

        using var request = new HttpRequestMessage(
            HttpMethod.Post,
            $"api/collections/{CollectionName}/auth-refresh");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", cachedSession.Token);

        using var response = await httpClient.SendAsync(request);
        if (response.StatusCode is HttpStatusCode.BadRequest or HttpStatusCode.Unauthorized)
        {
            await ClearSessionAsync();
            _initialized = true;
            return;
        }

        await EnsureSuccessAsync(response);
        var refreshedSession = await ReadAuthResponseAsync(response);
        await SaveSessionAsync(refreshedSession);
        _initialized = true;
    }

    public async Task LoginAsync(string email, string password)
    {
        using var response = await httpClient.PostAsJsonAsync(
            $"api/collections/{CollectionName}/auth-with-password",
            new { identity = email, password });

        await EnsureSuccessAsync(response);
        await SaveSessionAsync(await ReadAuthResponseAsync(response));
    }

    public async Task RegisterAsync(string name, string email, string password)
    {
        using var response = await httpClient.PostAsJsonAsync(
            $"api/collections/{CollectionName}/records",
            new
            {
                name,
                email,
                password,
                passwordConfirm = password
            });

        await EnsureSuccessAsync(response);
        await LoginAsync(email, password);
    }

    public async Task LogoutAsync()
    {
        await jsRuntime.InvokeVoidAsync("sessionStorage.removeItem", SessionStorageKey);
        Session = null;
        AuthenticationStateChanged?.Invoke();
    }

    private async Task SaveSessionAsync(PocketBaseAuthResponse session)
    {
        await jsRuntime.InvokeVoidAsync(
            "sessionStorage.setItem",
            SessionStorageKey,
            JsonSerializer.Serialize(session, JsonOptions));

        Session = session;
        _initialized = true;
        AuthenticationStateChanged?.Invoke();
    }

    private async Task ClearSessionAsync()
    {
        await jsRuntime.InvokeVoidAsync("sessionStorage.removeItem", SessionStorageKey);
        Session = null;
        AuthenticationStateChanged?.Invoke();
    }

    private static async Task<PocketBaseAuthResponse> ReadAuthResponseAsync(HttpResponseMessage response)
    {
        return await response.Content.ReadFromJsonAsync<PocketBaseAuthResponse>()
            ?? throw new InvalidOperationException("O PocketBase retornou uma resposta de autenticação vazia.");
    }

    internal static async Task EnsureSuccessAsync(HttpResponseMessage response)
    {
        if (response.IsSuccessStatusCode)
        {
            return;
        }

        var message = await ReadErrorMessageAsync(response);
        throw new PocketBaseApiException(response.StatusCode, message);
    }

    private static async Task<string> ReadErrorMessageAsync(HttpResponseMessage response)
    {
        var body = await response.Content.ReadAsStringAsync();
        if (!string.IsNullOrWhiteSpace(body))
        {
            try
            {
                using var document = JsonDocument.Parse(body);
                var root = document.RootElement;
                if (root.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.Object)
                {
                    var fieldMessages = data.EnumerateObject()
                        .Select(field => field.Value.ValueKind == JsonValueKind.Object
                            && field.Value.TryGetProperty("message", out var fieldMessage)
                            ? $"{field.Name}: {fieldMessage.GetString()}"
                            : null)
                        .Where(message => !string.IsNullOrWhiteSpace(message));

                    var details = string.Join(" ", fieldMessages);
                    if (!string.IsNullOrWhiteSpace(details))
                    {
                        return details;
                    }
                }

                if (root.TryGetProperty("message", out var messageElement)
                    && messageElement.ValueKind == JsonValueKind.String
                    && !string.IsNullOrWhiteSpace(messageElement.GetString()))
                {
                    var message = messageElement.GetString()!;
                    return message == "Failed to authenticate."
                        ? "Email ou senha inválidos."
                        : message;
                }
            }
            catch (JsonException)
            {
            }
        }

        return $"O PocketBase retornou um erro (HTTP {(int)response.StatusCode}).";
    }
}

public sealed record PocketBaseAuthResponse(
    [property: JsonPropertyName("token")] string Token,
    [property: JsonPropertyName("record")] PocketBaseUser Record);

public sealed record PocketBaseUser(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("email")] string Email,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("verified")] bool Verified);

public sealed class PocketBaseApiException(HttpStatusCode statusCode, string message) : Exception(message)
{
    public HttpStatusCode StatusCode { get; } = statusCode;
}
