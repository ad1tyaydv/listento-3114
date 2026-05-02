// Extract YouTube video ID from various URL formats
export function extractYouTubeId(url: string): string | null {
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/v\/)([a-zA-Z0-9_-]{11})/,
    /^([a-zA-Z0-9_-]{11})$/,
  ];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1];
  }
  return null;
}

export function getThumbnail(videoId: string): string {
  return `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`;
}

export function getMediumThumbnail(videoId: string): string {
  return `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
}

// Fetch YouTube video info using oEmbed (no API key needed)
export async function fetchYouTubeInfo(videoId: string): Promise<{
  title: string;
  thumbnail: string;
  duration: string;
} | null> {
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`
    );
    if (!res.ok) return null;
    const data = await res.json() as { title?: string };
    return {
      title: data.title || 'Unknown Title',
      thumbnail: getThumbnail(videoId),
      duration: '',
    };
  } catch {
    return {
      title: `Video ${videoId}`,
      thumbnail: getThumbnail(videoId),
      duration: '',
    };
  }
}
