// ===== Audio Player + Media Session API =====
// Handles both streaming (URL) and offline (Blob) playback.
// Media Session API provides lock screen controls on iOS 15+.

class MusicPlayer {
  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'metadata';
    this.currentTrack = null;
    this.isPlaying = false;
    this._blobUrl = null;

    this._bindAudioEvents();
  }

  _bindAudioEvents() {
    this.audio.addEventListener('play', () => {
      this.isPlaying = true;
      this._emit('statechange', this.isPlaying, this.currentTrack);
      this._syncMediaSessionState();
    });

    this.audio.addEventListener('pause', () => {
      this.isPlaying = false;
      this._emit('statechange', this.isPlaying, this.currentTrack);
      this._syncMediaSessionState();
    });

    this.audio.addEventListener('ended', () => {
      this.isPlaying = false;
      this._emit('statechange', this.isPlaying, this.currentTrack);
    });

    this.audio.addEventListener('timeupdate', () => {
      this._emit('progress', this.audio.currentTime, this.audio.duration);
    });

    this.audio.addEventListener('error', (e) => {
      console.error('Audio error:', e);
      this.isPlaying = false;
      this._emit('error');
    });

    this.audio.addEventListener('loadedmetadata', () => {
      this._emit('progress', this.audio.currentTime, this.audio.duration);
    });
  }

  // Play from a remote streaming URL
  async playFromUrl(track, url) {
    this._cleanupBlobUrl();
    this.currentTrack = track;
    this.audio.src = url;
    this.audio.load();

    await this._play();
    this._setMediaSession(track);
  }

  // Play from a saved Blob (offline)
  async playFromBlob(track, blob) {
    this._cleanupBlobUrl();
    this._blobUrl = URL.createObjectURL(blob);
    this.currentTrack = track;
    this.audio.src = this._blobUrl;
    this.audio.load();

    await this._play();
    this._setMediaSession(track);
  }

  async _play() {
    try {
      await this.audio.play();
    } catch (err) {
      // iOS requires user gesture - re-throw so caller can handle
      throw err;
    }
  }

  togglePlayPause() {
    if (this.isPlaying) {
      this.audio.pause();
    } else {
      this.audio.play().catch(console.error);
    }
  }

  seek(seconds) {
    if (isFinite(seconds)) {
      this.audio.currentTime = seconds;
    }
  }

  get currentTime() { return this.audio.currentTime; }
  get duration() { return this.audio.duration || 0; }

  _cleanupBlobUrl() {
    if (this._blobUrl) {
      URL.revokeObjectURL(this._blobUrl);
      this._blobUrl = null;
    }
  }

  // ===== Media Session (Lock Screen Controls) =====
  _setMediaSession(track) {
    if (!('mediaSession' in navigator)) return;

    const artwork = track.thumbnail
      ? [{ src: track.thumbnail, sizes: '512x512', type: 'image/jpeg' }]
      : [];

    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || 'Unknown',
      artist: track.artist || '',
      album: '',
      artwork,
    });

    navigator.mediaSession.setActionHandler('play', () => {
      this.audio.play().catch(console.error);
    });

    navigator.mediaSession.setActionHandler('pause', () => {
      this.audio.pause();
    });

    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (details.seekTime != null) {
        this.seek(details.seekTime);
      }
    });

    navigator.mediaSession.setActionHandler('seekbackward', () => {
      this.seek(Math.max(0, this.audio.currentTime - 10));
    });

    navigator.mediaSession.setActionHandler('seekforward', () => {
      this.seek(Math.min(this.duration, this.audio.currentTime + 10));
    });
  }

  _syncMediaSessionState() {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = this.isPlaying ? 'playing' : 'paused';
  }

  // ===== Event Emitter (simple) =====
  _handlers = {};

  on(event, fn) {
    this._handlers[event] = fn;
  }

  _emit(event, ...args) {
    if (this._handlers[event]) {
      this._handlers[event](...args);
    }
  }
}

// Singleton
const player = new MusicPlayer();
