/* ============================================================
   WatchWise — History Page JS
   ============================================================ */

const API = '';

function getToken()   { return localStorage.getItem('ww_token'); }
function isLoggedIn() { return !!getToken(); }

function authHeaders() {
  return {
    'Authorization': `Bearer ${getToken()}`,
    'Content-Type':  'application/json'
  };
}

/* ── Guard ────────────────────────────────────────────────── */
if (!isLoggedIn()) {
  window.location.href = '/login';
}

/* ── Logout button ────────────────────────────────────────── */
const logoutBtn = document.getElementById('nav-logout');
if (logoutBtn) {
  logoutBtn.addEventListener('click', () => {
    localStorage.removeItem('ww_token');
    localStorage.removeItem('ww_user');
    window.location.href = '/login';
  });
}

/* ── Navbar ───────────────────────────────────────────────── */
function updateNavbar() {
  let user;
  try { user = JSON.parse(localStorage.getItem('ww_user')); } catch {}
  const navGuest    = document.getElementById('nav-guest');
  const navLoggedIn = document.getElementById('nav-loggedin');
  const navUsername = document.getElementById('nav-username');
  if (user && isLoggedIn()) {
    if (navGuest)    navGuest.style.display    = 'none';
    if (navLoggedIn) navLoggedIn.style.display = 'flex';
    if (navUsername) navUsername.textContent   = user.username || user.email;
  }
}
updateNavbar();

