/* ============================================================
   WatchWise — Main App JS (Home Feed + Search + History Tracking)
   ============================================================ */

const API = '';  // same origin (FastAPI serves HTML)
let currentCategory = 'trending';
let searchTimeout   = null;
let currentMovieId  = null;

/* ── Helpers ──────────────────────────────────────────────── */
function getToken() { return localStorage.getItem('ww_token'); }
function isLoggedIn() { return !!getToken(); }

function authHeaders() {
  const t = getToken();
  return t ? { 'Authorization': `Bearer ${t}`, 'Content-Type': 'application/json' }
           : { 'Content-Type': 'application/json' };
}

/* ── Toast ────────────────────────────────────────────────── */
function showToast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  const icons = { success: '✅', error: '❌', info: '🎬' };
  toast.innerHTML = `<span>${icons[type] || '💬'}</span><span>${msg}</span>`;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

/* ── Skeleton Cards ───────────────────────────────────────── */
function renderSkeletons(grid, count = 12) {
  grid.innerHTML = '';
  for (let i = 0; i < count; i++) {
    const card = document.createElement('div');
    card.className = 'movie-card skeleton-card';
    card.innerHTML = `<div class="skeleton-poster"></div>
                      <div class="skeleton-title"></div>
                      <div class="skeleton-title" style="width:60%;margin-top:0"></div>`;
    grid.appendChild(card);
  }
}

/* ── Movie Card Builder ───────────────────────────────────── */
function buildMovieCard(movie, keyPrefix = 'card') {
  const { tmdb_id, title, poster_url, vote_average, release_date } = movie;
  const year    = (release_date || '').slice(0, 4);
  const rating  = vote_average ? vote_average.toFixed(1) : null;
  const imgEl   = poster_url
    ? `<img class="movie-poster" src="${poster_url}" alt="${title}" loading="lazy">`
    : `<div class="movie-poster-placeholder">🎬</div>`;

  const card = document.createElement('div');
  card.className = 'movie-card';
  card.innerHTML = `
    ${imgEl}
    <div class="card-body">
      <div class="card-title">${title}</div>
      <div class="card-meta">
        ${rating ? `<span class="rating-badge">⭐ ${rating}</span>` : ''}
        ${year   ? `<span class="card-year">${year}</span>` : ''}
      </div>
    </div>
    <button class="btn-open" data-id="${tmdb_id}" data-title="${encodeURIComponent(title)}" data-poster="${poster_url || ''}">▶ Open</button>
  `;

  card.querySelector('.btn-open').addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = e.currentTarget;
    openMovie(
      parseInt(btn.dataset.id),
      decodeURIComponent(btn.dataset.title),
      btn.dataset.poster
    );
  });

  return card;
}

/* ── Render Grid ──────────────────────────────────────────── */
function renderGrid(movies, gridId) {
  const grid = document.getElementById(gridId);
  if (!grid) return;
  grid.innerHTML = '';
  if (!movies || !movies.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">
      <div class="empty-icon">🎭</div>
      <h3>No movies found</h3><p>Try a different search or category.</p>
    </div>`;
    return;
  }
  movies.forEach(m => grid.appendChild(buildMovieCard(m)));
}

/* ── Load Home Feed ───────────────────────────────────────── */
async function loadHomeFeed(category) {
  currentCategory = category;
  const grid = document.getElementById('home-grid');
  if (!grid) return;
  renderSkeletons(grid, 12);

  try {
    const res  = await fetch(`${API}/home?category=${category}&limit=24`);
    const data = await res.json();
    renderGrid(data, 'home-grid');
  } catch (err) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><div class="empty-icon">⚠️</div><h3>Failed to load</h3></div>`;
  }
}

/* ── Search ───────────────────────────────────────────────── */
const searchInput    = document.getElementById('search-input');
const searchDropdown = document.getElementById('search-dropdown');
const searchResults  = document.getElementById('search-results');
const searchSection  = document.getElementById('search-section');
const homeSection    = document.getElementById('home-section');

