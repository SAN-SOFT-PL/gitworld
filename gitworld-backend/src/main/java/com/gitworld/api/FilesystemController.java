package com.gitworld.api;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Stream;

@RestController
@RequestMapping("/api/fs")
public class FilesystemController {

    public record DirEntryDto(String name, String path, boolean isGitRepo) {}

    public record BrowseResponseDto(
            String currentPath,
            String parentPath,
            boolean isGitRepo,
            List<DirEntryDto> entries
    ) {}

    @GetMapping("/browse")
    public BrowseResponseDto browse(@RequestParam(required = false) String path) throws IOException {
        Path dir = (path == null || path.isBlank())
                ? Paths.get(System.getProperty("user.home"))
                : Paths.get(path);
        dir = dir.toAbsolutePath().normalize();

        if (!Files.isDirectory(dir)) {
            dir = Paths.get(System.getProperty("user.home")).toAbsolutePath().normalize();
        }

        Path parent = dir.getParent();
        boolean currentIsGit = Files.isDirectory(dir.resolve(".git"));

        List<DirEntryDto> entries = new ArrayList<>();
        try (Stream<Path> stream = Files.list(dir)) {
            stream.filter(Files::isDirectory)
                    .filter(p -> {
                        String n = p.getFileName() != null ? p.getFileName().toString() : "";
                        return !n.startsWith(".");
                    })
                    .sorted(Comparator.comparing(p -> p.getFileName().toString().toLowerCase()))
                    .forEach(p -> entries.add(new DirEntryDto(
                            p.getFileName().toString(),
                            p.toString(),
                            Files.isDirectory(p.resolve(".git"))
                    )));
        }

        return new BrowseResponseDto(
                dir.toString(),
                parent != null ? parent.toString() : null,
                currentIsGit,
                entries
        );
    }
}
