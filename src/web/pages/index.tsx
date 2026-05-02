import { useState } from 'react';
import { useLocation } from 'wouter';
import { api } from '../lib/api';
import { Button } from '../components/ui/button';
import { Switch } from '../components/ui/switch';

export default function Index() {
  const [, setLocation] = useLocation();
  const [groupName, setGroupName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [userName, setUserName] = useState('');
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [requireApproval, setRequireApproval] = useState(false);

  const handleCreate = async () => {
    if (!groupName.trim() || !userName.trim()) return setError('Fill in all fields');
    setLoading(true);
    setError('');
    try {
      const group = await api.createGroup(groupName.trim(), requireApproval);
      sessionStorage.setItem(`groove_user_${group.id}`, userName.trim());
      if (group.creatorToken) {
        sessionStorage.setItem(`groove_creator_${group.id}`, group.creatorToken);
      }
      setLocation(`/room/${group.id}`);
    } catch {
      setError('Failed to create room. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleJoin = () => {
    if (!joinCode.trim() || !userName.trim()) return setError('Fill in all fields');
    const code = joinCode.trim().replace(/.*\/room\//, '');
    sessionStorage.setItem(`groove_user_${code}`, userName.trim());
    setLocation(`/room/${code}`);
  };

  return (
    <div className="wood-bg min-h-screen flex flex-col">

      {/* ── Nav ── */}
      <header className="flex items-center justify-between px-6 py-5 max-w-6xl mx-auto w-full">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full bg-[#a3e635] flex items-center justify-center">
            <div className="w-2 h-2 rounded-full bg-[#0a0a0a]" />
          </div>
          <span className="text-white font-black text-xl tracking-tight">GrooveRoom</span>
        </div>

      </header>

      {/* ── Hero + Card ── */}
      <main className="flex-1 flex items-center justify-center px-6 pb-16 pt-4">
        <div className="w-full max-w-5xl flex flex-col lg:flex-row items-center gap-16 lg:gap-20">

          {/* LEFT: Hero */}
          <div className="flex-1 flex flex-col justify-center w-full max-w-lg lg:max-w-none">
            {/* Pill badge */}
            <div className="inline-flex items-center gap-2 bg-white/5 border border-white/10 rounded-full px-3.5 py-1.5 w-fit mb-8">
              <div className="w-1.5 h-1.5 rounded-full bg-[#a3e635]" />
              <span className="text-white/60 text-xs font-medium tracking-wide">Real-time collaborative listening</span>
            </div>

            {/* Headline */}
            <h1
              className="text-white leading-[0.9] mb-6"
              style={{ fontSize: 'clamp(3rem, 7vw, 5.5rem)', fontWeight: 900, letterSpacing: '-0.04em' }}
            >
              Music hits<br />
              harder<br />
              <span className="text-[#a3e635]">together.</span>
            </h1>

            {/* Sub */}
            <p className="text-white/40 leading-relaxed max-w-xs text-sm font-medium mb-8">
              Create a room, drop a YouTube link, and vibe in perfect sync — no account, no setup, no nonsense.
            </p>

            {/* Feature tags */}
            <div className="flex flex-wrap gap-2">
              {['Real-time sync', 'Shared queue', 'Free forever', 'No sign-up'].map(tag => (
                <span
                  key={tag}
                  className="px-3 py-1 rounded-full text-xs border border-white/10 text-white/35 font-medium"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>

          {/* RIGHT: Card */}
          <div className="w-full max-w-md shrink-0">
            <div
              className="bg-[#111111] border border-[#262626] rounded-2xl p-8 shadow-2xl"
              style={{ boxShadow: '0 30px 80px rgba(0,0,0,0.7), 0 0 0 1px #262626' }}
            >

              {/* Mode tabs */}
              <div className="flex gap-0 mb-8 p-1 rounded-xl bg-black/50 border border-white/8">
                <button
                  onClick={() => { setMode('create'); setError(''); }}
                  className={`flex-1 py-2 text-sm font-semibold rounded-lg transition-all cursor-pointer ${
                    mode === 'create'
                      ? 'bg-white text-black shadow-sm'
                      : 'text-white/40 hover:text-white/70'
                  }`}
                >
                  Create Room
                </button>
                <button
                  onClick={() => { setMode('join'); setError(''); }}
                  className={`flex-1 py-2 text-sm font-semibold rounded-lg transition-all cursor-pointer ${
                    mode === 'join'
                      ? 'bg-white text-black shadow-sm'
                      : 'text-white/40 hover:text-white/70'
                  }`}
                >
                  Join Room
                </button>
              </div>

              <div className="space-y-4">
                {/* Name */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-widest text-white/40 mb-2">
                    Your Name
                  </label>
                  <input
                    type="text"
                    value={userName}
                    onChange={e => setUserName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-white/20 focus:outline-none focus:border-[#a3e635]/60 focus:ring-1 focus:ring-[#a3e635]/20 transition-all text-sm font-medium"
                    onKeyDown={e => e.key === 'Enter' && (mode === 'create' ? handleCreate() : handleJoin())}
                  />
                </div>

                {mode === 'create' ? (
                  <>
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-widest text-white/40 mb-2">
                        Room Name
                      </label>
                      <input
                        type="text"
                        value={groupName}
                        onChange={e => setGroupName(e.target.value)}
                        placeholder="e.g. Late Night Vibes"
                        className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-white/20 focus:outline-none focus:border-[#a3e635]/60 focus:ring-1 focus:ring-[#a3e635]/20 transition-all text-sm font-medium"
                        onKeyDown={e => e.key === 'Enter' && handleCreate()}
                      />
                    </div>

                    {/* Approval toggle — shadcn Switch */}
                    <div
                      className={`flex items-center justify-between px-4 py-3.5 rounded-xl border transition-all cursor-pointer ${
                        requireApproval
                          ? 'border-[#a3e635]/40 bg-[#a3e635]/5'
                          : 'border-white/8 bg-black/20 hover:border-white/15'
                      }`}
                      onClick={() => setRequireApproval(v => !v)}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${requireApproval ? 'bg-[#a3e635]/15' : 'bg-white/5'}`}>
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" className={requireApproval ? 'text-[#a3e635]' : 'text-white/30'}>
                            <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/>
                          </svg>
                        </div>
                        <div>
                          <p className={`text-xs font-semibold ${requireApproval ? 'text-white' : 'text-white/50'}`}>
                            Approve new listeners
                          </p>
                          <p className="text-white/25 text-xs mt-0.5 font-normal">
                            {requireApproval ? 'You approve every join request' : 'Anyone with the link can join'}
                          </p>
                        </div>
                      </div>
                      <Switch
                        checked={requireApproval}
                        onCheckedChange={setRequireApproval}
                        onClick={e => e.stopPropagation()}
                        className="data-[state=checked]:bg-[#a3e635] data-[state=unchecked]:bg-white/15 cursor-pointer"
                      />
                    </div>
                  </>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-widest text-white/40 mb-2">
                      Room Link or Code
                    </label>
                    <input
                      id="join-input"
                      type="text"
                      value={joinCode}
                      onChange={e => setJoinCode(e.target.value)}
                      placeholder="Paste room link or code"
                      className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-white/20 focus:outline-none focus:border-[#a3e635]/60 focus:ring-1 focus:ring-[#a3e635]/20 transition-all text-sm font-medium"
                      onKeyDown={e => e.key === 'Enter' && handleJoin()}
                    />
                  </div>
                )}

                {error && (
                  <p className="text-[#ef4444] text-xs font-medium">{error}</p>
                )}

                <Button
                  onClick={mode === 'create' ? handleCreate : handleJoin}
                  disabled={loading}
                  className="w-full bg-[#a3e635] hover:bg-[#bef264] text-black font-bold py-3 h-auto rounded-xl text-sm cursor-pointer"
                >
                  {loading ? 'Creating...' : mode === 'create' ? 'Create Room →' : 'Join Room →'}
                </Button>
              </div>

              {/* Feature hints */}
              <div className="mt-6 pt-5 border-t border-white/8 flex items-center justify-between">
                {[
                  { icon: '🎵', label: 'YouTube Audio' },
                  { icon: '👥', label: 'Shared Queue' },
                  { icon: '⚡', label: 'Live Sync' },
                ].map(f => (
                  <div key={f.label} className="text-center">
                    <div className="text-base mb-0.5">{f.icon}</div>
                    <div className="text-white/25 text-xs font-medium">{f.label}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

        </div>
      </main>
    </div>
  );
}
