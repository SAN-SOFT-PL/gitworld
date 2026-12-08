package com.gitworld.api;

import com.gitworld.api.dto.GitDtos.CloneRepoRequest;
import com.gitworld.api.dto.GitDtos.OpenTabRequest;
import com.gitworld.api.dto.GitDtos.RepoTabDto;
import com.gitworld.git.GitRepositoryService;
import com.gitworld.git.RepoWatcherService;
import com.gitworld.workspace.WorkspaceService;
import com.gitworld.workspace.WorkspaceService.WorkspaceSnapshot;
import org.springframework.web.bind.annotation.*;

import java.nio.file.Path;

@RestController
@RequestMapping("/api/tabs")
public class WorkspaceController {

    private final WorkspaceService workspaceService;
    private final RepoWatcherService watcherService;
    private final GitRepositoryService gitService;

    public WorkspaceController(
            WorkspaceService workspaceService,
            RepoWatcherService watcherService,
            GitRepositoryService gitService
    ) {
        this.workspaceService = workspaceService;
        this.watcherService = watcherService;
        this.gitService = gitService;
    }

    @GetMapping
    public WorkspaceSnapshot getTabs() {
        return workspaceService.getSnapshot();
    }

    @PostMapping("/open")
    public RepoTabDto openTab(@RequestBody OpenTabRequest request) {
        RepoTabDto tab = workspaceService.openRepository(request.path());
        watcherService.registerRepo(tab.id(), java.nio.file.Paths.get(tab.path()));
        return tab;
    }

    @PostMapping("/clone")
    public RepoTabDto cloneAndOpen(@RequestBody CloneRepoRequest request) throws Exception {
        Path cloned = gitService.cloneRepository(request.url(), request.parentDir(), request.folderName());
        RepoTabDto tab = workspaceService.openRepository(cloned.toString());
        watcherService.registerRepo(tab.id(), cloned);
        return tab;
    }

    @PostMapping("/clone/cancel")
    public java.util.Map<String, Boolean> cancelClone() {
        return java.util.Map.of("cancelled", gitService.cancelClone());
    }

    @DeleteMapping("/{id}")
    public void closeTab(@PathVariable String id) {
        workspaceService.closeTab(id);
    }

    @PutMapping("/{id}/activate")
    public void activateTab(@PathVariable String id) {
        workspaceService.activateTab(id);
    }
}
