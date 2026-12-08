import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { GitApiService } from '../../core/services/git-api.service';
import { RepoStore } from '../../core/state/repo.store';
import { AuthorAvatarComponent } from '../../shared/author-avatar/author-avatar.component';

@Component({
  selector: 'app-right-sidebar',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, AuthorAvatarComponent],
  template: `
    <div class="right-sidebar">
      @if (store.selectedMode() === 'WIP') {
        <div class="panel-header">
          <span class="panel-title">Working Changes ({{ store.wipCount() }})</span>
        </div>
        <div class="wip-panel">
          <!-- UNSTAGED FILES -->
          <div class="file-section">
            <div class="section-bar">
              <span>Unstaged Files ({{ store.sortedUnstaged().length }})</span>
              <div class="bar-actions">
                @if (store.conflictedFiles().length > 0 || store.status()?.inProgressOp) {
                  <button class="abort-btn" type="button" (click)="store.abortMerge()">{{ abortLabel() }}</button>
                }
                <button
                  class="discard-all-btn"
                  type="button"
                  (click)="discardAll()"
                  [disabled]="!(store.sortedUnstaged().length)"
                  title="Discard all unstaged changes and remove untracked files"
                >
                  Discard All
                </button>
                <button (click)="stageAll()" [disabled]="!(store.sortedUnstaged().length)">Stage All</button>
              </div>
            </div>
            <div class="file-list">
              @for (f of store.sortedUnstaged(); track f.path) {
                @if (f.changeType === 'CONFLICT') {
                  <div class="file-row conflict-row" (click)="store.openConflictResolver(f.path)">
                    <span class="status-badge conflict">!</span>
                    <span class="file-path" [title]="f.path">{{ f.path }}</span>
                    <span class="resolve-hint">Resolve</span>
                  </div>
                } @else {
                  <div class="file-row" (click)="store.openWorkingDiff(f.path, false)">
                    <span class="status-badge" [class]="f.changeType.toLowerCase()">{{ shortType(f.changeType) }}</span>
                    <span class="file-path" [title]="f.path">{{ f.path }}</span>
                    <div class="file-actions" (click)="$event.stopPropagation()">
                      <button title="Stage file" (click)="stageFile(f.path)">
                        <lucide-icon name="plus" [size]="12"></lucide-icon>
                      </button>
                      <button title="Discard changes" (click)="discardFile(f.path)">
                        <lucide-icon name="rotate-ccw" [size]="12"></lucide-icon>
                      </button>
                    </div>
                  </div>
                }
              }
              @if (!(store.sortedUnstaged().length)) {
                <div class="empty-note">No unstaged changes</div>
              }
            </div>
          </div>

          <!-- STAGED FILES -->
          <div class="file-section">
            <div class="section-bar">
              <span>Staged Files ({{ store.status()?.staged?.length || 0 }})</span>
              <div class="bar-actions">
                <button (click)="unstageAll()" [disabled]="!(store.status()?.staged?.length)">Unstage All</button>
              </div>
            </div>
            <div class="file-list">
              @for (f of store.status()?.staged || []; track f.path) {
                <div class="file-row" (click)="store.openWorkingDiff(f.path, true)">
                  <span class="status-badge" [class]="f.changeType.toLowerCase()">{{ shortType(f.changeType) }}</span>
                  <span class="file-path" [title]="f.path">{{ f.path }}</span>
                  <div class="file-actions" (click)="$event.stopPropagation()">
                    <button title="Unstage file" (click)="unstageFile(f.path)">
                      <lucide-icon name="minus" [size]="12"></lucide-icon>
                    </button>
                  </div>
                </div>
              }
              @if (!(store.status()?.staged?.length)) {
                <div class="empty-note">No staged changes</div>
              }
            </div>
          </div>

          <!-- COMMIT BOX -->
          <div class="commit-box">
            <div class="commit-box-header">
              <span class="box-title">Commit Message</span>
              <div class="commit-helpers">
                <button
                  class="helper-btn"
                  type="button"
                  (click)="loadLastMessage()"
                  title="Fill with last commit message from current branch"
                >
                  <lucide-icon name="rotate-ccw" [size]="11"></lucide-icon>
                  <span>Last msg</span>
                </button>
                <label class="amend-toggle" title="Amend previous commit (HEAD)">
                  <input
                    type="checkbox"
                    [ngModel]="amend()"
                    (ngModelChange)="onAmendToggle($event)"
                  />
                  <span>Amend</span>
                </label>
              </div>
            </div>

            <input
              type="text"
              class="summary-input"
              [ngModel]="summary()"
              (ngModelChange)="summary.set($event)"
              placeholder="Commit summary (required)"
            />
            <textarea
              class="desc-input"
              rows="4"
              [ngModel]="description()"
              (ngModelChange)="description.set($event)"
              placeholder="Extended description (optional)"
            ></textarea>

            <button
              class="commit-btn"
              [disabled]="!canCommit()"
              (click)="submitCommit()"
            >
              {{ amend() ? 'Amend Commit' : 'Commit Changes' }}
              @if (store.status()?.staged?.length; as n) {
                ({{ n }} file{{ n === 1 ? '' : 's' }})
              }
            </button>
          </div>
        </div>
      } @else {
        @if (store.commitDetails(); as cd) {
          <div class="panel-header">
            <span class="panel-title">Commit Info</span>
            <button class="panel-close" (click)="store.selectWip()" title="Back to Working Changes">
              <lucide-icon name="x" [size]="14"></lucide-icon>
            </button>
          </div>
          <div class="commit-details">
            <div class="detail-block">
              <div class="detail-author-row">
                <app-author-avatar [name]="cd.authorName" [email]="cd.authorEmail" [size]="32" />
                <div class="author-meta">
                  <div class="detail-author">{{ cd.authorName }}</div>
                  <div class="detail-email">{{ cd.authorEmail }}</div>
                </div>
              </div>
              <div class="detail-sha">
                <span>{{ cd.sha.substring(0, 10) }}</span>
                <button (click)="copySha(cd.sha)" title="Copy full SHA">Copy SHA</button>
              </div>
              <div class="detail-date">{{ formatDateTime(cd.timestamp) }}</div>
            </div>

          <pre class="detail-message">{{ cd.fullMessage }}</pre>

          @if (cd.parentIds.length > 0) {
            <div class="parents-row">
              <span class="muted">Parents:</span>
              @for (p of cd.parentIds; track p) {
                <button class="parent-link" (click)="store.selectCommit(p)">{{ p.substring(0, 7) }}</button>
              }
            </div>
          }

          <div class="section-bar">
            <span>Changed Files ({{ cd.files.length }})</span>
          </div>
          <div class="file-list">
            @for (f of cd.files; track f.path) {
              <div class="file-row" (click)="store.openCommitFileDiff(cd.sha, f.path)">
                <span class="status-badge" [class]="f.changeType.toLowerCase()">{{ shortType(f.changeType) }}</span>
                <span class="file-path" [title]="f.path">{{ f.path }}</span>
              </div>
            }
          </div>
          </div>
        }
      }
    </div>
  `,
  styles: [`
    .right-sidebar {
      display: flex;
      flex-direction: column;
      height: 100%;
      background: var(--bg-panel);
      border-left: 1px solid var(--border-color);
      overflow: hidden;
    }
    .panel-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 32px;
      padding: 0 10px;
      border-bottom: 1px solid var(--border-color);
      background: var(--bg-bar);
      flex-shrink: 0;
    }
    .conflict-banner {
      border-bottom: 1px solid rgba(210, 153, 34, 0.35);
      background: rgba(210, 153, 34, 0.08);
    }
    .conflict-banner-title {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 7px 10px;
      font-size: 11.5px;
      font-weight: 700;
      color: var(--accent-orange);
    }
    .abort-btn {
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 4px;
      background: rgba(248, 81, 73, 0.18);
      color: #ffdcd7;
    }
    .abort-btn:hover {
      background: rgba(248, 81, 73, 0.32);
    }
    .discard-all-btn:not(:disabled):hover {
      background: rgba(248, 81, 73, 0.22);
      color: var(--accent-red);
    }
    .conflict-row {
      background: rgba(210, 153, 34, 0.04);
    }
    .status-badge.conflict {
      background: rgba(210, 153, 34, 0.25);
      color: var(--accent-orange);
    }
    .resolve-hint {
      font-size: 10.5px;
      font-weight: 600;
      color: var(--accent-orange);
    }
    .panel-title {
      font-size: 12px;
      font-weight: 700;
      color: var(--text-primary);
    }
    .panel-close {
      width: 22px;
      height: 22px;
      border-radius: 4px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--text-secondary);
    }
    .panel-close:hover {
      background: rgba(255, 255, 255, 0.08);
      color: var(--text-primary);
    }
    .detail-author-row {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 4px;
    }
    .author-meta {
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .detail-author {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .detail-email {
      font-size: 11px;
      color: var(--text-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .wip-panel, .commit-details {
      display: flex;
      flex-direction: column;
      flex: 1;
      overflow: hidden;
    }
    .file-section {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-height: 90px;
      border-bottom: 1px solid var(--border-color);
      overflow: hidden;
    }
    .section-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 10px;
      font-size: 11px;
      font-weight: 700;
      color: var(--text-secondary);
      background: var(--bg-panel-alt);
      border-bottom: 1px solid var(--border-color);
      flex-shrink: 0;
    }
    .bar-actions button {
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 4px;
      background: rgba(88, 166, 255, 0.14);
      color: var(--accent-blue);
    }
    .bar-actions button:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .file-list {
      flex: 1;
      overflow-y: auto;
      padding: 4px 0;
    }
    .file-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      font-size: 12px;
      cursor: pointer;
    }
    .file-row:hover {
      background: var(--bg-hover);
    }
    .status-badge {
      width: 16px;
      height: 16px;
      border-radius: 3px;
      font-size: 10px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .status-badge.modified, .status-badge.modify { background: rgba(210, 153, 34, 0.22); color: var(--accent-orange); }
    .status-badge.added, .status-badge.add, .status-badge.untracked { background: rgba(63, 185, 80, 0.22); color: var(--accent); }
    .status-badge.deleted, .status-badge.delete { background: rgba(248, 81, 73, 0.22); color: var(--accent-red); }
    .status-badge.conflict { background: rgba(248, 81, 73, 0.4); color: #fff; }
    .file-path {
      flex: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--text-primary);
    }
    .file-actions {
      display: none;
      gap: 4px;
    }
    .file-row:hover .file-actions {
      display: flex;
    }
    .file-actions button {
      width: 20px;
      height: 18px;
      border-radius: 3px;
      background: rgba(255, 255, 255, 0.1);
      color: var(--text-primary);
      font-weight: 700;
    }
    .empty-note {
      padding: 12px;
      font-size: 12px;
      color: var(--text-muted);
      text-align: center;
    }
    .commit-box {
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      background: var(--bg-bar);
      flex-shrink: 0;
    }
    .commit-box-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .box-title {
      font-size: 11px;
      font-weight: 700;
      color: var(--text-secondary);
      text-transform: uppercase;
    }
    .commit-helpers {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .helper-btn {
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.08);
      color: var(--accent-blue);
    }
    .helper-btn:hover {
      background: rgba(88, 166, 255, 0.2);
    }
    .amend-toggle {
      display: flex;
      align-items: center;
      gap: 4px;
      font-size: 11.5px;
      color: var(--accent-orange);
      cursor: pointer;
    }
    .summary-input, .desc-input {
      width: 100%;
      padding: 6px 8px;
      font-size: 12px;
    }
    .desc-input {
      resize: vertical;
      min-height: 62px;
    }
    .commit-btn {
      height: 32px;
      border-radius: 5px;
      background: var(--accent);
      color: #0d1117;
      font-weight: 700;
      font-size: 12.5px;
    }
    .commit-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .detail-block {
      padding: 10px;
      border-bottom: 1px solid var(--border-color);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .detail-sha {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-family: var(--font-mono);
      color: var(--accent-blue);
      font-size: 12px;
    }
    .detail-sha button {
      font-size: 11px;
      padding: 2px 6px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.08);
      color: var(--text-secondary);
    }
    .detail-author { font-size: 12px; color: var(--text-primary); }
    .detail-date { font-size: 11px; color: var(--text-muted); }
    .detail-message {
      margin: 0;
      padding: 10px;
      font-family: var(--font-mono);
      font-size: 12px;
      white-space: pre-wrap;
      background: var(--bg-app);
      border-bottom: 1px solid var(--border-color);
      max-height: 160px;
      overflow-y: auto;
      user-select: text;
    }
    .parents-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      font-size: 11px;
      border-bottom: 1px solid var(--border-color);
    }
    .muted { color: var(--text-muted); }
    .parent-link {
      font-family: var(--font-mono);
      color: var(--accent-blue);
      padding: 1px 5px;
      border-radius: 3px;
      background: rgba(88, 166, 255, 0.12);
    }
  `]
})
export class RightSidebarComponent {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);

  readonly summary = signal('');
  readonly description = signal('');
  readonly amend = signal(false);

  shortType(t: string): string {
    if (t.startsWith('M')) return 'M';
    if (t.startsWith('A')) return 'A';
    if (t.startsWith('D')) return 'D';
    if (t.startsWith('U')) return '?';
    if (t.startsWith('R')) return 'R';
    return '!';
  }

  canCommit(): boolean {
    const hasMsg = this.summary().trim().length > 0;
    const hasStaged = (this.store.status()?.staged?.length ?? 0) > 0;
    const readyToConcludeMerge = !!this.store.status()?.inProgressOp && this.store.conflictedFiles().length === 0;
    return !!this.store.activeTabId() && hasMsg && (hasStaged || this.amend() || readyToConcludeMerge);
  }

  abortLabel(): string {
    switch (this.store.status()?.inProgressOp) {
      case 'REBASE': return 'Abort Rebase';
      case 'CHERRY_PICK': return 'Abort Cherry-Pick';
      case 'REVERT': return 'Abort Revert';
      default: return 'Abort Merge';
    }
  }

  stageFile(path: string): void {
    this.store.runGitAction('Stage', id => firstValueFrom(this.api.stage(id, [path])));
  }

  stageAll(): void {
    this.store.runGitAction('Stage All', id => firstValueFrom(this.api.stage(id, [])));
  }

  unstageFile(path: string): void {
    this.store.runGitAction('Unstage', id => firstValueFrom(this.api.unstage(id, [path])));
  }

  unstageAll(): void {
    this.store.runGitAction('Unstage All', id => firstValueFrom(this.api.unstage(id, [])));
  }

  discardFile(path: string): void {
    if (!window.confirm(`Discard all local changes in "${path}"?`)) return;
    this.store.runGitAction('Discard', id => firstValueFrom(this.api.discard(id, [path])));
  }

  discardAll(): void {
    const count = this.store.sortedUnstaged().length;
    if (!count) return;
    if (!window.confirm(`Discard ALL unstaged changes (${count} file${count === 1 ? '' : 's'}) and remove untracked files?`)) return;
    this.store.runGitAction('Discard All', id => firstValueFrom(this.api.discard(id, [])));
  }

  async loadLastMessage(): Promise<void> {
    const full = await this.store.fetchLastCommitMessage();
    if (!full) return;
    const lines = full.split('\n');
    this.summary.set(lines[0] || '');
    this.description.set(lines.slice(1).join('\n').trim());
  }

  async onAmendToggle(checked: boolean): Promise<void> {
    this.amend.set(checked);
    if (checked && !this.summary().trim()) {
      await this.loadLastMessage();
    }
  }

  async submitCommit(): Promise<void> {
    const msg = this.description().trim()
      ? `${this.summary().trim()}\n\n${this.description().trim()}`
      : this.summary().trim();
    const res = await this.store.runGitAction(this.amend() ? 'Amend Commit' : 'Commit', id =>
      firstValueFrom(this.api.commit(id, msg, this.amend()))
    );
    if (res?.success) {
      this.summary.set('');
      this.description.set('');
      this.amend.set(false);
      this.store.closeDiff();
    }
  }

  copySha(sha: string): void {
    navigator.clipboard?.writeText(sha);
    this.store.showToast('info', `Copied ${sha.substring(0, 10)}`);
  }

  formatDateTime(ts: number): string {
    return new Date(ts).toLocaleString();
  }
}
