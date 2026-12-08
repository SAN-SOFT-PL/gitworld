import { Component, ElementRef, HostListener, OnInit, ViewChild, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { GitApiService } from '../../core/services/git-api.service';
import { RepoStore } from '../../core/state/repo.store';

@Component({
  selector: 'app-repo-file-picker',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    <div class="rfp-backdrop" (click)="close()">
      <div class="rfp-modal" (click)="$event.stopPropagation()">
        <div class="rfp-search-row">
          <lucide-icon name="search" [size]="14" class="rfp-icon"></lucide-icon>
          <input
            #searchInput
            type="text"
            class="rfp-input"
            placeholder="Open any file in repository to view or comment... (Ctrl+P)"
            [(ngModel)]="query"
            (ngModelChange)="onQueryChange()"
            (keydown.arrowdown)="moveSelection(1, $event)"
            (keydown.arrowup)="moveSelection(-1, $event)"
            (keydown.enter)="openSelected($event)"
          />
          <button type="button" class="rfp-close" (click)="close()" title="Close (Esc)">
            <lucide-icon name="x" [size]="14"></lucide-icon>
          </button>
        </div>

        <div class="rfp-list">
          @if (loading()) {
            <div class="rfp-empty">Searching files...</div>
          } @else if (files().length === 0) {
            <div class="rfp-empty">No matching files found</div>
          } @else {
            @for (f of files(); track f; let i = $index) {
              <button
                type="button"
                class="rfp-item"
                [class.selected]="i === selectedIndex()"
                (mouseenter)="selectedIndex.set(i)"
                (click)="openFile(f)"
              >
                <lucide-icon name="file-code" [size]="13"></lucide-icon>
                <span class="rfp-path">{{ f }}</span>
              </button>
            }
          }
        </div>
      </div>
    </div>
  `,
  styles: [`
    .rfp-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.55);
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding-top: 72px;
      z-index: 9500;
    }
    .rfp-modal {
      width: min(70vw, 960px);
      max-width: calc(100vw - 32px);
      background: var(--bg-panel);
      border: 1px solid var(--border-color);
      border-radius: 10px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.55);
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .rfp-search-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      background: var(--bg-bar);
      border-bottom: 1px solid var(--border-color);
    }
    .rfp-icon {
      color: var(--text-muted);
      flex-shrink: 0;
    }
    .rfp-input {
      flex: 1;
      background: transparent;
      border: none;
      outline: none;
      color: var(--text-primary);
      font-size: 13px;
    }
    .rfp-close {
      color: var(--text-muted);
      padding: 2px;
      border-radius: 4px;
    }
    .rfp-close:hover {
      color: var(--text-primary);
      background: rgba(255, 255, 255, 0.08);
    }
    .rfp-list {
      max-height: 360px;
      overflow: auto;
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .rfp-empty {
      padding: 18px;
      text-align: center;
      font-size: 12px;
      color: var(--text-muted);
    }
    .rfp-item {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: max-content;
      width: 100%;
      padding: 6px 10px;
      border-radius: 6px;
      color: var(--text-secondary);
      font-size: 12px;
      text-align: left;
    }
    .rfp-item.selected,
    .rfp-item:hover {
      background: rgba(120, 183, 234, 0.16);
      color: var(--text-primary);
    }
    .rfp-path {
      font-family: var(--font-mono);
      white-space: nowrap;
    }
  `]
})
export class RepoFilePickerComponent implements OnInit {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);

  readonly files = signal<string[]>([]);
  readonly loading = signal(false);
  readonly selectedIndex = signal(0);
  query = '';
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  @ViewChild('searchInput') searchInputRef?: ElementRef<HTMLInputElement>;

  ngOnInit(): void {
    this.fetchFiles();
    setTimeout(() => this.searchInputRef?.nativeElement.focus(), 0);
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.store.repoFilePickerOpen.set(false);
  }

  onQueryChange(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.fetchFiles(), 120);
  }

  private async fetchFiles(): Promise<void> {
    const repoId = this.store.activeTabId();
    if (!repoId) return;
    this.loading.set(true);
    try {
      const list = await firstValueFrom(this.api.listRepoFiles(repoId, this.query));
      this.files.set(list);
      this.selectedIndex.set(0);
    } catch {
      this.files.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  moveSelection(delta: number, event: Event): void {
    event.preventDefault();
    const list = this.files();
    if (!list.length) return;
    const next = (this.selectedIndex() + delta + list.length) % list.length;
    this.selectedIndex.set(next);
  }

  async openSelected(event: Event): Promise<void> {
    event.preventDefault();
    const list = this.files();
    const target = list[this.selectedIndex()];
    if (target) {
      await this.openFile(target);
    }
  }

  async openFile(path: string): Promise<void> {
    this.store.repoFilePickerOpen.set(false);
    await this.store.openRepoFile(path);
  }
}
