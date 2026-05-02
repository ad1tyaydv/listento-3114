import { useState } from 'react';
import { extractYouTubeId, fetchYouTubeInfo, getThumbnail } from '../lib/youtube';
import { Button } from './ui/button';

interface Props {
  onAdd: (song: { youtubeId: string; title: string; thumbnail: string; duration: string; addedBy: string }) => Promise<void>;
  userName: string;
  onClose: () => void;
}

export function AddSongModal({ onAdd, userName, onClose }: Props) {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ id: string; title: string; thumbnail: string } | null>(null);

  const handlePreview = async () => {
    const id = extractYouTubeId(url.trim());
    if (!id) return setError('Invalid YouTube URL or ID');
    setLoading(true);
    setError('');
    try {
      const info = await fetchYouTubeInfo(id);
      setPreview({ id, title: info?.title || 'YouTube Video', thumbnail: info?.thumbnail || getThumbnail(id) });
    } catch {
      setPreview({ id, title: 'YouTube Video', thumbnail: getThumbnail(id) });
    } finally {
      setLoading(false);
    }
  };

  const handleAdd = async () => {
    if (!preview) return;
    setLoading(true);
    try {
      await onAdd({ youtubeId: preview.id, title: preview.title, thumbnail: preview.thumbnail, duration: '', addedBy: userName });
      onClose();
    } catch {
      setError('Failed to add song');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div
        className="bg-[#111] border border-[#262626] rounded-2xl p-6 w-full max-w-md shadow-2xl slide-in"
        style={{ boxShadow: '0 30px 80px rgba(0,0,0,0.8)' }}
      >
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-bold text-white tracking-tight">Add Song</h2>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-white/40 hover:text-white hover:bg-white/8 transition-all cursor-pointer"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
            </svg>
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-widest text-white/40 mb-2">
              YouTube URL or Video ID
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={url}
                onChange={e => { setUrl(e.target.value); setPreview(null); setError(''); }}
                placeholder="https://youtube.com/watch?v=..."
                className="flex-1 bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder:text-white/20 focus:outline-none focus:border-[#a3e635]/60 focus:ring-1 focus:ring-[#a3e635]/20 transition-all text-sm font-medium"
                onKeyDown={e => e.key === 'Enter' && !preview && handlePreview()}
              />
              {!preview && (
                <Button
                  onClick={handlePreview}
                  disabled={loading || !url.trim()}
                  variant="outline"
                  className="border-white/15 text-white/70 bg-transparent hover:bg-white/5 hover:text-white rounded-xl cursor-pointer shrink-0"
                >
                  {loading ? '...' : 'Load'}
                </Button>
              )}
            </div>
          </div>

          {error && (
            <p className="text-[#ef4444] text-xs font-medium">{error}</p>
          )}

          {preview && (
            <div className="bg-black/40 border border-white/10 rounded-xl overflow-hidden">
              <div className="relative aspect-video">
                <img
                  src={preview.thumbnail}
                  alt={preview.title}
                  className="w-full h-full object-cover"
                  onError={e => (e.currentTarget.src = `https://img.youtube.com/vi/${preview.id}/hqdefault.jpg`)}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent" />
                <div className="absolute bottom-2 left-3 right-3">
                  <p className="text-white text-sm font-bold line-clamp-2 leading-tight tracking-tight">
                    {preview.title}
                  </p>
                </div>
              </div>
              <div className="p-3 flex items-center justify-between">
                <span className="text-white/40 text-xs font-medium">
                  by {userName}
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => { setPreview(null); setUrl(''); }}
                    className="text-white/40 hover:text-white cursor-pointer"
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleAdd}
                    disabled={loading}
                    className="bg-[#a3e635] hover:bg-[#bef264] text-black font-bold rounded-lg cursor-pointer"
                  >
                    {loading ? 'Adding...' : 'Add to Queue'}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
