package com.gitworld.git;

import com.gitworld.api.dto.GitDtos.*;
import com.gitworld.workspace.WorkspaceService;
import org.eclipse.jgit.api.Git;
import org.eclipse.jgit.api.Status;
import org.eclipse.jgit.diff.DiffEntry;
import org.eclipse.jgit.diff.DiffFormatter;
import org.eclipse.jgit.lib.BranchTrackingStatus;
import org.eclipse.jgit.lib.Constants;
import org.eclipse.jgit.lib.ObjectId;
import org.eclipse.jgit.lib.Ref;
import org.eclipse.jgit.lib.Repository;
import org.eclipse.jgit.lib.RepositoryBuilder;
import org.eclipse.jgit.lib.StoredConfig;
import org.eclipse.jgit.revwalk.RevCommit;
import org.eclipse.jgit.revwalk.RevObject;
import org.eclipse.jgit.revwalk.RevTag;
import org.eclipse.jgit.revwalk.RevWalk;
import org.eclipse.jgit.treewalk.AbstractTreeIterator;
import org.eclipse.jgit.treewalk.CanonicalTreeParser;
import org.eclipse.jgit.treewalk.EmptyTreeIterator;
import com.gitworld.config.RepoEventsWebSocketHandler;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class GitRepositoryService {

    private enum UndoKind { COMMIT, CHECKOUT, RESET_BRANCH }
    private record UndoStep(String label, UndoKind kind, String beforeRef, String beforeSha, String afterRef, String afterSha) {}
    public record UndoStateDto(boolean canUndo, boolean canRedo, String undoLabel, String redoLabel) {}

    private final WorkspaceService workspaceService;
    private final GraphLayoutBuilder graphLayoutBuilder;
    private final GitCliExecutor cli;
    private final RepoEventsWebSocketHandler eventsHandler;
    private final Map<String, Deque<UndoStep>> undoStacks = new ConcurrentHashMap<>();
    private final Map<String, Deque<UndoStep>> redoStacks = new ConcurrentHashMap<>();

    public GitRepositoryService(
            WorkspaceService workspaceService,
            GraphLayoutBuilder graphLayoutBuilder,
            GitCliExecutor cli
    ) {
        this(workspaceService, graphLayoutBuilder, cli, null);
    }

    @Autowired
    public GitRepositoryService(
            WorkspaceService workspaceService,
            GraphLayoutBuilder graphLayoutBuilder,
            GitCliExecutor cli,
            RepoEventsWebSocketHandler eventsHandler
    ) {
        this.workspaceService = workspaceService;
        this.graphLayoutBuilder = graphLayoutBuilder;
        this.cli = cli;
        this.eventsHandler = eventsHandler;
    }

    public GraphResponseDto getGraph(String repoId, int skip, int limit) throws Exception {
        return getGraph(repoId, skip, limit, "compact");
    }

    public GraphResponseDto getGraph(String repoId, int skip, int limit, String mode) throws Exception {
        Path path = workspaceService.requireRepoPath(repoId);
        try (Repository repo = openRepo(path); Git git = new Git(repo)) {
            Status status = git.status().call();
            int wipCount = status.getUncommittedChanges().size() + status.getUntracked().size();
            boolean fullMode = "full".equalsIgnoreCase(mode);
            return graphLayoutBuilder.buildGraph(repo, skip, limit, wipCount, fullMode);
        }
    }

    public StatusResponseDto getStatus(String repoId) throws Exception {
        Path path = workspaceService.requireRepoPath(repoId);
        try (Repository repo = openRepo(path); Git git = new Git(repo)) {
            Status status = git.status().call();
            String rawBranch = repo.getBranch();
            String branch = (rawBranch != null && rawBranch.matches("[0-9a-f]{40}"))
                    ? "HEAD (" + rawBranch.substring(0, 7) + ")"
                    : rawBranch;
            int ahead = 0;
            int behind = 0;
            if (branch != null) {
                BranchTrackingStatus bts = BranchTrackingStatus.of(repo, branch);
                if (bts != null) {
                    ahead = bts.getAheadCount();
                    behind = bts.getBehindCount();
                }
            }

            List<FileStatusDto> staged = new ArrayList<>();
            status.getAdded().forEach(p -> staged.add(new FileStatusDto(p, null, "ADDED", true)));
            status.getChanged().forEach(p -> staged.add(new FileStatusDto(p, null, "MODIFIED", true)));
            status.getRemoved().forEach(p -> staged.add(new FileStatusDto(p, null, "DELETED", true)));

            List<FileStatusDto> unstaged = new ArrayList<>();
            status.getModified().forEach(p -> unstaged.add(new FileStatusDto(p, null, "MODIFIED", false)));
            status.getMissing().forEach(p -> unstaged.add(new FileStatusDto(p, null, "DELETED", false)));
            status.getUntracked().forEach(p -> unstaged.add(new FileStatusDto(p, null, "UNTRACKED", false)));
            status.getConflicting().forEach(p -> unstaged.add(new FileStatusDto(p, null, "CONFLICT", false)));

            String inProgressOp = detectInProgressOp(repo.getDirectory().toPath());
            if (inProgressOp == null) {
                inProgressOp = mapRepoState(repo.getRepositoryState());
            }
            return new StatusResponseDto(branch, unstaged, staged, ahead, behind, inProgressOp);
        }
    }

    private String mapRepoState(org.eclipse.jgit.lib.RepositoryState state) {
        if (state == null) return null;
        return switch (state) {
            case MERGING, MERGING_RESOLVED -> "MERGE";
            case REBASING, REBASING_REBASING, REBASING_MERGE, REBASING_INTERACTIVE -> "REBASE";
            case CHERRY_PICKING, CHERRY_PICKING_RESOLVED -> "CHERRY_PICK";
            case REVERTING, REVERTING_RESOLVED -> "REVERT";
            default -> null;
        };
    }

    private String detectInProgressOp(Path gitDir) {
        if (Files.exists(gitDir.resolve("MERGE_HEAD"))) return "MERGE";
        if (Files.exists(gitDir.resolve("rebase-merge"))
                || Files.exists(gitDir.resolve("rebase-apply"))
                || Files.exists(gitDir.resolve("REBASE_HEAD"))) return "REBASE";
        if (Files.exists(gitDir.resolve("CHERRY_PICK_HEAD"))) return "CHERRY_PICK";
        if (Files.exists(gitDir.resolve("REVERT_HEAD"))) return "REVERT";
        return null;
    }

    public DiffResponseDto getWorkingDiff(String repoId, String filePath, boolean staged) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        GitCommandResult res = staged
                ? cli.run(repoDir, "diff", "--cached", "--", filePath)
                : cli.run(repoDir, "diff", "--", filePath);

        if (res.success() && res.stdout().isEmpty() && !staged) {
            // Possibly untracked file: show file preview as added lines
            GitCommandResult check = cli.run(repoDir, "ls-files", "--others", "--exclude-standard", "--", filePath);
            if (!check.stdout().isBlank()) {
                return new DiffResponseDto(filePath, buildUntrackedPreview(repoDir.resolve(filePath), filePath));
            }
        }
        return new DiffResponseDto(filePath, res.stdout());
    }

    private String buildUntrackedPreview(Path file, String relPath) {
        try {
            String content = java.nio.file.Files.readString(file, StandardCharsets.UTF_8);
            StringBuilder sb = new StringBuilder();
            sb.append("--- /dev/null\n+++ b/").append(relPath).append('\n');
            String[] lines = content.split("\n", -1);
            sb.append("@@ -0,0 +1,").append(lines.length).append(" @@\n");
            for (String line : lines) {
                sb.append('+').append(line).append('\n');
            }
            return sb.toString();
        } catch (IOException e) {
            return "(Binary or unreadable untracked file)";
        }
    }

    public CommitDetailsDto getCommitDetails(String repoId, String sha) throws Exception {
        Path path = workspaceService.requireRepoPath(repoId);
        try (Repository repo = openRepo(path); RevWalk walk = new RevWalk(repo)) {
            RevCommit commit = walk.parseCommit(repo.resolve(sha));
            List<String> parents = new ArrayList<>();
            for (RevCommit p : commit.getParents()) {
                parents.add(p.getId().getName());
            }

            List<FileStatusDto> files = new ArrayList<>();
            AbstractTreeIterator parentTree = commit.getParentCount() > 0
                    ? prepareTreeParser(repo, walk.parseCommit(commit.getParent(0).getId()))
                    : new EmptyTreeIterator();
            AbstractTreeIterator commitTree = prepareTreeParser(repo, commit);

            try (DiffFormatter df = new DiffFormatter(new ByteArrayOutputStream())) {
                df.setRepository(repo);
                df.setDetectRenames(true);
                for (DiffEntry entry : df.scan(parentTree, commitTree)) {
                    String changePath = entry.getChangeType() == DiffEntry.ChangeType.DELETE
                            ? entry.getOldPath()
                            : entry.getNewPath();
                    String oldPath = entry.getChangeType() == DiffEntry.ChangeType.RENAME ? entry.getOldPath() : null;
                    files.add(new FileStatusDto(changePath, oldPath, entry.getChangeType().name(), true));
                }
            }

            return new CommitDetailsDto(
                    commit.getId().getName(),
                    commit.getFullMessage(),
                    commit.getAuthorIdent().getName(),
                    commit.getAuthorIdent().getEmailAddress(),
                    commit.getCommitTime() * 1000L,
                    parents,
                    files
            );
        }
    }

    public DiffResponseDto getCommitFileDiff(String repoId, String sha, String filePath) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        GitCommandResult res = cli.run(repoDir, "show", "-m", "--first-parent", "--format=", sha, "--", filePath);
        return new DiffResponseDto(filePath, res.stdout());
    }

    public RefsResponseDto getRefs(String repoId) throws Exception {
        Path path = workspaceService.requireRepoPath(repoId);
        try (Repository repo = openRepo(path); Git git = new Git(repo)) {
            String currentBranch = repo.getBranch();
            List<BranchDto> localBranches = new ArrayList<>();
            Map<String, List<BranchDto>> remoteBranchMap = new LinkedHashMap<>();

            StoredConfig config = repo.getConfig();
            Set<String> remoteNames = config.getSubsections("remote");
            for (String rName : remoteNames) {
                remoteBranchMap.put(rName, new ArrayList<>());
            }

            for (Ref ref : repo.getRefDatabase().getRefsByPrefix(Constants.R_HEADS)) {
                String name = ref.getName().substring(Constants.R_HEADS.length());
                BranchTrackingStatus bts = BranchTrackingStatus.of(repo, name);
                int ahead = bts != null ? bts.getAheadCount() : 0;
                int behind = bts != null ? bts.getBehindCount() : 0;
                String upstream = bts != null ? bts.getRemoteTrackingBranch() : null;
                localBranches.add(new BranchDto(
                        name,
                        ref.getName(),
                        ref.getObjectId() != null ? ref.getObjectId().getName() : "",
                        name.equals(currentBranch),
                        upstream,
                        ahead,
                        behind
                ));
            }

            for (Ref ref : repo.getRefDatabase().getRefsByPrefix(Constants.R_REMOTES)) {
                String shortRef = ref.getName().substring(Constants.R_REMOTES.length());
                if (shortRef.endsWith("/HEAD")) {
                    continue;
                }
                int slash = shortRef.indexOf('/');
                if (slash <= 0) continue;
                String rName = shortRef.substring(0, slash);
                remoteBranchMap.computeIfAbsent(rName, k -> new ArrayList<>()).add(new BranchDto(
                        shortRef,
                        ref.getName(),
                        ref.getObjectId() != null ? ref.getObjectId().getName() : "",
                        false,
                        null,
                        0,
                        0
                ));
            }

            List<RemoteDto> remotes = new ArrayList<>();
            for (Map.Entry<String, List<BranchDto>> entry : remoteBranchMap.entrySet()) {
                String rName = entry.getKey();
                String fetchUrl = config.getString("remote", rName, "url");
                String pushUrl = config.getString("remote", rName, "pushurl");
                remotes.add(new RemoteDto(rName, fetchUrl, pushUrl != null ? pushUrl : fetchUrl, entry.getValue()));
            }

            List<TagDto> tags = new ArrayList<>();
            try (RevWalk walk = new RevWalk(repo)) {
                for (Ref ref : repo.getRefDatabase().getRefsByPrefix(Constants.R_TAGS)) {
                    String name = ref.getName().substring(Constants.R_TAGS.length());
                    Ref peeled = repo.getRefDatabase().peel(ref);
                    ObjectId target = peeled.getPeeledObjectId() != null ? peeled.getPeeledObjectId() : peeled.getObjectId();
                    boolean annotated = false;
                    String msg = null;
                    if (ref.getObjectId() != null) {
                        RevObject obj = walk.parseAny(ref.getObjectId());
                        if (obj instanceof RevTag tag) {
                            annotated = true;
                            msg = tag.getFullMessage();
                        }
                    }
                    tags.add(new TagDto(name, ref.getName(), target != null ? target.getName() : "", annotated, msg));
                }
            }

            List<StashDto> stashes = new ArrayList<>();
            Collection<RevCommit> stashCommits = git.stashList().call();
            int idx = 0;
            for (RevCommit sc : stashCommits) {
                stashes.add(new StashDto(idx, "stash@{" + idx + "}", sc.getShortMessage(), sc.getCommitTime() * 1000L));
                idx++;
            }

            return new RefsResponseDto(currentBranch, localBranches, remotes, tags, stashes);
        }
    }

    public GitCommandResult stage(String repoId, List<String> paths) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        if (paths == null || paths.isEmpty()) {
            return cli.run(repoDir, "add", "-A");
        }
        List<String> args = new ArrayList<>();
        args.add("add");
        args.add("--");
        args.addAll(paths);
        return cli.run(repoDir, args.toArray(String[]::new));
    }

    public GitCommandResult unstage(String repoId, List<String> paths) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        if (paths == null || paths.isEmpty()) {
            return cli.run(repoDir, "reset", "HEAD");
        }
        List<String> args = new ArrayList<>();
        args.add("reset");
        args.add("HEAD");
        args.add("--");
        args.addAll(paths);
        return cli.run(repoDir, args.toArray(String[]::new));
    }

    public GitCommandResult discard(String repoId, List<String> paths) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        if (paths == null || paths.isEmpty()) {
            GitCommandResult r1 = cli.run(repoDir, "checkout", "--", ".");
            if (!r1.success()) return r1;
            return cli.run(repoDir, "clean", "-fd");
        }
        GitCommandResult trackedRes = cli.run(repoDir, buildArgs(List.of("checkout", "--"), paths));
        if (!trackedRes.success()) {
            // Fallback for untracked files
            return cli.run(repoDir, buildArgs(List.of("clean", "-f", "--"), paths));
        }
        return trackedRes;
    }

    public GitCommandResult applyHunkPatch(String repoId, String patch, boolean staged, boolean reverse) {
        if (patch == null || patch.isBlank()) {
            return new GitCommandResult(false, "", "Empty hunk patch", 1);
        }
        Path repoDir = workspaceService.requireRepoPath(repoId);
        if (staged && reverse) {
            return cli.runWithStdin(repoDir, patch, "apply", "--cached", "--reverse", "--whitespace=nowarn", "-");
        }
        if (!staged && reverse) {
            return cli.runWithStdin(repoDir, patch, "apply", "--reverse", "--whitespace=nowarn", "-");
        }
        return cli.runWithStdin(repoDir, patch, "apply", "--cached", "--whitespace=nowarn", "-");
    }

    public GitCommandResult commit(String repoId, String message, boolean amend) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        if (message == null || message.isBlank()) {
            return new GitCommandResult(false, "", "Commit message must not be empty", 1);
        }
        String label = amend ? "Amend commit" : "Commit";
        return runUndoable(repoId, label, UndoKind.COMMIT, () ->
                amend
                        ? cli.run(repoDir, "commit", "--amend", "-m", message)
                        : cli.run(repoDir, "commit", "-m", message)
        );
    }

    public String getLastCommitMessage(String repoId) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        GitCommandResult res = cli.run(repoDir, "log", "-1", "--pretty=%B");
        return res.success() ? res.stdout() : "";
    }

    public GitCommandResult checkout(String repoId, String target) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        return runUndoable(repoId, "Checkout " + target, UndoKind.CHECKOUT, () -> cli.run(repoDir, "checkout", target));
    }

    public GitCommandResult checkoutRemoteBranch(String repoId, String remoteBranch, String newLocalName, boolean resetLocal) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        int slash = remoteBranch.indexOf('/');
        String defaultLocal = slash > 0 ? remoteBranch.substring(slash + 1) : remoteBranch;
        String targetLocal = (newLocalName != null && !newLocalName.isBlank()) ? newLocalName.trim() : defaultLocal;

        return runUndoable(repoId, "Checkout " + targetLocal, UndoKind.CHECKOUT, () ->
                resetLocal
                        ? cli.run(repoDir, "checkout", "-B", targetLocal, "--track", remoteBranch)
                        : cli.run(repoDir, "checkout", "-b", targetLocal, "--track", remoteBranch)
        );
    }

    public GitCommandResult createBranch(String repoId, String name, String startPoint, boolean checkout) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        String start = (startPoint == null || startPoint.isBlank()) ? "HEAD" : startPoint;
        if (checkout) {
            return runUndoable(repoId, "Create & checkout " + name, UndoKind.CHECKOUT, () -> cli.run(repoDir, "checkout", "-b", name, start));
        }
        return cli.run(repoDir, "branch", name, start);
    }

    public GitCommandResult deleteBranch(String repoId, String name, boolean force) {
        return cli.run(workspaceService.requireRepoPath(repoId), "branch", force ? "-D" : "-d", name);
    }

    public GitCommandResult mergeBranch(String repoId, String branchName) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        return runUndoable(repoId, "Merge " + branchName, UndoKind.RESET_BRANCH, () -> cli.run(repoDir, "merge", branchName));
    }

    public GitCommandResult fastForwardBranch(String repoId, String branchName) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        return runUndoable(repoId, "Fast-forward to " + branchName, UndoKind.RESET_BRANCH, () -> cli.run(repoDir, "merge", "--ff-only", branchName));
    }

    public GitCommandResult renameBranch(String repoId, String oldName, String newName) {
        return cli.run(workspaceService.requireRepoPath(repoId), "branch", "-m", oldName, newName);
    }

    public GitCommandResult deleteRemoteBranch(String repoId, String remoteBranch) {
        int slash = remoteBranch.indexOf('/');
        if (slash <= 0) {
            return new GitCommandResult(false, "", "Invalid remote branch: " + remoteBranch, 1);
        }
        String remote = remoteBranch.substring(0, slash);
        String branch = remoteBranch.substring(slash + 1);
        return cli.runTracked(repoId, workspaceService.requireRepoPath(repoId), "push", remote, "--delete", branch);
    }

    public GitCommandResult rebaseBranch(String repoId, String branchName) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        return runUndoable(repoId, "Rebase onto " + branchName, UndoKind.RESET_BRANCH, () -> cli.run(repoDir, "rebase", branchName));
    }

    public GitCommandResult cherryPick(String repoId, String sha, boolean noCommit) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        if (!noCommit) {
            return runUndoable(repoId, "Cherry-pick", UndoKind.RESET_BRANCH, () -> cli.run(repoDir, "cherry-pick", sha));
        }
        GitCommandResult res = cli.run(repoDir, "cherry-pick", "--no-commit", sha);
        if (!res.success()) {
            return res;
        }
        // Unstage cherry-picked changes so they land in WIP unstaged and clear CHERRY_PICK_HEAD.
        GitCommandResult resetRes = cli.run(repoDir, "reset");
        return resetRes.success() ? res : resetRes;
    }

    public GitCommandResult revertCommit(String repoId, String sha) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        return runUndoable(repoId, "Revert commit", UndoKind.RESET_BRANCH, () -> cli.run(repoDir, "revert", "--no-edit", sha));
    }

    public GitCommandResult resetToCommit(String repoId, String sha, String mode) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        String safeMode = switch (mode == null ? "mixed" : mode.toLowerCase()) {
            case "soft" -> "--soft";
            case "hard" -> "--hard";
            default -> "--mixed";
        };
        return runUndoable(repoId, "Reset " + safeMode, UndoKind.RESET_BRANCH, () -> cli.run(repoDir, "reset", safeMode, sha));
    }

    public UndoStateDto getUndoState(String repoId) {
        Deque<UndoStep> u = undoStacks.get(repoId);
        Deque<UndoStep> r = redoStacks.get(repoId);
        UndoStep topU = u != null ? u.peekFirst() : null;
        UndoStep topR = r != null ? r.peekFirst() : null;
        return new UndoStateDto(
                topU != null,
                topR != null,
                topU != null ? topU.label() : "",
                topR != null ? topR.label() : ""
        );
    }

    public GitCommandResult undo(String repoId) {
        Deque<UndoStep> u = undoStacks.computeIfAbsent(repoId, k -> new ArrayDeque<>());
        UndoStep step = u.pollFirst();
        if (step == null) {
            return new GitCommandResult(false, "", "Nothing to undo", 1);
        }
        Path repoDir = workspaceService.requireRepoPath(repoId);
        GitCommandResult res = switch (step.kind()) {
            case COMMIT -> cli.run(repoDir, "reset", "--soft", step.beforeSha());
            case CHECKOUT -> cli.run(repoDir, "checkout", step.beforeRef());
            case RESET_BRANCH -> cli.run(repoDir, "reset", "--hard", step.beforeSha());
        };
        if (res.success()) {
            redoStacks.computeIfAbsent(repoId, k -> new ArrayDeque<>()).addFirst(step);
            return new GitCommandResult(true, "Undid: " + step.label(), res.stderr(), 0);
        }
        u.addFirst(step);
        return res;
    }

    public GitCommandResult redo(String repoId) {
        Deque<UndoStep> r = redoStacks.computeIfAbsent(repoId, k -> new ArrayDeque<>());
        UndoStep step = r.pollFirst();
        if (step == null) {
            return new GitCommandResult(false, "", "Nothing to redo", 1);
        }
        Path repoDir = workspaceService.requireRepoPath(repoId);
        GitCommandResult res = switch (step.kind()) {
            case COMMIT, RESET_BRANCH -> cli.run(repoDir, "reset", "--hard", step.afterSha());
            case CHECKOUT -> cli.run(repoDir, "checkout", step.afterRef());
        };
        if (res.success()) {
            undoStacks.computeIfAbsent(repoId, k -> new ArrayDeque<>()).addFirst(step);
            return new GitCommandResult(true, "Redid: " + step.label(), res.stderr(), 0);
        }
        r.addFirst(step);
        return res;
    }

    private GitCommandResult runUndoable(String repoId, String label, UndoKind kind, Supplier<GitCommandResult> action) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        String beforeSha = currentHeadSha(repoDir);
        String beforeRef = currentHeadRef(repoDir, beforeSha);
        GitCommandResult res = action.get();
        if (res.success() && !beforeSha.isBlank()) {
            String afterSha = currentHeadSha(repoDir);
            String afterRef = currentHeadRef(repoDir, afterSha);
            if (!beforeSha.equals(afterSha) || !beforeRef.equals(afterRef)) {
                Deque<UndoStep> u = undoStacks.computeIfAbsent(repoId, k -> new ArrayDeque<>());
                u.addFirst(new UndoStep(label, kind, beforeRef, beforeSha, afterRef, afterSha));
                while (u.size() > 25) {
                    u.removeLast();
                }
                redoStacks.computeIfAbsent(repoId, k -> new ArrayDeque<>()).clear();
            }
        }
        return res;
    }

    private String currentHeadSha(Path repoDir) {
        GitCommandResult res = cli.run(repoDir, "rev-parse", "HEAD");
        return res.success() ? res.stdout().trim() : "";
    }

    private String currentHeadRef(Path repoDir, String fallbackSha) {
        GitCommandResult res = cli.run(repoDir, "symbolic-ref", "--short", "HEAD");
        if (res.success() && !res.stdout().isBlank()) {
            return res.stdout().trim();
        }
        return fallbackSha;
    }

    public GitCommandResult addRemote(String repoId, String name, String url) {
        return cli.run(workspaceService.requireRepoPath(repoId), "remote", "add", name, url);
    }

    public GitCommandResult updateRemote(String repoId, String name, String url) {
        return cli.run(workspaceService.requireRepoPath(repoId), "remote", "set-url", name, url);
    }

    public GitCommandResult removeRemote(String repoId, String name) {
        return cli.run(workspaceService.requireRepoPath(repoId), "remote", "remove", name);
    }

    public GitCommandResult createTag(String repoId, String name, String targetSha, String message) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        String target = (targetSha == null || targetSha.isBlank()) ? "HEAD" : targetSha;
        if (message != null && !message.isBlank()) {
            return cli.run(repoDir, "tag", "-a", name, target, "-m", message);
        }
        return cli.run(repoDir, "tag", name, target);
    }

    public GitCommandResult deleteTag(String repoId, String name) {
        return deleteTag(repoId, name, false, "origin");
    }

    public GitCommandResult deleteTag(String repoId, String name, boolean remote, String remoteName) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        if (remote) {
            String r = (remoteName == null || remoteName.isBlank()) ? "origin" : remoteName;
            return cli.runTracked(repoId, repoDir, "push", r, "--delete", "refs/tags/" + name);
        }
        return cli.run(repoDir, "tag", "-d", name);
    }

    public GitCommandResult pushTag(String repoId, String name, String remote) {
        String r = (remote == null || remote.isBlank()) ? "origin" : remote;
        return cli.run(workspaceService.requireRepoPath(repoId), "push", r, name);
    }

    public GitCommandResult fetch(String repoId) {
        return cli.runTracked(repoId, workspaceService.requireRepoPath(repoId), "fetch", "--all", "--prune", "--tags");
    }

    public Path cloneRepository(String url, String parentDir, String folderName) throws IOException {
        if (url == null || url.isBlank()) {
            throw new IllegalArgumentException("Repository URL must not be empty");
        }
        Path parent = (parentDir == null || parentDir.isBlank())
                ? java.nio.file.Paths.get(System.getProperty("user.home"))
                : java.nio.file.Paths.get(parentDir).toAbsolutePath().normalize();
        java.nio.file.Files.createDirectories(parent);

        String name = (folderName != null && !folderName.isBlank())
                ? folderName.trim()
                : inferRepoName(url.trim());
        Path target = parent.resolve(name).normalize();
        if (java.nio.file.Files.exists(target)) {
            throw new IllegalArgumentException("Target directory already exists: " + target);
        }

        GitCommandResult res = cli.runStreaming("clone", parent, 0, line -> {
            if (eventsHandler != null) {
                int pct = parseProgressPercent(line);
                eventsHandler.broadcastCloneProgress(line, pct);
            }
        }, "clone", "--progress", url.trim(), target.toString());
        if (!res.success()) {
            deleteQuietly(target);
            throw new IllegalArgumentException(res.stderr().isBlank() ? res.stdout() : res.stderr());
        }
        return target;
    }

    public boolean cancelClone() {
        return cli.cancel("clone");
    }

    private static final Pattern PROGRESS_PCT_PATTERN = Pattern.compile("(\\d{1,3})%");

    private int parseProgressPercent(String line) {
        if (line == null) return -1;
        Matcher m = PROGRESS_PCT_PATTERN.matcher(line);
        if (m.find()) {
            try {
                int pct = Integer.parseInt(m.group(1));
                return Math.max(0, Math.min(100, pct));
            } catch (NumberFormatException ignored) {
            }
        }
        return -1;
    }

    private void deleteQuietly(Path dir) {
        if (dir == null || !Files.exists(dir)) return;
        try (var walk = Files.walk(dir)) {
            walk.sorted(java.util.Comparator.reverseOrder()).forEach(p -> {
                try {
                    Files.deleteIfExists(p);
                } catch (IOException ignored) {
                }
            });
        } catch (IOException ignored) {
        }
    }

    private String inferRepoName(String url) {
        String clean = url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
        int lastSlash = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf(':'));
        String tail = lastSlash >= 0 ? clean.substring(lastSlash + 1) : clean;
        return tail.endsWith(".git") ? tail.substring(0, tail.length() - 4) : tail;
    }

    public GitCommandResult pull(String repoId, String mode) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        return switch (mode == null ? "ff-possible" : mode) {
            case "ff-only" -> cli.runTracked(repoId, repoDir, "pull", "--ff-only");
            case "rebase" -> cli.runTracked(repoId, repoDir, "pull", "--rebase");
            default -> cli.runTracked(repoId, repoDir, "pull");
        };
    }

    public GitCommandResult push(String repoId) {
        return push(repoId, false);
    }

    public GitCommandResult push(String repoId, boolean force) {
        return push(repoId, force, null);
    }

    public GitCommandResult push(String repoId, boolean force, String branch) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        if (branch != null && !branch.isBlank()) {
            String b = branch.trim();
            String remote = resolveBranchRemote(repoDir, b);
            return force
                    ? cli.runTracked(repoId, repoDir, "push", "--force", "-u", remote, b)
                    : cli.runTracked(repoId, repoDir, "push", "-u", remote, b);
        }
        GitCommandResult res = force
                ? cli.runTracked(repoId, repoDir, "push", "--force")
                : cli.runTracked(repoId, repoDir, "push");
        if (!res.success() && res.stderr().contains("no upstream branch")) {
            GitCommandResult branchRes = cli.run(repoDir, "rev-parse", "--abbrev-ref", "HEAD");
            if (branchRes.success() && !branchRes.stdout().isBlank()) {
                String current = branchRes.stdout().trim();
                return force
                        ? cli.runTracked(repoId, repoDir, "push", "--force", "-u", "origin", current)
                        : cli.runTracked(repoId, repoDir, "push", "-u", "origin", current);
            }
        }
        return res;
    }

    private String resolveBranchRemote(Path repoDir, String branch) {
        GitCommandResult res = cli.run(repoDir, "config", "--get", "branch." + branch + ".remote");
        if (res.success() && !res.stdout().isBlank()) {
            return res.stdout().trim();
        }
        return "origin";
    }

    public boolean cancelOperation(String repoId) {
        return cli.cancel(repoId);
    }

    public GitCommandResult stash(String repoId, String message, boolean includeUntracked) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        List<String> args = new ArrayList<>();
        args.add("stash");
        args.add("push");
        if (includeUntracked) args.add("-u");
        if (message != null && !message.isBlank()) {
            args.add("-m");
            args.add(message);
        }
        return cli.run(repoDir, args.toArray(String[]::new));
    }

    public GitCommandResult stashPop(String repoId, String stashRef) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        if (stashRef != null && !stashRef.isBlank()) {
            return cli.run(repoDir, "stash", "pop", stashRef);
        }
        return cli.run(repoDir, "stash", "pop");
    }

    public GitCommandResult stashApply(String repoId, String stashRef) {
        return cli.run(workspaceService.requireRepoPath(repoId), "stash", "apply", stashRef);
    }

    public GitCommandResult stashDrop(String repoId, String stashRef) {
        return cli.run(workspaceService.requireRepoPath(repoId), "stash", "drop", stashRef);
    }

    public String readWorkingFile(String repoId, String relativePath) throws IOException {
        Path target = resolveSafeWorkingFile(repoId, relativePath);
        if (!Files.exists(target) || Files.isDirectory(target)) {
            throw new IllegalArgumentException("File does not exist in working tree: " + relativePath);
        }
        return Files.readString(target, StandardCharsets.UTF_8);
    }

    public String readCommitFile(String repoId, String sha, String relativePath) throws IOException {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        GitCommandResult res = cli.run(repoDir, "show", sha + ":" + relativePath);
        if (!res.success()) {
            throw new IllegalArgumentException("File does not exist in commit " + sha + ": " + relativePath);
        }
        return res.stdout();
    }

    public record SymbolMatch(String path, int line, String kind, String preview) {}

    public record BlameLine(
            int line,
            String sha,
            String shortSha,
            String author,
            String authorEmail,
            long authorTime,
            String summary
    ) {}

    public List<BlameLine> getBlame(String repoId, String relativePath, String sha) throws IOException {
        if (relativePath == null || relativePath.isBlank()) {
            return List.of();
        }
        Path repoDir = workspaceService.requireRepoPath(repoId);
        GitCommandResult res = (sha != null && !sha.isBlank())
                ? cli.run(repoDir, "blame", "--line-porcelain", sha.trim(), "--", relativePath)
                : cli.run(repoDir, "blame", "--line-porcelain", "--", relativePath);
        if (!res.success() || res.stdout() == null || res.stdout().isBlank()) {
            return List.of();
        }
        List<BlameLine> result = new ArrayList<>();
        String[] lines = res.stdout().split("\\r?\\n");
        String curSha = "";
        int curFinalLine = 0;
        String curAuthor = "";
        String curEmail = "";
        long curTime = 0L;
        String curSummary = "";
        boolean inEntry = false;

        for (String raw : lines) {
            if (!inEntry) {
                if (raw.length() >= 42 && raw.charAt(40) == ' ') {
                    String candidateSha = raw.substring(0, 40);
                    String[] parts = raw.substring(41).split("\\s+");
                    if (parts.length >= 2) {
                        try {
                            curFinalLine = Integer.parseInt(parts[1]);
                            curSha = candidateSha;
                            curAuthor = "";
                            curEmail = "";
                            curTime = 0L;
                            curSummary = "";
                            inEntry = true;
                        } catch (NumberFormatException ignored) {
                        }
                    }
                }
                continue;
            }
            if (raw.startsWith("\t")) {
                boolean uncommitted = curSha.chars().allMatch(c -> c == '0');
                String shortSha = uncommitted ? "WIP" : curSha.substring(0, Math.min(7, curSha.length()));
                String author = (curAuthor == null || curAuthor.isBlank())
                        ? (uncommitted ? "Not Committed Yet" : "Unknown")
                        : curAuthor;
                result.add(new BlameLine(
                        curFinalLine,
                        uncommitted ? "" : curSha,
                        shortSha,
                        author,
                        curEmail,
                        curTime,
                        curSummary
                ));
                inEntry = false;
            } else if (raw.startsWith("author ")) {
                curAuthor = raw.substring("author ".length()).trim();
            } else if (raw.startsWith("author-mail ")) {
                String mail = raw.substring("author-mail ".length()).trim();
                if (mail.startsWith("<") && mail.endsWith(">") && mail.length() >= 2) {
                    mail = mail.substring(1, mail.length() - 1);
                }
                curEmail = mail;
            } else if (raw.startsWith("author-time ")) {
                try {
                    curTime = Long.parseLong(raw.substring("author-time ".length()).trim());
                } catch (NumberFormatException ignored) {
                }
            } else if (raw.startsWith("summary ")) {
                curSummary = raw.substring("summary ".length()).trim();
            }
        }
        return result;
    }

    public boolean addToGitignore(String repoId, String rawPattern) throws IOException {
        if (rawPattern == null || rawPattern.isBlank()) {
            throw new IllegalArgumentException("Pattern must not be empty");
        }
        String pattern = rawPattern.trim().replace('\\', '/');
        while (pattern.startsWith("/")) {
            pattern = pattern.substring(1);
        }
        if (pattern.isEmpty() || pattern.contains("\n") || pattern.contains("\r")) {
            throw new IllegalArgumentException("Invalid .gitignore pattern");
        }
        Path repoDir = workspaceService.requireRepoPath(repoId);
        Path gitignore = repoDir.resolve(".gitignore");
        String existing = Files.exists(gitignore) ? Files.readString(gitignore, StandardCharsets.UTF_8) : "";
        String[] lines = existing.split("\\r?\\n");
        for (String line : lines) {
            String trimmed = line.trim();
            if (trimmed.equals(pattern) || trimmed.equals("/" + pattern)) {
                return false;
            }
        }
        StringBuilder next = new StringBuilder(existing);
        if (!existing.isEmpty() && !existing.endsWith("\n")) {
            next.append('\n');
        }
        next.append(pattern).append('\n');
        Files.writeString(gitignore, next.toString(), StandardCharsets.UTF_8);
        return true;
    }

    public List<String> listRepoFiles(String repoId, String query) throws IOException {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        GitCommandResult res = cli.run(repoDir, "ls-files");
        if (!res.success() || res.stdout() == null || res.stdout().isBlank()) {
            return List.of();
        }
        String q = query == null ? "" : query.trim().toLowerCase();
        String[] lines = res.stdout().split("\\r?\\n");
        List<String> matches = new ArrayList<>();
        for (String line : lines) {
            if (line.isBlank()) continue;
            if (q.isEmpty() || line.toLowerCase().contains(q)) {
                matches.add(line);
                if (matches.size() >= 100) break;
            }
        }
        return matches;
    }

    public List<SymbolMatch> searchSymbol(String repoId, String query) throws IOException {
        String q = query == null ? "" : query.trim();
        if (q.length() < 2 || q.length() > 120) {
            return List.of();
        }
        Path repoDir = workspaceService.requireRepoPath(repoId);
        GitCommandResult grepRes = cli.run(repoDir, "grep", "-n", "-I", "-F", "-w", "--", q);

        String qQuoted = java.util.regex.Pattern.quote(q);
        java.util.regex.Pattern defPattern = java.util.regex.Pattern.compile(
                "(?:^|\\s)(?:export\\s+(?:default\\s+)?)?(?:public\\s+|private\\s+|protected\\s+|static\\s+|readonly\\s+|abstract\\s+|final\\s+|async\\s+)*(?:class|interface|enum|record|type|struct|trait|def|function|fun|const|let|var)\\s+"
                        + qQuoted + "\\b|\\b" + qQuoted + "\\s*\\([^)]*\\)\\s*(?::\\s*[^{=;]+)?\\{",
                java.util.regex.Pattern.CASE_INSENSITIVE
        );
        String qNorm = q.toLowerCase().replaceAll("[-_]", "");

        record ScoredMatch(SymbolMatch match, int score) {}
        List<ScoredMatch> scored = new ArrayList<>();

        if (grepRes.stdout() != null && !grepRes.stdout().isBlank()) {
            String[] lines = grepRes.stdout().split("\\r?\\n");
            for (String raw : lines) {
                int firstColon = raw.indexOf(':');
                if (firstColon <= 0) continue;
                int secondColon = raw.indexOf(':', firstColon + 1);
                if (secondColon <= firstColon + 1) continue;
                String filePath = raw.substring(0, firstColon);
                int lineNum;
                try {
                    lineNum = Integer.parseInt(raw.substring(firstColon + 1, secondColon));
                } catch (NumberFormatException e) {
                    continue;
                }
                String preview = raw.substring(secondColon + 1).trim();
                if (preview.length() > 160) {
                    preview = preview.substring(0, 157) + "...";
                }
                boolean isDef = defPattern.matcher(preview).find();
                String fileBase = filePath.contains("/") ? filePath.substring(filePath.lastIndexOf('/') + 1) : filePath;
                int dot = fileBase.indexOf('.');
                String baseNoExt = (dot > 0 ? fileBase.substring(0, dot) : fileBase).toLowerCase().replaceAll("[-_]", "");
                boolean isFileNameMatch = baseNoExt.equals(qNorm);

                String kind = isDef ? "definition" : (isFileNameMatch ? "file" : "usage");
                int score = isDef ? 100 : (isFileNameMatch ? 60 : (preview.startsWith("import ") ? 5 : 20));
                scored.add(new ScoredMatch(new SymbolMatch(filePath, lineNum, kind, preview), score));
                if (scored.size() >= 300) break;
            }
        }

        return scored.stream()
                .sorted(java.util.Comparator.<ScoredMatch>comparingInt(ScoredMatch::score).reversed()
                        .thenComparing(m -> m.match().path())
                        .thenComparingInt(m -> m.match().line()))
                .limit(25)
                .map(ScoredMatch::match)
                .toList();
    }

    public void writeWorkingFile(String repoId, String relativePath, String content) throws IOException {
        Path target = resolveSafeWorkingFile(repoId, relativePath);
        if (target.getParent() != null) {
            Files.createDirectories(target.getParent());
        }
        Files.writeString(target, content == null ? "" : content, StandardCharsets.UTF_8);
    }

    public ConflictFileDto getConflictFile(String repoId, String relativePath) throws IOException {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        Path target = resolveSafeWorkingFile(repoId, relativePath);

        String baseContent = readGitStage(repoDir, 1, relativePath);
        boolean oursExists = hasGitStage(repoDir, 2, relativePath);
        boolean theirsExists = hasGitStage(repoDir, 3, relativePath);
        String oursContent = oursExists ? readGitStage(repoDir, 2, relativePath) : "";
        String theirsContent = theirsExists ? readGitStage(repoDir, 3, relativePath) : "";
        String workingContent = Files.exists(target) ? Files.readString(target, StandardCharsets.UTF_8) : "";

        String headSha = currentHeadSha(repoDir);
        String headRef = currentHeadRef(repoDir, headSha);
        String shortHead = headSha.length() >= 7 ? headSha.substring(0, 7) : headSha;
        String oursLabel = !headRef.equals(headSha)
                ? "Commit " + shortHead + " on " + headRef
                : "HEAD (" + shortHead + ")";

        String theirsLabel = resolveTheirsLabel(repoDir);
        return new ConflictFileDto(
                relativePath,
                oursLabel,
                theirsLabel,
                baseContent,
                oursContent,
                theirsContent,
                workingContent,
                !oursExists,
                !theirsExists
        );
    }

    public GitCommandResult resolveConflict(String repoId, String relativePath, String content) throws IOException {
        writeWorkingFile(repoId, relativePath, content);
        Path repoDir = workspaceService.requireRepoPath(repoId);
        return cli.run(repoDir, "add", "--", relativePath);
    }

    public GitCommandResult resolveConflictDelete(String repoId, String relativePath) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        return cli.run(repoDir, "rm", "-f", "--", relativePath);
    }

    private Path resolveGitDir(Path repoDir) {
        try (Repository repo = openRepo(repoDir)) {
            return repo.getDirectory().toPath();
        } catch (IOException e) {
            return repoDir.resolve(".git");
        }
    }

    public GitCommandResult abortOperation(String repoId) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        Path gitDir = resolveGitDir(repoDir);
        if (Files.exists(gitDir.resolve("MERGE_HEAD"))) {
            return cli.run(repoDir, "merge", "--abort");
        }
        if (Files.exists(gitDir.resolve("rebase-merge"))
                || Files.exists(gitDir.resolve("rebase-apply"))
                || Files.exists(gitDir.resolve("REBASE_HEAD"))) {
            return cli.run(repoDir, "rebase", "--abort");
        }
        if (Files.exists(gitDir.resolve("CHERRY_PICK_HEAD"))) {
            return cli.run(repoDir, "cherry-pick", "--abort");
        }
        if (Files.exists(gitDir.resolve("REVERT_HEAD"))) {
            return cli.run(repoDir, "revert", "--abort");
        }
        try (Repository repo = openRepo(repoDir)) {
            String mapped = mapRepoState(repo.getRepositoryState());
            if ("MERGE".equals(mapped)) {
                return cli.run(repoDir, "reset", "--merge");
            }
            if ("REBASE".equals(mapped)) {
                return cli.run(repoDir, "rebase", "--abort");
            }
        } catch (IOException ignored) {
        }
        return new GitCommandResult(false, "", "No merge, rebase, cherry-pick, or revert in progress", 1);
    }

    public GitCommandResult continueOperation(String repoId) {
        Path repoDir = workspaceService.requireRepoPath(repoId);
        Path gitDir = resolveGitDir(repoDir);
        if (Files.exists(gitDir.resolve("rebase-merge"))
                || Files.exists(gitDir.resolve("rebase-apply"))
                || Files.exists(gitDir.resolve("REBASE_HEAD"))) {
            return cli.run(repoDir, "-c", "core.editor=true", "rebase", "--continue");
        }
        if (Files.exists(gitDir.resolve("MERGE_HEAD"))) {
            return cli.run(repoDir, "-c", "core.editor=true", "merge", "--continue");
        }
        if (Files.exists(gitDir.resolve("CHERRY_PICK_HEAD"))) {
            return cli.run(repoDir, "-c", "core.editor=true", "cherry-pick", "--continue");
        }
        if (Files.exists(gitDir.resolve("REVERT_HEAD"))) {
            return cli.run(repoDir, "-c", "core.editor=true", "revert", "--continue");
        }
        return new GitCommandResult(false, "", "No merge, rebase, cherry-pick, or revert in progress", 1);
    }

    private boolean hasGitStage(Path repoDir, int stage, String relativePath) {
        GitCommandResult res = cli.run(repoDir, "cat-file", "-e", ":" + stage + ":" + relativePath);
        return res.success();
    }

    private String readGitStage(Path repoDir, int stage, String relativePath) {
        GitCommandResult res = cli.run(repoDir, "show", ":" + stage + ":" + relativePath);
        return res.success() ? res.stdout() : "";
    }

    private String resolveTheirsLabel(Path repoDir) {
        Path gitDir = repoDir.resolve(".git");
        for (String refName : List.of("MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "REBASE_HEAD")) {
            Path refFile = gitDir.resolve(refName);
            if (Files.exists(refFile)) {
                try {
                    String sha = Files.readString(refFile, StandardCharsets.UTF_8).trim();
                    String shortSha = sha.length() >= 7 ? sha.substring(0, 7) : sha;
                    GitCommandResult nameRes = cli.run(repoDir, "name-rev", "--name-only", sha);
                    String branch = nameRes.success() ? nameRes.stdout().trim().replaceFirst("^remotes/origin/", "") : "";
                    if (!branch.isBlank() && !branch.equals("undefined")) {
                        return "Commit " + shortSha + " on " + branch;
                    }
                    return refName + " (" + shortSha + ")";
                } catch (IOException ignored) {
                }
            }
        }
        return "Incoming changes";
    }

    private Path resolveSafeWorkingFile(String repoId, String relativePath) {
        if (relativePath == null || relativePath.isBlank()) {
            throw new IllegalArgumentException("File path is required");
        }
        Path repoDir = workspaceService.requireRepoPath(repoId).toAbsolutePath().normalize();
        Path target = repoDir.resolve(relativePath).normalize();
        if (!target.startsWith(repoDir) || target.equals(repoDir) || target.startsWith(repoDir.resolve(".git"))) {
            throw new IllegalArgumentException("Invalid file path");
        }
        return target;
    }

    private String[] buildArgs(List<String> prefix, List<String> paths) {
        List<String> args = new ArrayList<>(prefix);
        args.addAll(paths);
        return args.toArray(String[]::new);
    }

    private Repository openRepo(Path path) throws IOException {
        return new RepositoryBuilder()
                .setGitDir(path.resolve(".git").toFile())
                .setWorkTree(path.toFile())
                .build();
    }

    private AbstractTreeIterator prepareTreeParser(Repository repo, RevCommit commit) throws IOException {
        try (var reader = repo.newObjectReader()) {
            CanonicalTreeParser treeParser = new CanonicalTreeParser();
            treeParser.reset(reader, commit.getTree().getId());
            return treeParser;
        }
    }
}
