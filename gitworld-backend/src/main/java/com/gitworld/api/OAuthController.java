package com.gitworld.api;

import com.gitworld.oauth.GitHubOAuthService;
import com.gitworld.oauth.GitHubOAuthService.DeviceFlowPollResponse;
import com.gitworld.oauth.GitHubOAuthService.DeviceFlowStartResponse;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/oauth/github")
public class OAuthController {

    public record StartRequest(String clientId) {}

    public record PollRequest(String clientId, String deviceCode, String profileId, String label) {}

    private final GitHubOAuthService oauthService;

    public OAuthController(GitHubOAuthService oauthService) {
        this.oauthService = oauthService;
    }

    @PostMapping("/start")
    public DeviceFlowStartResponse start(@RequestBody(required = false) StartRequest req) throws Exception {
        return oauthService.startDeviceFlow(req != null ? req.clientId() : null);
    }

    @PostMapping("/poll")
    public DeviceFlowPollResponse poll(@RequestBody PollRequest req) throws Exception {
        return oauthService.pollDeviceFlow(req.clientId(), req.deviceCode(), req.profileId(), req.label());
    }

    @PostMapping("/sync-system-git")
    public Map<String, Boolean> syncSystemGit(@RequestParam(required = false) String profileId) {
        return Map.of("synced", oauthService.syncTokenToSystemGit(profileId));
    }
}
