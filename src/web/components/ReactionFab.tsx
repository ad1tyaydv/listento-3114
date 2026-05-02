import { useState, useEffect, useCallback } from 'react';

const EMOJIS = [
  { emoji: '❤️', label: 'heart' },
  { emoji: '🔥', label: 'fire' },
  { emoji: '😂', label: 'laugh' },
  { emoji: '😭', label: 'cry' },
];

interface FloatingReaction {
  id: string;
  emoji: string;
  x: number; // percent from left
  userName: string;
}

interface Props {
  groupId: string;
  userName: string;
}

function genId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function ReactionFab({ groupId, userName }: Props) {
  const [open, setOpen] = useState(false);
  const [floating, setFloating] = useState<FloatingReaction[]>([]);

  const storageKey = `groove_reactions_${groupId}`;

  // Broadcast a reaction
  const sendReaction = useCallback((emoji: string) => {
    setOpen(false);
    const reactions = JSON.parse(localStorage.getItem(storageKey) || '[]');
    reactions.push({
      id: genId(),
      emoji,
      userName,
      x: 10 + Math.random() * 80, // spread across width
      ts: Date.now(),
    });
    localStorage.setItem(storageKey, JSON.stringify(reactions));
  }, [storageKey, userName]);

  // Poll localStorage for new reactions & render them
  useEffect(() => {
    const seen = new Set<string>();

    const poll = setInterval(() => {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const reactions: { id: string; emoji: string; userName: string; x: number; ts: number }[] = JSON.parse(raw);
      const now = Date.now();

      // Prune old ones (> 4s)
      const fresh = reactions.filter(r => now - r.ts < 4000);
      if (fresh.length !== reactions.length) {
        localStorage.setItem(storageKey, JSON.stringify(fresh));
      }

      // Add unseen to floating
      for (const r of fresh) {
        if (!seen.has(r.id)) {
          seen.add(r.id);
          setFloating(prev => [...prev, { id: r.id, emoji: r.emoji, x: r.x, userName: r.userName }]);
          // Remove after animation
          setTimeout(() => {
            setFloating(prev => prev.filter(f => f.id !== r.id));
          }, 2800);
        }
      }
    }, 200);

    return () => clearInterval(poll);
  }, [storageKey]);

  // Close FAB on outside click
  useEffect(() => {
    if (!open) return;
    const handler = () => setOpen(false);
    setTimeout(() => document.addEventListener('click', handler), 10);
    return () => document.removeEventListener('click', handler);
  }, [open]);

  return (
    <>
      {/* Floating emoji bursts */}
      <div className="fixed inset-0 pointer-events-none z-40 overflow-hidden">
        {floating.map(r => (
          <div
            key={r.id}
            className="absolute bottom-24 flex flex-col items-center gap-1"
            style={{
              left: `${r.x}%`,
              animation: 'reaction-float 2.8s ease-out forwards',
            }}
          >
            <span style={{ fontSize: 32, lineHeight: 1, filter: 'drop-shadow(0 2px 8px rgba(0,0,0,0.5))' }}>
              {r.emoji}
            </span>
            <span
              className="text-white/60 text-xs font-medium px-1.5 py-0.5 rounded-full bg-black/40"
              style={{ fontSize: 10, whiteSpace: 'nowrap' }}
            >
              {r.userName}
            </span>
          </div>
        ))}
      </div>

      {/* FAB */}
      <div className="fixed bottom-6 left-6 z-50 flex flex-col-reverse items-center gap-3">
        {/* Emoji options — shown when open */}
        {open && (
          <div className="flex flex-col-reverse gap-2 mb-1 slide-in" onClick={e => e.stopPropagation()}>
            {EMOJIS.map(({ emoji, label }) => (
              <button
                key={label}
                onClick={() => sendReaction(emoji)}
                className="w-12 h-12 rounded-full bg-[#1a1a1a] border border-[#262626] hover:border-[#a3e635]/50 hover:bg-[#222] transition-all flex items-center justify-center shadow-xl cursor-pointer hover:scale-110 active:scale-95"
                title={label}
                style={{ fontSize: 22 }}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {/* Main FAB button */}
        <button
          onClick={e => { e.stopPropagation(); setOpen(v => !v); }}
          className={`w-12 h-12 rounded-full border flex items-center justify-center shadow-xl cursor-pointer transition-all ${
            open
              ? 'bg-[#a3e635] border-[#a3e635] text-black rotate-45 scale-110'
              : 'bg-[#111] border-[#262626] hover:border-[#a3e635]/50 hover:bg-[#1a1a1a] text-white/60 hover:text-white'
          }`}
          title="React"
        >
          {open ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm3.5-9c.83 0 1.5-.67 1.5-1.5S16.33 8 15.5 8 14 8.67 14 9.5s.67 1.5 1.5 1.5zm-7 0c.83 0 1.5-.67 1.5-1.5S9.33 8 8.5 8 7 8.67 7 9.5 7.67 11 8.5 11zm3.5 6.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.5 5.11 3.5z"/>
            </svg>
          )}
        </button>
      </div>

      <style>{`
        @keyframes reaction-float {
          0%   { transform: translateY(0) scale(1);   opacity: 1; }
          60%  { transform: translateY(-120px) scale(1.15); opacity: 1; }
          100% { transform: translateY(-200px) scale(0.8); opacity: 0; }
        }
      `}</style>
    </>
  );
}
