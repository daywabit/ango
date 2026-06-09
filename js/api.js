// ===== Piped API Integration =====
// Uses public Piped instances with automatic fallback.
// Piped is an open-source YouTube frontend - no API key needed.

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.tokhmi.xyz',
  'https://api.piped.yt',
  'https://pipedapi.adminforge.de',
];

let preferredInstance = 0;

async function fetchFromPiped(path) {
  const errors = [];

  for (let i = 0; i < PIPED_INSTANCES.length; i++) {
    const idx = (preferredInstance + i) % PIPED_INSTANCES.length;
    const url = `${PIPED_INSTANCES[idx]}${path}`;

    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      preferredInstance = idx; // remember what worked
      return await res.json();
    } catch (err) {
      errors.push(`${PIPED_INSTANCES[idx]}: ${err.message}`);
    }
  }

  console.warn('All Piped instances failed:', errors);
  throw new Error('Music service is unreachable right now. Please try again in a moment.');
}

async function searchMusic(query) {
  const data = await fetchFromPiped(
    `/search?q=${encodeURIComponent(query)}&filter=music_songs`
  );

  if (!data.items || data.items.length === 0) return [];

  return data.items
    .filter((item) => item.type === 'stream' && item.duration > 0)
    .slice(0, 20)
    .map((item) => ({
      id: item.url ? item.url.replace('/watch?v=', '') : null,
      title: item.title || 'Unknown Title',
      artist: item.uploaderName || 'Unknown Artist',
      thumbnail: item.thumbnail || null,
      duration: item.duration || 0,
    }))
    .filter((item) => item.id);
}

async function getStreamUrl(videoId) {
  const data = await fetchFromPiped(`/streams/${videoId}`);

  if (!data.audioStreams || data.audioStreams.length === 0) {
    throw new Error('No audio available for this track.');
  }

  // Sort by bitrate (highest first)
  const sorted = [...data.audioStreams].sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

  // Prefer AAC/MP4 for iOS Safari compatibility
  const aac = sorted.find(
    (s) => s.mimeType && (s.mimeType.includes('mp4') || s.mimeType.includes('m4a'))
  );
  const best = aac || sorted[0];

  return {
    url: best.url,
    mimeType: best.mimeType || 'audio/mp4',
    thumbnail: data.thumbnailUrl || null,
    duration: data.duration || 0,
    title: data.title,
    artist: data.uploader,
  };
}

function formatDuration(totalSeconds) {
  if (!totalSeconds || isNaN(totalSeconds)) return '--:--';
  const s = Math.floor(totalSeconds);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const ss = String(s % 60).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
