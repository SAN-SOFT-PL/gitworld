export interface BranchBadgeColors {
  background: string;
  color: string;
  borderColor: string;
  boxShadow?: string;
  isMain: boolean;
}

interface HueEntry {
  h: number;
  s: number;
}

const BRANCH_PALETTE: HueEntry[] = [
  { h: 142, s: 68 }, // emerald
  { h: 204, s: 86 }, // sky blue
  { h: 266, s: 78 }, // violet
  { h: 175, s: 72 }, // teal
  { h: 328, s: 76 }, // magenta/pink
  { h: 224, s: 84 }, // indigo
  { h: 88, s: 64 },  // lime
  { h: 190, s: 82 }, // cyan
  { h: 286, s: 72 }, // purple
  { h: 36, s: 84 }   // warm amber
];

const MAIN_BRANCH_NAMES = new Set(['main', 'master', 'trunk']);

export function canonicalBranchName(name: string, isRemote: boolean): string {
  const clean = (name || '').trim();
  if (!isRemote) return clean;
  const slashIdx = clean.indexOf('/');
  return slashIdx >= 0 ? clean.slice(slashIdx + 1) : clean;
}

export function isMainBranchName(name: string, isRemote = false): boolean {
  return MAIN_BRANCH_NAMES.has(canonicalBranchName(name, isRemote).toLowerCase());
}

function hashBranchName(name: string): number {
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function isLightThemeActive(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.getAttribute('data-theme') === 'light';
}

export function getBranchBadgeColors(name: string, isRemote: boolean, isLight = isLightThemeActive()): BranchBadgeColors {
  const canonical = canonicalBranchName(name, isRemote);
  if (MAIN_BRANCH_NAMES.has(canonical.toLowerCase())) {
    if (isLight) {
      if (isRemote) {
        return {
          background: 'rgba(153, 27, 27, 0.10)',
          color: '#7f1d1d',
          borderColor: 'rgba(153, 27, 27, 0.36)',
          isMain: true
        };
      }
      return {
        background: 'linear-gradient(135deg, rgba(207, 34, 46, 0.18), rgba(185, 28, 28, 0.10))',
        color: '#b91c1c',
        borderColor: 'rgba(207, 34, 46, 0.60)',
        boxShadow: '0 0 6px rgba(207, 34, 46, 0.24)',
        isMain: true
      };
    }
    if (isRemote) {
      return {
        background: 'rgba(127, 29, 29, 0.36)',
        color: '#c95654',
        borderColor: 'rgba(185, 62, 60, 0.45)',
        isMain: true
      };
    }
    return {
      background: 'linear-gradient(135deg, rgba(248, 81, 73, 0.32), rgba(220, 38, 38, 0.22))',
      color: '#ff6b6b',
      borderColor: 'rgba(255, 92, 92, 0.78)',
      boxShadow: '0 0 8px rgba(248, 81, 73, 0.45)',
      isMain: true
    };
  }

  const entry = BRANCH_PALETTE[hashBranchName(canonical) % BRANCH_PALETTE.length];
  if (isLight) {
    if (isRemote) {
      return {
        background: `hsla(${entry.h}, ${Math.max(40, entry.s - 18)}%, 36%, 0.12)`,
        color: `hsl(${entry.h}, ${Math.max(50, entry.s - 15)}%, 24%)`,
        borderColor: `hsla(${entry.h}, ${Math.max(40, entry.s - 16)}%, 32%, 0.34)`,
        isMain: false
      };
    }
    return {
      background: `hsla(${entry.h}, ${entry.s}%, 46%, 0.15)`,
      color: `hsl(${entry.h}, ${Math.min(90, entry.s + 6)}%, 29%)`,
      borderColor: `hsla(${entry.h}, ${entry.s}%, 40%, 0.44)`,
      isMain: false
    };
  }

  if (isRemote) {
    return {
      background: `hsla(${entry.h}, ${Math.max(35, entry.s - 18)}%, 22%, 0.45)`,
      color: `hsl(${entry.h}, ${Math.max(45, entry.s - 14)}%, 54%)`,
      borderColor: `hsla(${entry.h}, ${Math.max(40, entry.s - 16)}%, 36%, 0.48)`,
      isMain: false
    };
  }

  return {
    background: `hsla(${entry.h}, ${entry.s}%, 52%, 0.20)`,
    color: `hsl(${entry.h}, ${Math.min(95, entry.s + 8)}%, 72%)`,
    borderColor: `hsla(${entry.h}, ${entry.s}%, 58%, 0.48)`,
    isMain: false
  };
}