function hideDropdown() {
  if (searchDropdown) { searchDropdown.innerHTML = ''; searchDropdown.classList.remove('visible'); }
}

async function doSearch(query) {
  if (!searchResults) return;
  renderSkeletons(searchResults, 8);
  searchSection && searchSection.classList.remove('hidden');
  homeSection   && homeSection.classList.add('hidden');

  try {
    const res  = await fetch(`${API}/tmdb/search?query=${encodeURIComponent(query)}`);
    const data = await res.json();
    const raw  = data.results || [];
    const cards = raw.slice(0, 24).map(m => ({
      tmdb_id:      m.id,
      title:        m.title || '',
      poster_url:   m.poster_path ? `https://image.tmdb.org/t/p/w500${m.poster_path}` : null,
      vote_average: m.vote_average,
      release_date: m.release_date
    }));
    renderGrid(cards, 'search-results');

    // Dropdown suggestions
    hideDropdown();
    if (raw.length && searchDropdown) {
      raw.slice(0, 8).forEach(m => {
        const year = (m.release_date || '').slice(0,4);
        const item = document.createElement('div');
        item.className = 'suggestion-item';
        item.innerHTML = `
          ${m.poster_path
            ? `<img class="suggestion-poster" src="https://image.tmdb.org/t/p/w92${m.poster_path}" alt="">`
            : `<div class="suggestion-poster" style="background:#1a1a2e;display:flex;align-items:center;justify-content:center">🎬</div>`}
          <div>
            <div class="suggestion-title">${m.title}</div>
            ${year ? `<div class="suggestion-year">${year}</div>` : ''}
          </div>`;
        item.addEventListener('click', () => {
          hideDropdown();
          openMovie(m.id, m.title, m.poster_path ? `https://image.tmdb.org/t/p/w500${m.poster_path}` : '');
        });
        searchDropdown.appendChild(item);
      });
      searchDropdown.classList.add('visible');
    }
  } catch {
    searchResults.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><div class="empty-icon">⚠️</div><h3>Search failed</h3></div>`;
  }
}

if (searchInput) {
  searchInput.addEventListener('input', () => {
    const q = searchInput.value.trim();
    clearTimeout(searchTimeout);
    if (!q) {
      hideDropdown();
      searchSection && searchSection.classList.add('hidden');
      homeSection   && homeSection.classList.remove('hidden');
      return;
    }
    searchTimeout = setTimeout(() => doSearch(q), 320);
  });

  document.addEventListener('click', (e) => {
    if (!searchInput.contains(e.target) && !searchDropdown?.contains(e.target)) hideDropdown();
  });
}

/* ── Category Tabs ────────────────────────────────────────── */
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const cat = btn.dataset.category;
    if (searchInput) { searchInput.value = ''; hideDropdown(); }
    searchSection && searchSection.classList.add('hidden');
    homeSection   && homeSection.classList.remove('hidden');
    loadHomeFeed(cat);
  });
});

/* ── Open Movie ───────────────────────────────────────────── */
async function openMovie(tmdbId, title, posterUrl) {
  currentMovieId = tmdbId;

  // Record history (fire-and-forget — don't block UI)
  if (isLoggedIn()) {
    fetch(`${API}/history`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ tmdb_id: tmdbId, title, poster_url: posterUrl || null })
    }).catch(() => {});  // silent fail
  }

  // Scroll to detail section and show it
  const panel = document.getElementById('detail-panel');
  const homeGrid = document.getElementById('home-grid');
  if (panel) {
    panel.classList.remove('visible');
    panel.innerHTML = `<div style="padding:3rem;text-align:center;color:var(--text-muted)">
      <div style="font-size:2rem;margin-bottom:1rem">⏳</div>Loading details…</div>`;
    panel.classList.add('visible');
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  try {
    // Fetch movie details
    const res  = await fetch(`${API}/movie/id/${tmdbId}`);
    if (!res.ok) throw new Error('Movie not found');
    const movie = await res.json();

    // Fetch recommendations — try bundle first, fallback to genre-only
    let recs = null;
    try {
      const recsRes = await fetch(`${API}/movie/search?query=${encodeURIComponent(title || movie.title)}&tfidf_top_n=12&genre_limit=12`);
      if (recsRes.ok) {
        recs = await recsRes.json();
      } else {
        // Bundle failed — fetch genre recs separately as fallback
        const genreRes = await fetch(`${API}/recommend/genre?tmdb_id=${tmdbId}&limit=18`);
        if (genreRes.ok) {
          const genreData = await genreRes.json();
          recs = { tfidf_recommendations: [], genre_recommendations: genreData, _fallback: true };
        }
      }
    } catch {
      // Network error on recs — still show detail panel, just without recs
      recs = null;
    }

    renderDetailPanel(movie, recs, panel);
  } catch (err) {
    if (panel) panel.innerHTML = `<div style="padding:2rem;color:var(--danger)">❌ Failed to load movie details.</div>`;
  }
}

/* ── Detail Panel Renderer ────────────────────────────────── */
function renderDetailPanel(movie, recs, panel) {
  if (!panel) return;

  const genres = (movie.genres || []).map(g => `<span class="genre-tag">${g.name}</span>`).join('');
  const year   = (movie.release_date || '').slice(0, 4);

  let html = `
    <button class="back-btn" id="detail-back">← Back</button>
    ${movie.backdrop_url
      ? `<img class="detail-backdrop" src="${movie.backdrop_url}" alt="${movie.title}">`
      : ''}
    <div class="detail-layout">
      <div>
        ${movie.poster_url
          ? `<img class="detail-poster" src="${movie.poster_url}" alt="${movie.title}">`
          : `<div class="movie-poster-placeholder">🎬</div>`}
      </div>
      <div class="detail-info">
        <h1>${movie.title}</h1>
        <div class="genre-tags">${genres}</div>
        <div class="detail-meta-row">
          ${year ? `<span>📅 ${year}</span>` : ''}
        </div>
        <p class="overview-text">${movie.overview || 'No overview available.'}</p>
      </div>
    </div>
    <div class="divider"></div>`;

  // TF-IDF Recommendations
  if (recs && recs.tfidf_recommendations && recs.tfidf_recommendations.length) {
    const tfidfCards = recs.tfidf_recommendations
      .filter(x => x.tmdb && x.tmdb.tmdb_id)
      .map(x => ({ tmdb_id: x.tmdb.tmdb_id, title: x.tmdb.title || x.title, poster_url: x.tmdb.poster_url, vote_average: x.tmdb.vote_average, release_date: x.tmdb.release_date }));

    if (tfidfCards.length) {
      html += `<div class="section-title">🔎 Similar Movies (TF-IDF)</div>
               <div class="movie-grid" id="rec-tfidf"></div>
               <div class="divider"></div>`;
    }
  }

  // Genre Recommendations
  if (recs && recs.genre_recommendations && recs.genre_recommendations.length) {
    html += `<div class="section-title">🎭 More Like This (Genre)</div>
             <div class="movie-grid" id="rec-genre"></div>`;
  }

  panel.innerHTML = html;

  // Back button
  document.getElementById('detail-back')?.addEventListener('click', () => {
    panel.classList.remove('visible');
    panel.innerHTML = '';
    currentMovieId = null;
    document.getElementById('home-section')?.scrollIntoView({ behavior: 'smooth' });
  });

  // Populate rec grids
  if (recs) {
    const tfidfCards = (recs.tfidf_recommendations || [])
      .filter(x => x.tmdb && x.tmdb.tmdb_id)
      .map(x => ({ tmdb_id: x.tmdb.tmdb_id, title: x.tmdb.title || x.title, poster_url: x.tmdb.poster_url, vote_average: x.tmdb.vote_average, release_date: x.tmdb.release_date }));
    renderGrid(tfidfCards, 'rec-tfidf');
    renderGrid(recs.genre_recommendations || [], 'rec-genre');
  }
}

/* ── Init ─────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {
  loadHomeFeed('trending');
});
