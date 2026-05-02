import { useRef, useState, useEffect } from 'react';

interface Member {
  key: string;
  name: string;
}

interface Props {
  members: Member[];
  currentUserName: string;
  onRemove: (key: string, name: string) => void;
  onClose: () => void;
}

export function ListenersPanel({ members, currentUserName, onRemove, onClose }: Props) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);

  const avatarColor = (name: string) => {
    const colors = ['#a3e635', '#34d399', '#60a5fa', '#f472b6', '#fb923c', '#a78bfa', '#facc15'];
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
    return colors[Math.abs(hash) % colors.length];
  };

  return (
    <div
      ref={panelRef}
      className="absolute top-full right-0 mt-2 w-64 bg-[#111] border border-[#262626] rounded-2xl shadow-2xl z-50 overflow-hidden slide-in"
      style={{ boxShadow: '0 20px 50px rgba(0,0,0,0.7)' }}
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/8 flex items-center justify-between">
        <span className="text-white text-sm font-bold tracking-tight">Listeners</span>
        <span className="text-[#a3e635] text-xs font-semibold">{members.length}</span>
      </div>

      {/* List */}
      <ul className="py-2 max-h-72 overflow-y-auto">
        {members.length === 0 ? (
          <li className="px-4 py-3 text-white/30 text-xs text-center font-medium">
            No active listeners
          </li>
        ) : (
          members.map(member => {
            const isYou = member.name === currentUserName;
            const color = avatarColor(member.name);
            return (
              <li
                key={member.key}
                className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/4 transition-colors group relative"
              >
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 text-black"
                  style={{ background: color }}
                >
                  {member.name.charAt(0).toUpperCase()}
                </div>

                <div className="flex-1 min-w-0">
                  <p className="text-white text-sm font-medium truncate">
                    {member.name}
                  </p>
                  {isYou && (
                    <p className="text-[#a3e635] text-xs font-medium">you</p>
                  )}
                </div>

                <div className="w-1.5 h-1.5 rounded-full bg-[#a3e635] animate-pulse shrink-0" />

                {!isYou && (
                  <div className="relative shrink-0">
                    <button
                      onClick={e => { e.stopPropagation(); setOpenMenu(openMenu === member.key ? null : member.key); }}
                      className="w-6 h-6 flex items-center justify-center rounded-md text-white/30 hover:text-white hover:bg-white/10 transition-all opacity-0 group-hover:opacity-100 cursor-pointer"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/>
                      </svg>
                    </button>

                    {openMenu === member.key && (
                      <div
                        className="absolute right-0 top-7 w-36 bg-[#1a1a1a] border border-[#262626] rounded-xl shadow-xl z-60 overflow-hidden slide-in"
                        onClick={e => e.stopPropagation()}
                      >
                        <button
                          onClick={() => {
                            onRemove(member.key, member.name);
                            setOpenMenu(null);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2.5 text-xs text-[#ef4444] hover:bg-[#ef4444]/10 transition-colors text-left cursor-pointer font-medium"
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
                          </svg>
                          Remove user
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
