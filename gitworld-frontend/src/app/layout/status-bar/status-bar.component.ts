import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LucideAngularModule } from 'lucide-angular';
import { RepoStore } from '../../core/state/repo.store';

@Component({
  selector: 'app-status-bar',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    <footer class="status-bar">
      <div class="sb-left">
        @if (store.activeTab(); as tab) {
          <span class="sb-item path" [title]="tab.path">{{ tab.path }}</span>
          @if (store.status(); as st) {
            @if (st.ahead > 0 || st.behind > 0) {
              <span class="sb-sync">↑{{ st.ahead }} ↓{{ st.behind }}</span>
            }
          }
        } @else {
          <span class="sb-item">Ready</span>
        }
      </div>

      <div class="sb-center">
        GitWorld is product of
        <a class="company-link" href="https://san-soft.pl" target="_blank" rel="noopener noreferrer">
          San-SOFT sp. z o.o.
        </a>
      </div>

      <div class="sb-right">
        @if (store.busyAction(); as busy) {
          <div class="pending-pill">
            <span class="spinner"></span>
            <span class="pending-text">Pending: {{ busy }}...</span>
            <button class="stop-btn" (click)="store.cancelActiveAction()" title="Stop running Git operation">
              <lucide-icon name="square" [size]="10"></lucide-icon>
              <span>Stop</span>
            </button>
          </div>
        } @else {
          @if (!store.smartView()) {
            <button
              type="button"
              class="smartview-pill"
              (click)="copySmartViewLink()"
              title="Copy SmartView Web URL for agent browser"
            >
              <lucide-icon name="external-link" [size]="11"></lucide-icon>
              <span>Get SmartView Link</span>
            </button>
          }
          @if (store.activeProfile(); as prof) {
            <button class="profile-pill" (click)="store.settingsOpen.set(true)" title="Active Git Profile (click to manage)">
              <span>Profile: {{ prof.label }}</span>
              @if (prof.githubConnected) {
                <span class="prof-user">(&#64;{{ prof.githubUser }})</span>
              }
            </button>
          } @else {
            <span class="sb-idle">Idle</span>
          }
        }
      </div>
    </footer>
  `,
  styles: [`
    .status-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 26px;
      padding: 0 12px;
      background: var(--bg-bar);
      border-top: 1px solid var(--border-color);
      font-size: 11px;
      color: var(--text-muted);
      flex-shrink: 0;
    }
    .sb-left {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .sb-center {
      flex: 0 0 auto;
      text-align: center;
      color: var(--text-secondary);
      font-size: 11px;
      padding: 0 12px;
    }
    .company-link {
      color: var(--accent-blue);
      text-decoration: none;
      font-weight: 600;
    }
    .company-link:hover {
      text-decoration: underline;
    }
    .sb-item.path {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 360px;
    }
    .sb-sync {
      font-family: var(--font-mono);
      color: var(--accent-purple);
    }
    .sb-right {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
    }
    .pending-pill {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 1px 8px;
      border-radius: 4px;
      background: rgba(210, 153, 34, 0.16);
      border: 1px solid rgba(210, 153, 34, 0.4);
      color: #f0b44c;
    }
    .spinner {
      width: 10px;
      height: 10px;
      border: 2px solid rgba(240, 180, 76, 0.35);
      border-top-color: #f0b44c;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    .stop-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 6px;
      border-radius: 3px;
      background: rgba(248, 81, 73, 0.25);
      color: #ffdcd7;
      font-weight: 700;
      font-size: 10.5px;
    }
    .stop-btn:hover {
      background: var(--accent-red);
      color: #ffffff;
    }
    .profile-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 8px;
      border-radius: 4px;
      background: rgba(120, 183, 234, 0.12);
      color: var(--accent-blue);
      font-size: 11px;
    }
    .profile-pill:hover {
      background: rgba(120, 183, 234, 0.22);
    }
    .smartview-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 8px;
      border-radius: 4px;
      background: rgba(63, 185, 80, 0.14);
      border: 1px solid rgba(63, 185, 80, 0.35);
      color: #56d364;
      font-size: 11px;
      font-weight: 600;
    }
    .smartview-pill:hover {
      background: rgba(63, 185, 80, 0.25);
    }
    .prof-user {
      color: var(--text-secondary);
    }
  `]
})
export class StatusBarComponent {
  readonly store = inject(RepoStore);

  async copySmartViewLink(): Promise<void> {
    const url = this.store.getSmartViewUrl();
    try {
      const desktop = (window as any).gitworldDesktop;
      if (desktop?.copyText) {
        await desktop.copyText(url);
      } else {
        await navigator.clipboard.writeText(url);
      }
      this.store.showToast('success', `Copied SmartView link:\n${url}`);
    } catch {
      this.store.showToast('info', url);
    }
  }
}
