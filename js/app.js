// ===== Vibe Music - Main Application =====

// ===== DOM refs =====
const $ = (id) => document.getElementById(id);

const pageTitle    = $('page-title');
const searchInput  = $('search-input');
const searchBtn    = $('search-btn');
const searchState  = $('search-state');
const searchResults = $('search-results');
const libraryState = $('library-state');
const libraryList  = $('library-list');
const playerBar    = $('player-bar');
const playerProgressFill = $('player-progress-fill');
const playerThumb  = $('player-thumb');
const playerTitleEl = $('player-title');
const playerArtistEl = $('player-artist');
const btnPlayPause = $('btn-play-pause');
const iconPlay     = $('icon-play');
const iconPause    = $('icon-pause');
const navBtns      = document.querySelectorAll('.nav-btn');

// ===== App state =====
let currentPage = 'search';
const dlState = {}; // { [videoId]: 'idle' | 'loading' | 'saved' }

// ===== Navigation =====
navBtns.forEach((btn) => btn.addEventListener('click', () => switchPage(btn.dataset.page)));

function switchPage(page) {
  currentPage = page;

  document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
  const target = $(`page-${page}`);
  if (target) target.classList.add('active');

  pageTitle.textContent = page === 'search' ? 'Search' : 'Library';

  navBtns.forEach((b) => b.classList.toggle('active', b.dataset.page === page));

  if (page === 'library') loadLibrary();
}

// ===== Search =====
searchBtn.addEventListener('click', doSearch);
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    searchInput.blur(); // dismiss keyboard on iOS
    doSearch();
  }
});

function doSearch() {
  const q = searchInput.value.trim();
  if (!q) return;
  runSearch(q);
}

async function runSearch(query) {
  // Show spinner
  setSearchState('loading');
  searchResults.classList.add('hidden');
  searchResults.innerHTML = '';

  try {
    const results = await searchMusic(query);

    if (results.length === 0) {
      setSearchState('empty', `No results for "${query}"`);
      return;
    }

    // Check which ones are already saved
    await Promise.all(
      results.map(async (r) => {
        if (dlState[r.id] !== 'saved') {
          dlState[r.id] = (await songExists(r.id)) ? 'saved' : 'idle';
        }
      })
    );

    searchState.classList.add('hidden');
    results.forEach((track) => searchResults.appendChild(buildSearchItem(track)));
    searchResults.classList.remove('hidden');

  } catch (err) {
    setSearchState('error', err.message || 'Search failed. Please try again.');
  }
}

function setSearchState(type, msg) {
  const icons = { loading: '', empty: '🔍', error: '⚠️', idle: '🎵' };
  searchState.classList.remove('hidden');

  if (type === 'loading') {
    searchState.innerHTML = `
      <div class="state-spinner"><div class="spinner"></div><p class="state-msg">Searching…</p></div>`;
    return;
  }

  searchState.innerHTML = `
    <div class="state-icon">${icons[type] || '🎵'}</div>
    <p class="state-msg">${escHtml(msg || 'Search for any song or artist')}</p>`;
}

function buildSearchItem(track) {
  const saved = dlState[track.id] === 'saved';
  const el = document.createElement('div');
  el.className = 'track-item';
  el.dataset.id = track.id;

  el.innerHTML = `
    ${thumbEl(track.thumbnail, track.title)}
    <div class="track-meta">
      <p class="track-title">${escHtml(track.title)}</p>
      <p class="track-artist">${escHtml(track.artist)}</p>
      <p class="track-dur">${formatDuration(track.duration)}</p>
    </div>
    <div class="track-actions">
      <button class="btn-action btn-stream" aria-label="Stream" title="Play online">
        ${icoPlay()}
      </button>
      <button class="btn-action btn-dl ${saved ? 'saved' : ''}" 
              data-dlid="${track.id}"
              aria-label="${saved ? 'Saved' : 'Save offline'}"
              title="${saved ? 'Already saved' : 'Save to library'}">
        ${saved ? icoCheck() : icoDl()}
      </button>
    </div>`;

  el.querySelector('.btn-stream').addEventListener('click', () => streamTrack(track));
  el.querySelector('.btn-dl').addEventListener('click', (e) => handleDownload(track, e.currentTarget));

  return el;
}

async function streamTrack(track) {
  showToast('Loading…');
  try {
    const sd = await getStreamUrl(track.id);
    const full = { ...track, thumbnail: sd.thumbnail || track.thumbnail, duration: sd.duration || track.duration };
    await player.playFromUrl(full, sd.url);
    showPlayerBar(full);
  } catch (err) {
    showToast(err.message || 'Could not stream. Try another track.');
  }
}

async function handleDownload(track, btnEl) {
  if (dlState[track.id] === 'saved') { showToast('Already in your library'); return; }
  if (dlState[track.id] === 'loading') return;

  dlState[track.id] = 'loading';
  btnEl.disabled = true;
  btnEl.innerHTML = icoSpinner();
  btnEl.classList.remove('saved');

  try {
    const sd = await getStreamUrl(track.id);

    // Fetch audio as Blob with progress
    const response = await fetch(sd.url, { mode: 'cors' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const contentLength = response.headers.get('Content-Length');
    const total = contentLength ? parseInt(contentLength) : null;
    const reader = response.body.getReader();
    const chunks = [];
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      if (total) {
        const pct = Math.round((received / total) * 100);
        btnEl.innerHTML = `<span class="dl-pct">${pct}%</span>`;
      }
    }

    const blob = new Blob(chunks);

    await saveSong({
      id: track.id,
      title: track.title,
      artist: track.artist,
      thumbnail: sd.thumbnail || track.thumbnail || null,
      duration: sd.duration || track.duration,
      blob,
    });

    // Request persistent storage so iOS doesn't clear it
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});

    dlState[track.id] = 'saved';
    btnEl.innerHTML = icoCheck();
    btnEl.classList.add('saved');
    btnEl.disabled = false;
    showToast('Saved to library ✓');

  } catch (err) {
    console.error('Download error:', err);
    dlState[track.id] = 'idle';
    btnEl.innerHTML = icoDl();
    btnEl.disabled = false;
    showToast('Download failed — try streaming instead');
  }
}

