import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LucideAngularModule } from 'lucide-angular';
import { RepoStore } from '../../core/state/repo.store';

@Component({
  selector: 'app-tab-bar',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tab-bar">
      <div class="brand">
        <img src="logo-icon.png" alt="GitWorld" class="brand-logo" />
        <span class="brand-name">GitWorld</span>
      </div>

      <div class="tabs-scroll">
        @for (tab of store.tabs(); track tab.id) {
          <div
            class="tab"
            [class.active]="tab.id === store.activeTabId()"
            (click)="store.activateTab(tab.id)"
            [title]="tab.path + ' (' + tab.currentBranch + ')'"
          >
            <span class="tab-name">{{ tab.name }}</span>
            @if (tab.dirty) {
              <span class="dirty-dot" title="Uncommitted changes">●</span>
            }
            <button
              class="close-btn"
              title="Close repository tab"
              (click)="close($event, tab.id)"
            >
              <lucide-icon name="x" [size]="12"></lucide-icon>
            </button>
          </div>
        }

        <button
          class="add-tab-btn plus-btn"
          [class.active]="!store.activeTabId()"
          (click)="store.showHome()"
          title="New Tab (Open, Clone, Recent) — Ctrl+O"
        >
          <lucide-icon name="plus" [size]="15"></lucide-icon>
        </button>
      </div>
    </div>
  `,
  styles: [`
    .tab-bar {
      display: flex;
      align-items: center;
      height: 38px;
      background: var(--bg-bar);
      border-bottom: 1px solid var(--border-color);
      padding: 0 8px;
      gap: 8px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 0 8px 0 4px;
      font-weight: 700;
      font-size: 13px;
      color: var(--accent-blue);
      letter-spacing: 0.3px;
      flex-shrink: 0;
    }
    .brand-logo {
      width: 20px;
      height: 20px;
      object-fit: contain;
    }
    .tabs-scroll {
      display: flex;
      align-items: center;
      gap: 4px;
      overflow-x: auto;
      flex: 1;
      height: 100%;
    }
    .tab {
      position: relative;
      display: flex;
      align-items: center;
      gap: 6px;
      height: 30px;
      padding: 0 10px;
      background: var(--bg-panel-alt);
      border: 1px solid transparent;
      border-radius: 6px 6px 0 0;
      margin-top: 6px;
      cursor: pointer;
      color: var(--text-secondary);
      font-size: 12px;
      flex-shrink: 0;
      transition: background 0.15s, border-color 0.15s;
    }
    .tab:hover {
      background: var(--bg-hover);
      color: var(--text-primary);
    }
    .tab.active {
      background: linear-gradient(180deg, rgba(248, 81, 73, 0.16) 0%, var(--bg-panel) 100%);
      color: var(--text-primary);
      border-color: rgba(248, 81, 73, 0.45);
      border-bottom-color: var(--bg-panel);
    }
    .tab.active::before {
      content: '';
      position: absolute;
      top: -1px;
      left: 6px;
      right: 6px;
      height: 2.5px;
      border-radius: 2px;
      background: #f85149;
      box-shadow: 0 0 8px rgba(248, 81, 73, 0.75);
    }
    .tab-name {
      font-weight: 600;
    }
    .tab.active .tab-name {
      font-weight: 700;
    }
    .tab-branch {
      font-size: 11px;
      padding: 1px 6px;
      border-radius: 10px;
      background: rgba(88, 166, 255, 0.14);
      color: var(--accent-blue);
    }
    .dirty-dot {
      color: var(--accent-orange);
      font-size: 10px;
    }
    .close-btn {
      width: 16px;
      height: 16px;
      border-radius: 4px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      color: var(--text-muted);
    }
    .close-btn:hover {
      background: rgba(248, 81, 73, 0.2);
      color: var(--accent-red);
    }
    .add-tab-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 26px;
      padding: 0 10px;
      border-radius: 5px;
      font-size: 12px;
      font-weight: 500;
      color: var(--text-secondary);
      background: rgba(255, 255, 255, 0.04);
      flex-shrink: 0;
    }
    .add-tab-btn:hover,
    .add-tab-btn.active {
      background: rgba(88, 166, 255, 0.16);
      color: var(--accent-blue);
    }
    .plus-btn {
      width: 28px;
      padding: 0;
      justify-content: center;
    }
  `]
})
export class TabBarComponent {
  readonly store = inject(RepoStore);

  close(event: MouseEvent, id: string): void {
    event.stopPropagation();
    this.store.closeTab(id);
  }
}
