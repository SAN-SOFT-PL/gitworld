import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnDestroy, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import hljs from 'highlight.js/lib/common';
import { basicSetup } from 'codemirror';
import { EditorState, Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { oneDark } from '@codemirror/theme-one-dark';
import { java } from '@codemirror/lang-java';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { sql } from '@codemirror/lang-sql';
import { xml } from '@codemirror/lang-xml';
import { GitApiService } from '../../core/services/git-api.service';
import { RepoStore } from '../../core/state/repo.store';
import { BlameLine, SymbolMatch } from '../../core/models/git.models';

interface DiffRow {
  oldNum: number | null;
  newNum: number | null;
  sign: '+' | '-' | ' ';
  kind: 'add' | 'del' | 'ctx';
  html: SafeHtml;
  rawText?: string;
}

interface DiffHunk {
  header: string;
  patch: string;
  oldStart: number;
  newStart: number;
  oldEnd: number;
  newEnd: number;
  rows: DiffRow[];
}

interface InlineBlock {
  kind: 'gap' | 'hunk';
  gapIndex?: number;
  remaining?: number;
  canExpandDown?: boolean;
  canExpandUp?: boolean;
  rows?: DiffRow[];
  hunk?: DiffHunk;
}

interface SplitRow {
  leftNum: number | null;
  leftKind: 'del' | 'ctx' | 'empty';
  leftHtml: SafeHtml;
  rightNum: number | null;
  rightKind: 'add' | 'ctx' | 'empty';
  rightHtml: SafeHtml;
}

interface SplitHunk {
  header: string;
  patch: string;
  rows: SplitRow[];
}

const EXT_TO_LANG: Record<string, string> = {
  java: 'java',
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  html: 'xml',
  xml: 'xml',
  svg: 'xml',
  scss: 'scss',
  css: 'css',
  json: 'json',
  yml: 'yaml',
  yaml: 'yaml',
  md: 'markdown',
  py: 'python',
  sh: 'bash',
  bash: 'bash',
  sql: 'sql',
  properties: 'ini'
};

@Component({
  selector: 'app-diff-viewer',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.activeDiff(); as diff) {
      <div class="diff-overlay">
        <div class="diff-header">
          <div class="diff-title">
            <lucide-icon name="file-code" [size]="15" class="file-icon"></lucide-icon>
            <span class="diff-path">{{ diff.path }}</span>
          </div>
          <div class="diff-controls">
            @if (store.smartSessionId()) {
              <button
                type="button"
                class="edit-btn comment-file-btn"
                (click)="openCommentComposer(null, null, null, null)"
                title="Add file comment to Smart Session"
              >
                <lucide-icon name="message-square" [size]="12"></lucide-icon>
                <span>Comment File</span>
              </button>
            }
            @if (!editing()) {
              <button
                type="button"
                class="edit-btn blame-btn"
                [class.active]="blameEnabled()"
                (click)="toggleBlame()"
                title="Toggle Git Blame annotations"
              >
                <lucide-icon name="git-commit-horizontal" [size]="12"></lucide-icon>
                <span>{{ blameLoading() ? 'Blame...' : 'Blame' }}</span>
              </button>
            }
            @if (diff.editable && !editing()) {
              <button class="edit-btn" (click)="enterEdit(diff.path)" title="Edit working file">
                <lucide-icon name="pencil" [size]="12"></lucide-icon>
                <span>Edit</span>
              </button>
            }
            @if (editing()) {
              <button class="edit-btn cancel" [disabled]="saving()" (click)="cancelEdit()">
                Cancel
              </button>
              <button class="edit-btn save" [disabled]="saving()" (click)="saveEdit(diff.path, diff.staged)">
                <lucide-icon name="check" [size]="12"></lucide-icon>
                <span>{{ saving() ? 'Saving...' : 'Save' }}</span>
              </button>
            } @else {
              <div class="view-switch">
                <button [class.active]="mode() === 'inline'" (click)="mode.set('inline')">Inline</button>
                <button [class.active]="mode() === 'split'" (click)="mode.set('split')">Split</button>
              </div>
            }
            <button class="close-diff" (click)="store.closeDiff()" title="Close diff">
              <lucide-icon name="x" [size]="14"></lucide-icon>
            </button>
          </div>
        </div>

        @if (editing()) {
          <div class="editor-wrap">
            <div #cmHost class="cm-host"></div>
          </div>
        } @else {
          <div class="diff-body">
          @if (store.smartSessionId()) {
            @if (commentComposer(); as comp) {
              @if (comp.line === null) {
                <div class="review-composer">
                  <div class="composer-title">Comment on {{ diff.path }}</div>
                  <textarea
                    class="composer-input"
                    rows="2"
                    placeholder="Write your review comment for the agent... (Enter to submit, Ctrl+Enter for newline)"
                    [(ngModel)]="commentDraft"
                    (keydown)="onCommentKeydown($event)"
                  ></textarea>
                  <div class="composer-actions">
                    <button type="button" class="rc-btn" (click)="closeCommentComposer()">Cancel</button>
                    <button type="button" class="rc-btn primary" [disabled]="!commentDraft.trim() || submittingComment()" (click)="submitComment()">
                      {{ submittingComment() ? 'Saving...' : 'Add Comment' }}
                    </button>
                  </div>
                </div>
              }
            }
            @for (rev of fileLevelReviews(); track rev.id) {
              <div class="review-thread-card" [class.resolved]="rev.status === 'resolved'">
                <div class="rc-head">
                  <span class="rc-author">{{ rev.author === 'agent' ? 'Agent' : 'You' }}</span>
                  <span class="rc-loc">File</span>
                  <span class="rc-status" [class.open]="rev.status === 'open'">{{ rev.status }}</span>
                  <div class="rc-head-actions">
                    <button type="button" class="rc-mini-btn" (click)="store.toggleReviewStatus(rev)">
                      {{ rev.status === 'open' ? 'Resolve' : 'Reopen' }}
                    </button>
                    <button type="button" class="rc-mini-btn danger" (click)="store.deleteReview(rev.id)">Delete</button>
                  </div>
                </div>
                <div class="rc-body">{{ rev.text }}</div>
                @for (rep of rev.replies; track rep.id) {
                  <div class="rc-reply">
                    <span class="rc-reply-author">{{ rep.author === 'agent' ? 'Agent' : 'You' }}:</span>
                    <span>{{ rep.message }}</span>
                  </div>
                }
                @if (replyingReviewId() === rev.id) {
                  <div class="rc-reply-box">
                    <input
                      type="text"
                      class="rc-reply-input"
                      placeholder="Reply..."
                      [(ngModel)]="replyDraft"
                      (keydown.enter)="submitReply(rev.id)"
                    />
                    <button type="button" class="rc-mini-btn primary" (click)="submitReply(rev.id)">Send</button>
                    <button type="button" class="rc-mini-btn" (click)="replyingReviewId.set(null)">Cancel</button>
                  </div>
                } @else {
                  <button type="button" class="rc-reply-trigger" (click)="startReply(rev.id)">Reply</button>
                }
              </div>
            }
          }
          @if (hunks().length === 0) {
            <div class="empty-diff">(No textual diff available)</div>
          } @else if (mode() === 'inline') {
            <ng-template #inlineRowTpl let-row="row" let-hunkHeader="hunkHeader">
              <div
                class="diff-row"
                [class]="row.kind"
                [class.focused-row]="isFocusedRow(row)"
                [class.range-selected]="isRangeSelected(row)"
                [attr.data-line]="rowLine(row)"
                (contextmenu)="onRowContextMenu($event, row, hunkHeader)"
              >
                @if (store.smartSessionId()) {
                  <button
                    type="button"
                    class="comment-add-btn"
                    title="Add review comment on this line"
                    (click)="openCommentComposer(rowLine(row), null, hunkHeader, rowCodeText(row))"
                  >+</button>
                }
                @if (blameEnabled()) {
                  @let bl = blameForLine(row.newNum ?? row.oldNum);
                  <span
                    class="blame-col"
                    [class.uncommitted]="bl && !bl.sha"
                    [style.borderLeftColor]="blameAccentColor(bl?.sha)"
                    [title]="blameTooltip(bl)"
                    (click)="onBlameClick($event, bl)"
                  >
                    @if (bl) {
                      <span class="blame-sha">{{ bl.shortSha }}</span>
                      <span class="blame-author">{{ bl.author }}</span>
                      <span class="blame-date">{{ formatBlameDate(bl.authorTime) }}</span>
                    }
                  </span>
                }
                <span class="ln old-ln clickable-ln" (click)="onLineNumberClick($event, row)" title="Click or Shift+Click to select line range">{{ row.oldNum ?? '' }}</span>
                <span class="ln new-ln clickable-ln" (click)="onLineNumberClick($event, row)" title="Click or Shift+Click to select line range">{{ row.newNum ?? '' }}</span>
                <span class="sign-col">{{ row.sign }}</span>
                <code class="code-col" [innerHTML]="row.html" (click)="onCodeClick($event)"></code>
              </div>
              @if (store.smartSessionId()) {
                @if (commentComposer(); as comp) {
                  @if (isComposerAnchor(row, comp.anchorLine)) {
                    <div class="review-composer inline">
                      <div class="composer-title">
                        @if (comp.endLine && comp.endLine !== comp.line) {
                          Comment on lines {{ comp.line }}–{{ comp.endLine }}
                        } @else {
                          Comment on line {{ comp.line }}
                        }
                      </div>
                      <textarea
                        class="composer-input"
                        rows="2"
                        placeholder="Write your review comment for the agent... (Enter to submit, Ctrl+Enter for newline)"
                        [(ngModel)]="commentDraft"
                        (keydown)="onCommentKeydown($event)"
                      ></textarea>
                      <div class="composer-actions">
                        <button type="button" class="rc-btn" (click)="closeCommentComposer()">Cancel</button>
                        <button type="button" class="rc-btn primary" [disabled]="!commentDraft.trim() || submittingComment()" (click)="submitComment()">
                          {{ submittingComment() ? 'Saving...' : 'Add Comment' }}
                        </button>
                      </div>
                    </div>
                  }
                }
                @for (rev of reviewsForRow(row); track rev.id) {
                  <div class="review-thread-card inline" [class.resolved]="rev.status === 'resolved'">
                    <div class="rc-head">
                      <span class="rc-author">{{ rev.author === 'agent' ? 'Agent' : 'You' }}</span>
                      <span class="rc-loc">
                        @if (rev.endLine && rev.endLine !== rev.line) {
                          Lines {{ rev.line }}–{{ rev.endLine }}
                        } @else {
                          Line {{ rev.line }}
                        }
                      </span>
                      <span class="rc-status" [class.open]="rev.status === 'open'">{{ rev.status }}</span>
                      <div class="rc-head-actions">
                        <button type="button" class="rc-mini-btn" (click)="store.toggleReviewStatus(rev)">
                          {{ rev.status === 'open' ? 'Resolve' : 'Reopen' }}
                        </button>
                        <button type="button" class="rc-mini-btn danger" (click)="store.deleteReview(rev.id)">Delete</button>
                      </div>
                    </div>
                    <div class="rc-body">{{ rev.text }}</div>
                    @for (rep of rev.replies; track rep.id) {
                      <div class="rc-reply">
                        <span class="rc-reply-author">{{ rep.author === 'agent' ? 'Agent' : 'You' }}:</span>
                        <span>{{ rep.message }}</span>
                      </div>
                    }
                    @if (replyingReviewId() === rev.id) {
                      <div class="rc-reply-box">
                        <input
                          type="text"
                          class="rc-reply-input"
                          placeholder="Reply..."
                          [(ngModel)]="replyDraft"
                          (keydown.enter)="submitReply(rev.id)"
                        />
                        <button type="button" class="rc-mini-btn primary" (click)="submitReply(rev.id)">Send</button>
                        <button type="button" class="rc-mini-btn" (click)="replyingReviewId.set(null)">Cancel</button>
                      </div>
                    } @else {
                      <button type="button" class="rc-reply-trigger" (click)="startReply(rev.id)">Reply</button>
                    }
                  </div>
                }
              }
            </ng-template>

            @for (block of inlineBlocks(); track $index) {
              @if (block.kind === 'gap') {
                @if ((block.remaining ?? 0) > 0) {
                  <div class="context-gap-bar">
                    <div class="gap-line"></div>
                    <div class="gap-controls">
                      <button
                        type="button"
                        class="gap-pill main"
                        (click)="expandGap(block.gapIndex!, 'all')"
                        title="Show all hidden lines"
                      >
                        +{{ block.remaining }} more {{ block.remaining === 1 ? 'line' : 'lines' }}
                      </button>
                      @if ((block.remaining ?? 0) > 10 && (block.canExpandDown || block.canExpandUp)) {
                        <div class="gap-step-stack">
                          @if (block.canExpandDown) {
                            <button
                              type="button"
                              class="gap-pill step"
                              (click)="expandGap(block.gapIndex!, 'down')"
                              title="Expand 10 lines down"
                            >↓ +10</button>
                          }
                          @if (block.canExpandUp) {
                            <button
                              type="button"
                              class="gap-pill step"
                              (click)="expandGap(block.gapIndex!, 'up')"
                              title="Expand 10 lines up"
                            >↑ +10</button>
                          }
                        </div>
                      }
                    </div>
                    <div class="gap-line"></div>
                  </div>
                }
                @for (row of block.rows ?? []; track $index) {
                  <ng-container *ngTemplateOutlet="inlineRowTpl; context: { row: row, hunkHeader: '' }"></ng-container>
                }
              } @else {
                @if (block.hunk; as hunk) {
                <div class="hunk-block">
                  @if (hunk.header) {
                    <div class="hunk-header">
                      <span class="hunk-header-text">{{ hunk.header }}</span>
                      @if (diff.editable && hunk.patch) {
                        <div class="hunk-actions">
                          @if (!diff.staged) {
                            <button type="button" class="hunk-btn stage" (click)="stageHunk(hunk.patch)" title="Stage this hunk">
                              Stage Hunk
                            </button>
                            <button type="button" class="hunk-btn discard" (click)="discardHunk(hunk.patch)" title="Discard this hunk">
                              Discard Hunk
                            </button>
                          } @else {
                            <button type="button" class="hunk-btn unstage" (click)="unstageHunk(hunk.patch)" title="Unstage this hunk">
                              Unstage Hunk
                            </button>
                          }
                        </div>
                      }
                    </div>
                  }
                  @for (row of hunk.rows; track $index) {
                    <ng-container *ngTemplateOutlet="inlineRowTpl; context: { row: row, hunkHeader: hunk.header }"></ng-container>
                  }
                </div>
                }
              }
            }
          } @else {
            @for (hunk of splitHunks(); track $index) {
              <div class="hunk-block">
                <div class="hunk-header">
                  <span class="hunk-header-text">{{ hunk.header }}</span>
                  @if (diff.editable && hunk.patch) {
                    <div class="hunk-actions">
                      @if (!diff.staged) {
                        <button type="button" class="hunk-btn stage" (click)="stageHunk(hunk.patch)" title="Stage this hunk">
                          Stage Hunk
                        </button>
                        <button type="button" class="hunk-btn discard" (click)="discardHunk(hunk.patch)" title="Discard this hunk">
                          Discard Hunk
                        </button>
                      } @else {
                        <button type="button" class="hunk-btn unstage" (click)="unstageHunk(hunk.patch)" title="Unstage this hunk">
                          Unstage Hunk
                        </button>
                      }
                    </div>
                  }
                </div>
                @for (row of hunk.rows; track $index) {
                  <div class="split-row">
                    <div class="split-half" [class]="row.leftKind">
                      <span class="ln">{{ row.leftNum ?? '' }}</span>
                      <span class="sign-col">{{ row.leftKind === 'del' ? '-' : '' }}</span>
                      <code class="code-col" [innerHTML]="row.leftHtml" (click)="onCodeClick($event)"></code>
                    </div>
                    <div class="split-half right-half" [class]="row.rightKind">
                      @if (blameEnabled()) {
                        @let bl = blameForLine(row.rightNum);
                        <span
                          class="blame-col"
                          [class.uncommitted]="bl && !bl.sha"
                          [style.borderLeftColor]="blameAccentColor(bl?.sha)"
                          [title]="blameTooltip(bl)"
                          (click)="onBlameClick($event, bl)"
                        >
                          @if (bl) {
                            <span class="blame-sha">{{ bl.shortSha }}</span>
                            <span class="blame-author">{{ bl.author }}</span>
                            <span class="blame-date">{{ formatBlameDate(bl.authorTime) }}</span>
                          }
                        </span>
                      }
                      <span class="ln">{{ row.rightNum ?? '' }}</span>
                      <span class="sign-col">{{ row.rightKind === 'add' ? '+' : '' }}</span>
                      <code class="code-col" [innerHTML]="row.rightHtml" (click)="onCodeClick($event)"></code>
                    </div>
                  </div>
                }
              </div>
            }
          }
          </div>
        }

        @if (contextMenu(); as cm) {
          <div
            class="diff-ctx-menu"
            [style.left.px]="cm.x"
            [style.top.px]="cm.y"
            (click)="$event.stopPropagation()"
          >
            @if (store.smartSessionId()) {
              @if (cm.startLine !== null) {
                <button type="button" class="ctx-item" (click)="commentFromContextMenu()">
                  <lucide-icon name="message-square" [size]="12"></lucide-icon>
                  <span>
                    @if (cm.endLine && cm.endLine !== cm.startLine) {
                      Comment on lines {{ cm.startLine }}–{{ cm.endLine }}
                    } @else {
                      Comment on line {{ cm.startLine }}
                    }
                  </span>
                </button>
              }
              <button type="button" class="ctx-item" (click)="commentFileFromContextMenu()">
                <lucide-icon name="file-code" [size]="12"></lucide-icon>
                <span>Comment on file</span>
              </button>
            }
            @if (cm.selectedText) {
              <button type="button" class="ctx-item" (click)="copyFromContextMenu()">
                <lucide-icon name="copy" [size]="12"></lucide-icon>
                <span>Copy</span>
              </button>
            }
          </div>
        }

        @if (symbolMenu(); as sm) {
          <div
            class="symbol-jump-menu"
            [style.left.px]="sm.x"
            [style.top.px]="sm.y"
            (click)="$event.stopPropagation()"
          >
            <div class="sj-header">
              <lucide-icon name="search" [size]="12"></lucide-icon>
              <span>Jump to <strong>{{ sm.symbol }}</strong></span>
            </div>
            @if (sm.loading) {
              <div class="sj-empty">Searching repository...</div>
            } @else if (sm.matches.length === 0) {
              <div class="sj-empty">No matching definitions or usages found</div>
            } @else {
              <div class="sj-list">
                @for (m of sm.matches; track m.path + ':' + m.line) {
                  <button type="button" class="sj-item" (click)="jumpToSymbol(m)">
                    <div class="sj-top">
                      <span class="sj-kind" [class]="m.kind">{{ m.kind === 'definition' ? 'DEF' : (m.kind === 'file' ? 'FILE' : 'REF') }}</span>
                      <span class="sj-loc">{{ m.path }}:{{ m.line }}</span>
                    </div>
                    <div class="sj-preview">{{ m.preview }}</div>
                  </button>
                }
              </div>
            }
          </div>
        }
      </div>
    }
  `,
  styles: [`
    .diff-overlay {
      display: flex;
      flex-direction: column;
      height: 100%;
      background: var(--bg-app);
    }
    .diff-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 36px;
      padding: 0 12px;
      background: var(--bg-panel);
      border-bottom: 1px solid var(--border-color);
      flex-shrink: 0;
    }
    .diff-title {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .diff-path {
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .diff-controls {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-shrink: 0;
    }
    .edit-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 11.5px;
      font-weight: 600;
      background: rgba(255, 255, 255, 0.06);
      color: var(--text-primary);
    }
    .edit-btn:hover:not(:disabled) {
      background: rgba(255, 255, 255, 0.12);
    }
    .edit-btn.save {
      background: var(--accent-blue);
      color: #09101c;
      font-weight: 700;
    }
    .edit-btn.save:hover:not(:disabled) {
      filter: brightness(1.08);
    }
    .edit-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .editor-wrap {
      flex: 1;
      display: flex;
      min-height: 0;
      overflow: hidden;
    }
    .cm-host {
      flex: 1;
      min-width: 0;
      min-height: 0;
      display: flex;
      overflow: hidden;
    }
    :host ::ng-deep .cm-editor {
      flex: 1;
      width: 100%;
      height: 100%;
      font-family: var(--font-mono);
      font-size: 12.5px;
      background: var(--bg-app);
    }
    :host ::ng-deep .cm-scroller {
      overflow: auto;
      font-family: var(--font-mono);
      line-height: 1.55;
    }
    :host ::ng-deep .cm-gutters {
      background: var(--bg-bar);
      border-right: 1px solid rgba(255, 255, 255, 0.06);
      color: var(--text-muted);
    }
    .edit-btn.blame-btn.active {
      background: rgba(88, 166, 255, 0.22);
      border-color: rgba(88, 166, 255, 0.65);
      color: var(--accent-blue);
    }
    .blame-col {
      width: 196px;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 0 7px;
      font-size: 10.5px;
      color: var(--text-muted);
      background: var(--gutter-bg);
      border-left: 3px solid transparent;
      border-right: 1px solid var(--border-color);
      user-select: none;
      overflow: hidden;
      cursor: pointer;
    }
    .blame-col:hover {
      background: rgba(88, 166, 255, 0.1);
      color: var(--text-primary);
    }
    .blame-col.uncommitted {
      border-left-color: var(--accent-orange) !important;
      color: var(--accent-orange);
      cursor: default;
    }
    .blame-sha {
      font-family: var(--font-mono);
      color: var(--accent-blue);
      flex-shrink: 0;
      width: 48px;
    }
    .blame-col.uncommitted .blame-sha {
      color: var(--accent-orange);
    }
    .blame-author {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .blame-date {
      flex-shrink: 0;
      font-size: 10px;
      opacity: 0.78;
    }
    .view-switch {
      display: flex;
      background: var(--bg-app);
      border: 1px solid var(--border-color);
      border-radius: 5px;
      overflow: hidden;
    }
    .view-switch button {
      padding: 3px 10px;
      font-size: 11.5px;
      color: var(--text-secondary);
    }
    .view-switch button.active {
      background: var(--bg-active);
      color: var(--text-primary);
      font-weight: 600;
    }
    .close-diff {
      width: 26px;
      height: 26px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      border-radius: 5px;
      color: var(--text-secondary);
    }
    .close-diff:hover {
      background: rgba(248, 81, 73, 0.2);
      color: var(--accent-red);
    }
    .diff-body {
      flex: 1;
      overflow: auto;
      padding: 10px 12px;
      font-family: var(--font-mono);
      font-size: 12px;
      line-height: 1.55;
      user-select: text;
      contain: layout style;
    }
    .hunk-block {
      border: 1px solid var(--border-color);
      border-radius: 6px;
      overflow: hidden;
      margin-bottom: 14px;
      background: var(--bg-panel);
      contain: layout style;
    }
    .hunk-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 4px 12px;
      background: rgba(88, 166, 255, 0.1);
      border-bottom: 1px solid var(--border-color);
      color: var(--accent-blue);
      font-size: 11.5px;
    }
    .hunk-header-text {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .hunk-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .hunk-btn {
      padding: 2px 8px;
      border-radius: 4px;
      font-family: var(--font-sans);
      font-size: 10.5px;
      font-weight: 600;
    }
    .hunk-btn.stage {
      background: rgba(63, 185, 80, 0.2);
      color: var(--accent);
      border: 1px solid rgba(63, 185, 80, 0.45);
    }
    .hunk-btn.stage:hover { background: rgba(63, 185, 80, 0.34); }
    .hunk-btn.unstage {
      background: rgba(120, 183, 234, 0.2);
      color: var(--accent-blue);
      border: 1px solid rgba(120, 183, 234, 0.45);
    }
    .hunk-btn.unstage:hover { background: rgba(120, 183, 234, 0.32); }
    .hunk-btn.discard {
      background: rgba(248, 81, 73, 0.18);
      color: var(--accent-red);
      border: 1px solid rgba(248, 81, 73, 0.45);
    }
    .hunk-btn.discard:hover { background: rgba(248, 81, 73, 0.32); }
    .diff-row {
      display: flex;
      align-items: stretch;
      min-height: 20px;
      contain: layout style;
      content-visibility: auto;
      contain-intrinsic-size: 20px;
    }
    .diff-row.add {
      background: rgba(46, 160, 67, 0.14);
    }
    .diff-row.del {
      background: rgba(248, 81, 73, 0.14);
    }
    .diff-row.ctx:hover, .split-row:hover {
      background: rgba(255, 255, 255, 0.025);
    }
    .ln {
      width: 44px;
      padding: 0 6px;
      text-align: right;
      color: var(--text-muted);
      background: var(--gutter-bg);
      border-right: 1px solid var(--border-color);
      flex-shrink: 0;
      user-select: none;
      font-size: 11px;
    }
    .sign-col {
      width: 20px;
      text-align: center;
      flex-shrink: 0;
      user-select: none;
      font-weight: 700;
    }
    .diff-row.add .sign-col, .split-half.add .sign-col { color: var(--accent); }
    .diff-row.del .sign-col, .split-half.del .sign-col { color: var(--accent-red); }
    .code-col {
      flex: 1;
      padding: 0 10px 0 4px;
      white-space: pre;
      font-family: inherit;
      user-select: text;
      -webkit-user-select: text;
      cursor: text;
    }
    .split-row {
      display: flex;
      width: 100%;
      contain: layout style;
      content-visibility: auto;
      contain-intrinsic-size: 20px;
    }
    .split-half {
      flex: 1;
      min-width: 0;
      display: flex;
      overflow-x: auto;
    }
    .right-half {
      border-left: 1px solid var(--border-color);
    }
    .split-half.add {
      background: rgba(46, 160, 67, 0.14);
    }
    .split-half.del {
      background: rgba(248, 81, 73, 0.14);
    }
    .split-half.empty {
      background: rgba(0, 0, 0, 0.14);
    }
    .empty-diff {
      padding: 28px;
      color: var(--text-muted);
      text-align: center;
    }
    .diff-row {
      position: relative;
    }
    .diff-row.focused-row {
      outline: 1px solid rgba(137, 87, 229, 0.7);
      background: rgba(137, 87, 229, 0.14);
    }
    .comment-add-btn {
      position: absolute;
      left: 2px;
      top: 1px;
      width: 16px;
      height: 16px;
      border-radius: 3px;
      background: var(--accent-blue);
      color: #09101c;
      font-weight: 800;
      font-size: 12px;
      line-height: 14px;
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 2;
    }
    .diff-row:hover .comment-add-btn {
      display: inline-flex;
    }
    .comment-file-btn {
      background: rgba(137, 87, 229, 0.16);
      color: #d2a8ff;
      border: 1px solid rgba(137, 87, 229, 0.38);
    }
    .comment-file-btn:hover:not(:disabled) {
      background: rgba(137, 87, 229, 0.28);
    }
    .review-composer {
      margin: 8px 12px;
      padding: 10px;
      border-radius: 6px;
      background: var(--bg-panel);
      border: 1px solid rgba(137, 87, 229, 0.45);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .composer-title {
      font-size: 11px;
      font-weight: 600;
      color: #d2a8ff;
    }
    .composer-input {
      width: 100%;
      resize: vertical;
      padding: 6px 8px;
      border-radius: 4px;
      border: 1px solid var(--border-color);
      background: var(--bg-app);
      color: var(--text-primary);
      font-family: inherit;
      font-size: 12px;
    }
    .composer-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .rc-btn {
      padding: 4px 10px;
      border-radius: 4px;
      font-size: 11.5px;
      background: rgba(255, 255, 255, 0.07);
      color: var(--text-primary);
    }
    .rc-btn.primary {
      background: #8957e5;
      color: #ffffff;
      font-weight: 600;
    }
    .rc-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .review-thread-card {
      margin: 6px 12px;
      padding: 8px 10px;
      border-radius: 6px;
      background: rgba(137, 87, 229, 0.08);
      border: 1px solid rgba(137, 87, 229, 0.32);
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12px;
    }
    .review-thread-card.resolved {
      opacity: 0.65;
      border-color: var(--border-color);
      background: rgba(255, 255, 255, 0.03);
    }
    .rc-head {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 11px;
    }
    .rc-author {
      font-weight: 700;
      color: var(--text-primary);
    }
    .rc-loc {
      color: var(--text-muted);
      font-family: var(--font-mono);
    }
    .rc-status {
      padding: 1px 6px;
      border-radius: 10px;
      font-size: 10px;
      text-transform: uppercase;
      background: rgba(255, 255, 255, 0.08);
      color: var(--text-secondary);
    }
    .rc-status.open {
      background: rgba(210, 153, 34, 0.2);
      color: #f0b44c;
    }
    .rc-head-actions {
      margin-left: auto;
      display: flex;
      gap: 6px;
    }
    .rc-mini-btn {
      padding: 2px 7px;
      border-radius: 4px;
      font-size: 10.5px;
      background: rgba(255, 255, 255, 0.08);
      color: var(--text-secondary);
    }
    .rc-mini-btn:hover {
      background: rgba(255, 255, 255, 0.14);
      color: var(--text-primary);
    }
    .rc-mini-btn.primary {
      background: #8957e5;
      color: #ffffff;
    }
    .rc-mini-btn.danger:hover {
      background: rgba(248, 81, 73, 0.25);
      color: #ff948d;
    }
    .rc-body {
      color: var(--text-primary);
      white-space: pre-wrap;
      line-height: 1.4;
    }
    .rc-reply {
      padding: 4px 8px;
      border-left: 2px solid rgba(120, 183, 234, 0.5);
      background: rgba(0, 0, 0, 0.18);
      border-radius: 0 4px 4px 0;
      font-size: 11.5px;
      color: var(--text-secondary);
    }
    .rc-reply-author {
      font-weight: 600;
      color: var(--accent-blue);
      margin-right: 6px;
    }
    .rc-reply-box {
      display: flex;
      gap: 6px;
      align-items: center;
    }
    .rc-reply-input {
      flex: 1;
      padding: 3px 8px;
      border-radius: 4px;
      border: 1px solid var(--border-color);
      background: var(--bg-app);
      color: var(--text-primary);
      font-size: 11.5px;
    }
    .rc-reply-trigger {
      align-self: flex-start;
      font-size: 11px;
      color: var(--accent-blue);
      padding: 0;
    }
    .clickable-ln {
      cursor: pointer;
      user-select: none;
    }
    .clickable-ln:hover {
      color: var(--text-primary);
    }
    .diff-row.range-selected {
      background: rgba(137, 87, 229, 0.18) !important;
    }
    .diff-ctx-menu {
      position: fixed;
      min-width: 190px;
      padding: 4px;
      border-radius: 6px;
      background: var(--bg-panel);
      border: 1px solid var(--border-color);
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.48);
      z-index: 120;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .ctx-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border-radius: 4px;
      font-size: 12px;
      color: var(--text-primary);
      text-align: left;
    }
    .ctx-item:hover {
      background: rgba(137, 87, 229, 0.22);
    }
    .context-gap-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 12px;
      background: rgba(255, 255, 255, 0.02);
      border-top: 1px solid rgba(255, 255, 255, 0.05);
      border-bottom: 1px solid rgba(255, 255, 255, 0.05);
    }
    .gap-line {
      flex: 1;
      height: 1px;
      background: rgba(255, 255, 255, 0.08);
    }
    .gap-controls {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .gap-step-stack {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .gap-pill {
      padding: 2px 10px;
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid var(--border-color);
      color: var(--text-secondary);
      font-size: 11px;
      font-weight: 500;
      line-height: 1.4;
    }
    .gap-pill:hover {
      background: rgba(120, 183, 234, 0.16);
      border-color: rgba(120, 183, 234, 0.45);
      color: var(--text-primary);
    }
    .gap-pill.step {
      padding: 0 7px;
      font-size: 10px;
      font-family: var(--font-mono);
    }
    .symbol-jump-menu {
      position: fixed;
      width: min(70vw, 960px);
      max-width: calc(100vw - 24px);
      max-height: 360px;
      display: flex;
      flex-direction: column;
      background: var(--bg-panel);
      border: 1px solid rgba(120, 183, 234, 0.5);
      border-radius: 7px;
      box-shadow: 0 14px 34px rgba(0, 0, 0, 0.52);
      z-index: 130;
      overflow: hidden;
    }
    .sj-header {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 7px 10px;
      background: var(--bg-bar);
      border-bottom: 1px solid var(--border-color);
      font-size: 11.5px;
      color: var(--text-secondary);
    }
    .sj-header strong {
      color: var(--accent-blue);
      font-family: var(--font-mono);
    }
    .sj-empty {
      padding: 14px 12px;
      text-align: center;
      font-size: 11.5px;
      color: var(--text-muted);
    }
    .sj-list {
      overflow: auto;
      padding: 4px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .sj-item {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: max-content;
      width: 100%;
      padding: 6px 8px;
      border-radius: 5px;
      text-align: left;
    }
    .sj-item:hover {
      background: rgba(120, 183, 234, 0.14);
    }
    .sj-top {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
    }
    .sj-kind {
      padding: 0 5px;
      border-radius: 4px;
      font-size: 9.5px;
      font-weight: 700;
      background: rgba(255, 255, 255, 0.08);
      color: var(--text-secondary);
    }
    .sj-kind.definition {
      background: rgba(63, 185, 80, 0.2);
      color: #56d364;
    }
    .sj-kind.file {
      background: rgba(120, 183, 234, 0.2);
      color: var(--accent-blue);
    }
    .sj-loc {
      font-family: var(--font-mono);
      color: var(--text-primary);
      white-space: nowrap;
    }
    .sj-preview {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--text-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `]
})
export class DiffViewerComponent implements OnDestroy {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly hostEl = inject(ElementRef<HTMLElement>);

  readonly mode = signal<'inline' | 'split'>('inline');
  readonly editing = signal(false);
  readonly editContent = signal('');
  readonly saving = signal(false);
  readonly commentComposer = signal<{
    line: number | null;
    endLine: number | null;
    anchorLine: number | null;
    hunkHeader: string | null;
    codeSnippet: string | null;
  } | null>(null);
  readonly selectedRange = signal<{ startLine: number; endLine: number } | null>(null);
  readonly contextMenu = signal<{
    x: number;
    y: number;
    startLine: number | null;
    endLine: number | null;
    hunkHeader: string | null;
    snippet: string | null;
    selectedText: string;
  } | null>(null);
  readonly symbolMenu = signal<{
    symbol: string;
    x: number;
    y: number;
    loading: boolean;
    matches: SymbolMatch[];
  } | null>(null);
  private pendingEditorLine: number | null = null;
  readonly submittingComment = signal(false);
  readonly replyingReviewId = signal<string | null>(null);
  readonly fullFileLines = signal<string[] | null>(null);
  readonly expandedGaps = signal<Record<number, { fromTop: number; fromBottom: number }>>({});
  readonly blameEnabled = signal(false);
  readonly blameLoading = signal(false);
  readonly blameMap = signal<Map<number, BlameLine>>(new Map());
  commentDraft = '';
  replyDraft = '';
  private rangeAnchorLine: number | null = null;
  private loadedPath: string | null = null;
  private loadedFileKey: string | null = null;
  private editorView: EditorView | null = null;

  readonly currentFileReviews = computed(() => {
    const diff = this.store.activeDiff();
    if (!diff) return [];
    const tabPath = this.store.activeTab()?.path;
    return this.store.sessionReviews().filter(
      r => r.filePath === diff.path && (!r.repoPath || !tabPath || r.repoPath === tabPath)
    );
  });

  readonly fileLevelReviews = computed(() => {
    return this.currentFileReviews().filter(r => r.line == null);
  });

  @ViewChild('cmHost') set cmHostRef(el: ElementRef<HTMLDivElement> | undefined) {
    if (el && this.editing() && !this.editorView) {
      this.mountCodeMirror(el.nativeElement);
    } else if (!el && this.editorView) {
      this.destroyCodeMirror();
    }
  }

  constructor() {
    effect(() => {
      const diff = this.store.activeDiff();
      const fileKey = diff ? `${diff.path}::${diff.commitSha || ''}::${diff.staged ? 's' : 'u'}` : null;
      if (!diff || diff.path !== this.loadedPath) {
        this.destroyCodeMirror();
        this.editing.set(false);
        this.loadedPath = diff?.path ?? null;
      }
      if (diff?.openBlame && !this.blameEnabled()) {
        this.blameEnabled.set(true);
        if (this.blameMap().size === 0) {
          this.loadBlame(diff.path, diff.commitSha);
        }
      }
      if (fileKey !== this.loadedFileKey) {
        this.loadedFileKey = fileKey;
        this.expandedGaps.set({});
        this.fullFileLines.set(null);
        this.selectedRange.set(null);
        this.symbolMenu.set(null);
        this.blameMap.set(new Map());
        if (diff) {
          if (diff.openBlame) {
            this.blameEnabled.set(true);
          }
          if (this.blameEnabled()) {
            this.loadBlame(diff.path, diff.commitSha);
          }
          if (!diff.fullFileView) {
            this.loadFullFileLines(diff.path, diff.commitSha);
          }
          if (diff.targetLine != null) {
            setTimeout(() => {
              const rowEl = this.hostEl.nativeElement.querySelector(`.diff-row[data-line="${diff.targetLine}"]`);
              rowEl?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            }, 60);
          }
        }
      }
    });
  }

  private async loadFullFileLines(path: string, sha?: string): Promise<void> {
    const id = this.store.activeTabId();
    if (!id) return;
    try {
      const file = await firstValueFrom(this.api.getWorkingFile(id, path, sha));
      if (this.store.activeDiff()?.path === path) {
        const rawLines = file.content.split(/\r?\n/);
        if (rawLines.length > 1 && rawLines[rawLines.length - 1] === '') {
          rawLines.pop();
        }
        this.fullFileLines.set(rawLines);
      }
    } catch {
      this.fullFileLines.set(null);
    }
  }

  toggleBlame(): void {
    const next = !this.blameEnabled();
    this.blameEnabled.set(next);
    const diff = this.store.activeDiff();
    if (next && diff && this.blameMap().size === 0) {
      this.loadBlame(diff.path, diff.commitSha);
    }
  }

  private async loadBlame(path: string, sha?: string): Promise<void> {
    const id = this.store.activeTabId();
    if (!id) return;
    this.blameLoading.set(true);
    try {
      const lines = await firstValueFrom(this.api.getBlame(id, path, sha));
      if (this.store.activeDiff()?.path === path) {
        const map = new Map<number, BlameLine>();
        for (const item of lines) {
          map.set(item.line, item);
        }
        this.blameMap.set(map);
      }
    } catch {
    } finally {
      this.blameLoading.set(false);
    }
  }

  blameForLine(line: number | null): BlameLine | null {
    if (line == null) return null;
    return this.blameMap().get(line) ?? null;
  }

  blameAccentColor(sha?: string): string {
    if (!sha) return 'transparent';
    const colors = ['#58a6ff', '#3fb950', '#a371f7', '#d29922', '#f78166', '#39c5cf', '#db61a2', '#79c0ff'];
    let h = 0;
    for (let i = 0; i < sha.length; i++) {
      h = (h * 31 + sha.charCodeAt(i)) >>> 0;
    }
    return colors[h % colors.length];
  }

  formatBlameDate(epochSec: number): string {
    if (!epochSec) return '';
    const d = new Date(epochSec * 1000);
    const day = String(d.getDate()).padStart(2, '0');
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    const yr = String(d.getFullYear()).slice(-2);
    return `${day}.${mon}.${yr}`;
  }

  blameTooltip(bl: BlameLine | null): string {
    if (!bl) return '';
    if (!bl.sha) return 'Not Committed Yet (working tree)';
    const dt = bl.authorTime ? new Date(bl.authorTime * 1000).toLocaleString() : '';
    return `${bl.shortSha} · ${bl.author}${bl.authorEmail ? ' <' + bl.authorEmail + '>' : ''}\n${dt}\n${bl.summary || ''}\nClick to select commit in graph`;
  }

  onBlameClick(event: MouseEvent, bl: BlameLine | null): void {
    event.stopPropagation();
    if (bl?.sha) {
      this.store.selectCommit(bl.sha);
    }
  }

  async enterEdit(path: string, targetLine?: number): Promise<void> {
    const id = this.store.activeTabId();
    if (!id) return;
    try {
      const file = await firstValueFrom(this.api.getWorkingFile(id, path));
      this.destroyCodeMirror();
      this.pendingEditorLine = targetLine ?? null;
      this.editContent.set(file.content);
      this.editing.set(true);
    } catch (err: any) {
      this.store.showToast('error', err?.error?.error || `Cannot open ${path} for editing`);
    }
  }

  cancelEdit(): void {
    this.destroyCodeMirror();
    this.editing.set(false);
  }

  async saveEdit(path: string, staged?: boolean): Promise<void> {
    const id = this.store.activeTabId();
    if (!id || this.saving()) return;
    const latest = this.editorView ? this.editorView.state.doc.toString() : this.editContent();
    this.saving.set(true);
    try {
      await firstValueFrom(this.api.saveWorkingFile(id, path, latest));
      this.destroyCodeMirror();
      this.editing.set(false);
      await this.store.refreshActiveRepo(false);
      await this.store.openWorkingDiff(path, Boolean(staged));
      this.store.showToast('success', `Saved ${path}`);
    } catch (err: any) {
      this.store.showToast('error', err?.error?.error || `Failed to save ${path}`);
    } finally {
      this.saving.set(false);
    }
  }

  private mountCodeMirror(host: HTMLDivElement): void {
    const diff = this.store.activeDiff();
    if (!diff) return;

    const extensions: Extension[] = [
      basicSetup,
      oneDark,
      keymap.of([
        indentWithTab,
        {
          key: 'Mod-s',
          run: () => {
            const cur = this.store.activeDiff();
            if (cur) {
              this.saveEdit(cur.path, cur.staged);
            }
            return true;
          }
        }
      ]),
      EditorView.updateListener.of(update => {
        if (update.docChanged) {
          this.editContent.set(update.state.doc.toString());
        }
      })
    ];

    const langExt = this.codeMirrorLang(diff.path);
    if (langExt) {
      extensions.push(langExt);
    }

    this.editorView = new EditorView({
      state: EditorState.create({
        doc: this.editContent(),
        extensions
      }),
      parent: host
    });
    const jumpLine = this.pendingEditorLine;
    this.pendingEditorLine = null;
    setTimeout(() => {
      if (!this.editorView) return;
      if (jumpLine != null && jumpLine >= 1) {
        const clamped = Math.min(jumpLine, this.editorView.state.doc.lines);
        const lineInfo = this.editorView.state.doc.line(clamped);
        this.editorView.dispatch({
          selection: { anchor: lineInfo.from },
          effects: EditorView.scrollIntoView(lineInfo.from, { y: 'center' })
        });
      }
      this.editorView.focus();
    }, 0);
  }

  private destroyCodeMirror(): void {
    if (this.editorView) {
      this.editorView.destroy();
      this.editorView = null;
    }
  }

  private codeMirrorLang(path: string): Extension | null {
    const ext = path.split('.').pop()?.toLowerCase();
    switch (ext) {
      case 'java': return java();
      case 'ts': return javascript({ typescript: true });
      case 'tsx': return javascript({ typescript: true, jsx: true });
      case 'js': return javascript();
      case 'jsx': return javascript({ jsx: true });
      case 'html': return html();
      case 'css':
      case 'scss': return css();
      case 'json': return json();
      case 'yml':
      case 'yaml': return yaml();
      case 'md': return markdown();
      case 'py': return python();
      case 'sql': return sql();
      case 'xml':
      case 'svg': return xml();
      default: return null;
    }
  }

  ngOnDestroy(): void {
    this.destroyCodeMirror();
  }

  readonly hunks = computed<DiffHunk[]>(() => {
    const diff = this.store.activeDiff();
    if (!diff) return [];

    const lang = this.detectLanguage(diff.path);
    if (diff.fullFileView) {
      const fileLines = (diff.content ?? '').split('\n');
      const rows: DiffRow[] = fileLines.map((code, idx) => ({
        oldNum: null,
        newNum: idx + 1,
        sign: ' ',
        kind: 'ctx',
        html: this.highlightCode(code, lang),
        rawText: code
      }));
      return [{
        header: '',
        patch: '',
        oldStart: 1,
        newStart: 1,
        oldEnd: fileLines.length,
        newEnd: fileLines.length,
        rows
      }];
    }

    if (!diff.content) return [];
    const lines = diff.content.split('\n');
    const headerLines: string[] = [];
    const hunkRawLines: string[][] = [];
    const result: DiffHunk[] = [];
    let currentHunk: DiffHunk | null = null;
    let currentRaw: string[] | null = null;
    let oldLine = 0;
    let newLine = 0;

    for (const raw of lines) {
      if (raw.startsWith('@@')) {
        if (currentHunk) {
          currentHunk.oldEnd = oldLine - 1;
          currentHunk.newEnd = newLine - 1;
        }
        const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(raw);
        oldLine = match ? parseInt(match[1], 10) : 1;
        newLine = match ? parseInt(match[2], 10) : 1;
        currentHunk = {
          header: raw,
          patch: '',
          oldStart: oldLine,
          newStart: newLine,
          oldEnd: oldLine - 1,
          newEnd: newLine - 1,
          rows: []
        };
        currentRaw = [raw];
        result.push(currentHunk);
        hunkRawLines.push(currentRaw);
        continue;
      }

      if (!currentHunk || !currentRaw) {
        headerLines.push(raw);
        continue;
      }

      currentRaw.push(raw);
      if (raw.startsWith('\\ No newline')) {
        continue;
      }

      if (raw.startsWith('+')) {
        const code = raw.slice(1);
        currentHunk.rows.push({
          oldNum: null,
          newNum: newLine++,
          sign: '+',
          kind: 'add',
          html: this.highlightCode(code, lang),
          rawText: code
        });
      } else if (raw.startsWith('-')) {
        const code = raw.slice(1);
        currentHunk.rows.push({
          oldNum: oldLine++,
          newNum: null,
          sign: '-',
          kind: 'del',
          html: this.highlightCode(code, lang),
          rawText: code
        });
      } else {
        const code = raw.startsWith(' ') ? raw.slice(1) : raw;
        currentHunk.rows.push({
          oldNum: oldLine++,
          newNum: newLine++,
          sign: ' ',
          kind: 'ctx',
          html: this.highlightCode(code, lang),
          rawText: code
        });
      }
    }

    if (currentHunk) {
      currentHunk.oldEnd = oldLine - 1;
      currentHunk.newEnd = newLine - 1;
    }

    const headerPrefix = headerLines.some(l => l.startsWith('diff --git '))
      ? headerLines.join('\n')
      : '';
    if (headerPrefix) {
      for (let i = 0; i < result.length; i++) {
        result[i].patch = `${headerPrefix}\n${hunkRawLines[i].join('\n')}\n`;
      }
    }

    return result;
  });

  readonly inlineBlocks = computed<InlineBlock[]>(() => {
    const hunks = this.hunks();
    if (hunks.length === 0) return [];
    const fileLines = this.fullFileLines();
    const expanded = this.expandedGaps();
    const diff = this.store.activeDiff();
    const lang = diff ? this.detectLanguage(diff.path) : undefined;
    const blocks: InlineBlock[] = [];

    const makeCtxRows = (startNew: number, count: number, oldOffset: number): DiffRow[] => {
      if (!fileLines || count <= 0) return [];
      const rows: DiffRow[] = [];
      for (let idx = 0; idx < count; idx++) {
        const newNum = startNew + idx;
        if (newNum < 1 || newNum > fileLines.length) break;
        const code = fileLines[newNum - 1];
        rows.push({
          oldNum: newNum + oldOffset,
          newNum,
          sign: ' ',
          kind: 'ctx',
          html: this.highlightCode(code, lang),
          rawText: code
        });
      }
      return rows;
    };

    const first = hunks[0];
    if (first.newStart > 1) {
      const gapTotal = first.newStart - 1;
      const fromBottom = fileLines ? Math.min(gapTotal, expanded[0]?.fromBottom ?? 0) : 0;
      const remaining = gapTotal - fromBottom;
      const offset = first.oldStart - first.newStart;
      blocks.push({
        kind: 'gap',
        gapIndex: 0,
        remaining,
        canExpandDown: false,
        canExpandUp: !!fileLines,
        rows: makeCtxRows(first.newStart - fromBottom, fromBottom, offset)
      });
    }

    for (let i = 0; i < hunks.length; i++) {
      const h = hunks[i];
      if (i > 0) {
        const prev = hunks[i - 1];
        const gapStartNew = prev.newEnd + 1;
        const gapEndNew = h.newStart - 1;
        const gapTotal = Math.max(0, gapEndNew - gapStartNew + 1);
        if (gapTotal > 0) {
          const offset = (prev.oldEnd + 1) - gapStartNew;
          const fromTop = fileLines ? Math.min(gapTotal, expanded[i]?.fromTop ?? 0) : 0;
          const fromBottom = fileLines ? Math.min(gapTotal - fromTop, expanded[i]?.fromBottom ?? 0) : 0;
          const remaining = gapTotal - fromTop - fromBottom;
          const topRows = makeCtxRows(gapStartNew, fromTop, offset);
          const bottomRows = makeCtxRows(gapEndNew - fromBottom + 1, fromBottom, offset);
          if (topRows.length > 0) {
            blocks.push({ kind: 'gap', gapIndex: i, remaining: 0, rows: topRows });
          }
          if (remaining > 0 || bottomRows.length > 0) {
            blocks.push({
              kind: 'gap',
              gapIndex: i,
              remaining,
              canExpandDown: !!fileLines,
              canExpandUp: !!fileLines,
              rows: bottomRows
            });
          }
        }
      }
      blocks.push({ kind: 'hunk', hunk: h });
    }

    if (fileLines) {
      const last = hunks[hunks.length - 1];
      const gapStartNew = last.newEnd + 1;
      const gapTotal = Math.max(0, fileLines.length - last.newEnd);
      if (gapTotal > 0) {
        const gapIdx = hunks.length;
        const offset = (last.oldEnd + 1) - gapStartNew;
        const fromTop = Math.min(gapTotal, expanded[gapIdx]?.fromTop ?? 0);
        const remaining = gapTotal - fromTop;
        const topRows = makeCtxRows(gapStartNew, fromTop, offset);
        if (topRows.length > 0) {
          blocks.push({ kind: 'gap', gapIndex: gapIdx, remaining: 0, rows: topRows });
        }
        if (remaining > 0) {
          blocks.push({
            kind: 'gap',
            gapIndex: gapIdx,
            remaining,
            canExpandDown: true,
            canExpandUp: false,
            rows: []
          });
        }
      }
    }

    return blocks;
  });

  expandGap(gapIndex: number, direction: 'down' | 'up' | 'all'): void {
    const fileLines = this.fullFileLines();
    if (!fileLines) return;
    this.expandedGaps.update(prev => {
      const cur = prev[gapIndex] ?? { fromTop: 0, fromBottom: 0 };
      if (direction === 'all') {
        return gapIndex === 0
          ? { ...prev, [gapIndex]: { fromTop: 0, fromBottom: fileLines.length } }
          : { ...prev, [gapIndex]: { fromTop: fileLines.length, fromBottom: cur.fromBottom } };
      }
      if (direction === 'down') {
        return { ...prev, [gapIndex]: { fromTop: cur.fromTop + 10, fromBottom: cur.fromBottom } };
      }
      return { ...prev, [gapIndex]: { fromTop: cur.fromTop, fromBottom: cur.fromBottom + 10 } };
    });
  }

  readonly splitHunks = computed<SplitHunk[]>(() => {
    return this.hunks().map((hunk) => {
      const splitRows: SplitRow[] = [];
      const rows = hunk.rows;
      let i = 0;

      while (i < rows.length) {
        const r = rows[i];
        if (r.kind === 'ctx') {
          splitRows.push({
            leftNum: r.oldNum,
            leftKind: 'ctx',
            leftHtml: r.html,
            rightNum: r.newNum,
            rightKind: 'ctx',
            rightHtml: r.html
          });
          i++;
        } else {
          const dels: DiffRow[] = [];
          const adds: DiffRow[] = [];
          while (i < rows.length && rows[i].kind === 'del') {
            dels.push(rows[i++]);
          }
          while (i < rows.length && rows[i].kind === 'add') {
            adds.push(rows[i++]);
          }
          const maxLen = Math.max(dels.length, adds.length);
          for (let k = 0; k < maxLen; k++) {
            const d = dels[k];
            const a = adds[k];
            splitRows.push({
              leftNum: d ? d.oldNum : null,
              leftKind: d ? 'del' : 'empty',
              leftHtml: d ? d.html : '',
              rightNum: a ? a.newNum : null,
              rightKind: a ? 'add' : 'empty',
              rightHtml: a ? a.html : ''
            });
          }
        }
      }

      return { header: hunk.header, patch: hunk.patch, rows: splitRows };
    });
  });

  stageHunk(patch: string): void {
    const diff = this.store.activeDiff();
    if (!diff || !patch) return;
    this.store.applyHunk(diff.path, patch, false, false, `Stage hunk in ${diff.path}`);
  }

  unstageHunk(patch: string): void {
    const diff = this.store.activeDiff();
    if (!diff || !patch) return;
    this.store.applyHunk(diff.path, patch, true, true, `Unstage hunk in ${diff.path}`);
  }

  discardHunk(patch: string): void {
    const diff = this.store.activeDiff();
    if (!diff || !patch) return;
    if (!window.confirm(`Discard this hunk in "${diff.path}"?`)) return;
    this.store.applyHunk(diff.path, patch, false, true, `Discard hunk in ${diff.path}`);
  }

  rowLine(row: DiffRow): number | null {
    return row.newNum ?? row.oldNum;
  }

  rowCodeText(row: DiffRow): string {
    return row.rawText ?? '';
  }

  isFocusedRow(row: DiffRow): boolean {
    const target = this.store.focusedLine();
    if (target == null) return false;
    return this.rowLine(row) === target;
  }

  readonly anchorRowByLine = computed(() => {
    const map = new Map<number, DiffRow>();
    for (const block of this.inlineBlocks()) {
      const rows = block.kind === 'gap' ? (block.rows ?? []) : (block.hunk?.rows ?? []);
      for (const row of rows) {
        const ln = this.rowLine(row);
        if (ln != null) {
          map.set(ln, row);
        }
      }
    }
    return map;
  });

  isComposerAnchor(row: DiffRow, anchorLine: number | null): boolean {
    if (anchorLine == null) return false;
    return this.anchorRowByLine().get(anchorLine) === row;
  }

  reviewsForRow(row: DiffRow) {
    const ln = this.rowLine(row);
    if (ln == null || this.anchorRowByLine().get(ln) !== row) return [];
    return this.currentFileReviews().filter(r => (r.endLine ?? r.line) === ln);
  }

  isRangeSelected(row: DiffRow): boolean {
    const range = this.selectedRange();
    const ln = this.rowLine(row);
    if (!range || ln == null) return false;
    return ln >= range.startLine && ln <= range.endLine;
  }

  onLineNumberClick(event: MouseEvent, row: DiffRow): void {
    const ln = this.rowLine(row);
    if (ln == null) return;
    const diff = this.store.activeDiff();
    if (diff) {
      this.store.recordCodeClick(diff.path, ln, diff.staged ? 'staged' : 'unstaged');
    }
    if (event.shiftKey && this.rangeAnchorLine != null) {
      const startLine = Math.min(this.rangeAnchorLine, ln);
      const endLine = Math.max(this.rangeAnchorLine, ln);
      this.selectedRange.set({ startLine, endLine });
    } else {
      this.rangeAnchorLine = ln;
      this.selectedRange.set({ startLine: ln, endLine: ln });
    }
  }

  onRowContextMenu(event: MouseEvent, row: DiffRow, hunkHeader: string): void {
    const selectedText = window.getSelection()?.toString() || '';
    const hasSession = !!this.store.smartSessionId();
    if (!hasSession && !selectedText) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();

    let startLine = this.rowLine(row);
    let endLine: number | null = null;
    let snippet = this.rowCodeText(row);

    const selRange = this.detectSelectionLineRange();
    if (selRange) {
      startLine = selRange.startLine;
      endLine = selRange.endLine > selRange.startLine ? selRange.endLine : null;
      snippet = selectedText || snippet;
    } else {
      const clickedRange = this.selectedRange();
      if (clickedRange && startLine != null && startLine >= clickedRange.startLine && startLine <= clickedRange.endLine) {
        startLine = clickedRange.startLine;
        endLine = clickedRange.endLine > clickedRange.startLine ? clickedRange.endLine : null;
      }
    }

    this.contextMenu.set({
      x: Math.min(event.clientX, window.innerWidth - 210),
      y: Math.min(event.clientY, window.innerHeight - 130),
      startLine,
      endLine,
      hunkHeader,
      snippet,
      selectedText
    });
  }

  private detectSelectionLineRange(): { startLine: number; endLine: number } | null {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    const startEl = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest('.diff-row');
    const endEl = (range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement)?.closest('.diff-row');
    if (!startEl || !endEl) return null;
    const l1 = Number(startEl.getAttribute('data-line'));
    const l2 = Number(endEl.getAttribute('data-line'));
    if (!Number.isFinite(l1) || !Number.isFinite(l2) || l1 <= 0 || l2 <= 0) return null;
    return { startLine: Math.min(l1, l2), endLine: Math.max(l1, l2) };
  }

  @HostListener('document:click')
  closeContextMenu(): void {
    if (this.contextMenu()) {
      this.contextMenu.set(null);
    }
    if (this.symbolMenu()) {
      this.symbolMenu.set(null);
    }
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    this.contextMenu.set(null);
    this.symbolMenu.set(null);
  }

  async onCodeClick(event: MouseEvent): Promise<void> {
    const diff = this.store.activeDiff();
    const rowEl = (event.target as Element | null)?.closest('.diff-row');
    const rowLineNum = rowEl ? Number(rowEl.getAttribute('data-line')) : NaN;
    if (diff && Number.isFinite(rowLineNum) && rowLineNum > 0) {
      const hasDragSelection = !!(window.getSelection()?.toString());
      if (!hasDragSelection || event.ctrlKey || event.metaKey) {
        this.store.recordCodeClick(diff.path, rowLineNum, diff.staged ? 'staged' : 'unstaged');
      }
    }
    if (!(event.ctrlKey || event.metaKey)) return;
    const symbol = this.extractWordAtClick(event);
    if (!symbol || symbol.length < 2) return;
    const repoId = this.store.activeTabId();
    if (!repoId) return;

    event.preventDefault();
    event.stopPropagation();
    const menuW = Math.min(Math.round(window.innerWidth * 0.7), 960, window.innerWidth - 24);
    const x = Math.max(12, Math.min(event.clientX, window.innerWidth - menuW - 12));
    const y = Math.min(event.clientY + 12, window.innerHeight - 370);
    this.symbolMenu.set({ symbol, x, y, loading: true, matches: [] });

    try {
      const matches = await firstValueFrom(this.api.searchSymbols(repoId, symbol));
      this.symbolMenu.update(cur => cur && cur.symbol === symbol ? { ...cur, loading: false, matches } : cur);
      setTimeout(() => {
        const listEl = this.hostEl.nativeElement.querySelector('.sj-list') as HTMLElement | null;
        if (listEl && listEl.scrollWidth > listEl.clientWidth) {
          listEl.scrollLeft = listEl.scrollWidth;
        }
      }, 0);
    } catch {
      this.symbolMenu.update(cur => cur && cur.symbol === symbol ? { ...cur, loading: false, matches: [] } : cur);
    }
  }

  async jumpToSymbol(m: SymbolMatch): Promise<void> {
    this.symbolMenu.set(null);
    await this.store.jumpToSymbolLocation(m.path, m.line);
  }

  private extractWordAtClick(event: MouseEvent): string | null {
    const doc = document as any;
    let node: Node | null = null;
    let offset = 0;
    if (typeof doc.caretPositionFromPoint === 'function') {
      const pos = doc.caretPositionFromPoint(event.clientX, event.clientY);
      if (pos) {
        node = pos.offsetNode;
        offset = pos.offset;
      }
    } else if (typeof doc.caretRangeFromPoint === 'function') {
      const range = doc.caretRangeFromPoint(event.clientX, event.clientY);
      if (range) {
        node = range.startContainer;
        offset = range.startOffset;
      }
    }
    if (!node || node.nodeType !== Node.TEXT_NODE) return null;
    const text = node.textContent || '';
    if (!text) return null;
    const isWordChar = (ch: string) => /[A-Za-z0-9_$]/.test(ch);
    let idx = Math.min(Math.max(0, offset), text.length - 1);
    if (!isWordChar(text[idx]) && idx > 0 && isWordChar(text[idx - 1])) {
      idx--;
    }
    if (!isWordChar(text[idx])) return null;
    let start = idx;
    let end = idx;
    while (start > 0 && isWordChar(text[start - 1])) start--;
    while (end < text.length - 1 && isWordChar(text[end + 1])) end++;
    return text.slice(start, end + 1);
  }

  commentFromContextMenu(): void {
    const cm = this.contextMenu();
    this.contextMenu.set(null);
    if (!cm) return;
    this.openCommentComposer(cm.startLine, cm.endLine, cm.hunkHeader, cm.snippet);
  }

  commentFileFromContextMenu(): void {
    this.contextMenu.set(null);
    this.openCommentComposer(null, null, null, null);
  }

  async copyFromContextMenu(): Promise<void> {
    const cm = this.contextMenu();
    this.contextMenu.set(null);
    if (!cm?.selectedText) return;
    try {
      const desktop = (window as any).gitworldDesktop;
      if (desktop?.copyText) {
        await desktop.copyText(cm.selectedText);
      } else {
        await navigator.clipboard.writeText(cm.selectedText);
      }
    } catch {
    }
  }

  openCommentComposer(
    line: number | null,
    endLine: number | null,
    hunkHeader: string | null,
    codeSnippet: string | null
  ): void {
    this.commentDraft = '';
    const anchorLine = endLine ?? line;
    this.commentComposer.set({ line, endLine, anchorLine, hunkHeader, codeSnippet });
    setTimeout(() => {
      const textarea = this.hostEl.nativeElement.querySelector('.composer-input') as HTMLTextAreaElement | null;
      textarea?.focus();
    }, 0);
  }

  closeCommentComposer(): void {
    this.commentComposer.set(null);
    this.commentDraft = '';
  }

  onCommentKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter') return;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const el = event.target as HTMLTextAreaElement | null;
      if (!el) return;
      const start = el.selectionStart ?? this.commentDraft.length;
      const end = el.selectionEnd ?? start;
      this.commentDraft = this.commentDraft.slice(0, start) + '\n' + this.commentDraft.slice(end);
      setTimeout(() => {
        el.selectionStart = el.selectionEnd = start + 1;
      }, 0);
      return;
    }
    if (!event.shiftKey) {
      event.preventDefault();
      this.submitComment();
    }
  }

  async submitComment(): Promise<void> {
    const diff = this.store.activeDiff();
    const comp = this.commentComposer();
    const text = this.commentDraft.trim();
    if (!diff || !comp || !text || this.submittingComment()) return;
    this.submittingComment.set(true);
    try {
      await this.store.addSessionReview({
        filePath: diff.path,
        line: comp.line,
        endLine: comp.endLine,
        side: diff.editable ? (diff.staged ? 'staged' : 'unstaged') : 'commit',
        hunkHeader: comp.hunkHeader,
        codeSnippet: comp.codeSnippet,
        text
      });
      this.closeCommentComposer();
      this.selectedRange.set(null);
    } finally {
      this.submittingComment.set(false);
    }
  }

  startReply(reviewId: string): void {
    this.replyDraft = '';
    this.replyingReviewId.set(reviewId);
    setTimeout(() => {
      const input = this.hostEl.nativeElement.querySelector('.rc-reply-input') as HTMLInputElement | null;
      input?.focus();
    }, 0);
  }

  async submitReply(reviewId: string): Promise<void> {
    const msg = this.replyDraft.trim();
    if (!msg) return;
    await this.store.replyToReview(reviewId, msg, false);
    this.replyingReviewId.set(null);
    this.replyDraft = '';
  }

  private detectLanguage(path: string): string | undefined {
    const ext = path.split('.').pop()?.toLowerCase();
    return ext ? EXT_TO_LANG[ext] : undefined;
  }

  private highlightCode(code: string, lang?: string): SafeHtml {
    if (!code) return '';
    try {
      const html = lang && hljs.getLanguage(lang)
        ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
        : hljs.highlightAuto(code).value;
      return this.sanitizer.bypassSecurityTrustHtml(html);
    } catch {
      return code;
    }
  }
}
