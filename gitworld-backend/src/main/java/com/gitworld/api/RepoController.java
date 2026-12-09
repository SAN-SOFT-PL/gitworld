package com.gitworld.api;

import com.gitworld.api.dto.GitDtos.*;
import com.gitworld.config.QuickLinksService;
import com.gitworld.config.QuickLinksService.QuickLinkDto;
import com.gitworld.git.CommitSearchService;
import com.gitworld.git.GitRepositoryService;
import com.gitworld.workspace.WorkspaceService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.file.Path;
import java.util.List;

@RestController
@RequestMapping("/api/repos/{repoId}")
public class RepoController {

    private final GitRepositoryService gitService;
    private final WorkspaceService workspaceService;
    private final CommitSearchService searchService;
    private final QuickLinksService quickLinksService;

    public RepoController(
            GitRepositoryService gitService,
            WorkspaceService workspaceService,
            CommitSearchService searchService,
            QuickLinksService quickLinksService
    ) {
        this.gitService = gitService;
        this.workspaceService = workspaceService;
        this.searchService = searchService;
        this.quickLinksService = quickLinksService;
    }

    @GetMapping("/graph")
    public GraphResponseDto getGraph(
            @PathVariable String repoId,
            @RequestParam(defaultValue = "0") int skip,
            @RequestParam(defaultValue = "500") int limit,
            @RequestParam(defaultValue = "compact") String mode
    ) throws Exception {
        return gitService.getGraph(repoId, skip, limit, mode);
    }

