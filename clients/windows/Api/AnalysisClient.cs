using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using SlotIntel.Windows.Models;

namespace SlotIntel.Windows.Api;

public sealed class AnalysisClient : IDisposable
{
    public static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    private readonly HttpClient _http;
    private readonly bool _ownsHttpClient;

    public string BaseUrl { get; }

    public AnalysisClient(string baseUrl = "http://127.0.0.1:3456", HttpClient? httpClient = null)
    {
        BaseUrl = baseUrl.TrimEnd('/');
        if (httpClient is not null)
        {
            _http = httpClient;
            _ownsHttpClient = false;
        }
        else
        {
            _http = new HttpClient
            {
                Timeout = TimeSpan.FromSeconds(15)
            };
            _ownsHttpClient = true;
        }
    }

    public async Task<bool> CheckHealthAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            using var response = await _http.GetAsync($"{BaseUrl}/api/health", cancellationToken).ConfigureAwait(false);
            return response.IsSuccessStatusCode;
        }
        catch
        {
            return false;
        }
    }

    public async Task<SessionAnalysisResponse?> CreateOrResumeSessionAsync(
        SessionCreateRequest request,
        CancellationToken cancellationToken = default)
    {
        var json = JsonSerializer.Serialize(request, JsonOptions);
        using var content = new StringContent(json, Encoding.UTF8, "application/json");
        using var response = await _http.PostAsync($"{BaseUrl}/api/sessions", content, cancellationToken).ConfigureAwait(false);
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
        return JsonSerializer.Deserialize<SessionAnalysisResponse>(body, JsonOptions);
    }

    public async Task<SessionAnalysisResponse?> GetSessionAnalysisAsync(
        string sessionId,
        CancellationToken cancellationToken = default)
    {
        var encoded = Uri.EscapeDataString(sessionId);
        using var response = await _http.GetAsync($"{BaseUrl}/api/sessions/{encoded}/analysis", cancellationToken).ConfigureAwait(false);
        if (!response.IsSuccessStatusCode)
        {
            return null;
        }

        var body = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
        return JsonSerializer.Deserialize<SessionAnalysisResponse>(body, JsonOptions);
    }

    public async Task<VisionFrameResponse?> SendVisionFrameAsync(
        VisionFrameRequest request,
        CancellationToken cancellationToken = default)
    {
        var json = JsonSerializer.Serialize(request, JsonOptions);
        using var content = new StringContent(json, Encoding.UTF8, "application/json");
        using var response = await _http.PostAsync($"{BaseUrl}/api/vision/frame", content, cancellationToken).ConfigureAwait(false);
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
        return JsonSerializer.Deserialize<VisionFrameResponse>(body, JsonOptions);
    }

    public async Task StreamEventsAsync(
        string? sessionId,
        Action<SseEvent> onEvent,
        Action<string>? onError,
        CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            try
            {
                var query = string.IsNullOrWhiteSpace(sessionId)
                    ? string.Empty
                    : $"?sessionId={Uri.EscapeDataString(sessionId)}";
                using var req = new HttpRequestMessage(HttpMethod.Get, $"{BaseUrl}/api/stream{query}");
                req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/event-stream"));

                using var streamClient = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
                using var response = await streamClient.SendAsync(
                    req,
                    HttpCompletionOption.ResponseHeadersRead,
                    cancellationToken).ConfigureAwait(false);
                response.EnsureSuccessStatusCode();

                await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false);
                using var reader = new StreamReader(stream, Encoding.UTF8);

                string currentEvent = "message";
                var dataBuilder = new StringBuilder();

                while (!cancellationToken.IsCancellationRequested)
                {
                    var line = await reader.ReadLineAsync().ConfigureAwait(false);
                    if (line is null)
                    {
                        break;
                    }

                    if (line.Length == 0)
                    {
                        if (dataBuilder.Length > 0)
                        {
                            var payload = dataBuilder.ToString().TrimEnd('\n');
                            onEvent(new SseEvent(currentEvent, payload, DateTimeOffset.UtcNow));
                            dataBuilder.Clear();
                            currentEvent = "message";
                        }

                        continue;
                    }

                    if (line.StartsWith(':'))
                    {
                        continue;
                    }

                    if (line.StartsWith("event:", StringComparison.OrdinalIgnoreCase))
                    {
                        currentEvent = line.Substring(6).Trim();
                    }
                    else if (line.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
                    {
                        dataBuilder.Append(line.Substring(5).TrimStart());
                        dataBuilder.Append('\n');
                    }
                }
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                onError?.Invoke($"SSE stream error: {ex.Message}");
            }

            try
            {
                await Task.Delay(TimeSpan.FromSeconds(2), cancellationToken).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }

    public static AnalysisSnapshotDto? TryParseSnapshotFromSse(SseEvent sseEvent)
    {
        if (string.IsNullOrWhiteSpace(sseEvent.Data))
        {
            return null;
        }

        try
        {
            using var doc = JsonDocument.Parse(sseEvent.Data);
            var root = doc.RootElement;

            if (root.TryGetProperty("analysis", out var analysisEl))
            {
                return JsonSerializer.Deserialize<AnalysisSnapshotDto>(analysisEl.GetRawText(), JsonOptions);
            }

            if (root.TryGetProperty("recommendation", out _) ||
                root.TryGetProperty("simpleDecision", out _) ||
                root.TryGetProperty("roadmap", out _) ||
                root.TryGetProperty("nextHandForecast", out _) ||
                root.TryGetProperty("evComparison", out _) ||
                root.TryGetProperty("geminiAdvisor", out _))
            {
                return JsonSerializer.Deserialize<AnalysisSnapshotDto>(sseEvent.Data, JsonOptions);
            }

            if (string.Equals(sseEvent.EventName, "recommendation", StringComparison.OrdinalIgnoreCase))
            {
                var rec = JsonSerializer.Deserialize<RecommendationDto>(sseEvent.Data, JsonOptions);
                return rec is not null ? new AnalysisSnapshotDto { Recommendation = rec } : null;
            }

            return null;
        }
        catch
        {
            return null;
        }
    }

    public void Dispose()
    {
        if (_ownsHttpClient)
        {
            _http.Dispose();
        }
    }
}
