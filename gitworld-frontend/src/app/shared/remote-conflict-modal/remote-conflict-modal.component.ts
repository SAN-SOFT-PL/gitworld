import { Component, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { GitApiService } from '../../core/services/git-api.service';
import { RepoStore } from '../../core/state/repo.store';

@Component({
  selector: 'app-remote-conflict-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    @if (store.remoteConflict(); as conflict) {
      <div class="conflict-backdrop" (click)="cancel()">
        <div class="conflict-bar" (click)="$event.stopPropagation()">
          <span class="conflict-msg">
            A local <strong>'{{ conflict.localName }}'</strong> already exists.
          </span>

          <input
            type="text"
            class="branch-input"
            [ngModel]="newName()"
            (ngModelChange)="newName.set($event)"
            placeholder="branch name"
            (keydown.enter)="createNew(conflict.remoteBranch)"
            (keydown.escape)="cancel()"
          />

          <button
            class="btn-create"
            [disabled]="!newName().trim()"
            (click)="createNew(conflict.remoteBranch)"
          >
            Create Branch Here
          </button>

          <button
            class="btn-reset"
            (click)="resetLocal(conflict.remoteBranch, conflict.localName)"
          >
            Reset Local to Here
          </button>

          <button class="btn-cancel" (click)="cancel()">Cancel</button>
        </div>
      </div>
    }

    @if (store.pushForcePrompt(); as fp) {
      <div class="conflict-backdrop" (click)="cancelForcePush()">
        <div class="conflict-bar" (click)="$event.stopPropagation()">
          <span class="conflict-msg">
            Push for <strong>'{{ fp.branch }}'</strong> was rejected (non-fast-forward). Overwrite remote branch with Force Push?
          </span>

          <button class="btn-force-push" (click)="confirmForcePush()">
            Force Push
          </button>

          <button class="btn-cancel" (click)="cancelForcePush()">Cancel</button>
        </div>
      </div>
    }
  `,
  styles: [`
    .conflict-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.55);
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding-top: 84px;
      z-index: 10060;
    }
    .conflict-bar {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 16px;
      background: #232834;
      border: 1px solid #3a4254;
      border-radius: 8px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
      flex-wrap: wrap;
    }
    .conflict-msg {
      font-size: 13px;
      color: var(--text-primary);
    }
    .branch-input {
      width: 190px;
      padding: 6px 10px;
      font-size: 12.5px;
    }
    .btn-create {
      padding: 6px 12px;
      border-radius: 5px;
      background: rgba(63, 185, 80, 0.2);
      border: 1px solid rgba(63, 185, 80, 0.45);
      color: var(--accent);
      font-weight: 600;
      font-size: 12px;
    }
    .btn-create:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .btn-reset {
      padding: 6px 12px;
      border-radius: 5px;
      background: rgba(248, 81, 73, 0.22);
      border: 1px solid rgba(248, 81, 73, 0.5);
      color: #ffdcd7;
      font-weight: 600;
      font-size: 12px;
    }
    .btn-force-push {
      padding: 6px 14px;
      border-radius: 6px;
      background: #da3633;
      color: #ffffff;
      font-weight: 700;
      font-size: 12px;
    }
    .btn-force-push:hover {
      background: #f85149;
    }
    .btn-cancel {
      padding: 6px 12px;
      border-radius: 5px;
      background: rgba(255, 255, 255, 0.08);
      font-size: 12px;
    }
  `]
})
export class RemoteConflictModalComponent {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);
  readonly newName = signal('');

  constructor() {
    effect(() => {
      if (this.store.remoteConflict()) {
        this.newName.set('');
      }
    });
  }

  createNew(remoteBranch: string): void {
    const name = this.newName().trim();
    if (!name) return;
    this.store.remoteConflict.set(null);
    this.store.runGitAction(`Create ${name} at ${remoteBranch}`, id =>
      firstValueFrom(this.api.checkoutRemote(id, remoteBranch, name, false))
    );
  }

  resetLocal(remoteBranch: string, localName: string): void {
    this.store.remoteConflict.set(null);
    this.store.runGitAction(`Reset ${localName} to ${remoteBranch}`, id =>
      firstValueFrom(this.api.checkoutRemote(id, remoteBranch, localName, true))
    );
  }

  cancel(): void {
    this.store.remoteConflict.set(null);
  }

  confirmForcePush(): void {
    this.store.pushForcePrompt.set(null);
    this.store.pushActiveRepo(true);
  }

  cancelForcePush(): void {
    this.store.pushForcePrompt.set(null);
  }
}
