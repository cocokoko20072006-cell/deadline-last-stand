import type { WeaponId } from '../game/types';

export function WeaponIcon({ id, className = 'w-12 h-6' }: { id: WeaponId; className?: string }) {
  switch (id) {
    case 'pistol':
      return (
        <svg viewBox="0 0 64 32" className={className} fill="none">
          <path d="M12 10h34v7H29l-4 11h-9l4-11h-8v-7Z" fill="#cbd5e1" stroke="#09090b" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M14 10h30v3.5H14z" fill="#64748b" />
        </svg>
      );
    case 'shotgun':
      return (
        <svg viewBox="0 0 64 32" className={className} fill="none">
          <path d="M4 17l13-5h39v5H27l-2 4h-8l-1 4-12-2v-6Z" fill="#d97706" stroke="#09090b" strokeWidth="2.4" strokeLinejoin="round" />
          <rect x="20" y="10" width="38" height="4.5" fill="#475569" stroke="#09090b" strokeWidth="2" />
          <rect x="28" y="15" width="14" height="4" fill="#78350f" stroke="#09090b" strokeWidth="1.8" />
        </svg>
      );
    case 'smg':
      return (
        <svg viewBox="0 0 64 32" className={className} fill="none">
          <path d="M8 12h36v8H34l-3 9h-6l2-9h-6l-2 6h-5l1-6H8v-8Z" fill="#64748b" stroke="#09090b" strokeWidth="2.4" strokeLinejoin="round" />
          <rect x="44" y="13.5" width="12" height="3.5" fill="#1e293b" stroke="#09090b" strokeWidth="1.8" />
          <rect x="19" y="8.5" width="12" height="3.5" fill="#94a3b8" stroke="#09090b" strokeWidth="1.8" />
        </svg>
      );
    case 'ak47':
      return (
        <svg viewBox="0 0 64 32" className={className} fill="none">
          <path d="M3 16l13-4h32v5H35l-2 9-6-1 2-8H21l-1 6-6-1 1-5H3v-1Z" fill="#b45309" stroke="#09090b" strokeWidth="2.2" strokeLinejoin="round" />
          <rect x="17" y="10.5" width="28" height="5" fill="#334155" stroke="#09090b" strokeWidth="2" />
          <rect x="45" y="12" width="16" height="2.8" fill="#1e293b" stroke="#09090b" strokeWidth="1.8" />
          <path d="M33 17h5l3 8-5 1-3-9Z" fill="#78350f" stroke="#09090b" strokeWidth="1.8" />
        </svg>
      );
    case 'plasma':
      return (
        <svg viewBox="0 0 64 32" className={className} fill="none">
          <rect x="8" y="8" width="44" height="16" rx="4" fill="#0369a1" stroke="#09090b" strokeWidth="2.5" />
          <rect x="16" y="12" width="28" height="4" rx="2" fill="#7dd3fc" />
          <rect x="16" y="17.5" width="24" height="2.5" rx="1.2" fill="#38bdf8" />
          <rect x="52" y="10" width="8" height="12" rx="2" fill="#e0f2fe" stroke="#09090b" strokeWidth="2" />
        </svg>
      );
    case 'rpg':
      return (
        <svg viewBox="0 0 64 32" className={className} fill="none">
          <rect x="5" y="12" width="44" height="8" rx="1.5" fill="#4d7c0f" stroke="#09090b" strokeWidth="2.4" />
          <path d="M49 9l12 7-12 7v-4h-3v-6h3V9Z" fill="#ef4444" stroke="#09090b" strokeWidth="2.2" strokeLinejoin="round" />
          <rect x="20" y="20" width="6" height="7" fill="#78350f" stroke="#09090b" strokeWidth="2" />
          <rect x="33" y="20" width="5" height="6" fill="#78350f" stroke="#09090b" strokeWidth="2" />
        </svg>
      );
  }
}
