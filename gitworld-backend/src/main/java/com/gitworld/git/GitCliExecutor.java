package com.gitworld.git;

import com.gitworld.api.dto.GitDtos.GitCommandResult;
import com.gitworld.config.SettingsService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

/**
 * Executes native git CLI commands in a repository directory so user SSH agents,
 * credential helpers, and git hooks work seamlessly, with cancellation support.
 */
@Component
public class GitCliExecutor {

    private static final long DEFAULT_TIMEOUT_SECONDS = 120;
    private final Map<String, Process> activeProcesses = new ConcurrentHashMap<>();
    private final SettingsService settingsService;

    public GitCliExecutor() {
        this.settingsService = null;
    }

    @Autowired
    public GitCliExecutor(SettingsService settingsService) {
        this.settingsService = settingsService;
    }

    public GitCommandResult run(Path repoDir, String... args) {
        return runTracked(null, repoDir, args);
    }

    public GitCommandResult runTracked(String repoId, Path repoDir, String... args) {
        List<String> cmd = new ArrayList<>();
        cmd.add("git");

        String githubToken = settingsService != null ? settingsService.getGithubToken() : "";
        boolean hasToken = githubToken != null && !githubToken.isBlank();
        if (hasToken && args.length > 0 && isNetworkCommand(args[0])) {
            cmd.add("-c");
            cmd.add("credential.helper=!f() { echo username=x-access-token; echo password=$GITWORLD_OAUTH_TOKEN; }; f");
        }

        for (String arg : args) {
            cmd.add(arg);
        }

        ProcessBuilder pb = new ProcessBuilder(cmd);
        pb.directory(repoDir.toFile());
        pb.environment().put("GIT_TERMINAL_PROMPT", "0");
        pb.environment().put("GIT_EDITOR", "true");
        if (hasToken) {
            pb.environment().put("GITWORLD_OAUTH_TOKEN", githubToken);
        }

        if (settingsService != null) {
            String sshKey = settingsService.getSshKeyPath();
            if (sshKey != null && !sshKey.isBlank()) {
                String normalized = sshKey.replace('\\', '/').replace("\"", "\\\"");
                pb.environment().put("GIT_SSH_COMMAND", "ssh -i \"" + normalized + "\" -o IdentitiesOnly=yes");
            }
        }

        try {
            Process process = pb.start();
            if (repoId != null) {
                activeProcesses.put(repoId, process);
            }
            StringBuilder stdout = new StringBuilder();
            StringBuilder stderr = new StringBuilder();

            Thread outThread = Thread.startVirtualThread(() -> readStream(process.getInputStream(), stdout));
            Thread errThread = Thread.startVirtualThread(() -> readStream(process.getErrorStream(), stderr));

            boolean finished = process.waitFor(DEFAULT_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            if (!finished) {
                process.destroyForcibly();
                return new GitCommandResult(false, stdout.toString(), "Git command timed out", -1);
            }

            outThread.join(2000);
            errThread.join(2000);
            int exitCode = process.exitValue();
            return new GitCommandResult(exitCode == 0, stdout.toString().trim(), stderr.toString().trim(), exitCode);
        } catch (IOException | InterruptedException e) {
            if (e instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            return new GitCommandResult(false, "", e.getMessage(), -1);
        } finally {
            if (repoId != null) {
                activeProcesses.remove(repoId);
            }
        }
    }

    public boolean cancel(String repoId) {
        Process process = activeProcesses.remove(repoId);
        if (process != null && process.isAlive()) {
            process.destroyForcibly();
            return true;
        }
        return false;
    }

    private boolean isNetworkCommand(String subcommand) {
        return switch (subcommand) {
            case "fetch", "pull", "push", "clone", "ls-remote", "submodule" -> true;
            default -> false;
        };
    }

    private void readStream(java.io.InputStream stream, StringBuilder target) {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (!target.isEmpty()) {
                    target.append('\n');
                }
                target.append(line);
            }
        } catch (IOException ignored) {
        }
    }
}
