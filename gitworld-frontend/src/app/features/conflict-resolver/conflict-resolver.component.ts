import { Component, ElementRef, HostListener, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { LucideAngularModule } from 'lucide-angular';
import hljs from 'highlight.js/lib/common';
import { RepoStore } from '../../core/state/repo.store';

interface OutputPick {
  side: 'A' | 'B' | 'CUSTOM';
  lineIdx: number;
  text: string;
}

interface ConflictSegment {
  kind: 'ctx' | 'conflict';
  id: number;
  conflictIndex: number;
  ctxLines: string[];
  oursLines: string[];
  theirsLines: string[];
  baseLines: string[];
  oursMarker?: string;
  theirsMarker?: string;
  pickedA: boolean[];
  pickedB: boolean[];
  outputItems: OutputPick[];
}

interface OutputRow {
  lineNum: number;
  text: string;
  html: SafeHtml;
  kind: 'ctx' | 'unresolved' | 'from-a' | 'from-b' | 'custom';
  conflictIndex: number;
  segId: number;
  itemIndex: number;
  ctxIndex: number;
}

const EXT_TO_LANG: Record<string, string> = {
  java: 'java',
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  html: 'xml',
  xml: 'xml',
  scss: 'scss',
  css: 'css',
  json: 'json',
  yml: 'yaml',
  yaml: 'yaml',
  md: 'markdown',
  py: 'python',
  sh: 'bash',
  sql: 'sql'
};

@Component({
  selector: 'app-conflict-resolver',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    @if (store.activeConflict(); as file) {
      <div class="resolver-shell">
        <div class="resolver-header">
          <div class="title-group">
            <span class="warn-icon">▲</span>
            <span class="file-path">{{ file.path }}</span>
            @if (isDeleteModifyConflict()) {
              <span class="conflict-count">(File deleted / modified conflict)</span>
            } @else {
              <span class="conflict-count">({{ conflictTotal() }} conflict{{ conflictTotal() === 1 ? '' : 's' }})</span>
            }
          </div>
          <div class="header-actions">
            @if (store.status()?.inProgressOp; as op) {
              <button
                class="btn-abort-op"
                type="button"
                (click)="store.abortMerge()"
                [title]="'Abort ' + op.toLowerCase()"
              >
                <lucide-icon name="rotate-ccw" [size]="13"></lucide-icon>
                <span>{{ op === 'REBASE' ? 'Abort Rebase' : op === 'CHERRY_PICK' ? 'Abort Cherry-Pick' : op === 'REVERT' ? 'Abort Revert' : 'Abort Merge' }}</span>
              </button>
            }
            @if (!isDeleteModifyConflict()) {
              @if (hasUnresolved()) {
                <button
                  class="btn-save-partial"
                  type="button"
                  (click)="savePartial()"
                  title="Save partial resolution to disk without staging (keeps remaining conflict markers)"
                >
                  <lucide-icon name="save" [size]="13"></lucide-icon>
                  <span>Save Partial</span>
                </button>
              }
              <button
                class="btn-save"
                type="button"
                [disabled]="hasUnresolved()"
                (click)="save()"
                [title]="hasUnresolved() ? 'Resolve all conflicts before staging' : 'Save & Stage Resolved File'"
              >
                <lucide-icon name="check" [size]="13"></lucide-icon>
                <span>Save</span>
              </button>
            }
            <button class="close-btn" type="button" (click)="store.closeConflictResolver()" title="Close">
              <lucide-icon name="x" [size]="14"></lucide-icon>
            </button>
          </div>
        </div>

        @if (isDeleteModifyConflict()) {
          <div class="delete-conflict-banner">
            <span class="delete-conflict-msg">{{ deleteModifyMessage() }}</span>
            <div class="delete-conflict-actions">
              <button type="button" class="btn-dm btn-dm-keep-mod" (click)="keepModifiedFile()">
                Keep Modified Version
              </button>
              <button type="button" class="btn-dm btn-dm-delete" (click)="deleteConflictedFile()">
                Delete The File
              </button>
              @if (file.baseContent) {
                <button type="button" class="btn-dm btn-dm-keep-base" (click)="keepBaseFile()">
                  Keep Base Version
                </button>
              }
              <button type="button" class="btn-dm btn-dm-cancel" (click)="store.closeConflictResolver()">
                Cancel
              </button>
            </div>
          </div>

          <div class="top-panes dm-preview-panes">
            <div class="side-pane pane-a">
              <div class="pane-bar bar-a">
                <div class="pane-title">
                  <span class="badge-letter letter-a">BASE</span>
                  <span class="pane-label-text">{{ file.oursLabel }}</span>
                </div>
              </div>
              <div class="pane-scroll">
                @if (file.oursDeleted) {
                  <div class="deleted-file-empty">File was deleted on this branch.</div>
                } @else {
                  @for (line of splitLines(file.oursContent); track $index) {
                    <div class="code-line ctx">
                      <span class="ln">{{ $index + 1 }}</span>
                      <span class="code" [innerHTML]="highlight(line)"></span>
                    </div>
                  }
                }
              </div>
            </div>

            <div class="side-pane pane-b">
              <div class="pane-bar bar-b">
                <div class="pane-title">
                  <span class="badge-letter letter-b">INCOMING</span>
                  <span class="pane-label-text">{{ file.theirsLabel }}</span>
                </div>
              </div>
              <div class="pane-scroll">
                @if (file.theirsDeleted) {
                  <div class="deleted-file-empty">File was deleted on this branch.</div>
                } @else {
                  @for (line of splitLines(file.theirsContent); track $index) {
                    <div class="code-line ctx">
                      <span class="ln">{{ $index + 1 }}</span>
                      <span class="code" [innerHTML]="highlight(line)"></span>
                    </div>
                  }
                }
              </div>
            </div>
          </div>
        } @else {

        <!-- TOP 2 PANES: BASE (OURS) & INCOMING (THEIRS) -->
        <div class="top-panes">
          <!-- PANE A (BASE) -->
          <div class="side-pane pane-a">
            <div class="pane-bar bar-a">
              <div class="pane-title">
                <span class="badge-letter letter-a">BASE</span>
                <span class="pane-label-text">{{ file.oursLabel }}</span>
              </div>
              <button class="btn-use-all" type="button" (click)="useAll('A')">Use All Base</button>
            </div>
            <div #paneAScroll class="pane-scroll" (scroll)="onPaneScroll('A', $event)">
              @for (seg of segments(); track seg.id) {
                @if (seg.kind === 'ctx') {
                  @for (line of seg.ctxLines; track $index) {
                    <div class="code-line ctx">
                      <span class="ln">{{ lineNumFor(seg.id, 'A', $index) }}</span>
                      <span class="code" [innerHTML]="highlight(line)"></span>
                    </div>
                  }
                } @else {
                  <div
                    class="hunk-wrap hunk-a"
                    [class.picked]="hunkSomePicked(seg, 'A')"
                    [attr.data-conflict-idx]="seg.conflictIndex"
                  >
                    <button
                      type="button"
                      class="hunk-check"
                      [class.checked]="hunkAllPicked(seg, 'A')"
                      [class.partial]="!hunkAllPicked(seg, 'A') && hunkSomePicked(seg, 'A')"
                      (click)="toggleHunk(seg.id, 'A')"
                      title="Include all Base lines in output"
                    >
                      {{ hunkAllPicked(seg, 'A') ? '✓' : (hunkSomePicked(seg, 'A') ? '–' : '') }}
                    </button>
                    <div class="hunk-lines">
                      @for (line of seg.oursLines; track $index) {
                        <div class="code-line pickable-line" [class.line-picked]="seg.pickedA[$index]">
                          <span class="ln">{{ lineNumFor(seg.id, 'A', $index) }}</span>
                          <button
                            type="button"
                            class="line-toggle"
                            [class.picked]="seg.pickedA[$index]"
                            (click)="toggleLine(seg.id, 'A', $index)"
                            [title]="seg.pickedA[$index] ? 'Remove this line' : 'Take this line'"
                          >
                            <span class="glyph-default">{{ seg.pickedA[$index] ? '✓' : '+' }}</span>
                            <span class="glyph-hover">{{ seg.pickedA[$index] ? '−' : '+' }}</span>
                          </button>
                          <span class="code" [innerHTML]="highlight(line)"></span>
                        </div>
                      }
                      @if (seg.oursLines.length === 0) {
                        <div class="code-line empty-side">(empty)</div>
                      }
                    </div>
                  </div>
                }
              }
            </div>
          </div>

          <!-- PANE B (INCOMING) -->
          <div class="side-pane pane-b">
            <div class="pane-bar bar-b">
              <div class="pane-title">
                <span class="badge-letter letter-b">INCOMING</span>
                <span class="pane-label-text">{{ file.theirsLabel }}</span>
              </div>
              <button class="btn-use-all" type="button" (click)="useAll('B')">Use All Incoming</button>
            </div>
            <div #paneBScroll class="pane-scroll" (scroll)="onPaneScroll('B', $event)">
              @for (seg of segments(); track seg.id) {
                @if (seg.kind === 'ctx') {
                  @for (line of seg.ctxLines; track $index) {
                    <div class="code-line ctx">
                      <span class="ln">{{ lineNumFor(seg.id, 'B', $index) }}</span>
                      <span class="code" [innerHTML]="highlight(line)"></span>
                    </div>
                  }
                } @else {
                  <div
                    class="hunk-wrap hunk-b"
                    [class.picked]="hunkSomePicked(seg, 'B')"
                    [attr.data-conflict-idx]="seg.conflictIndex"
                  >
                    <button
                      type="button"
                      class="hunk-check"
                      [class.checked]="hunkAllPicked(seg, 'B')"
                      [class.partial]="!hunkAllPicked(seg, 'B') && hunkSomePicked(seg, 'B')"
                      (click)="toggleHunk(seg.id, 'B')"
                      title="Include all Incoming lines in output"
                    >
                      {{ hunkAllPicked(seg, 'B') ? '✓' : (hunkSomePicked(seg, 'B') ? '–' : '') }}
                    </button>
                    <div class="hunk-lines">
                      @for (line of seg.theirsLines; track $index) {
                        <div class="code-line pickable-line" [class.line-picked]="seg.pickedB[$index]">
                          <span class="ln">{{ lineNumFor(seg.id, 'B', $index) }}</span>
                          <button
                            type="button"
                            class="line-toggle"
                            [class.picked]="seg.pickedB[$index]"
                            (click)="toggleLine(seg.id, 'B', $index)"
                            [title]="seg.pickedB[$index] ? 'Remove this line' : 'Take this line'"
                          >
                            <span class="glyph-default">{{ seg.pickedB[$index] ? '✓' : '+' }}</span>
                            <span class="glyph-hover">{{ seg.pickedB[$index] ? '−' : '+' }}</span>
                          </button>
                          <span class="code" [innerHTML]="highlight(line)"></span>
                        </div>
                      }
                      @if (seg.theirsLines.length === 0) {
                        <div class="code-line empty-side">(empty)</div>
                      }
                    </div>
                  </div>
                }
              }
            </div>
          </div>
        </div>

        <!-- BOTTOM PANE: OUTPUT -->
        <div class="output-pane">
          <div class="output-bar">
            <span class="output-title">Output <span class="output-hint">(click any line to edit • Ctrl+Z / Ctrl+Y undo/redo)</span></span>
            <div class="conflict-nav">
              <span>conflict {{ activeConflictIndex() + 1 }} of {{ conflictTotal() }}</span>
              <button type="button" class="nav-arrow" (click)="prevConflict()" [disabled]="conflictTotal() <= 1">↑</button>
              <button type="button" class="nav-arrow" (click)="nextConflict()" [disabled]="conflictTotal() <= 1">↓</button>
            </div>
          </div>

          <div #outputScroll class="pane-scroll output-scroll" (scroll)="onPaneScroll('O', $event)">
            @for (row of outputRows(); track $index) {
              <div
                class="code-line"
                [class.out-unresolved]="row.kind === 'unresolved'"
                [class.out-from-a]="row.kind === 'from-a'"
                [class.out-from-b]="row.kind === 'from-b'"
                [class.out-draggable]="row.itemIndex >= 0 && !isEditingRow(row)"
                [class.drag-over-target]="dragOver()?.segId === row.segId && dragOver()?.itemIndex === row.itemIndex"
                [attr.data-conflict-idx]="row.conflictIndex >= 0 ? row.conflictIndex : null"
                [attr.draggable]="row.itemIndex >= 0 && !isEditingRow(row) ? 'true' : null"
                (dragstart)="onOutputDragStart($event, row)"
                (dragover)="onOutputDragOver($event, row)"
                (drop)="onOutputDrop($event, row)"
                (dragend)="onOutputDragEnd()"
              >
                @if (row.itemIndex >= 0) {
                  <span class="drag-grip" title="Drag up/down to reorder">⋮⋮</span>
                } @else {
                  <span class="drag-grip-spacer"></span>
                }
                <span class="ln">{{ row.lineNum }}</span>
                @if (isEditingRow(row)) {
                  <input
                    type="text"
                    class="inline-line-input"
                    [ngModel]="inlineDraft()"
                    (ngModelChange)="inlineDraft.set($event)"
                    (keydown.enter)="commitInlineEdit()"
                    (keydown.escape)="cancelInlineEdit()"
                    (blur)="commitInlineEdit()"
                  />
                } @else {
                  <span class="code editable-code" (click)="startInlineEdit(row)" [innerHTML]="row.html"></span>
                }
              </div>
            }
          </div>
        </div>
        }
      </div>
    }
  `,
  styles: [`
    .resolver-shell {
      display: flex;
      flex-direction: column;
      height: 100%;
      width: 100%;
      min-width: 0;
      background: var(--bg-app);
      overflow: hidden;
    }
    .resolver-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 36px;
      padding: 0 12px;
      background: var(--bg-panel);
      border-bottom: 1px solid var(--border-color);
      flex-shrink: 0;
    }
    .title-group {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .warn-icon {
      color: var(--accent-orange);
      font-size: 12px;
    }
    .file-path {
      font-family: var(--font-mono);
      font-size: 12px;
      font-weight: 600;
      color: var(--text-primary);
    }
    .conflict-count {
      font-size: 11.5px;
      color: var(--text-muted);
    }
    .header-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .btn-secondary.sm {
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 11.5px;
      background: rgba(255, 255, 255, 0.06);
      color: var(--text-primary);
    }
    .btn-secondary.sm:hover {
      background: rgba(255, 255, 255, 0.12);
    }
    .btn-save-partial {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 6px;
      border: 1px solid rgba(56, 189, 248, 0.45);
      background: rgba(56, 189, 248, 0.14);
      color: #7dd3fc;
      font-size: 11.5px;
      font-weight: 600;
    }
    .btn-save-partial:hover {
      background: rgba(56, 189, 248, 0.24);
      border-color: rgba(56, 189, 248, 0.7);
    }
    .btn-save {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 12px;
      border-radius: 6px;
      background: var(--accent);
      color: #09101c;
      font-size: 11.5px;
      font-weight: 700;
    }
    .btn-save:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .btn-abort-op {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 5px;
      font-size: 11.5px;
      font-weight: 600;
      background: rgba(248, 81, 73, 0.16);
      border: 1px solid rgba(248, 81, 73, 0.45);
      color: #ff7b72;
    }
    .btn-abort-op:hover {
      background: rgba(248, 81, 73, 0.28);
      color: #ffdcd7;
    }
    :host-context([data-theme='light']) .btn-abort-op {
      background: rgba(207, 34, 46, 0.12);
      border-color: rgba(207, 34, 46, 0.45);
      color: #cf222e;
    }
    :host-context([data-theme='light']) .btn-abort-op:hover {
      background: rgba(207, 34, 46, 0.22);
      color: #a40e26;
    }
    :host-context([data-theme='light']) .btn-save-partial {
      color: #0369a1;
      border-color: rgba(3, 105, 161, 0.45);
    }
    .close-btn {
      width: 26px;
      height: 26px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 5px;
      color: var(--text-secondary);
    }
    .close-btn:hover {
      background: rgba(248, 81, 73, 0.2);
      color: var(--accent-red);
    }
    .delete-conflict-banner {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
      gap: 12px;
      padding: 10px 14px;
      background: rgba(255, 255, 255, 0.03);
      border-bottom: 1px solid var(--border-color);
      flex-shrink: 0;
    }
    .delete-conflict-msg {
      font-size: 12.5px;
      color: var(--text-primary);
      font-weight: 500;
    }
    .delete-conflict-actions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .btn-dm {
      padding: 5px 11px;
      border-radius: 5px;
      font-size: 12px;
      font-weight: 600;
      border: 1px solid transparent;
    }
    .btn-dm-keep-mod {
      background: rgba(210, 153, 34, 0.22);
      border-color: rgba(210, 153, 34, 0.75);
      color: #fde68a;
    }
    .btn-dm-keep-mod:hover { background: rgba(210, 153, 34, 0.35); }
    .btn-dm-delete {
      background: rgba(248, 81, 73, 0.2);
      border-color: rgba(248, 81, 73, 0.75);
      color: #fecaca;
    }
    .btn-dm-delete:hover { background: rgba(248, 81, 73, 0.34); }
    .btn-dm-keep-base {
      background: rgba(56, 189, 248, 0.2);
      border-color: rgba(56, 189, 248, 0.75);
      color: #bae6fd;
    }
    .btn-dm-keep-base:hover { background: rgba(56, 189, 248, 0.32); }
    .btn-dm-cancel {
      background: rgba(255, 255, 255, 0.07);
      border-color: rgba(255, 255, 255, 0.2);
      color: var(--text-primary);
    }
    .btn-dm-cancel:hover { background: rgba(255, 255, 255, 0.13); }
    .dm-preview-panes {
      flex: 1;
    }
    .deleted-file-empty {
      padding: 28px 16px;
      text-align: center;
      color: var(--text-muted);
      font-style: italic;
      font-size: 12px;
    }
    .top-panes {
      flex: 1.05;
      min-height: 0;
      min-width: 0;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 1px;
      background: var(--border-color);
    }
    .side-pane {
      display: flex;
      flex-direction: column;
      min-height: 0;
      min-width: 0;
      overflow: hidden;
      background: var(--bg-app);
    }
    .pane-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 30px;
      padding: 0 10px;
      font-size: 11.5px;
      font-weight: 600;
      border-bottom: 1px solid var(--border-color);
      flex-shrink: 0;
      gap: 8px;
    }
    .bar-a {
      background: rgba(56, 189, 248, 0.08);
    }
    .bar-b {
      background: rgba(210, 153, 34, 0.08);
    }
    .pane-title {
      display: flex;
      align-items: center;
      gap: 7px;
      color: var(--text-primary);
      min-width: 0;
      overflow: hidden;
    }
    .pane-label-text {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .badge-letter {
      padding: 0 6px;
      height: 18px;
      border-radius: 4px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.04em;
      color: #09101c;
      flex-shrink: 0;
    }
    .letter-a { background: #38bdf8; }
    .letter-b { background: #d29922; }
    .btn-use-all {
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 11px;
      background: rgba(255, 255, 255, 0.08);
      color: var(--text-primary);
      flex-shrink: 0;
    }
    .btn-use-all:hover {
      background: rgba(255, 255, 255, 0.16);
    }
    .pane-scroll {
      flex: 1;
      overflow: auto;
      padding: 6px 0;
      font-family: var(--font-mono);
      font-size: 12px;
      line-height: 1.5;
    }
    .code-line {
      display: flex;
      align-items: center;
      padding: 0 10px;
      white-space: pre;
      min-width: max-content;
    }
    .code-line.ctx {
      color: var(--text-secondary);
    }
    .out-unresolved {
      background: rgba(188, 140, 255, 0.22);
      box-shadow: inset 3px 0 0 #d2a8ff;
    }
    .out-from-a {
      background: rgba(56, 189, 248, 0.16);
      box-shadow: inset 3px 0 0 #38bdf8;
    }
    .out-from-b {
      background: rgba(210, 153, 34, 0.16);
      box-shadow: inset 3px 0 0 #d29922;
    }
    .out-draggable {
      cursor: grab;
    }
    .out-draggable:active {
      cursor: grabbing;
    }
    .drag-over-target {
      box-shadow: inset 0 2px 0 var(--accent-blue), inset 3px 0 0 var(--accent-blue);
      background: rgba(120, 183, 234, 0.2);
    }
    .drag-grip {
      width: 14px;
      flex-shrink: 0;
      font-size: 10px;
      letter-spacing: -1px;
      color: var(--text-muted);
      opacity: 0.45;
      user-select: none;
      text-align: center;
      cursor: grab;
    }
    .out-draggable:hover .drag-grip {
      opacity: 1;
      color: var(--text-primary);
    }
    .drag-grip-spacer {
      width: 14px;
      flex-shrink: 0;
    }
    .ln {
      width: 34px;
      flex-shrink: 0;
      color: var(--text-muted);
      user-select: none;
      text-align: right;
      padding-right: 10px;
      font-size: 11px;
    }
    .code {
      flex: 1;
    }
    .hunk-wrap {
      position: relative;
      display: flex;
      align-items: flex-start;
      padding: 3px 0;
      margin: 2px 0;
      border-left: 3px solid transparent;
      min-width: max-content;
    }
    .hunk-a {
      background: rgba(56, 189, 248, 0.1);
      border-left-color: rgba(56, 189, 248, 0.5);
    }
    .hunk-a.picked {
      background: rgba(56, 189, 248, 0.2);
      border-left-color: #38bdf8;
    }
    .hunk-b {
      background: rgba(210, 153, 34, 0.1);
      border-left-color: rgba(210, 153, 34, 0.5);
    }
    .hunk-b.picked {
      background: rgba(210, 153, 34, 0.2);
      border-left-color: #d29922;
    }
    .hunk-check {
      position: sticky;
      left: 6px;
      width: 15px;
      height: 15px;
      margin: 2px 0 0 6px;
      border-radius: 3px;
      border: 1px solid rgba(255, 255, 255, 0.4);
      background: rgba(0, 0, 0, 0.35);
      color: #09101c;
      font-size: 10.5px;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      z-index: 2;
    }
    .hunk-check.checked {
      background: var(--accent);
      border-color: var(--accent);
    }
    .hunk-check.partial {
      background: rgba(63, 185, 80, 0.35);
      border-color: var(--accent);
      color: #ffffff;
    }
    .hunk-lines {
      flex: 1;
      min-width: 0;
    }
    .hunk-lines .code-line {
      padding: 0 10px 0 2px;
    }
    .pickable-line {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .pickable-line:hover {
      background: rgba(255, 255, 255, 0.06);
    }
    .pickable-line.line-picked {
      background: rgba(63, 185, 80, 0.15);
    }
    .line-toggle {
      width: 15px;
      height: 15px;
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      font-weight: 800;
      flex-shrink: 0;
      opacity: 0;
      background: rgba(63, 185, 80, 0.25);
      color: var(--accent);
      transition: opacity 0.1s ease, background 0.1s ease;
    }
    .pickable-line:hover .line-toggle,
    .line-toggle.picked {
      opacity: 1;
    }
    .line-toggle.picked {
      background: var(--accent);
      color: #09101c;
    }
    .line-toggle.picked:hover {
      background: var(--accent-red);
      color: #ffffff;
    }
    .line-toggle .glyph-hover {
      display: none;
    }
    .line-toggle:hover .glyph-default {
      display: none;
    }
    .line-toggle:hover .glyph-hover {
      display: inline;
    }
    .empty-side {
      color: var(--text-muted);
      font-style: italic;
      padding-left: 24px !important;
    }
    .output-pane {
      flex: 0.95;
      min-height: 0;
      min-width: 0;
      display: flex;
      flex-direction: column;
      border-top: 2px solid var(--border-color);
      background: var(--bg-app);
    }
    .output-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 30px;
      padding: 0 12px;
      background: rgba(188, 140, 255, 0.08);
      border-bottom: 1px solid var(--border-color);
      font-size: 12px;
      flex-shrink: 0;
    }
    .output-title {
      font-weight: 700;
      color: var(--text-primary);
    }
    .output-hint {
      font-weight: 400;
      font-size: 11px;
      color: var(--text-muted);
      margin-left: 6px;
    }
    .editable-code {
      cursor: text;
    }
    .inline-line-input {
      flex: 1;
      min-width: 240px;
      padding: 1px 6px;
      font-family: var(--font-mono);
      font-size: 12px;
      line-height: 1.4;
      background: rgba(120, 183, 234, 0.14);
      border: 1px solid var(--accent-blue);
      border-radius: 3px;
      color: var(--text-primary);
    }
    .conflict-nav {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      color: var(--text-secondary);
    }
    .nav-arrow {
      width: 22px;
      height: 22px;
      border-radius: 4px;
      background: rgba(120, 183, 234, 0.16);
      color: var(--accent-blue);
      font-weight: 700;
    }
    .nav-arrow:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }
    .manual-editor {
      flex: 1;
      width: 100%;
      resize: none;
      border: none;
      border-radius: 0;
      padding: 10px 12px;
      font-family: var(--font-mono);
      font-size: 12px;
      line-height: 1.5;
      background: var(--bg-app);
    }
  `]
})
export class ConflictResolverComponent {
  readonly store = inject(RepoStore);
  private readonly sanitizer = inject(DomSanitizer);

  @ViewChild('paneAScroll') paneAScroll?: ElementRef<HTMLDivElement>;
  @ViewChild('paneBScroll') paneBScroll?: ElementRef<HTMLDivElement>;
  @ViewChild('outputScroll') outputScroll?: ElementRef<HTMLDivElement>;

  readonly segments = signal<ConflictSegment[]>([]);
  readonly activeConflictIndex = signal(0);
  readonly dragOver = signal<{ segId: number; itemIndex: number } | null>(null);
  readonly editingRow = signal<{ segId: number; kind: OutputRow['kind']; itemIndex: number; ctxIndex: number } | null>(null);
  readonly inlineDraft = signal('');
  private draggingItem: { segId: number; itemIndex: number } | null = null;
  private syncingScroll = false;
  private undoStack: ConflictSegment[][] = [];
  private redoStack: ConflictSegment[][] = [];
  private editingOriginalText = '';

  readonly conflictTotal = computed(() => this.segments().filter(s => s.kind === 'conflict').length);

  readonly isDeleteModifyConflict = computed(() => {
    const f = this.store.activeConflict();
    return !!f && (!!f.oursDeleted || !!f.theirsDeleted);
  });

  readonly deleteModifyMessage = computed(() => {
    const f = this.store.activeConflict();
    if (!f) return '';
    const oursName = this.shortBranchName(f.oursLabel, 'current branch');
    const theirsName = this.shortBranchName(f.theirsLabel, 'incoming branch');
    if (f.oursDeleted && f.theirsDeleted) {
      return `${f.path} has been deleted on both ${oursName} and ${theirsName}.`;
    }
    if (f.theirsDeleted) {
      return `${f.path} has been modified on ${oursName}, but deleted on ${theirsName}.`;
    }
    return `${f.path} has been deleted on ${oursName}, but modified on ${theirsName}.`;
  });

  readonly hasUnresolved = computed(() =>
    this.segments().some(s => s.kind === 'conflict' && s.outputItems.length === 0)
  );

  readonly resolvedText = computed(() => {
    const out: string[] = [];
    for (const seg of this.segments()) {
      if (seg.kind === 'ctx') {
        out.push(...seg.ctxLines);
      } else if (seg.outputItems.length > 0) {
        out.push(...seg.outputItems.map(item => item.text));
      } else {
        out.push(
          seg.oursMarker || '<<<<<<< HEAD',
          ...seg.oursLines,
          '=======',
          ...seg.theirsLines,
          seg.theirsMarker || '>>>>>>> incoming'
        );
      }
    }
    return out.join('\n');
  });

  readonly outputRows = computed<OutputRow[]>(() => {
    const rows: OutputRow[] = [];
    let lineNum = 1;
    for (const seg of this.segments()) {
      if (seg.kind === 'ctx') {
        seg.ctxLines.forEach((line, ctxIdx) => {
          rows.push({
            lineNum: lineNum++,
            text: line,
            html: this.highlight(line),
            kind: 'ctx',
            conflictIndex: -1,
            segId: seg.id,
            itemIndex: -1,
            ctxIndex: ctxIdx
          });
        });
      } else if (seg.outputItems.length > 0) {
        seg.outputItems.forEach((item, idx) => {
          rows.push({
            lineNum: lineNum++,
            text: item.text,
            html: this.highlight(item.text),
            kind: item.side === 'A' ? 'from-a' : (item.side === 'B' ? 'from-b' : 'custom'),
            conflictIndex: seg.conflictIndex,
            segId: seg.id,
            itemIndex: idx,
            ctxIndex: -1
          });
        });
      } else {
        const display = seg.baseLines.length > 0
          ? seg.baseLines
          : ['// Unresolved conflict — pick lines from A and/or B'];
        display.forEach((line, baseIdx) => {
          rows.push({
            lineNum: lineNum++,
            text: line,
            html: this.highlight(line),
            kind: 'unresolved',
            conflictIndex: seg.conflictIndex,
            segId: seg.id,
            itemIndex: -1,
            ctxIndex: baseIdx
          });
        });
      }
    }
    return rows;
  });

  constructor() {
    effect(() => {
      const file = this.store.activeConflict();
      if (!file) {
        this.segments.set([]);
        this.undoStack = [];
        this.redoStack = [];
        return;
      }
      this.editingRow.set(null);
      this.activeConflictIndex.set(0);
      this.undoStack = [];
      this.redoStack = [];
      this.segments.set(this.parseConflicts(file.workingContent, file.baseContent));
    });
  }

  @HostListener('window:keydown', ['$event'])
  onWindowKeydown(event: KeyboardEvent): void {
    if (!this.store.activeConflict()) return;
    const mod = event.ctrlKey || event.metaKey;
    if (!mod || event.altKey) return;

    const key = event.key.toLowerCase();
    const editingUncommitted = !!this.editingRow() && this.inlineDraft() !== this.editingOriginalText;

    if (!event.shiftKey && key === 'z') {
      if (editingUncommitted) return;
      event.preventDefault();
      this.undoEdit();
    } else if ((!event.shiftKey && key === 'y') || (event.shiftKey && key === 'z')) {
      if (editingUncommitted) return;
      event.preventDefault();
      this.redoEdit();
    }
  }

  private cloneSegments(list: ConflictSegment[]): ConflictSegment[] {
    return list.map(s => ({
      ...s,
      ctxLines: [...s.ctxLines],
      oursLines: [...s.oursLines],
      theirsLines: [...s.theirsLines],
      baseLines: [...s.baseLines],
      pickedA: [...s.pickedA],
      pickedB: [...s.pickedB],
      outputItems: s.outputItems.map(item => ({ ...item }))
    }));
  }

  private pushUndoSnapshot(): void {
    this.undoStack.push(this.cloneSegments(this.segments()));
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
  }

  undoEdit(): void {
    if (this.undoStack.length === 0) return;
    this.editingRow.set(null);
    this.redoStack.push(this.cloneSegments(this.segments()));
    const prev = this.undoStack.pop()!;
    this.segments.set(prev);
  }

  redoEdit(): void {
    if (this.redoStack.length === 0) return;
    this.editingRow.set(null);
    this.undoStack.push(this.cloneSegments(this.segments()));
    const next = this.redoStack.pop()!;
    this.segments.set(next);
  }

  onPaneScroll(source: 'A' | 'B' | 'O', event: Event): void {
    if (this.syncingScroll) return;
    const el = event.target as HTMLElement;
    this.syncingScroll = true;
    const targets = [
      source !== 'A' ? this.paneAScroll?.nativeElement : null,
      source !== 'B' ? this.paneBScroll?.nativeElement : null,
      source !== 'O' ? this.outputScroll?.nativeElement : null
    ];
    for (const t of targets) {
      if (t) {
        t.scrollTop = el.scrollTop;
        t.scrollLeft = el.scrollLeft;
      }
    }
    requestAnimationFrame(() => {
      this.syncingScroll = false;
    });
  }

  lineNumFor(segId: number, side: 'A' | 'B', offset: number): number {
    let ln = 1;
    for (const s of this.segments()) {
      if (s.id === segId) {
        return ln + offset;
      }
      if (s.kind === 'ctx') {
        ln += s.ctxLines.length;
      } else {
        ln += side === 'A' ? s.oursLines.length : s.theirsLines.length;
      }
    }
    return ln + offset;
  }

  hunkAllPicked(seg: ConflictSegment, side: 'A' | 'B'): boolean {
    const arr = side === 'A' ? seg.pickedA : seg.pickedB;
    return arr.length > 0 && arr.every(Boolean);
  }

  hunkSomePicked(seg: ConflictSegment, side: 'A' | 'B'): boolean {
    const arr = side === 'A' ? seg.pickedA : seg.pickedB;
    return arr.some(Boolean);
  }

  toggleHunk(segId: number, side: 'A' | 'B'): void {
    this.editingRow.set(null);
    this.pushUndoSnapshot();
    this.segments.update(list =>
      list.map(s => {
        if (s.id !== segId) return s;
        const target = !this.hunkAllPicked(s, side);
        const lines = side === 'A' ? s.oursLines : s.theirsLines;
        let nextItems = s.outputItems.filter(item => item.side !== side);
        if (target) {
          nextItems = [
            ...nextItems,
            ...lines.map((text, lineIdx) => ({ side, lineIdx, text }))
          ];
        }
        return side === 'A'
          ? { ...s, pickedA: lines.map(() => target), outputItems: nextItems }
          : { ...s, pickedB: lines.map(() => target), outputItems: nextItems };
      })
    );
  }

  toggleLine(segId: number, side: 'A' | 'B', lineIdx: number): void {
    this.editingRow.set(null);
    this.pushUndoSnapshot();
    this.segments.update(list =>
      list.map(s => {
        if (s.id !== segId) return s;
        const curArr = side === 'A' ? s.pickedA : s.pickedB;
        const lines = side === 'A' ? s.oursLines : s.theirsLines;
        const nextArr = [...curArr];
        const nextVal = !nextArr[lineIdx];
        nextArr[lineIdx] = nextVal;

        const nextItems = nextVal
          ? [...s.outputItems, { side, lineIdx, text: lines[lineIdx] }]
          : s.outputItems.filter(item => !(item.side === side && item.lineIdx === lineIdx));

        return side === 'A'
          ? { ...s, pickedA: nextArr, outputItems: nextItems }
          : { ...s, pickedB: nextArr, outputItems: nextItems };
      })
    );
  }

  useAll(side: 'A' | 'B'): void {
    this.editingRow.set(null);
    this.pushUndoSnapshot();
    this.segments.update(list =>
      list.map(s => {
        if (s.kind !== 'conflict') return s;
        const lines = side === 'A' ? s.oursLines : s.theirsLines;
        const nextItems: OutputPick[] = lines.map((text, lineIdx) => ({ side, lineIdx, text }));
        return side === 'A'
          ? { ...s, pickedA: s.oursLines.map(() => true), pickedB: s.theirsLines.map(() => false), outputItems: nextItems }
          : { ...s, pickedA: s.oursLines.map(() => false), pickedB: s.theirsLines.map(() => true), outputItems: nextItems };
      })
    );
  }

  isEditingRow(row: OutputRow): boolean {
    const ed = this.editingRow();
    return !!ed && ed.segId === row.segId && ed.kind === row.kind && ed.itemIndex === row.itemIndex && ed.ctxIndex === row.ctxIndex;
  }

  startInlineEdit(row: OutputRow): void {
    this.editingOriginalText = row.text;
    this.inlineDraft.set(row.text);
    this.editingRow.set({ segId: row.segId, kind: row.kind, itemIndex: row.itemIndex, ctxIndex: row.ctxIndex });
    setTimeout(() => {
      const inp = this.outputScroll?.nativeElement.querySelector('.inline-line-input') as HTMLInputElement | null;
      inp?.focus();
    }, 0);
  }

  cancelInlineEdit(): void {
    this.editingRow.set(null);
  }

  commitInlineEdit(): void {
    const ed = this.editingRow();
    if (!ed) return;
    const nextText = this.inlineDraft();
    this.editingRow.set(null);
    if (nextText === this.editingOriginalText) return;

    this.pushUndoSnapshot();
    this.segments.update(list =>
      list.map(s => {
        if (s.id !== ed.segId) return s;

        if (ed.kind === 'ctx') {
          const nextCtx = [...s.ctxLines];
          nextCtx[ed.ctxIndex] = nextText;
          return { ...s, ctxLines: nextCtx };
        }

        if (ed.kind === 'unresolved') {
          const base = s.baseLines.length > 0 ? s.baseLines : [''];
          const nextItems: OutputPick[] = base.map((t, idx) => ({
            side: 'CUSTOM',
            lineIdx: -1,
            text: idx === ed.ctxIndex ? nextText : t
          }));
          return { ...s, outputItems: nextItems };
        }

        // Edited an output item from A, B, or CUSTOM -> detach from A/B so it becomes a neutral custom line
        const items = [...s.outputItems];
        const prev = items[ed.itemIndex];
        if (!prev) return s;
        if (prev.text === nextText) return s;

        let nextPickedA = s.pickedA;
        let nextPickedB = s.pickedB;
        if (prev.side === 'A' && prev.lineIdx >= 0) {
          nextPickedA = [...s.pickedA];
          nextPickedA[prev.lineIdx] = false;
        } else if (prev.side === 'B' && prev.lineIdx >= 0) {
          nextPickedB = [...s.pickedB];
          nextPickedB[prev.lineIdx] = false;
        }
        items[ed.itemIndex] = { side: 'CUSTOM', lineIdx: -1, text: nextText };
        return { ...s, pickedA: nextPickedA, pickedB: nextPickedB, outputItems: items };
      })
    );
  }

  onOutputDragStart(event: DragEvent, row: OutputRow): void {
    if (row.itemIndex < 0) return;
    this.draggingItem = { segId: row.segId, itemIndex: row.itemIndex };
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', String(row.itemIndex));
    }
  }

  onOutputDragOver(event: DragEvent, row: OutputRow): void {
    if (!this.draggingItem || row.itemIndex < 0 || row.segId !== this.draggingItem.segId) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.dragOver.set({ segId: row.segId, itemIndex: row.itemIndex });
  }

  onOutputDrop(event: DragEvent, row: OutputRow): void {
    if (!this.draggingItem || row.itemIndex < 0 || row.segId !== this.draggingItem.segId) return;
    event.preventDefault();
    const fromIdx = this.draggingItem.itemIndex;
    const toIdx = row.itemIndex;
    if (fromIdx !== toIdx) {
      this.pushUndoSnapshot();
      this.segments.update(list =>
        list.map(s => {
          if (s.id !== row.segId) return s;
          const items = [...s.outputItems];
          const [moved] = items.splice(fromIdx, 1);
          items.splice(toIdx, 0, moved);
          return { ...s, outputItems: items };
        })
      );
    }
    this.onOutputDragEnd();
  }

  onOutputDragEnd(): void {
    this.draggingItem = null;
    this.dragOver.set(null);
  }

  prevConflict(): void {
    const total = this.conflictTotal();
    if (total <= 1) return;
    const nextIdx = (this.activeConflictIndex() - 1 + total) % total;
    this.activeConflictIndex.set(nextIdx);
    this.scrollToConflict(nextIdx);
  }

  nextConflict(): void {
    const total = this.conflictTotal();
    if (total <= 1) return;
    const nextIdx = (this.activeConflictIndex() + 1) % total;
    this.activeConflictIndex.set(nextIdx);
    this.scrollToConflict(nextIdx);
  }

  private scrollToConflict(idx: number): void {
    const panes = [this.paneAScroll?.nativeElement, this.paneBScroll?.nativeElement, this.outputScroll?.nativeElement];
    for (const pane of panes) {
      const target = pane?.querySelector(`[data-conflict-idx="${idx}"]`) as HTMLElement | null;
      if (target && pane) {
        pane.scrollTop = Math.max(0, target.offsetTop - 24);
      }
    }
  }

  save(): void {
    const file = this.store.activeConflict();
    if (!file || this.hasUnresolved()) return;
    this.store.resolveConflictFile(file.path, this.resolvedText());
  }

  savePartial(): void {
    const file = this.store.activeConflict();
    if (!file) return;
    this.store.savePartialConflictFile(file.path, this.resolvedText());
  }

  keepModifiedFile(): void {
    const file = this.store.activeConflict();
    if (!file) return;
    const content = file.theirsDeleted ? file.oursContent : file.theirsContent;
    this.store.resolveConflictFile(file.path, content, false);
  }

  keepBaseFile(): void {
    const file = this.store.activeConflict();
    if (!file) return;
    this.store.resolveConflictFile(file.path, file.baseContent, false);
  }

  deleteConflictedFile(): void {
    const file = this.store.activeConflict();
    if (!file) return;
    this.store.resolveConflictFile(file.path, '', true);
  }

  splitLines(content: string): string[] {
    return content ? content.split(/\r?\n/) : [];
  }

  private shortBranchName(label: string, fallback: string): string {
    const match = /\bon\s+(.+)$/.exec(label || '');
    return match ? match[1] : (label || fallback);
  }

  highlight(code: string): SafeHtml {
    if (!code) return '';
    const path = this.store.activeConflict()?.path || '';
    const ext = path.split('.').pop()?.toLowerCase();
    const lang = ext ? EXT_TO_LANG[ext] : undefined;
    try {
      const html = lang && hljs.getLanguage(lang)
        ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
        : hljs.highlightAuto(code).value;
      return this.sanitizer.bypassSecurityTrustHtml(html);
    } catch {
      return code;
    }
  }

  private parseConflicts(workingContent: string, baseContent: string): ConflictSegment[] {
    const lines = workingContent.split(/\r?\n/);
    const baseAll = baseContent ? baseContent.split(/\r?\n/) : [];
    const result: ConflictSegment[] = [];
    let id = 0;
    let conflictIndex = 0;
    let ctx: string[] = [];
    let baseCursor = 0;

    const flushCtx = () => {
      if (ctx.length > 0) {
        baseCursor += ctx.length;
        result.push({
          kind: 'ctx',
          id: id++,
          conflictIndex: -1,
          ctxLines: ctx,
          oursLines: [],
          theirsLines: [],
          baseLines: [],
          pickedA: [],
          pickedB: [],
          outputItems: []
        });
        ctx = [];
      }
    };

    let i = 0;
    while (i < lines.length) {
      if (lines[i].startsWith('<<<<<<<')) {
        flushCtx();
        const oursMarker = lines[i];
        let theirsMarker = '>>>>>>> incoming';
        i++;
        const ours: string[] = [];
        const inlineBase: string[] = [];
        const theirs: string[] = [];
        let section: 'ours' | 'base' | 'theirs' = 'ours';

        while (i < lines.length && !lines[i].startsWith('>>>>>>>')) {
          if (lines[i].startsWith('|||||||')) {
            section = 'base';
          } else if (lines[i].startsWith('=======')) {
            section = 'theirs';
          } else if (section === 'ours') {
            ours.push(lines[i]);
          } else if (section === 'base') {
            inlineBase.push(lines[i]);
          } else {
            theirs.push(lines[i]);
          }
          i++;
        }
        if (i < lines.length && lines[i].startsWith('>>>>>>>')) {
          theirsMarker = lines[i];
          i++;
        }

        // Extract matching base slice between previous context and next context line when inlineBase is absent
        let resolvedBase = inlineBase;
        if (resolvedBase.length === 0 && baseAll.length > 0) {
          const nextCtxLine = lines.slice(i).find(l => !l.startsWith('<<<<<<<'));
          if (nextCtxLine !== undefined) {
            const endIdx = baseAll.indexOf(nextCtxLine, baseCursor);
            if (endIdx >= baseCursor) {
              resolvedBase = baseAll.slice(baseCursor, endIdx);
              baseCursor = endIdx;
            }
          } else {
            resolvedBase = baseAll.slice(baseCursor);
            baseCursor = baseAll.length;
          }
        }

        result.push({
          kind: 'conflict',
          id: id++,
          conflictIndex: conflictIndex++,
          ctxLines: [],
          oursLines: ours,
          theirsLines: theirs,
          baseLines: resolvedBase,
          oursMarker,
          theirsMarker,
          pickedA: ours.map(() => false),
          pickedB: theirs.map(() => false),
          outputItems: []
        });
      } else {
        ctx.push(lines[i]);
        i++;
      }
    }
    flushCtx();
    return result;
  }
}
