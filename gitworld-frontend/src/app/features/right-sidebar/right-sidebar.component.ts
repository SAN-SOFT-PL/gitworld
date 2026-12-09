import { ChangeDetectionStrategy, Component, HostListener, computed, inject, signal } from '@angular/core';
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
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="right-sidebar">
      @if (store.status()?.inProgressOp || store.conflictedFiles().length > 0) {
        <div class="op-banner">
          <span class="op-banner-text">
            {{ store.status()?.inProgressOp || 'CONFLICT' }} in progress
          </span>
          <div class="op-banner-actions">
            @if (store.status()?.inProgressOp === 'REBASE' && store.conflictedFiles().length === 0) {
              <button
                type="button"
                class="continue-op-btn"
                (click)="store.continueOperation()"
                title="Continue rebase"
              >
                Continue
              </button>
            }
            <button
              type="button"
              class="abort-btn"
              (click)="store.abortMerge()"
              [title]="abortLabel()"
            >
              {{ abortLabel() }}
            </button>
          </div>
        </div>
      }
      @if (store.selectedMode() === 'WIP') {
        <div class="panel-header">
          <span class="panel-title">Working Changes ({{ store.wipCount() }})</span>
          <div class="panel-header-actions">
            <button
              type="button"
              class="sort-toggle-btn"
              (click)="store.repoFilePickerOpen.set(true)"
              title="Open any repository file to view or comment (Ctrl+P)"
            >
              Open File
            </button>
            <button
              type="button"
              class="sort-toggle-btn"
              [class.active]="fileSortMode() !== 'default'"
              (click)="cycleSortMode()"
              [title]="sortTooltip()"
            >
              {{ sortLabel() }}
            </button>
          </div>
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
              @for (f of displayedUnstaged(); track f.path) {
                @if (f.changeType === 'CONFLICT') {
                  <div
                    class="file-row conflict-row"
                    (click)="store.openConflictResolver(f.path)"
                    (contextmenu)="openFileMenu($event, f, 'unstaged')"
                  >
                    <span class="status-badge conflict">!</span>
                    <span class="file-path" [title]="f.path">
                      @if (dirPart(f.path)) {
                        <span class="file-dir">{{ dirPart(f.path) }}</span>
                      }
                      <span class="file-name">{{ fileNamePart(f.path) }}</span>
                    </span>
                    <span class="resolve-hint">Resolve</span>
                  </div>
                } @else {
                  <div
                    class="file-row"
                    [class.active-file]="isActiveFile(f.path, false)"
                    (click)="store.openWorkingDiff(f.path, false)"
                    (contextmenu)="openFileMenu($event, f, 'unstaged')"
                  >
                    <span class="status-badge" [class]="f.changeType.toLowerCase()">{{ shortType(f.changeType) }}</span>
                    <span class="file-path" [title]="f.path">
                      @if (dirPart(f.path)) {
                        <span class="file-dir">{{ dirPart(f.path) }}</span>
                      }
                      <span class="file-name">{{ fileNamePart(f.path) }}</span>
                    </span>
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
              @for (f of displayedStaged(); track f.path) {
                <div
                  class="file-row"
                  [class.active-file]="isActiveFile(f.path, true)"
                  (click)="store.openWorkingDiff(f.path, true)"
                  (contextmenu)="openFileMenu($event, f, 'staged')"
                >
                  <span class="status-badge" [class]="f.changeType.toLowerCase()">{{ shortType(f.changeType) }}</span>
                  <span class="file-path" [title]="f.path">
                    @if (dirPart(f.path)) {
                      <span class="file-dir">{{ dirPart(f.path) }}</span>
                    }
                    <span class="file-name">{{ fileNamePart(f.path) }}</span>
                  </span>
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
            <div class="bar-actions">
              <button
                type="button"
                class="sort-toggle-btn"
                [class.active]="fileSortMode() !== 'default'"
                (click)="cycleSortMode()"
                [title]="sortTooltip()"
              >
                {{ sortLabel() }}
              </button>
            </div>
          </div>
          <div class="file-list">
            @for (f of displayedCommitFiles(); track f.path) {
              <div
                class="file-row"
                [class.active-file]="isActiveFile(f.path)"
                (click)="store.openCommitFileDiff(cd.sha, f.path)"
                (contextmenu)="openFileMenu($event, f, 'commit')"
              >
                <span class="status-badge" [class]="f.changeType.toLowerCase()">{{ shortType(f.changeType) }}</span>
                <span class="file-path" [title]="f.path">
                  @if (dirPart(f.path)) {
                    <span class="file-dir">{{ dirPart(f.path) }}</span>
                  }
                  <span class="file-name">{{ fileNamePart(f.path) }}</span>
                </span>
              </div>
            }
          </div>
          </div>
        }
      }

      @if (fileMenu(); as fm) {
        <div
          class="file-ctx-menu"
          [style.left.px]="fm.x"
          [style.top.px]="fm.y"
          (click)="$event.stopPropagation()"
        >
          @if (fm.section === 'unstaged') {
            @if (fm.file.changeType === 'CONFLICT') {
              <button class="ctx-item" (click)="menuResolve(fm.file.path)">Resolve conflicts</button>
              <button class="ctx-item danger" (click)="menuAbortMerge()">{{ abortLabel() }}</button>
            } @else {
              <button class="ctx-item" (click)="menuStage(fm.file.path)">Stage</button>
              <button class="ctx-item danger" (click)="menuDiscard(fm.file.path)">Discard changes</button>
              <button class="ctx-item" (click)="menuIgnore(fm.file.path)">Ignore file (.gitignore)</button>
              @if (dirPart(fm.file.path)) {
                <button class="ctx-item" (click)="menuIgnore(dirPart(fm.file.path))">Ignore folder ({{ dirPart(fm.file.path) }})</button>
              }
              @if (extPattern(fm.file.path); as extPat) {
                <button class="ctx-item" (click)="menuIgnore(extPat)">Ignore {{ extPat }}</button>
              }
            }
            <div class="ctx-sep"></div>
          } @else if (fm.section === 'staged') {
            <button class="ctx-item" (click)="menuUnstage(fm.file.path)">Unstage</button>
            <button class="ctx-item" (click)="menuIgnore(fm.file.path)">Ignore file (.gitignore)</button>
            @if (dirPart(fm.file.path)) {
              <button class="ctx-item" (click)="menuIgnore(dirPart(fm.file.path))">Ignore folder ({{ dirPart(fm.file.path) }})</button>
            }
            @if (extPattern(fm.file.path); as extPat) {
              <button class="ctx-item" (click)="menuIgnore(extPat)">Ignore {{ extPat }}</button>
            }
            <div class="ctx-sep"></div>
          }
          <button class="ctx-item" (click)="menuBlame(fm)">Blame</button>
          <button class="ctx-item" (click)="menuOpenInDefault(fm.file.path)">Open file in default program</button>
          <button class="ctx-item" (click)="menuShowInFolder(fm.file.path)">Show in folder</button>
          <div class="ctx-sep"></div>
          <button class="ctx-item" (click)="menuCopyPath(fm.file.path, false)">Copy file path</button>
          <button class="ctx-item" (click)="menuCopyPath(fm.file.path, true)">Copy full path</button>
        </div>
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
    .op-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 10px;
      background: rgba(210, 153, 34, 0.14);
      border-bottom: 1px solid rgba(210, 153, 34, 0.4);
      flex-shrink: 0;
    }
    .op-banner-text {
      font-size: 11px;
      font-weight: 700;
      color: var(--accent-orange);
      letter-spacing: 0.03em;
    }
    .op-banner-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .continue-op-btn {
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 4px;
      background: rgba(63, 185, 80, 0.22);
      color: var(--accent);
      border: 1px solid rgba(63, 185, 80, 0.45);
    }
    .continue-op-btn:hover {
      background: rgba(63, 185, 80, 0.34);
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
    :host-context([data-theme='light']) .abort-btn {
      background: rgba(207, 34, 46, 0.12);
      border: 1px solid rgba(207, 34, 46, 0.45);
      color: #cf222e;
    }
    :host-context([data-theme='light']) .abort-btn:hover {
      background: rgba(207, 34, 46, 0.22);
      color: #a40e26;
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
      position: relative;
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
      min-width: 0;
      display: flex;
      align-items: center;
      overflow: hidden;
    }
    .file-dir {
      flex: 0 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--text-muted);
    }
    .file-name {
      flex: 0 0 auto;
      white-space: nowrap;
      color: var(--text-primary);
    }
    .file-actions {
      position: absolute;
      right: 6px;
      top: 50%;
      transform: translateY(-50%);
      display: flex;
      gap: 4px;
      opacity: 0;
      pointer-events: none;
      padding: 2px 4px;
      border-radius: 4px;
      background: var(--bg-panel-alt);
      box-shadow: -8px 0 10px var(--bg-panel-alt);
      transition: opacity 0.12s ease;
    }
    .file-row:hover .file-actions {
      opacity: 1;
      pointer-events: auto;
    }
    .file-row.active-file {
      background: var(--bg-active);
      box-shadow: inset 2px 0 0 var(--accent-blue);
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
    .panel-header-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .sort-toggle-btn {
      font-size: 10.5px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 4px;
      background: rgba(148, 163, 184, 0.12);
      color: var(--text-secondary);
      border: 1px solid transparent;
    }
    .sort-toggle-btn:hover {
      background: var(--bg-hover);
      color: var(--text-primary);
    }
    .sort-toggle-btn.active {
      background: rgba(56, 189, 248, 0.18);
      border-color: rgba(56, 189, 248, 0.45);
      color: var(--accent-blue);
    }
    .file-ctx-menu {
      position: fixed;
      z-index: 10020;
      min-width: 210px;
      background: var(--bg-panel-alt);
      border: 1px solid var(--border-color);
      border-radius: 6px;
      padding: 5px 0;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
    }
    .file-ctx-menu .ctx-item {
      display: flex;
      align-items: center;
      width: 100%;
      text-align: left;
      padding: 6px 14px;
      font-size: 12px;
      color: var(--text-primary);
    }
    .file-ctx-menu .ctx-item:hover {
      background: var(--accent-blue);
      color: #0d1117;
      font-weight: 500;
    }
    .file-ctx-menu .ctx-item.danger:hover {
      background: var(--accent-red);
      color: #ffffff;
    }
    .file-ctx-menu .ctx-sep {
      height: 1px;
      background: var(--border-color);
      margin: 4px 0;
    }
  `]
})
export class RightSidebarComponent {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);

  readonly summary = this.store.commitSummary;
  readonly description = this.store.commitDescription;
  readonly amend = signal(false);
  readonly fileSortMode = signal<'default' | 'name-asc' | 'name-desc'>(this.loadSortMode());
  readonly fileMenu = signal<{ x: number; y: number; file: any; section: 'unstaged' | 'staged' | 'commit' } | null>(null);

  readonly displayedUnstaged = computed(() => this.sortFiles(this.store.sortedUnstaged(), true));
  readonly displayedStaged = computed(() => this.sortFiles(this.store.status()?.staged ?? [], false));
  readonly displayedCommitFiles = computed(() => this.sortFiles(this.store.commitDetails()?.files ?? [], false));

  cycleSortMode(): void {
    const cur = this.fileSortMode();
    const next: 'default' | 'name-asc' | 'name-desc' =
      cur === 'default' ? 'name-asc' : (cur === 'name-asc' ? 'name-desc' : 'default');
    this.fileSortMode.set(next);
    try {
      localStorage.setItem('gitworld.fileSort', next);
    } catch {
    }
  }

  sortLabel(): string {
    switch (this.fileSortMode()) {
      case 'name-asc': return '↑ A-Z';
      case 'name-desc': return '↓ Z-A';
      default: return '↕ Path';
    }
  }

  sortTooltip(): string {
    switch (this.fileSortMode()) {
      case 'name-asc': return 'Sorted by file name (A-Z) — click for Z-A';
      case 'name-desc': return 'Sorted by file name (Z-A) — click for Path order';
      default: return 'Sorted by path — click to sort by file name (A-Z)';
    }
  }

  private sortFiles<T extends { path: string; changeType: string }>(list: T[], keepConflictsFirst: boolean): T[] {
    const mode = this.fileSortMode();
    if (mode === 'default') {
      return [...list].sort((a, b) => {
        if (keepConflictsFirst) {
          const ac = a.changeType === 'CONFLICT' ? 0 : 1;
          const bc = b.changeType === 'CONFLICT' ? 0 : 1;
          if (ac !== bc) return ac - bc;
        }
        return this.comparePaths(a.path, b.path);
      });
    }
    const dir = mode === 'name-asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (keepConflictsFirst) {
        const ac = a.changeType === 'CONFLICT' ? 0 : 1;
        const bc = b.changeType === 'CONFLICT' ? 0 : 1;
        if (ac !== bc) return ac - bc;
      }
      const na = this.fileNamePart(a.path).toLowerCase();
      const nb = this.fileNamePart(b.path).toLowerCase();
      const cmp = na.localeCompare(nb);
      return cmp !== 0 ? cmp * dir : this.comparePaths(a.path, b.path) * dir;
    });
  }

  private comparePaths(a: string, b: string): number {
    const pa = a.split('/');
    const pb = b.split('/');
    const len = Math.min(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const cmp = pa[i].toLowerCase().localeCompare(pb[i].toLowerCase());
      if (cmp !== 0) return cmp;
    }
    return pa.length - pb.length;
  }

  private loadSortMode(): 'default' | 'name-asc' | 'name-desc' {
    try {
      const v = localStorage.getItem('gitworld.fileSort');
      return (v === 'name-asc' || v === 'name-desc') ? v : 'default';
    } catch {
      return 'default';
    }
  }

  @HostListener('document:click')
  @HostListener('document:keydown.escape')
  closeFileMenu(): void {
    this.fileMenu.set(null);
  }

  @HostListener('window:keydown', ['$event'])
  onWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (this.store.activeConflict() || this.fileMenu()) return;

    const diff = this.store.activeDiff();
    if (!diff) return;

    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable ||
        !!target.closest('.xterm') ||
        !!target.closest('app-diff-viewer'))
    ) {
      return;
    }

    const delta = event.key === 'ArrowDown' ? 1 : -1;
    if (this.store.selectedMode() === 'COMMIT') {
      const cd = this.store.commitDetails();
      const files = this.displayedCommitFiles();
      if (!cd || files.length === 0) return;
      const idx = files.findIndex(f => f.path === diff.path);
      const nextIdx = idx === -1 ? 0 : Math.max(0, Math.min(files.length - 1, idx + delta));
      if (nextIdx === idx && idx !== -1) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      this.store.openCommitFileDiff(cd.sha, files[nextIdx].path);
      this.scrollActiveFileIntoView();
      return;
    }

    const staged = !!diff.staged;
    const files = staged ? this.displayedStaged() : this.displayedUnstaged();
    if (files.length === 0) return;
    const idx = files.findIndex(f => f.path === diff.path);
    const nextIdx = idx === -1 ? 0 : Math.max(0, Math.min(files.length - 1, idx + delta));
    if (nextIdx === idx && idx !== -1) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    const nextFile = files[nextIdx];
    if (nextFile.changeType === 'CONFLICT') {
      this.store.openConflictResolver(nextFile.path);
    } else {
      this.store.openWorkingDiff(nextFile.path, staged);
    }
    this.scrollActiveFileIntoView();
  }

  isActiveFile(path: string, staged?: boolean): boolean {
    const diff = this.store.activeDiff();
    if (!diff || diff.path !== path) return false;
    if (staged === undefined) return !diff.editable;
    return !!diff.editable && !!diff.staged === staged;
  }

  private scrollActiveFileIntoView(): void {
    setTimeout(() => {
      const el = document.querySelector('.right-sidebar .file-row.active-file');
      el?.scrollIntoView({ block: 'nearest' });
    }, 20);
  }

  dirPart(path: string): string {
    const idx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
    return idx >= 0 ? path.slice(0, idx + 1) : '';
  }

  fileNamePart(path: string): string {
    const idx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
    return idx >= 0 ? path.slice(idx + 1) : path;
  }

  openFileMenu(event: MouseEvent, file: any, section: 'unstaged' | 'staged' | 'commit'): void {
    event.preventDefault();
    event.stopPropagation();
    const x = Math.min(event.clientX, window.innerWidth - 230);
    const y = Math.min(event.clientY, window.innerHeight - 240);
    this.fileMenu.set({ x, y, file, section });
  }

  menuStage(path: string): void {
    this.closeFileMenu();
    this.stageFile(path);
  }

  menuUnstage(path: string): void {
    this.closeFileMenu();
    this.unstageFile(path);
  }

  menuDiscard(path: string): void {
    this.closeFileMenu();
    this.discardFile(path);
  }

  menuResolve(path: string): void {
    this.closeFileMenu();
    this.store.openConflictResolver(path);
  }

  menuAbortMerge(): void {
    this.closeFileMenu();
    this.store.abortMerge();
  }

  extPattern(path: string): string | null {
    const name = this.fileNamePart(path);
    const dot = name.lastIndexOf('.');
    if (dot <= 0 || dot >= name.length - 1) return null;
    return `*${name.slice(dot)}`;
  }

  async menuIgnore(pattern: string): Promise<void> {
    this.closeFileMenu();
    await this.store.addToGitignore(pattern);
  }

  async menuBlame(fm: { section: 'unstaged' | 'staged' | 'commit'; file: { path: string } }): Promise<void> {
    this.closeFileMenu();
    if (fm.section === 'commit') {
      const sha = this.store.commitDetails()?.sha;
      if (sha) {
        await this.store.openCommitFileDiff(sha, fm.file.path);
      }
    } else {
      await this.store.openWorkingDiff(fm.file.path, fm.section === 'staged');
    }
    const cur = this.store.activeDiff();
    if (cur && cur.path === fm.file.path) {
      this.store.activeDiff.set({ ...cur, openBlame: true });
    }
  }

  async menuOpenInDefault(relPath: string): Promise<void> {
    this.closeFileMenu();
    const full = this.resolveFullPath(relPath);
    if (!full) return;
    const desktop = (window as any).gitworldDesktop;
    if (desktop?.openFilePath) {
      await desktop.openFilePath(full);
    }
  }

  async menuShowInFolder(relPath: string): Promise<void> {
    this.closeFileMenu();
    const full = this.resolveFullPath(relPath);
    if (!full) return;
    const desktop = (window as any).gitworldDesktop;
    if (desktop?.showInFolder) {
      await desktop.showInFolder(full);
    }
  }

  async menuCopyPath(relPath: string, fullPath: boolean): Promise<void> {
    this.closeFileMenu();
    const text = fullPath ? (this.resolveFullPath(relPath) || relPath) : relPath;
    try {
      const desktop = (window as any).gitworldDesktop;
      if (desktop?.copyText) {
        await desktop.copyText(text);
      } else {
        await navigator.clipboard.writeText(text);
      }
      this.store.showToast('info', fullPath ? 'Copied full path' : 'Copied file path');
    } catch {
    }
  }

  private resolveFullPath(relPath: string): string {
    const repoPath = this.store.activeTab()?.path;
    if (!repoPath) return '';
    const sep = repoPath.includes('\\') ? '\\' : '/';
    const cleanRepo = repoPath.replace(/[\\/]+$/, '');
    const cleanRel = relPath.replace(/^[\\/]+/, '').replace(/[\\/]/g, sep);
    return `${cleanRepo}${sep}${cleanRel}`;
  }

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

  async stageFile(path: string): Promise<void> {
    const wasActive = this.isActiveFile(path, false);
    const oldIdx = wasActive ? this.displayedUnstaged().findIndex(f => f.path === path) : -1;
    const res = await this.store.runGitAction('Stage', id => firstValueFrom(this.api.stage(id, [path])));
    if (res?.success && wasActive) {
      await this.selectNextAfterRemoval(false, oldIdx);
    }
  }

  stageAll(): void {
    this.store.runGitAction('Stage All', id => firstValueFrom(this.api.stage(id, [])));
  }

  async unstageFile(path: string): Promise<void> {
    const wasActive = this.isActiveFile(path, true);
    const oldIdx = wasActive ? this.displayedStaged().findIndex(f => f.path === path) : -1;
    const res = await this.store.runGitAction('Unstage', id => firstValueFrom(this.api.unstage(id, [path])));
    if (res?.success && wasActive) {
      await this.selectNextAfterRemoval(true, oldIdx);
    }
  }

  unstageAll(): void {
    this.store.runGitAction('Unstage All', id => firstValueFrom(this.api.unstage(id, [])));
  }

  async discardFile(path: string): Promise<void> {
    if (!window.confirm(`Discard all local changes in "${path}"?`)) return;
    const wasActive = this.isActiveFile(path, false);
    const oldIdx = wasActive ? this.displayedUnstaged().findIndex(f => f.path === path) : -1;
    const res = await this.store.runGitAction('Discard', id => firstValueFrom(this.api.discard(id, [path])));
    if (res?.success && wasActive) {
      await this.selectNextAfterRemoval(false, oldIdx);
    }
  }

  private async selectNextAfterRemoval(staged: boolean, oldIdx: number): Promise<void> {
    const nextList = staged ? this.displayedStaged() : this.displayedUnstaged();
    if (nextList.length === 0) {
      this.store.closeDiff();
      return;
    }
    const nextIdx = Math.max(0, Math.min(oldIdx >= 0 ? oldIdx : 0, nextList.length - 1));
    const nextFile = nextList[nextIdx];
    if (nextFile.changeType === 'CONFLICT') {
      await this.store.openConflictResolver(nextFile.path);
    } else {
      await this.store.openWorkingDiff(nextFile.path, staged);
    }
    this.scrollActiveFileIntoView();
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
