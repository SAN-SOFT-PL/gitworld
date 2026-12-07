import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { GitApiService } from '../../core/services/git-api.service';
import { RepoStore } from '../../core/state/repo.store';

interface DirEntry {
  name: string;
  path: string;
  isGitRepo: boolean;
}

@Component({
  selector: 'app-folder-picker-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    <div class="modal-backdrop" (click)="close()">
      <div class="modal-card" (click)="$event.stopPropagation()">
        <div class="modal-header">
          <span>Select Git Repository Folder (Local Filesystem)</span>
          <button class="close-x" (click)="close()">
            <lucide-icon name="x" [size]="15"></lucide-icon>
          </button>
        </div>

        <div class="nav-bar">
          <button class="nav-btn" (click)="loadDir()" title="Home directory">
            <lucide-icon name="home" [size]="13"></lucide-icon>
            <span>Home</span>
          </button>
          <button class="nav-btn" [disabled]="!parentPath()" (click)="goUp()" title="Parent folder">
            <lucide-icon name="arrow-up" [size]="13"></lucide-icon>
            <span>Up</span>
          </button>
          <input
            type="text"
            class="current-path-input"
            [ngModel]="pathInput()"
            (ngModelChange)="pathInput.set($event)"
            (keydown.enter)="loadDir(pathInput())"
            placeholder="/path/to/repo"
          />
          <button class="nav-btn" (click)="loadDir(pathInput())">Go</button>
        </div>

        <div class="dir-list">
          @for (entry of entries(); track entry.path) {
            <div
              class="dir-row"
              [class.selected]="selectedPath() === entry.path"
              (click)="selectEntry(entry)"
              (dblclick)="openOrEnter(entry)"
            >
              <lucide-icon name="folder" [size]="14" class="folder-icon"></lucide-icon>
              <span class="folder-name">{{ entry.name }}</span>
              @if (entry.isGitRepo) {
                <span class="git-badge">GIT</span>
              }
            </div>
          }
          @if (entries().length === 0) {
            <div class="empty-dir">No subdirectories</div>
          }
        </div>

        <div class="modal-footer">
          <span class="hint">
            Double-click a folder to enter (or open a GIT folder).
          </span>
          <div class="footer-actions">
            <button class="btn-cancel" (click)="close()">Cancel</button>
            <button
              class="btn-open"
              [disabled]="!canOpenSelected()"
              (click)="confirmSelection()"
            >
              Open Repository
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.65);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 10000;
    }
    .modal-card {
      width: 620px;
      max-width: 92vw;
      height: 480px;
      background: var(--bg-panel);
      border: 1px solid var(--border-color);
      border-radius: 10px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
    }
    .modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 14px;
      background: #141820;
      border-bottom: 1px solid var(--border-color);
      font-weight: 700;
      font-size: 13px;
    }
    .close-x {
      font-size: 18px;
      color: var(--text-muted);
    }
    .close-x:hover { color: var(--text-primary); }
    .nav-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 8px 12px;
      background: var(--bg-panel-alt);
      border-bottom: 1px solid var(--border-color);
    }
    .nav-btn {
      padding: 4px 8px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.07);
      font-size: 12px;
      flex-shrink: 0;
    }
    .nav-btn:hover:not(:disabled) { background: var(--bg-hover); }
    .nav-btn:disabled { opacity: 0.4; cursor: not-allowed; }
    .current-path-input {
      flex: 1;
      font-family: var(--font-mono);
      font-size: 11.5px;
      color: var(--text-primary);
      padding: 4px 8px;
      background: var(--bg-app);
      border-radius: 4px;
      border: 1px solid var(--border-color);
    }
    .dir-list {
      flex: 1;
      overflow-y: auto;
      padding: 6px 0;
    }
    .dir-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      cursor: pointer;
      font-size: 12.5px;
    }
    .dir-row:hover { background: var(--bg-hover); }
    .dir-row.selected { background: var(--bg-active); }
    .folder-name { flex: 1; }
    .git-badge {
      font-size: 10px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 4px;
      background: rgba(63, 185, 80, 0.2);
      color: var(--accent);
      border: 1px solid rgba(63, 185, 80, 0.4);
    }
    .empty-dir {
      padding: 24px;
      text-align: center;
      color: var(--text-muted);
    }
    .modal-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 14px;
      background: #141820;
      border-top: 1px solid var(--border-color);
    }
    .hint {
      font-size: 11px;
      color: var(--text-muted);
    }
    .footer-actions {
      display: flex;
      gap: 8px;
    }
    .btn-cancel {
      padding: 6px 12px;
      border-radius: 5px;
      background: rgba(255, 255, 255, 0.08);
      font-size: 12px;
    }
    .btn-open {
      padding: 6px 14px;
      border-radius: 5px;
      background: var(--accent-blue);
      color: #0d1117;
      font-weight: 700;
      font-size: 12px;
    }
    .btn-open:disabled { opacity: 0.4; cursor: not-allowed; }
  `]
})
export class FolderPickerModalComponent implements OnInit {
  private readonly api = inject(GitApiService);
  private readonly store = inject(RepoStore);

  readonly currentPath = signal('');
  readonly pathInput = signal('');
  readonly parentPath = signal<string | null>(null);
  readonly currentIsGit = signal(false);
  readonly entries = signal<DirEntry[]>([]);
  readonly selectedPath = signal<string | null>(null);
  readonly selectedIsGit = signal(false);

  ngOnInit(): void {
    this.loadDir();
  }

  async loadDir(path?: string): Promise<void> {
    const res = await firstValueFrom(this.api.browseDirectory(path));
    this.currentPath.set(res.currentPath);
    this.pathInput.set(res.currentPath);
    this.parentPath.set(res.parentPath);
    this.currentIsGit.set(res.isGitRepo);
    this.entries.set(res.entries);
    this.selectedPath.set(null);
    this.selectedIsGit.set(false);
  }

  goUp(): void {
    const p = this.parentPath();
    if (p) this.loadDir(p);
  }

  selectEntry(entry: DirEntry): void {
    this.selectedPath.set(entry.path);
    this.selectedIsGit.set(entry.isGitRepo);
  }

  async openOrEnter(entry: DirEntry): Promise<void> {
    if (entry.isGitRepo) {
      await this.store.openRepositoryPath(entry.path);
      this.close();
    } else {
      await this.loadDir(entry.path);
    }
  }

  canOpenSelected(): boolean {
    return (this.selectedPath() !== null && this.selectedIsGit()) || this.currentIsGit();
  }

  async confirmSelection(): Promise<void> {
    const target = this.selectedPath() && this.selectedIsGit()
      ? this.selectedPath()!
      : this.currentIsGit()
        ? this.currentPath()
        : null;
    if (!target) return;
    await this.store.openRepositoryPath(target);
    this.close();
  }

  close(): void {
    this.store.folderPickerOpen.set(false);
  }
}
