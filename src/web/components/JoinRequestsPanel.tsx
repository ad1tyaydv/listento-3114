import { useEffect, useRef, useState, useCallback } from 'react';
import { api, JoinRequest } from '../lib/api';
import { Button } from './ui/button';

interface Props {
  groupId: string;
  creatorToken: string;
}

export function JoinRequestsPanel({ groupId, creatorToken }: Props) {
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [responding, setResponding] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchRequests = useCallback(async () => {
    const pending = await api.listPendingRequests(groupId, creatorToken);
    setRequests(pending);
  }, [groupId, creatorToken]);

  useEffect(() => {
    fetchRequests();
    pollRef.current = setInterval(fetchRequests, 3000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [fetchRequests]);

  const respond = async (req: JoinRequest, status: 'approved' | 'declined') => {
    setResponding(req.id);
    await api.respondToRequest(groupId, req.id, creatorToken, status);
    setRequests(prev => prev.filter(r => r.id !== req.id));
    setResponding(null);
  };

  const avatarColor = (name: string) => {
    const colors = ['#a3e635', '#34d399', '#60a5fa', '#f472b6', '#fb923c', '#a78bfa', '#facc15'];
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
    return colors[Math.abs(hash) % colors.length];
  };

  if (requests.length === 0) return null;

  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-3 max-w-xs w-full">
      {requests.map(req => (
        <div
          key={req.id}
          className="bg-[#111] border border-[#262626] rounded-2xl p-4 shadow-2xl slide-in"
          style={{ boxShadow: '0 20px 50px rgba(0,0,0,0.8), 0 0 0 1px rgba(163,230,53,0.08)' }}
        >
          {/* Header */}
          <div className="flex items-center gap-2 mb-3">
            <div className="w-1.5 h-1.5 rounded-full bg-[#a3e635] animate-pulse" />
            <span className="text-white/40 text-xs font-semibold uppercase tracking-widest">
              Join Request
            </span>
          </div>

          {/* User */}
          <div className="flex items-center gap-3 mb-4">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold text-black shrink-0"
              style={{ background: avatarColor(req.userName) }}
            >
              {req.userName.charAt(0).toUpperCase()}
            </div>
            <div>
              <p className="text-white font-semibold text-sm tracking-tight">
                {req.userName}
              </p>
              <p className="text-white/30 text-xs font-medium">
                wants to join the room
              </p>
            </div>
          </div>

          {/* Actions */}
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => respond(req, 'declined')}
              disabled={responding === req.id}
              className="flex-1 border-white/10 text-white/50 bg-transparent hover:bg-white/5 hover:text-white hover:border-white/20 rounded-xl cursor-pointer"
            >
              Decline
            </Button>
            <Button
              size="sm"
              onClick={() => respond(req, 'approved')}
              disabled={responding === req.id}
              className="flex-1 bg-[#a3e635] hover:bg-[#bef264] text-black font-bold rounded-xl cursor-pointer"
            >
              {responding === req.id ? '...' : 'Approve'}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
