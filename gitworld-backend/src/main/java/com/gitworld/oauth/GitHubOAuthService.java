package com.gitworld.oauth;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gitworld.config.SettingsService;
import com.gitworld.config.SettingsService.AppSettingsDto;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.OutputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

@Service
public class GitHubOAuthService {

    private static final Logger log = LoggerFactory.getLogger(GitHubOAuthService.class);

    public record DeviceFlowStartResponse(
            String deviceCode,
            String userCode,
            String verificationUri,
            int expiresIn,
            int interval
    ) {}

    public record DeviceFlowPollResponse(
            String status,
            String error,
            Integer interval,
            AppSettingsDto settings
    ) {}

    private final ObjectMapper objectMapper;
    private final SettingsService settingsService;
    private final HttpClient httpClient;
    private final String defaultClientId;

    public GitHubOAuthService(
            ObjectMapper objectMapper,
            SettingsService settingsService,
            @Value("${gitworld.github.client-id:}") String defaultClientId
    ) {
        this.objectMapper = objectMapper;
        this.settingsService = settingsService;
        this.defaultClientId = defaultClientId == null ? "" : defaultClientId.trim();
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(15))
                .build();
    }

    public DeviceFlowStartResponse startDeviceFlow(String clientId) throws Exception {
        String id = resolveClientId(clientId);
        if (id.isBlank()) {
            throw new IllegalArgumentException("GitHub OAuth Client ID is not configured");
        }

        String body = "client_id=" + encode(id) + "&scope=" + encode("repo workflow read:user");
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create("https://github.com/login/device/code"))
                .header("Accept", "application/json")
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();

        HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
        JsonNode json = objectMapper.readTree(res.body());
        if (json.has("error")) {
            throw new IllegalArgumentException(json.path("error_description").asText(json.path("error").asText()));
        }

        return new DeviceFlowStartResponse(
                json.path("device_code").asText(),
                json.path("user_code").asText(),
                json.path("verification_uri").asText("https://github.com/login/device"),
                json.path("expires_in").asInt(900),
                json.path("interval").asInt(5)
        );
    }

    public DeviceFlowPollResponse pollDeviceFlow(String clientId, String deviceCode, String profileId, String label) throws Exception {
        String id = resolveClientId(clientId);
        String body = "client_id=" + encode(id)
                + "&device_code=" + encode(deviceCode)
                + "&grant_type=" + encode("urn:ietf:params:oauth:grant-type:device_code");

        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create("https://github.com/login/oauth/access_token"))
                .header("Accept", "application/json")
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();

        HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
        JsonNode json = objectMapper.readTree(res.body());

        if (json.has("access_token")) {
            String token = json.path("access_token").asText();
            String login = fetchGithubUsername(token);
            AppSettingsDto updated = settingsService.saveGithubProfile(profileId, label, id, login, token, null);
            log.info("GitHub OAuth device flow connected user={}", login);
            return new DeviceFlowPollResponse("SUCCESS", null, null, updated);
        }

        String error = json.path("error").asText();
        if ("authorization_pending".equals(error)) {
            return new DeviceFlowPollResponse("PENDING", null, null, null);
        }
        if ("slow_down".equals(error)) {
            int nextInterval = json.path("interval").asInt(10);
            log.debug("GitHub OAuth slow_down, next interval={}s", nextInterval);
            return new DeviceFlowPollResponse("PENDING", null, nextInterval, null);
        }

        String desc = json.path("error_description").asText(error);
        log.warn("GitHub OAuth device flow error={}: {}", error, desc);
        return new DeviceFlowPollResponse(
                "ERROR",
                desc,
                null,
                null
        );
    }

    public boolean syncTokenToSystemGit(String profileId) {
        String token = profileId != null && !profileId.isBlank()
                ? settingsService.findProfile(profileId).map(SettingsService.StoredProfile::githubToken).orElse("")
                : settingsService.getGithubToken();
        if (token == null || token.isBlank()) {
            return false;
        }
        try {
            ProcessBuilder pb = new ProcessBuilder("git", "credential", "approve");
            pb.environment().put("GIT_TERMINAL_PROMPT", "0");
            Process p = pb.start();
            try (OutputStream os = p.getOutputStream()) {
                String payload = "protocol=https\nhost=github.com\nusername=x-access-token\npassword=" + token + "\n\n";
                os.write(payload.getBytes(StandardCharsets.UTF_8));
                os.flush();
            }
            return p.waitFor() == 0;
        } catch (Exception e) {
            return false;
        }
    }

    private String fetchGithubUsername(String token) {
        try {
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://api.github.com/user"))
                    .header("Accept", "application/vnd.github+json")
                    .header("Authorization", "Bearer " + token)
                    .GET()
                    .build();
            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            JsonNode json = objectMapper.readTree(res.body());
            return json.path("login").asText("github-user");
        } catch (Exception e) {
            return "github-user";
        }
    }

    private String resolveClientId(String clientId) {
        if (clientId != null && !clientId.isBlank()) {
            return clientId.trim();
        }
        String fromSettings = settingsService.getGithubClientId();
        if (fromSettings != null && !fromSettings.isBlank()) {
            return fromSettings.trim();
        }
        return defaultClientId;
    }

    private String encode(String v) {
        return URLEncoder.encode(v == null ? "" : v, StandardCharsets.UTF_8);
    }
}
