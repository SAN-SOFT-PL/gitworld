package com.gitworld.api;

import com.gitworld.config.SettingsService;
import com.gitworld.config.SettingsService.AppSettingsDto;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/settings")
public class SettingsController {

    public record ProfileUpdateRequest(String label, String sshKeyPath) {}

    private final SettingsService settingsService;

    public SettingsController(SettingsService settingsService) {
        this.settingsService = settingsService;
    }

    @GetMapping
    public AppSettingsDto getSettings() {
        return settingsService.getSettings();
    }

    @PutMapping
    public AppSettingsDto updateSettings(@RequestBody AppSettingsDto settings) {
        return settingsService.updateGeneralSettings(settings);
    }

    @PostMapping("/profiles")
    public AppSettingsDto createSshProfile(@RequestBody ProfileUpdateRequest req) {
        return settingsService.saveGithubProfile(null, req.label(), null, "", "", req.sshKeyPath());
    }

    @PutMapping("/profiles/{profileId}")
    public AppSettingsDto updateProfile(@PathVariable String profileId, @RequestBody ProfileUpdateRequest req) {
        return settingsService.updateProfile(profileId, req.label(), req.sshKeyPath());
    }

    @PutMapping("/profiles/{profileId}/activate")
    public AppSettingsDto activateProfile(@PathVariable String profileId) {
        return settingsService.activateProfile(profileId);
    }

    @DeleteMapping("/profiles/{profileId}")
    public AppSettingsDto deleteProfile(@PathVariable String profileId) {
        return settingsService.deleteProfile(profileId);
    }
}