/* ── Format date ──────────────────────────────────────────── */
function formatDate(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  return d.toLocaleDateString('en-US', { weekday:'short', year:'numeric', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' });
}

function dayGroup(isoStr) {
  if (!isoStr) return 'Unknown';
  const d    = new Date(isoStr);
  const now  = new Date();
  const diff = Math.floor((now - d) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7)  return `${diff} days ago`;
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

/* ── Render Skeletons ─────────────────────────────────────── */
function renderSkeletons() {
  const grid = document.getElementById('history-grid');
  if (!grid) return;
  grid.innerHTML = '';
  for (let i = 0; i < 6; i++) {
    grid.innerHTML += `
      <div class="history-skeleton">
        <div class="history-skeleton-thumb"></div>
        <div class="history-skeleton-body">
          <div class="sk-line sk-title"></div>
          <div class="sk-line sk-genre"></div>
          <div class="sk-line sk-date"></div>
        </div>
      </div>`;
  }
}

/* ── Build History Card ───────────────────────────────────── */
function buildHistoryCard(entry) {
  const genres = (entry.genres || []).map(g => `<span class="history-genre-tag">${g}</span>`).join('');
  const imgEl  = entry.poster_url
    ? `<img class="history-thumb" src="${entry.poster_url}" alt="${entry.title}" loading="lazy">`
    : `<div class="history-thumb-placeholder">🎬</div>`;

  const card = document.createElement('div');
  card.className  = 'history-card';
  card.dataset.id = entry.tmdb_id;

  card.innerHTML = `
    ${imgEl}
    <div class="history-card-body">
      <div class="history-card-top">
        <div class="history-card-title">${entry.title}</div>
        ${genres ? `<div class="history-card-genres">${genres}</div>` : ''}
        <div class="history-card-date">🕐 ${formatDate(entry.opened_at)}</div>
      </div>
      <div class="history-card-actions">
        <a href="/?open=${entry.tmdb_id}" class="btn-history-open">▶ Open Again</a>
        <button class="btn-history-remove" data-id="${entry.tmdb_id}" title="Remove">🗑</button>
      </div>
    </div>`;

  // Remove button
  card.querySelector('.btn-history-remove').addEventListener('click', () => removeEntry(entry.tmdb_id, card));

  return card;
}

/* ── Group by date ────────────────────────────────────────── */
function groupByDate(entries) {
  const groups = {};
  entries.forEach(e => {
    const label = dayGroup(e.opened_at);
    if (!groups[label]) groups[label] = [];
    groups[label].push(e);
  });
  return groups;
}

/* ── Render History ───────────────────────────────────────── */
let allEntries = [];

function renderHistory(entries) {
  const grid = document.getElementById('history-grid');
  if (!grid) return;
  grid.innerHTML = '';

  // Update stats
  const totalEl = document.getElementById('stat-total');
  if (totalEl) totalEl.textContent = entries.length;

  const countBadge = document.getElementById('history-count');
  if (countBadge) countBadge.textContent = entries.length;

  if (!entries.length) {
    grid.innerHTML = `
      <div class="history-empty" style="grid-column:1/-1">
        <span class="history-empty-icon">📽️</span>
        <h2>No history yet</h2>
        <p>Click "Open" on any movie to start building your watch history.</p>
        <a href="/" class="btn btn-primary">🎬 Explore Movies</a>
      </div>`;
    return;
  }

  const groups = groupByDate(entries);
  Object.entries(groups).forEach(([label, group]) => {
    const groupEl = document.createElement('div');
    groupEl.className = 'history-date-group';
    groupEl.style.gridColumn = '1 / -1';
    groupEl.innerHTML = `<div class="date-group-label">${label} (${group.length})</div>`;

    const innerGrid = document.createElement('div');
    innerGrid.className = 'history-grid';
    innerGrid.style.marginBottom = '0';
    group.forEach(e => innerGrid.appendChild(buildHistoryCard(e)));

    groupEl.appendChild(innerGrid);
    grid.appendChild(groupEl);
  });
}

/* ── Remove Entry ─────────────────────────────────────────── */
async function removeEntry(tmdbId, cardEl) {
  cardEl.classList.add('removing');

  try {
    const res = await fetch(`${API}/history/${tmdbId}`, {
      method: 'DELETE',
      headers: authHeaders()
    });

    if (res.ok) {
      setTimeout(() => {
        allEntries = allEntries.filter(e => e.tmdb_id !== tmdbId);
        renderHistory(applyFilter(allEntries));
      }, 400);
      showToast('Removed from history', 'success');
    } else {
      cardEl.classList.remove('removing');
      showToast('Failed to remove', 'error');
    }
  } catch {
    cardEl.classList.remove('removing');
    showToast('Network error', 'error');
  }
}

/* ── Filter ───────────────────────────────────────────────── */
function applyFilter(entries) {
  const q = (document.getElementById('history-search')?.value || '').trim().toLowerCase();
  if (!q) return entries;
  return entries.filter(e => e.title.toLowerCase().includes(q));
}

const historySearch = document.getElementById('history-search');
if (historySearch) {
  historySearch.addEventListener('input', () => {
    renderHistory(applyFilter(allEntries));
  });
}

/* ── Clear All ────────────────────────────────────────────── */
const clearAllBtn = document.getElementById('btn-clear-all');
if (clearAllBtn) {
  clearAllBtn.addEventListener('click', async () => {
    if (!confirm('Clear all history? This cannot be undone.')) return;
    try {
      const res = await fetch(`${API}/history/clear`, {
        method: 'DELETE',
        headers: authHeaders()
      });
      if (res.ok) {
        allEntries = [];
        renderHistory([]);
        showToast('History cleared', 'success');
      }
    } catch {
      showToast('Failed to clear history', 'error');
    }
  });
}

/* ── Toast ────────────────────────────────────────────────── */
function showToast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  const icons = { success: '✅', error: '❌', info: '📋' };
  toast.innerHTML = `<span>${icons[type]}</span><span>${msg}</span>`;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

/* ── Fetch History from API ───────────────────────────────── */
async function loadHistory() {
  renderSkeletons();

  try {
    const res = await fetch(`${API}/history`, { headers: authHeaders() });

    if (res.status === 401) {
      localStorage.removeItem('ww_token');
      window.location.href = '/login';
      return;
    }

    const data = await res.json();
    allEntries  = data || [];
    renderHistory(allEntries);
  } catch (err) {
    const grid = document.getElementById('history-grid');
    if (grid) {
      grid.innerHTML = `<div class="history-empty" style="grid-column:1/-1">
        <span class="history-empty-icon">⚠️</span>
        <h2>Failed to load history</h2>
        <p>Check your connection and try again.</p>
        <button class="btn btn-primary" onclick="loadHistory()">Retry</button>
      </div>`;
    }
  }
}

/* ── Init ─────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', loadHistory);
