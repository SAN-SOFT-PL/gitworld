import { ChangeDetectionStrategy, Component, Input, computed } from '@angular/core';
import { CommonModule } from '@angular/common';

const PALETTE = [
  '#2f81f7', '#3fb950', '#a371f7', '#d29922',
  '#f78166', '#39c5cf', '#db61a2', '#79c0ff'
];

@Component({
  selector: 'app-author-avatar',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span
      class="avatar"
      [style.width.px]="size"
      [style.height.px]="size"
      [style.fontSize.px]="fontSize()"
      [style.background]="bgColor()"
      [title]="tooltip()"
    >
      {{ initials() }}
    </span>
  `,
  styles: [`
    .avatar {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      color: #ffffff;
      font-weight: 700;
      flex-shrink: 0;
      text-transform: uppercase;
      letter-spacing: 0.2px;
      user-select: none;
    }
  `]
})
export class AuthorAvatarComponent {
  @Input() name = '';
  @Input() email = '';
  @Input() size = 20;

  fontSize = () => Math.max(9, Math.round(this.size * 0.45));

  tooltip = () => (this.email ? `${this.name} <${this.email}>` : this.name);

  initials(): string {
    const clean = (this.name || '?').trim();
    if (!clean) return '?';
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  }

  bgColor(): string {
    const key = (this.email || this.name || 'default').toLowerCase();
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
      hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    }
    return PALETTE[hash % PALETTE.length];
  }
}
