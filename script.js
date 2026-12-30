/* =====================================================================
   CopyRey — script.js
   Detecta automáticamente si un título es Película, Novela o Serie
   usando TMDB y lo coloca en la sección correcta en la web pública.
   ===================================================================== */

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, WHATSAPP_NUMBER, TMDB_READ_TOKEN } from './config.js';

const DEFAULT_MSG   = 'Hola CopyRey, quiero información sobre el catálogo y precios';
const TMDB_IMG_BASE = 'https://image.tmdb.org/t/p/w500';
const TMDB_ENABLED  = Boolean(TMDB_READ_TOKEN) && !TMDB_READ_TOKEN.startsWith('PEGA_');

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const $  = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const navbar      = $('#navbar');
const hamburger   = $('#hamburger');
const navLinks    = $('#navLinks');
const gridPelis   = $('#gridPeliculas');
const gridNovelas = $('#gridNovelas');
const gridSeries  = $('#gridSeries');


/* =====================================================================
   HELPERS
   ===================================================================== */
function waLink(message = DEFAULT_MSG) {
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

function escapeHTML(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseGeneros(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(g => String(g).trim()).filter(Boolean);
  return String(raw).split(/[,|]/).map(g => g.trim()).filter(Boolean);
}

function normTxt(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}


/* =====================================================================
   NAVBAR
   ===================================================================== */
function initNavbar() {
  window.addEventListener('scroll', () => {
    navbar.classList.toggle('scrolled', window.scrollY > 12);
  }, { passive: true });

  hamburger.addEventListener('click', () => {
    const isOpen = navLinks.classList.toggle('open');
    hamburger.classList.toggle('active', isOpen);
    hamburger.setAttribute('aria-expanded', String(isOpen));
    hamburger.setAttribute('aria-label', isOpen ? 'Cerrar menú' : 'Abrir menú');
  });

  navLinks.addEventListener('click', (e) => {
    if (e.target.tagName === 'A') closeMobileMenu();
  });

  document.addEventListener('click', (e) => {
    if (!navLinks.classList.contains('open')) return;
    if (e.target.closest('#navbar')) return;
    closeMobileMenu();
  });
}

function closeMobileMenu() {
  navLinks.classList.remove('open');
  hamburger.classList.remove('active');
  hamburger.setAttribute('aria-expanded', 'false');
  hamburger.setAttribute('aria-label', 'Abrir menú');
}


/* =====================================================================
   TMDB — Detectar tipo (Pelicula / Novela / Serie)
   ===================================================================== */
function detectarTipoTmdb(mediaType, details) {
  if (mediaType === 'movie') return 'Pelicula';

  const genreIds   = (details.genres || []).map(g => g.id);
  const lang       = (details.original_language || '').toLowerCase();
  const countries  = (details.origin_country || []).map(c => c.toUpperCase());
  const nameText   = ((details.name || '') + ' ' + (details.original_name || '')).toLowerCase();
  const overview   = (details.overview || '').toLowerCase();

  // Soap / Telenovela
  if (genreIds.includes(10766)) return 'Novela';

  // K-Drama, Turca, Latina/Española
  const soapLangs = ['ko', 'tr', 'es', 'pt', 'th', 'zh', 'ja'];
  const soapCountries = ['KR', 'TR', 'MX', 'CO', 'AR', 'CL', 'PE', 'VE', 'ES', 'PT', 'BR', 'TH', 'CN', 'TW', 'PH'];
  const hasDramaRomance = genreIds.includes(18) || genreIds.includes(10749);

  if (soapLangs.includes(lang) && hasDramaRomance && countries.some(c => soapCountries.includes(c))) {
    const excluir = genreIds.includes(16) || genreIds.includes(10759) || genreIds.includes(10765) || genreIds.includes(9648);
    if (!excluir) return 'Novela';
  }

  if (/(telenovela|novela|k-drama|kdrama|turca|drama turco|drama coreano)/.test(nameText + ' ' + overview)) {
    return 'Novela';
  }

  return 'Serie';
}

async function tmdbFetch(path, token) {
  const res = await fetch(`https://api.themoviedb.org/3${path}?language=es-ES`, {
    headers: {
      Authorization: `Bearer ${token}`,
      accept: 'application/json'
    }
  });
  if (!res.ok) throw new Error(`TMDB ${res.status}`);
  return res.json();
}

async function enrichFromTmdb(item) {
  if (!TMDB_ENABLED) return item;

  const haveSynopsis = Boolean(item.sinopsis && String(item.sinopsis).trim());
  const havePoster   = Boolean(item.imagen_url || item.poster_path);

  // Si ya tiene todo y tmdb_id, podemos aun así verificar tipo solo si se desea;
  // aquí consultamos TMDB si falta sinopsis, póster o tmdb_id.
  if (haveSynopsis && havePoster && item.tmdb_id) {
    return item;
  }

  try {
    let mediaType = item.tipo === 'Pelicula' ? 'movie' : 'tv';
    let data = null;

    if (item.tmdb_id) {
      // Intentar primero con el tipo actual; si falla, probar el otro
      try {
        data = await tmdbFetch(`/${mediaType}/${item.tmdb_id}`, TMDB_READ_TOKEN);
      } catch (_) {
        mediaType = mediaType === 'movie' ? 'tv' : 'movie';
        data = await tmdbFetch(`/${mediaType}/${item.tmdb_id}`, TMDB_READ_TOKEN);
      }
    } else {
      // Buscar en movie y tv a la vez y elegir la mejor coincidencia
      const q = encodeURIComponent(item.titulo);
      const anio = item.anio ? `&year=${item.anio}` : '';
      const anioTv = item.anio ? `&first_air_date_year=${item.anio}` : '';

      const headers = { Authorization: `Bearer ${TMDB_READ_TOKEN}`, accept: 'application/json' };

      const [movieRes, tvRes] = await Promise.all([
        fetch(`https://api.themoviedb.org/3/search/movie?language=es-ES&query=${q}${anio}`, { headers })
          .then(r => r.ok ? r.json() : { results: [] }).catch(() => ({ results: [] })),
        fetch(`https://api.themoviedb.org/3/search/tv?language=es-ES&query=${q}${anioTv}`, { headers })
          .then(r => r.ok ? r.json() : { results: [] }).catch(() => ({ results: [] }))
      ]);

      const candidates = [];
      (movieRes.results || []).slice(0, 4).forEach(it => candidates.push({ media_type: 'movie', item: it }));
      (tvRes.results || []).slice(0, 4).forEach(it => candidates.push({ media_type: 'tv', item: it }));

      if (!candidates.length) return item;

      const qNorm = normTxt(item.titulo);
      let best = null, bestScore = -1;

      for (const c of candidates) {
        const it = c.item;
        const t1 = normTxt(it.title || it.name || '');
        const t2 = normTxt(it.original_title || it.original_name || '');
        let score = 0;
        if (t1 === qNorm || t2 === qNorm) score += 10;
        else if (t1.includes(qNorm) || qNorm.includes(t1)) score += 5;

        const dateStr = it.release_date || it.first_air_date || '';
        const itYear = parseInt(dateStr.slice(0, 4), 10);
        if (item.anio && itYear === item.anio) score += 5;
        score += (it.popularity || 0) * 0.01;

        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }

      if (!best) return item;
      mediaType = best.media_type;
      data = await tmdbFetch(`/${mediaType}/${best.item.id}`, TMDB_READ_TOKEN);
    }

    const tipoDetectado = detectarTipoTmdb(mediaType, data);

    return {
      ...item,
      tipo:        tipoDetectado,
      sinopsis:    haveSynopsis ? item.sinopsis    : (data.overview    || ''),
      poster_path: item.poster_path || data.poster_path || null,
      tmdb_id:     item.tmdb_id || data.id || null
    };
  } catch (err) {
    console.warn(`TMDB falló para "${item.titulo}":`, err);
    return item;
  }
}


/* =====================================================================
   CARGA DE PRODUCTOS DESDE SUPABASE
   ===================================================================== */
async function loadProductos() {
  const { data, error } = await supabase
    .from('productos')
    .select('*')
    .order('created_at', { ascending: false })
    .order('titulo', { ascending: true });

  if (error) throw error;
  return data || [];
}


/* =====================================================================
   RESOLVER URL DE IMAGEN
   ===================================================================== */
function resolvePoster(item) {
  if (item.imagen_url && String(item.imagen_url).trim()) {
    return String(item.imagen_url).trim();
  }
  if (item.poster_path && String(item.poster_path).trim()) {
    const p = String(item.poster_path).trim();
    return p.startsWith('http') ? p : `${TMDB_IMG_BASE}${p}`;
  }
  return null;
}


/* =====================================================================
   RENDER DE TARJETAS
   ===================================================================== */
function cardHTML(item) {
  const titulo  = escapeHTML(item.titulo || 'Sin título');
  const anio    = item.anio || '';
  const calidad = escapeHTML(item.calidad || '1080p');
  const audio   = escapeHTML(item.audio   || 'Dual A');
  const emoji   = escapeHTML(item.emoji   || '🎬');
  const color1  = item.color1 || '#2b1055';
  const color2  = item.color2 || '#0b0d12';

  const generos = parseGeneros(item.generos);

  const synopsis = (item.sinopsis && String(item.sinopsis).trim())
    ? escapeHTML(item.sinopsis)
    : 'Sin sinopsis disponible.';

  const posterUrl = resolvePoster(item);
  const hasPoster = Boolean(posterUrl);

  const posterHTML = hasPoster
    ? `<img class="poster-img"
            src="${escapeHTML(posterUrl)}"
            alt="Póster de ${titulo}"
            loading="lazy"
            onerror="this.style.display='none';this.parentElement.classList.remove('has-img')">`
    : '';

  return `
    <article class="card">
      <div class="poster ${hasPoster ? 'has-img' : ''}"
           style="--p1:${color1};--p2:${color2}">
        ${posterHTML}
        <span class="badge badge-quality">${calidad}</span>
        <span class="badge badge-audio">${audio}</span>
        <span class="poster-emoji">${emoji}</span>
      </div>
      <div class="card-body">
        <h3 class="card-title">${titulo} <span class="yr">[${anio}]</span></h3>
        <div class="tags">
          ${generos.map(g => `<span class="tag">${escapeHTML(g)}</span>`).join('')}
        </div>
        <p class="card-synopsis">${synopsis}</p>
      </div>
    </article>
  `;
}

function renderGrid(container, items, emptyMsg) {
  if (!items.length) {
    container.innerHTML = `<p class="grid-empty">${emptyMsg}</p>`;
    return;
  }
  container.innerHTML = items.map(cardHTML).join('');
}


/* =====================================================================
   CARGA + RENDER COMPLETO
   ===================================================================== */
async function renderAll() {
  [gridPelis, gridNovelas, gridSeries].forEach(g => {
    g.innerHTML = '<p class="grid-empty">Cargando catálogo...</p>';
  });

  let productos;
  try {
    productos = await loadProductos();
  } catch (err) {
    console.error('Error cargando productos:', err);
    [gridPelis, gridNovelas, gridSeries].forEach(g => {
      g.innerHTML = '<p class="grid-empty grid-error">No se pudo cargar el catálogo. Escríbenos por WhatsApp.</p>';
    });
    return;
  }

  const enriched = await Promise.all(productos.map(enrichFromTmdb));

  const pelis   = enriched.filter(i => i.tipo === 'Pelicula');
  const novelas = enriched.filter(i => i.tipo === 'Novela');
  const series  = enriched.filter(i => i.tipo === 'Serie');

  renderGrid(gridPelis,   pelis,   'Aún no hay películas agregadas.');
  renderGrid(gridNovelas, novelas, 'Aún no hay novelas agregadas.');
  renderGrid(gridSeries,  series,  'Aún no hay series agregadas.');
}


/* =====================================================================
   ENLACES DE WHATSAPP
   ===================================================================== */
function initWaLinks() {
  $$('[data-wa-link]').forEach(el => {
    const msg = el.dataset.waMsg || DEFAULT_MSG;
    el.href = waLink(msg);
  });
}


/* =====================================================================
   INIT
   ===================================================================== */
$('#currentYear').textContent = new Date().getFullYear();

initNavbar();
initWaLinks();
renderAll();