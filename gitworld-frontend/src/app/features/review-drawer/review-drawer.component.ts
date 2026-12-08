import { Component, HostListener, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LucideAngularModule } from 'lucide-angular';
import { RepoStore } from '../../core/state/repo.store';
import { ReviewComment } from '../../core/models/git.models';

@Component({
  selector: 'app-review-drawer',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    <div class="review-drawer" (click)="clearMenuOpen.set(false)">
      <div class="rd-header">
        <div class="rd-title">
          <lucide-icon name="message-square" [size]="14"></lucide-icon>
          <span>Session {{ store.smartSessionId() }}</span>
          <span class="rd-count">{{ store.openSessionReviews().length }} open</span>
        </div>

        <div class="rd-header-actions">
          @if (store.sessionReviews().length > 0) {
            <div class="rd-clear-wrap" (click)="$event.stopPropagation()">
              <div class="rd-clear-split">
                <button
                  type="button"
                  class="rd-clear-btn main"
                  [disabled]="store.resolvedSessionReviews().length === 0"
                  (click)="clearClosed()"
                  title="Clear closed (resolved) comments"
                >
                  Clear Closed
                </button>
                <button
                  type="button"
                  class="rd-clear-btn caret"
                  (click)="clearMenuOpen.set(!clearMenuOpen())"
                  title="More clear options"
                >
                  <lucide-icon name="chevron-down" [size]="11"></lucide-icon>
                </button>
              </div>

              @if (clearMenuOpen()) {
                <div class="rd-clear-menu">
                  <button
                    type="button"
                    class="rd-clear-item"
                    [disabled]="store.resolvedSessionReviews().length === 0"
                    (click)="clearClosed()"
                  >
                    Clear Closed ({{ store.resolvedSessionReviews().length }})
                  </button>
                  <button
                    type="button"
                    class="rd-clear-item danger"
                    (click)="clearAll()"
                  >
                    Clear All ({{ store.sessionReviews().length }})
                  </button>
                </div>
              }
            </div>
          }

          <button type="button" class="rd-close" (click)="store.reviewDrawerOpen.set(false)" title="Close panel">
            <lucide-icon name="x" [size]="14"></lucide-icon>
          </button>
        </div>
      </div>

      <div class="rd-list">
        @if (store.sessionReviews().length === 0) {
          <div class="rd-empty">
            No comments in this session yet. Right-click any line in a diff or use <strong>Comment File</strong>.
          </div>
        } @else {
          @for (rev of store.sessionReviews(); track rev.id) {
            <div class="rd-item" [class.resolved]="rev.status === 'resolved'" (click)="jump(rev)">
              <div class="rd-item-top">
                <span class="rd-file" [title]="rev.filePath">{{ rev.filePath }}</span>
                <span class="rd-line">{{ rev.line != null ? (rev.endLine && rev.endLine !== rev.line ? 'L' + rev.line + '-' + rev.endLine : 'L' + rev.line) : 'File' }}</span>
                <span class="rd-badge" [class.open]="rev.status === 'open'">{{ rev.status }}</span>
                <button
                  type="button"
                  class="rd-del-btn"
                  title="Delete comment"
                  (click)="$event.stopPropagation(); store.deleteReview(rev.id)"
                >
                  <lucide-icon name="trash-2" [size]="11"></lucide-icon>
                </button>
              </div>
              <div class="rd-text">{{ rev.text }}</div>
              @if (rev.replies.length > 0) {
                <div class="rd-replies">{{ rev.replies.length }} {{ rev.replies.length === 1 ? 'reply' : 'replies' }}</div>
              }
            </div>
          }
        }
      </div>
    </div>
  `,
  styles: [`
    .review-drawer {
      position: fixed;
      right: 16px;
      bottom: 34px;
      width: 400px;
      max-height: 460px;
      display: flex;
      flex-direction: column;
      background: var(--bg-panel);
      border: 1px solid rgba(137, 87, 229, 0.45);
      border-radius: 8px;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
      z-index: 60;
      overflow: visible;
    }
    .rd-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px 8px 12px;
      background: var(--bg-bar);
      border-bottom: 1px solid var(--border-color);
      border-radius: 8px 8px 0 0;
    }
    .rd-title {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 600;
      color: #d2a8ff;
      min-width: 0;
    }
    .rd-count {
      padding: 1px 6px;
      border-radius: 10px;
      font-size: 10.5px;
      background: rgba(210, 153, 34, 0.2);
      color: #f0b44c;
    }
    .rd-header-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .rd-clear-wrap {
      position: relative;
      display: inline-flex;
    }
    .rd-clear-split {
      display: inline-flex;
      align-items: center;
    }
    .rd-clear-btn {
      display: inline-flex;
      align-items: center;
      padding: 2px 7px;
      font-size: 10.5px;
      font-weight: 600;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid var(--border-color);
      color: var(--text-secondary);
    }
    .rd-clear-btn.main {
      border-radius: 4px 0 0 4px;
    }
    .rd-clear-btn.caret {
      border-left: none;
      border-radius: 0 4px 4px 0;
      padding: 2px 4px;
    }
    .rd-clear-btn:hover:not(:disabled) {
      background: rgba(255, 255, 255, 0.12);
      color: var(--text-primary);
    }
    .rd-clear-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .rd-clear-menu {
      position: absolute;
      right: 0;
      top: calc(100% + 4px);
      min-width: 145px;
      padding: 4px;
      border-radius: 6px;
      background: var(--bg-panel);
      border: 1px solid var(--border-color);
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45);
      z-index: 90;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .rd-clear-item {
      padding: 5px 8px;
      border-radius: 4px;
      font-size: 11px;
      color: var(--text-primary);
      text-align: left;
    }
    .rd-clear-item:hover:not(:disabled) {
      background: rgba(255, 255, 255, 0.08);
    }
    .rd-clear-item:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .rd-clear-item.danger {
      color: #ff948d;
    }
    .rd-clear-item.danger:hover:not(:disabled) {
      background: rgba(248, 81, 73, 0.2);
    }
    .rd-close {
      color: var(--text-muted);
      padding: 2px;
      border-radius: 4px;
    }
    .rd-close:hover {
      color: var(--text-primary);
      background: rgba(255, 255, 255, 0.08);
    }
    .rd-list {
      overflow-y: auto;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 410px;
    }
    .rd-empty {
      padding: 18px 12px;
      text-align: center;
      font-size: 12px;
      color: var(--text-muted);
      line-height: 1.5;
    }
    .rd-item {
      padding: 8px 10px;
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid var(--border-color);
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .rd-item:hover {
      border-color: rgba(137, 87, 229, 0.55);
      background: rgba(137, 87, 229, 0.08);
    }
    .rd-item.resolved {
      opacity: 0.65;
    }
    .rd-item-top {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
    }
    .rd-file {
      font-family: var(--font-mono);
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
    }
    .rd-line {
      font-family: var(--font-mono);
      color: var(--text-muted);
    }
    .rd-badge {
      padding: 1px 5px;
      border-radius: 8px;
      font-size: 9.5px;
      text-transform: uppercase;
      background: rgba(255, 255, 255, 0.08);
      color: var(--text-secondary);
    }
    .rd-badge.open {
      background: rgba(210, 153, 34, 0.2);
      color: #f0b44c;
    }
    .rd-del-btn {
      padding: 2px;
      border-radius: 4px;
      color: var(--text-muted);
      opacity: 0.65;
    }
    .rd-del-btn:hover {
      opacity: 1;
      color: #ff948d;
      background: rgba(248, 81, 73, 0.2);
    }
    .rd-text {
      font-size: 12px;
      color: var(--text-secondary);
      white-space: pre-wrap;
    }
    .rd-replies {
      font-size: 11px;
      color: var(--accent-blue);
    }
  `]
})
export class ReviewDrawerComponent {
  readonly store = inject(RepoStore);
  readonly clearMenuOpen = signal(false);

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.clearMenuOpen.set(false);
  }

  jump(rev: ReviewComment): void {
    this.store.jumpToFile(rev.filePath, rev.line ?? null, rev.side || 'unstaged', rev.repoPath);
  }

  async clearClosed(): Promise<void> {
    this.clearMenuOpen.set(false);
    await this.store.clearSessionReviews('resolved');
  }

  async clearAll(): Promise<void> {
    this.clearMenuOpen.set(false);
    await this.store.clearSessionReviews('all');
  }
}
