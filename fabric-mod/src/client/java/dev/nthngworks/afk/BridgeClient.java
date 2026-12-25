package dev.nthngworks.afk;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.concurrent.CompletableFuture;

final class BridgeClient {
    static final String ORIGIN = "https://afk.nthngworks.dev";
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER).build();
    String token = "";

    CompletableFuture<JsonObject> request(String path, JsonObject payload, boolean authenticated) {
        var builder = HttpRequest.newBuilder(URI.create(ORIGIN + "/api/mod/" + path))
                .timeout(Duration.ofSeconds(path.equals("inventory") ? 25 : 5)).header("Accept", "application/json");
        if (authenticated) builder.header("Authorization", "Bearer " + token);
        if (payload == null) builder.GET();
        else builder.header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(payload.toString()));
        return http.sendAsync(builder.build(), HttpResponse.BodyHandlers.ofString())
                .thenApply(response -> {
                    // Never include response bodies or credentials in exception logs.
                    if (response.body().length() > 262144) throw new IllegalStateException("Controller response is too large.");
                    JsonObject data;
                    try { data = JsonParser.parseString(response.body()).getAsJsonObject(); }
                    catch (RuntimeException e) { throw new IllegalStateException("Controller API is unavailable. The server bridge may need deploying."); }
                    if (response.statusCode() < 200 || response.statusCode() >= 300)
                        throw new IllegalStateException(data.has("error") ? data.get("error").getAsString() : "Controller request failed.");
                    return data;
                });
    }
}