// ===== Library =====
async function loadLibrary() {
  libraryList.innerHTML = '';
  libraryList.classList.add('hidden');
  setLibraryState('loading');

  try {
    const songs = await getAllSongs();

    if (songs.length === 0) {
      setLibraryState('empty');
      return;
    }

    libraryState.classList.add('hidden');
    songs.forEach((s) => libraryList.appendChild(buildLibraryItem(s)));
    libraryList.classList.remove('hidden');

  } catch (err) {
    setLibraryState('error');
  }
}

function setLibraryState(type) {
  const map = {
    loading: `<div class="state-spinner"><div class="spinner"></div></div>`,
    empty:   `<div class="state-icon">🎧</div><p class="state-msg">No saved songs yet.<br>Search and save some music!</p>`,
    error:   `<div class="state-icon">⚠️</div><p class="state-msg">Could not load library.</p>`,
  };
  libraryState.classList.remove('hidden');
  libraryState.innerHTML = map[type] || '';
}

function buildLibraryItem(song) {
  const el = document.createElement('div');
  el.className = 'track-item';
  el.dataset.id = song.id;

  el.innerHTML = `
    ${thumbEl(song.thumbnail, song.title)}
    <div class="track-meta">
      <p class="track-title">${escHtml(song.title)}</p>
      <p class="track-artist">${escHtml(song.artist)}</p>
      <p class="track-dur">${formatDuration(song.duration)}</p>
    </div>
    <div class="track-actions">
      <button class="btn-action btn-stream" aria-label="Play" title="Play">
        ${icoPlay()}
      </button>
      <button class="btn-action btn-del" aria-label="Delete" title="Remove from library">
        ${icoTrash()}
      </button>
    </div>`;

  el.querySelector('.btn-stream').addEventListener('click', () => playFromLibrary(song, el));
  el.querySelector('.btn-del').addEventListener('click', () => deleteFromLibrary(song.id, el));

  return el;
}

async function playFromLibrary(song, el) {
  try {
    const saved = await getSong(song.id);
    if (!saved?.blob) { showToast('Song file missing'); return; }
    await player.playFromBlob(song, saved.blob);
    showPlayerBar(song);
  } catch (err) {
    showToast('Could not play this song.');
  }
}

async function deleteFromLibrary(id, el) {
  if (!confirm('Remove this song from your library?')) return;

  try {
    await deleteSong(id);
    el.remove();
    showToast('Removed');

    // If library is now empty, show empty state
    if (!libraryList.querySelector('.track-item')) {
      libraryList.classList.add('hidden');
      setLibraryState('empty');
    }

    // Reset download button in search results if visible
    const searchEl = searchResults.querySelector(`[data-id="${id}"]`);
    if (searchEl) {
      const dlBtn = searchEl.querySelector('.btn-dl');
      if (dlBtn) { dlBtn.innerHTML = icoDl(); dlBtn.classList.remove('saved'); }
      dlState[id] = 'idle';
    }

  } catch (err) {
    showToast('Could not remove song.');
  }
}

// ===== Player Bar =====
function showPlayerBar(track) {
  playerBar.classList.remove('hidden');
  playerTitleEl.textContent = track.title || '-';
  playerArtistEl.textContent = track.artist || '-';
  playerThumb.src = track.thumbnail || '';
  playerThumb.style.opacity = track.thumbnail ? '1' : '0';
  updatePlayIcon(player.isPlaying);
}

function updatePlayIcon(playing) {
  iconPlay.classList.toggle('hidden', playing);
  iconPause.classList.toggle('hidden', !playing);
}

btnPlayPause.addEventListener('click', () => player.togglePlayPause());

// Wire up player callbacks
player.on('statechange', (playing) => updatePlayIcon(playing));

player.on('progress', (current, total) => {
  if (!total || isNaN(total)) return;
  playerProgressFill.style.width = `${(current / total) * 100}%`;
});

player.on('error', () => showToast('Playback error. Please try again.'));

// ===== Toast =====
let _toastTimer = null;
function showToast(msg) {
  let t = $('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('visible');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => t.classList.remove('visible'), 2800);
}

// ===== Helpers =====
function thumbEl(src, alt) {
  if (src) {
    return `<img class="track-thumb" src="${escAttr(src)}" alt="${escAttr(alt)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling&&this.nextElementSibling.remove();this.insertAdjacentHTML('afterend','<div class=track-thumb-ph>🎵</div>')">`;
  }
  return `<div class="track-thumb-ph">🎵</div>`;
}

function escHtml(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function escAttr(s) {
  return String(s || '').replace(/"/g,'&quot;');
}

// ===== SVG Icons =====
function icoPlay()  { return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`; }
function icoDl()    { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`; }
function icoCheck() { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>`; }
function icoTrash() { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg>`; }
function icoSpinner() {
  return `<svg class="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round"/></svg>`;
}

// ===== Init =====
(async function init() {
  // Register service worker for offline app shell
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  // Request persistent storage on startup
  if (navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {});
  }

  // Set initial search placeholder state
  searchState.innerHTML = `<div class="state-icon">🎵</div><p class="state-msg">Search for any song or artist</p>`;
})();
