package com.gitworld.git;

import com.gitworld.api.dto.GitDtos.GitCommandResult;
import com.gitworld.config.SettingsService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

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

    public GitCommandResult runWithStdin(Path repoDir, String stdinText, String... args) {
        List<String> cmd = new ArrayList<>();
        cmd.add("git");
        for (String arg : args) {
            cmd.add(arg);
        }
        ProcessBuilder pb = new ProcessBuilder(cmd);
        pb.directory(repoDir.toFile());
        pb.environment().put("GIT_TERMINAL_PROMPT", "0");
        pb.environment().put("GIT_EDITOR", "true");
        try {
            Process process = pb.start();
            try (var out = process.getOutputStream()) {
                out.write((stdinText == null ? "" : stdinText).getBytes(StandardCharsets.UTF_8));
                out.flush();
            }
            StringBuilder stdout = new StringBuilder();
            StringBuilder stderr = new StringBuilder();
            Thread outThread = Thread.startVirtualThread(() -> readStream(process.getInputStream(), stdout, null));
            Thread errThread = Thread.startVirtualThread(() -> readStream(process.getErrorStream(), stderr, null));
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
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            return new GitCommandResult(false, "", e.getMessage(), -1);
        }
    }

    public GitCommandResult runTracked(String repoId, Path repoDir, String... args) {
        return runStreaming(repoId, repoDir, DEFAULT_TIMEOUT_SECONDS, null, args);
    }

    public GitCommandResult runStreaming(
            String repoId,
            Path repoDir,
            long timeoutSeconds,
            Consumer<String> lineConsumer,
            String... args
    ) {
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

            Thread outThread = Thread.startVirtualThread(() -> readStream(process.getInputStream(), stdout, lineConsumer));
            Thread errThread = Thread.startVirtualThread(() -> readStream(process.getErrorStream(), stderr, lineConsumer));

            boolean finished = timeoutSeconds <= 0
                    ? waitUnbounded(process)
                    : process.waitFor(timeoutSeconds, TimeUnit.SECONDS);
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

    private boolean waitUnbounded(Process process) throws InterruptedException {
        process.waitFor();
        return true;
    }

    private void readStream(InputStream stream, StringBuilder target, Consumer<String> lineConsumer) {
        try (InputStreamReader reader = new InputStreamReader(stream, StandardCharsets.UTF_8)) {
            StringBuilder lineBuf = new StringBuilder();
            int ch;
            while ((ch = reader.read()) != -1) {
                if (ch == '\r' || ch == '\n') {
                    if (!lineBuf.isEmpty()) {
                        String line = lineBuf.toString();
                        lineBuf.setLength(0);
                        if (!target.isEmpty()) {
                            target.append('\n');
                        }
                        target.append(line);
                        if (lineConsumer != null) {
                            lineConsumer.accept(line);
                        }
                    }
                } else {
                    lineBuf.append((char) ch);
                }
            }
            if (!lineBuf.isEmpty()) {
                String line = lineBuf.toString();
                if (!target.isEmpty()) {
                    target.append('\n');
                }
                target.append(line);
                if (lineConsumer != null) {
                    lineConsumer.accept(line);
                }
            }
        } catch (IOException ignored) {
        }
    }
}