    @GetMapping("/search")
    public CommitSearchResponseDto searchCommits(
            @PathVariable String repoId,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "100") int limit
    ) throws Exception {
        return searchService.search(repoId, q, limit);
    }

    public record QuickLinkRequest(String name, String url) {}

    @GetMapping("/quicklinks")
    public java.util.List<QuickLinkDto> getQuickLinks(@PathVariable String repoId) {
        return quickLinksService.list(repoId);
    }

    @PostMapping("/quicklinks")
    public java.util.List<QuickLinkDto> addQuickLink(@PathVariable String repoId, @RequestBody QuickLinkRequest req) {
        return quickLinksService.add(repoId, req.name(), req.url());
    }

    @DeleteMapping("/quicklinks/{linkId}")
    public java.util.List<QuickLinkDto> deleteQuickLink(@PathVariable String repoId, @PathVariable String linkId) {
        return quickLinksService.delete(repoId, linkId);
    }

    @GetMapping("/quicklinks/favicon")
    public ResponseEntity<byte[]> getQuickLinkFavicon(@PathVariable String repoId, @RequestParam String url) {
        return quickLinksService.fetchFavicon(url);
    }

    @GetMapping("/status")
    public StatusResponseDto getStatus(@PathVariable String repoId) throws Exception {
        return gitService.getStatus(repoId);
    }

    public record SaveFileRequest(String path, String content, Boolean deleteFile) {}

    @GetMapping("/file")
    public java.util.Map<String, String> readWorkingFile(
            @PathVariable String repoId,
            @RequestParam String path,
            @RequestParam(required = false) String sha
    ) throws Exception {
        String content = (sha != null && !sha.isBlank())
                ? gitService.readCommitFile(repoId, sha.trim(), path)
                : gitService.readWorkingFile(repoId, path);
        return java.util.Map.of("path", path, "content", content);
    }

    @GetMapping("/symbols")
    public java.util.List<GitRepositoryService.SymbolMatch> searchSymbols(
            @PathVariable String repoId,
            @RequestParam String q
    ) throws Exception {
        return gitService.searchSymbol(repoId, q);
    }

    @GetMapping("/files")
    public java.util.List<String> listFiles(
            @PathVariable String repoId,
            @RequestParam(required = false, defaultValue = "") String q
    ) throws Exception {
        return gitService.listRepoFiles(repoId, q);
    }

    @GetMapping("/blame")
    public java.util.List<GitRepositoryService.BlameLine> getBlame(
            @PathVariable String repoId,
            @RequestParam String path,
            @RequestParam(required = false) String sha
    ) throws Exception {
        return gitService.getBlame(repoId, path, sha);
    }

    public record GitignoreRequest(String pattern) {}

    @PostMapping("/gitignore")
    public java.util.Map<String, Object> addToGitignore(
            @PathVariable String repoId,
            @RequestBody GitignoreRequest req
    ) throws Exception {
        boolean added = gitService.addToGitignore(repoId, req.pattern());
        return java.util.Map.of("pattern", req.pattern() == null ? "" : req.pattern().trim(), "added", added);
    }

    @PutMapping("/file")
    public java.util.Map<String, Object> saveWorkingFile(@PathVariable String repoId, @RequestBody SaveFileRequest req) throws Exception {
        gitService.writeWorkingFile(repoId, req.path(), req.content());
        return java.util.Map.of("path", req.path(), "saved", true);
    }

    @GetMapping("/conflict")
    public ConflictFileDto getConflict(@PathVariable String repoId, @RequestParam String path) throws Exception {
        return gitService.getConflictFile(repoId, path);
    }

    @PostMapping("/conflict/resolve")
    public GitCommandResult resolveConflict(@PathVariable String repoId, @RequestBody SaveFileRequest req) throws Exception {
        if (Boolean.TRUE.equals(req.deleteFile())) {
            return gitService.resolveConflictDelete(repoId, req.path());
        }
        return gitService.resolveConflict(repoId, req.path(), req.content());
    }

    @PostMapping("/merge/abort")
    public GitCommandResult abortMerge(@PathVariable String repoId) {
        return gitService.abortOperation(repoId);
    }

    @PostMapping("/merge/continue")
    public GitCommandResult continueOperation(@PathVariable String repoId) {
        return gitService.continueOperation(repoId);
    }

    @GetMapping("/diff")
    public DiffResponseDto getWorkingDiff(
            @PathVariable String repoId,
            @RequestParam String path,
            @RequestParam(defaultValue = "false") boolean staged
    ) {
        return gitService.getWorkingDiff(repoId, path, staged);
    }

    @GetMapping("/commits/{sha}")
    public CommitDetailsDto getCommitDetails(@PathVariable String repoId, @PathVariable String sha) throws Exception {
        return gitService.getCommitDetails(repoId, sha);
    }

    @GetMapping("/commits/{sha}/diff")
    public DiffResponseDto getCommitFileDiff(
            @PathVariable String repoId,
            @PathVariable String sha,
            @RequestParam String path
    ) {
        return gitService.getCommitFileDiff(repoId, sha, path);
    }

    @GetMapping("/refs")
    public RefsResponseDto getRefs(@PathVariable String repoId) throws Exception {
        return gitService.getRefs(repoId);
    }

    @PostMapping("/stage")
    public GitCommandResult stage(@PathVariable String repoId, @RequestBody(required = false) PathsRequest req) {
        return gitService.stage(repoId, req != null ? req.paths() : List.of());
    }

    @PostMapping("/unstage")
    public GitCommandResult unstage(@PathVariable String repoId, @RequestBody(required = false) PathsRequest req) {
        return gitService.unstage(repoId, req != null ? req.paths() : List.of());
    }

    @PostMapping("/discard")
    public GitCommandResult discard(@PathVariable String repoId, @RequestBody(required = false) PathsRequest req) {
        return gitService.discard(repoId, req != null ? req.paths() : List.of());
    }

    public record HunkPatchRequest(String patch, boolean staged, boolean reverse) {}

    @PostMapping("/hunk")
    public GitCommandResult applyHunk(@PathVariable String repoId, @RequestBody HunkPatchRequest req) {
        return gitService.applyHunkPatch(repoId, req.patch(), req.staged(), req.reverse());
    }

    @PostMapping("/commit")
    public GitCommandResult commit(@PathVariable String repoId, @RequestBody CommitRequest req) {
        return gitService.commit(repoId, req.message(), req.amend());
    }

    @GetMapping("/last-commit-message")
    public java.util.Map<String, String> getLastCommitMessage(@PathVariable String repoId) {
        return java.util.Map.of("message", gitService.getLastCommitMessage(repoId));
    }

    @PostMapping("/branches/checkout")
    public GitCommandResult checkout(@PathVariable String repoId, @RequestBody BranchActionRequest req) {
        return gitService.checkout(repoId, req.branchName());
    }

    @PostMapping("/branches/checkout-remote")
    public GitCommandResult checkoutRemote(@PathVariable String repoId, @RequestBody CheckoutRemoteRequest req) {
        return gitService.checkoutRemoteBranch(repoId, req.branchName(), req.newLocalName(), req.resetLocal());
    }

    @PostMapping("/branches")
    public GitCommandResult createBranch(@PathVariable String repoId, @RequestBody CreateBranchRequest req) {
        return gitService.createBranch(repoId, req.name(), req.startPoint(), req.checkout());
    }

    @DeleteMapping("/branches/{name}")
    public GitCommandResult deleteBranch(
            @PathVariable String repoId,
            @PathVariable String name,
            @RequestParam(defaultValue = "false") boolean force
    ) {
        return gitService.deleteBranch(repoId, name, force);
    }

    @PostMapping("/branches/merge")
    public GitCommandResult mergeBranch(@PathVariable String repoId, @RequestBody BranchActionRequest req) {
        return gitService.mergeBranch(repoId, req.branchName());
    }

    @PostMapping("/branches/fast-forward")
    public GitCommandResult fastForwardBranch(@PathVariable String repoId, @RequestBody BranchActionRequest req) {
        return gitService.fastForwardBranch(repoId, req.branchName());
    }

    @PostMapping("/branches/rename")
    public GitCommandResult renameBranch(@PathVariable String repoId, @RequestBody RenameBranchRequest req) {
        return gitService.renameBranch(repoId, req.oldName(), req.newName());
    }

    @PostMapping("/branches/delete-remote")
    public GitCommandResult deleteRemoteBranch(@PathVariable String repoId, @RequestBody BranchActionRequest req) {
        return gitService.deleteRemoteBranch(repoId, req.branchName());
    }

    @PostMapping("/branches/rebase")
    public GitCommandResult rebaseBranch(@PathVariable String repoId, @RequestBody BranchActionRequest req) {
        return gitService.rebaseBranch(repoId, req.branchName());
    }

    @PostMapping("/commits/cherry-pick")
    public GitCommandResult cherryPick(@PathVariable String repoId, @RequestBody CommitActionRequest req) {
        return gitService.cherryPick(repoId, req.sha(), req.noCommit());
    }

    @PostMapping("/commits/revert")
    public GitCommandResult revertCommit(@PathVariable String repoId, @RequestBody CommitActionRequest req) {
        return gitService.revertCommit(repoId, req.sha());
    }

    @PostMapping("/commits/reset")
    public GitCommandResult resetToCommit(@PathVariable String repoId, @RequestBody CommitActionRequest req) {
        return gitService.resetToCommit(repoId, req.sha(), req.mode());
    }

    @PostMapping("/remotes")
    public GitCommandResult addRemote(@PathVariable String repoId, @RequestBody RemoteRequest req) {
        return gitService.addRemote(repoId, req.name(), req.url());
    }

    @PutMapping("/remotes")
    public GitCommandResult updateRemote(@PathVariable String repoId, @RequestBody RemoteRequest req) {
        return gitService.updateRemote(repoId, req.name(), req.url());
    }

    @DeleteMapping("/remotes/{name}")
    public GitCommandResult removeRemote(@PathVariable String repoId, @PathVariable String name) {
        return gitService.removeRemote(repoId, name);
    }

    @PostMapping("/tags")
    public GitCommandResult createTag(@PathVariable String repoId, @RequestBody TagRequest req) {
        return gitService.createTag(repoId, req.name(), req.targetSha(), req.message());
    }

    @DeleteMapping("/tags/{name}")
    public GitCommandResult deleteTag(
            @PathVariable String repoId,
            @PathVariable String name,
            @RequestParam(defaultValue = "false") boolean remote,
            @RequestParam(defaultValue = "origin") String remoteName
    ) {
        return gitService.deleteTag(repoId, name, remote, remoteName);
    }

    @PostMapping("/tags/{name}/push")
    public GitCommandResult pushTag(
            @PathVariable String repoId,
            @PathVariable String name,
            @RequestParam(defaultValue = "origin") String remote
    ) {
        return gitService.pushTag(repoId, name, remote);
    }

    @PostMapping("/fetch")
    public GitCommandResult fetch(@PathVariable String repoId) {
        return gitService.fetch(repoId);
    }

    @PostMapping("/pull")
    public GitCommandResult pull(
            @PathVariable String repoId,
            @RequestParam(defaultValue = "ff-possible") String mode
    ) {
        return gitService.pull(repoId, mode);
    }

    @PostMapping("/push")
    public GitCommandResult push(
            @PathVariable String repoId,
            @RequestParam(defaultValue = "false") boolean force,
            @RequestParam(required = false) String branch
    ) {
        return gitService.push(repoId, force, branch);
    }

    @GetMapping("/undo-state")
    public GitRepositoryService.UndoStateDto undoState(@PathVariable String repoId) {
        return gitService.getUndoState(repoId);
    }

    @PostMapping("/undo")
    public GitCommandResult undo(@PathVariable String repoId) {
        return gitService.undo(repoId);
    }

    @PostMapping("/redo")
    public GitCommandResult redo(@PathVariable String repoId) {
        return gitService.redo(repoId);
    }

    @PostMapping("/cancel")
    public java.util.Map<String, Boolean> cancel(@PathVariable String repoId) {
        return java.util.Map.of("cancelled", gitService.cancelOperation(repoId));
    }

    @PostMapping("/stash")
    public GitCommandResult stash(@PathVariable String repoId, @RequestBody(required = false) StashRequest req) {
        return gitService.stash(
                repoId,
                req != null ? req.message() : null,
                req != null && req.includeUntracked()
        );
    }

    @PostMapping("/stash/pop")
    public GitCommandResult stashPop(
            @PathVariable String repoId,
            @RequestParam(required = false) String ref
    ) {
        return gitService.stashPop(repoId, ref);
    }

    @PostMapping("/stash/apply")
    public GitCommandResult stashApply(@PathVariable String repoId, @RequestParam String ref) {
        return gitService.stashApply(repoId, ref);
    }

    @DeleteMapping("/stash")
    public GitCommandResult stashDrop(@PathVariable String repoId, @RequestParam String ref) {
        return gitService.stashDrop(repoId, ref);
    }

    @PostMapping("/terminal/external")
    public GitCommandResult openExternalTerminal(@PathVariable String repoId) {
        Path dir = workspaceService.requireRepoPath(repoId);
        String os = System.getProperty("os.name").toLowerCase();
        try {
            if (os.contains("win")) {
                new ProcessBuilder("cmd.exe", "/c", "start", "cmd.exe", "/K", "cd /d " + dir).start();
                return new GitCommandResult(true, "Opened external terminal", "", 0);
            } else if (os.contains("mac")) {
                new ProcessBuilder("open", "-a", "Terminal", dir.toString()).start();
                return new GitCommandResult(true, "Opened external terminal", "", 0);
            } else {
                for (String term : List.of("x-terminal-emulator", "gnome-terminal", "konsole", "xfce4-terminal", "xterm")) {
                    try {
                        ProcessBuilder pb = term.equals("gnome-terminal")
                                ? new ProcessBuilder(term, "--working-directory=" + dir)
                                : new ProcessBuilder(term);
                        pb.directory(dir.toFile());
                        pb.start();
                        return new GitCommandResult(true, "Opened " + term, "", 0);
                    } catch (Exception ignored) {
                    }
                }
                return new GitCommandResult(false, "", "No supported terminal emulator found on PATH", 1);
            }
        } catch (Exception e) {
            return new GitCommandResult(false, "", e.getMessage(), 1);
        }
    }
}
