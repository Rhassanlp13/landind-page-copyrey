/* =====================================================================
   CopyRey — script.js  (VERSIÓN FINAL LISTA PARA USAR)
   ---------------------------------------------------------------------
   ✅ Supabase URL y anon key configuradas
   ✅ WhatsApp configurado: 5351271278
   ✅ TMDB opcional: si no pones API key, usa sinopsis/imagen manuales
   ✅ Soporta imagen manual con columna `imagen_url` en Supabase
   ===================================================================== */

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm';

/* ---------- CONFIGURACIÓN ---------- */
const SUPABASE_URL      = 'https://zkufwcfvqikejjqbcdko.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InprdWZ3Y2Z2cWlrZWpqcWJjZGtvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg2NTM3MDgsImV4cCI6MjExNDIyOTcwOH0.ohRHQXAuC7vg5bpxyiB8rcFFiIDyScC27cG007A-b0M';

const WHATSAPP_NUMBER   = '5351271278'; // ✅ Tu número (sin +, sin espacios)

/* TMDB (opcional): si lo dejas así, no se usa la API y todo sale de Supabase */
const TMDB_API_KEY      = 'TU_TMDB_API_KEY';
const TMDB_IMG_BASE     = 'https://image.tmdb.org/t/p/w500';

const DEFAULT_MSG = 'Hola CopyRey, quiero información sobre el catálogo y precios';

const TMDB_ENABLED = Boolean(TMDB_API_KEY) && !TMDB_API_KEY.startsWith('TU_');

/* ---------- CLIENTE SUPABASE ---------- */
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/* ---------- DOM ---------- */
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
   TMDB (opcional: solo completa lo que falte en Supabase)
   ===================================================================== */
async function tmdbFetch(path) {
  const url = `https://api.themoviedb.org/3${path}?api_key=${TMDB_API_KEY}&language=es-ES`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`TMDB ${res.status}`);
  return res.json();
}

async function enrichFromTmdb(item) {
  if (!TMDB_ENABLED) return item;

  const haveSynopsis = Boolean(item.sinopsis && String(item.sinopsis).trim());
  const havePoster   = Boolean(item.imagen_url || item.poster_path);
  if (haveSynopsis && havePoster) return item;

  try {
    const isMovie  = item.tipo === 'Pelicula';
    const endpoint = isMovie ? 'movie' : 'tv';
    let data;

    if (item.tmdb_id) {
      data = await tmdbFetch(`/${endpoint}/${item.tmdb_id}`);
    } else {
      const yearParam = isMovie
        ? `year=${item.anio}`
        : `first_air_date_year=${item.anio}`;
      const search = await tmdbFetch(
        `/search/${endpoint}?query=${encodeURIComponent(item.titulo)}&${yearParam}`
      );
      const first = search.results && search.results[0];
      if (!first) return item;
      data = await tmdbFetch(`/${endpoint}/${first.id}`);
    }

    return {
      ...item,
      sinopsis:    haveSynopsis ? item.sinopsis    : (data.overview    || ''),
      poster_path: item.poster_path || data.poster_path || null,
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
   Prioridad:
     1. imagen_url (URL completa manual desde Supabase)
     2. poster_path (si ya es URL completa, se usa tal cual; si no, TMDB)
     3. null → degradado + emoji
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