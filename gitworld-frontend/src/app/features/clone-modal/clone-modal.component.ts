import { Component, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { GitApiService } from '../../core/services/git-api.service';
import { RepoStore } from '../../core/state/repo.store';

@Component({
  selector: 'app-clone-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    @if (store.cloneModalOpen()) {
      <div class="modal-backdrop" (click)="close()">
        <div class="modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <span>Clone Git Repository</span>
            <button class="close-x" (click)="close()">
              <lucide-icon name="x" [size]="15"></lucide-icon>
            </button>
          </div>

          <div class="modal-body">
            <div class="field-group">
              <label class="field-label">Repository URL (HTTPS or SSH)</label>
              <input
                type="text"
                [ngModel]="repoUrl()"
                (ngModelChange)="onUrlChange($event)"
                placeholder="https://github.com/user/repo.git or git@github.com:user/repo.git"
              />
            </div>

            <div class="field-group">
              <label class="field-label">Where to clone (Parent Folder)</label>
              <div class="path-row">
                <input
                  type="text"
                  [ngModel]="parentDir()"
                  (ngModelChange)="parentDir.set($event)"
                  placeholder="Leave empty for home directory"
                />
                <button class="btn-secondary" type="button" (click)="browseFolder()">Browse...</button>
              </div>
            </div>

            <div class="field-group">
              <label class="field-label">Folder Name</label>
              <input
                type="text"
                [ngModel]="folderName()"
                (ngModelChange)="folderName.set($event)"
                placeholder="repo-name"
                (keydown.enter)="submit()"
              />
            </div>

            @if (cloning() || store.cloneLogs().length > 0) {
              <div class="clone-progress-box">
                <div class="progress-head">
                  <span>{{ cloning() ? 'Cloning progress' : 'Output' }}</span>
                  <span class="progress-pct">
                    {{ store.clonePercent() !== null ? store.clonePercent() + '%' : (cloning() ? 'Working...' : '') }}
                  </span>
                </div>
                <div class="progress-track">
                  @if (store.clonePercent() !== null) {
                    <div class="progress-fill" [style.width.%]="store.clonePercent()"></div>
                  } @else if (cloning()) {
                    <div class="progress-fill indeterminate"></div>
                  }
                </div>
                <div class="clone-console">
                  @for (line of store.cloneLogs(); track $index) {
                    <div class="console-line">{{ line }}</div>
                  }
                </div>
              </div>
            }
          </div>

          <div class="modal-footer">
            <button class="btn-secondary" (click)="cancelOrClose()">{{ cloning() ? 'Abort Clone' : 'Cancel' }}</button>
            <button class="btn-primary" [disabled]="!repoUrl().trim() || cloning()" (click)="submit()">
              {{ cloning() ? 'Cloning...' : 'Clone Repository' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.65);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 10050;
    }
    .modal-card {
      width: 540px;
      max-width: 92vw;
      background: var(--bg-panel);
      border: 1px solid var(--border-color);
      border-radius: 8px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
      overflow: hidden;
    }
    .modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 14px;
      background: var(--bg-bar);
      border-bottom: 1px solid var(--border-color);
      font-weight: 700;
      font-size: 13px;
    }
    .close-x { color: var(--text-muted); }
    .close-x:hover { color: var(--text-primary); }
    .modal-body {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .field-group {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .field-label {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-primary);
    }
    .field-group input {
      padding: 7px 10px;
      font-size: 12.5px;
      font-family: var(--font-mono);
    }
    .path-row {
      display: flex;
      gap: 6px;
    }
    .path-row input {
      flex: 1;
    }
    .modal-footer {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      padding: 10px 14px;
      background: var(--bg-bar);
      border-top: 1px solid var(--border-color);
    }
    .btn-secondary {
      padding: 6px 12px;
      border-radius: 5px;
      background: rgba(255, 255, 255, 0.08);
      font-size: 12px;
      color: var(--text-primary);
    }
    .btn-secondary:hover:not(:disabled) { background: var(--bg-hover); }
    .btn-primary {
      padding: 6px 14px;
      border-radius: 5px;
      background: var(--accent-blue);
      color: #09101c;
      font-weight: 700;
      font-size: 12px;
    }
    .btn-primary:disabled, .btn-secondary:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .clone-progress-box {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 10px;
      border-radius: 7px;
      background: rgba(0, 0, 0, 0.25);
      border: 1px solid var(--border-color);
    }
    .progress-head {
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      color: var(--text-secondary);
      font-weight: 600;
    }
    .progress-pct {
      color: var(--accent-blue);
      font-family: var(--font-mono);
    }
    .progress-track {
      width: 100%;
      height: 6px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.16);
      overflow: hidden;
    }
    .progress-fill {
      height: 100%;
      background: linear-gradient(90deg, var(--accent-blue), var(--accent));
      transition: width 0.2s ease;
    }
    .progress-fill.indeterminate {
      width: 40%;
      animation: clone-indeterminate 1.2s ease-in-out infinite;
    }
    @keyframes clone-indeterminate {
      0% { transform: translateX(-100%); }
      100% { transform: translateX(260%); }
    }
    .clone-console {
      max-height: 120px;
      overflow-y: auto;
      padding: 6px 8px;
      border-radius: 5px;
      background: #070b12;
      color: #cbd5e1;
      font-family: var(--font-mono);
      font-size: 11px;
      line-height: 1.45;
      user-select: text;
    }
    .console-line {
      white-space: pre-wrap;
      word-break: break-all;
    }
  `]
})
export class CloneModalComponent {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);

  readonly repoUrl = signal('');
  readonly parentDir = signal('');
  readonly folderName = signal('');
  readonly cloning = signal(false);

  constructor() {
    effect(() => {
      if (this.store.cloneModalOpen()) {
        this.repoUrl.set('');
        this.folderName.set('');
      }
    });
  }

  onUrlChange(url: string): void {
    this.repoUrl.set(url);
    const clean = url.trim().replace(/\/+$/, '');
    const idx = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf(':'));
    if (idx >= 0) {
      let name = clean.substring(idx + 1);
      if (name.endsWith('.git')) {
        name = name.slice(0, -4);
      }
      if (name) {
        this.folderName.set(name);
      }
    }
  }

  async browseFolder(): Promise<void> {
    const dir = await this.api.pickDirectory();
    if (dir) {
      this.parentDir.set(dir);
    }
  }

  async submit(): Promise<void> {
    const url = this.repoUrl().trim();
    if (!url || this.cloning()) return;
    this.cloning.set(true);
    let ok = false;
    try {
      ok = await this.store.cloneRepository(url, this.parentDir().trim(), this.folderName().trim());
    } finally {
      this.cloning.set(false);
    }
    if (ok) {
      this.close();
    }
  }

  async cancelOrClose(): Promise<void> {
    if (this.cloning()) {
      await this.store.cancelClone();
      return;
    }
    this.close();
  }

  close(): void {
    if (this.cloning()) return;
    this.store.cloneLogs.set([]);
    this.store.clonePercent.set(null);
    this.store.cloneModalOpen.set(false);
  }
}
