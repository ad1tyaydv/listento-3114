import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';

interface Props {
  groupId: string;
  groupName: string;
  userName: string;
  requestToken: string;
  onApproved: () => void;
  onDeclined: () => void;
}

export function WaitingRoom({ groupId, groupName, userName, requestToken, onApproved, onDeclined }: Props) {
  const [dots, setDots] = useState('');
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const dotsRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    dotsRef.current = setInterval(() => {
      setDots(d => d.length >= 3 ? '' : d + '.');
    }, 500);
    return () => { if (dotsRef.current) clearInterval(dotsRef.current); };
  }, []);

  useEffect(() => {
    pollRef.current = setInterval(async () => {
      try {
        const req = await api.pollJoinRequest(groupId, requestToken);
        if (req.status === 'approved') {
          if (pollRef.current) clearInterval(pollRef.current);
          onApproved();
        } else if (req.status === 'declined') {
          if (pollRef.current) clearInterval(pollRef.current);
          onDeclined();
        }
      } catch {}
    }, 2500);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [groupId, requestToken, onApproved, onDeclined]);

  return (
    <div className="wood-bg min-h-screen flex items-center justify-center p-4">
      <div className="text-center max-w-sm w-full">
        {/* Animated rings */}
        <div className="relative w-24 h-24 mx-auto mb-8">
          <div className="absolute inset-0 rounded-full border border-[#a3e635]/15 animate-ping" />
          <div className="absolute inset-2 rounded-full border border-[#a3e635]/25 animate-ping" style={{ animationDelay: '0.4s' }} />
          <div className="w-24 h-24 rounded-full border border-[#a3e635]/50 flex items-center justify-center bg-[#111] relative z-10">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="#a3e635">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z"/>
            </svg>
          </div>
        </div>

        <h2 className="text-white text-2xl font-bold mb-2 tracking-tight">
          Waiting for approval
        </h2>
        <p className="text-white/40 text-sm mb-1 font-medium">
          <span className="text-[#a3e635]">{userName}</span> · {groupName}
        </p>
        <p className="text-white/25 text-xs font-medium">
          The room host will let you in{dots}
        </p>

        {/* Progress bar */}
        <div className="mt-8 w-48 mx-auto h-px bg-white/8 rounded-full overflow-hidden">
          <div
            className="h-full bg-[#a3e635] rounded-full"
            style={{ animation: 'waiting-progress 2.5s ease-in-out infinite' }}
          />
        </div>

        <style>{`
          @keyframes waiting-progress {
            0% { width: 0%; margin-left: 0%; }
            50% { width: 60%; margin-left: 20%; }
            100% { width: 0%; margin-left: 100%; }
          }
        `}</style>
      </div>
    </div>
  );
}
