using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;

namespace PocketBaseSse.Client.Services;

public sealed class PocketBaseMessagesService(HttpClient httpClient, PocketBaseAuthService auth)
{
    public string BaseUrl => httpClient.BaseAddress!.AbsoluteUri;

    public async Task<MessageBatch> LoadAsync(
        ChatMessage? cursor = null, bool newer = false, bool includeCursorTime = false,
        CancellationToken cancellationToken = default)
    {
        var sort = newer ? "created,id" : "-created,-id";
        var url = $"api/collections/messages/records?perPage=50&skipTotal=true&sort={sort}";
        if (cursor is not null)
        {
            var comparison = newer ? ">" : "<";
            var filter = includeCursorTime
                ? $"created >= '{Escape(cursor.Created)}'"
                : $"created {comparison} '{Escape(cursor.Created)}' || "
                    + $"(created = '{Escape(cursor.Created)}' && id {comparison} '{Escape(cursor.Id)}')";
            url += $"&filter={Uri.EscapeDataString(filter)}";
        }

        using var request = CreateRequest(HttpMethod.Get, url);
        using var response = await httpClient.SendAsync(request, cancellationToken);
        await PocketBaseAuthService.EnsureSuccessAsync(response);
        return await response.Content.ReadFromJsonAsync<MessageBatch>(cancellationToken)
            ?? throw new InvalidOperationException("O PocketBase retornou um histórico vazio.");
    }

    public async Task<ChatMessage> SendAsync(string text, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(text) || text.EnumerateRunes().Count() > 2000)
        {
            throw new ArgumentException("Digite uma mensagem de até 2.000 caracteres.", nameof(text));
        }

        using var request = CreateRequest(HttpMethod.Post, "api/collections/messages/records");
        request.Content = JsonContent.Create(new { user = auth.Session!.Record.Id, message = text });
        using var response = await httpClient.SendAsync(request, cancellationToken);
        await PocketBaseAuthService.EnsureSuccessAsync(response);
        return await response.Content.ReadFromJsonAsync<ChatMessage>(cancellationToken)
            ?? throw new InvalidOperationException("O PocketBase retornou uma mensagem vazia.");
    }

    private HttpRequestMessage CreateRequest(HttpMethod method, string url)
    {
        var session = auth.Session
            ?? throw new InvalidOperationException("Entre novamente para acessar as mensagens.");
        var request = new HttpRequestMessage(method, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", session.Token);
        return request;
    }

    private static string Escape(string value) => value.Replace("\\", "\\\\").Replace("'", "\\'");
}

public sealed record ChatMessage(string Id, string User, string Message, string Created);
public sealed record MessageBatch(List<ChatMessage> Items);
public sealed record ChatMessageEvent(string Action, ChatMessage Record);
