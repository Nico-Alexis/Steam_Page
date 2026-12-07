/*==================================================
  STEAM CLONE - FRONTEND CONECTADO A API + POSTGRESQL
  Archivo: scripts/app.js
==================================================*/

const API_BASE_URL = '/api';
const CHEAPSHARK_FALLBACK_URL = 'https://www.cheapshark.com/api/1.0/deals?storeID=1&pageSize=24&sortBy=Metacritic';
const STEAM_CDN = 'https://cdn.cloudflare.steamstatic.com/steam/apps';

const STORAGE_KEYS = {
    USER: 'steam_current_user',
    USERS_DB: 'steam_users_db',
    CART: 'steam_cart',
    WISHLIST: 'steam_wishlist',
    LIBRARY: 'steam_library'
};

document.addEventListener('DOMContentLoaded', () => {
    initAuthUI();
    initCartCounter();
    initRegisterForm();
    initLoginForm();
    initIndexPage();
    initStorePage();
    initGameDetailsPage();
    initCartPage();
    initLibraryPage();
    initProfilePage();
    initCommunityPage();
});

// ==================================================
// UTILIDADES DE SESIÓN, CARRITO Y DATOS DE API
// ==================================================

function getCurrentUser() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.USER)); } catch { return null; }
}

function setCurrentUser(user) {
    if (user) localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
    else localStorage.removeItem(STORAGE_KEYS.USER);
}

function getCart() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.CART)) || []; } catch { return []; }
}

function saveCart(items) {
    localStorage.setItem(STORAGE_KEYS.CART, JSON.stringify(items));
    updateCartCounter(items.length);
}

function updateCartCounter(count) {
    document.querySelectorAll('[data-cart-count]').forEach(el => (el.textContent = count));
}

function initCartCounter() {
    updateCartCounter(getCart().length);
}

function getDetailsUrl(gameId) {
    const inPagesFolder = window.location.pathname.includes('/pages/');
    return inPagesFolder
        ? `game-details.html?id=${encodeURIComponent(gameId)}`
        : `pages/game-details.html?id=${encodeURIComponent(gameId)}`;
}

function crearImagenFallback() {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="215" viewBox="0 0 460 215">
        <rect width="460" height="215" fill="#2A475E"/>
        <text x="230" y="108" fill="#C7D5E0" font-family="Arial,sans-serif" font-size="20" text-anchor="middle">Steam Game</text>
    </svg>`;
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

async function fetchGamesFromAPI(params = {}) {
    const query = new URLSearchParams(params).toString();
    try {
        const res = await fetch(`${API_BASE_URL}/juegos${query ? `?${query}` : ''}`);
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data) && data.length > 0) return data;
        }
    } catch { /* respaldo directo a CheapShark si el server aún no corre */ }

    const csRes = await fetch(CHEAPSHARK_FALLBACK_URL);
    const deals = await csRes.json();
    return deals.map((d, idx) => {
        const base = parseFloat(d.normalPrice) || 19.99;
        const final = parseFloat(d.salePrice) || base;
        const desc = base > 0 ? Math.max(0, Math.round((1 - final / base) * 100)) : 0;
        return {
            id: d.steamAppID || String(idx + 1),
            steam_app_id: d.steamAppID,
            titulo: d.title,
            precio_base: base,
            descuento: desc,
            precio_final: final,
            imagen_url: d.steamAppID ? `${STEAM_CDN}/${d.steamAppID}/header.jpg` : d.thumb,
            descripcion: `Metacritic: ${d.metacriticScore || 'N/A'}/100 - ${d.steamRatingText || 'Reseñas positivas'}`,
            categorias: ['Acción', 'Aventura']
        };
    });
}

function addGameToCart(game) {
    const cart = getCart();
    if (cart.some(item => String(item.id) === String(game.id))) {
        return false;
    }
    cart.push({
        id: String(game.id),
        title: game.titulo,
        price: Number(game.precio_final),
        oldPrice: game.descuento > 0 ? Number(game.precio_base) : null,
        discount: Number(game.descuento) || 0,
        image: game.imagen_url,
        tags: game.categorias || ['Acción']
    });
    saveCart(cart);
    return true;
}

function renderGameCard(game, extraClass = '') {
    const isOffer = game.descuento > 0;
    const article = document.createElement('article');
    article.className = `game-card ${extraClass || (isOffer ? 'game-card--offer' : 'game-card--catalog')}`;
    article.dataset.gameId = game.id;
    article.dataset.price = game.precio_final;

    const tagsHtml = (game.categorias || ['Acción'])
        .slice(0, 2)
        .map(tag => `<span class="game-card__tag">${tag}</span>`)
        .join('');

    const priceHtml = isOffer
        ? `<span class="game-card__discount">-${game.descuento}%</span>
           <span class="game-card__prices">
               <span class="game-card__price-old">$${Number(game.precio_base).toFixed(2)}</span>
               <span class="game-card__price-current">$${Number(game.precio_final).toFixed(2)}</span>
           </span>`
        : `<span class="game-card__price">${Number(game.precio_final) === 0 ? 'Gratis' : `$${Number(game.precio_final).toFixed(2)}`}</span>`;

    article.innerHTML = `
        <a href="${getDetailsUrl(game.id)}" class="game-card__link">
            <div class="game-card__image-container">
                <img src="${game.imagen_url}" alt="${game.titulo}" class="game-card__image" loading="lazy">
            </div>
            <div class="game-card__content">
                <h3 class="game-card__title"></h3>
                <div class="game-card__tags">${tagsHtml}</div>
                <div class="game-card__footer">${priceHtml}</div>
            </div>
        </a>
        <div style="padding: 0 12px 12px;">
            <button type="button" class="button button--secondary button--full" data-quick-add>
                Agregar al carrito
            </button>
        </div>
    `;

    article.querySelector('.game-card__title').textContent = game.titulo;
    const img = article.querySelector('.game-card__image');
    img.addEventListener('error', () => (img.src = crearImagenFallback()), { once: true });

    const btn = article.querySelector('[data-quick-add]');
    btn.addEventListener('click', (e) => {
        e.preventDefault();
        const added = addGameToCart(game);
        btn.textContent = added ? 'Agregado ✓' : 'Ya en el carrito';
    });

    return article;
}

// ==================================================
// 1. INICIO (index.html) - HERO, CARRUSEL Y OFERTAS DESDE API
// ==================================================

async function initIndexPage() {
    const homeMain = document.querySelector('main.home');
    if (!homeMain) return;

    const games = await fetchGamesFromAPI();
    if (!games.length) return;

    const featured = games[0];
    const heroImg = homeMain.querySelector('.hero__image');
    const heroTitle = homeMain.querySelector('.hero__title');
    const heroSubtitle = homeMain.querySelector('.hero__subtitle');
    const heroDesc = homeMain.querySelector('.hero__description');
    const heroFacts = homeMain.querySelectorAll('.hero__fact');
    const heroDetailsLink = homeMain.querySelector('.hero__actions a.button');
    const heroAddBtn = homeMain.querySelector('.hero__actions [data-action="add-to-cart"]');
    const heroPrice = homeMain.querySelector('.hero__price');

    if (heroImg) {
        heroImg.src = featured.imagen_url;
        heroImg.addEventListener('error', () => (heroImg.src = crearImagenFallback()), { once: true });
    }
    if (heroTitle) heroTitle.textContent = featured.titulo;
    if (heroSubtitle) heroSubtitle.textContent = (featured.categorias || ['Acción', 'Aventura']).join(' • ');
    if (heroDesc) heroDesc.textContent = featured.descripcion;
    if (heroFacts.length >= 3) {
        heroFacts[0].textContent = 'Catálogo oficial Steam';
        heroFacts[1].textContent = featured.descuento > 0 ? `Oferta: -${featured.descuento}%` : 'Disponible ahora';
        heroFacts[2].textContent = 'Descarga digital';
    }
    if (heroDetailsLink) heroDetailsLink.href = getDetailsUrl(featured.id);
    if (heroPrice) {
        heroPrice.textContent = Number(featured.precio_final) === 0
            ? 'Gratis'
            : `$${Number(featured.precio_final).toFixed(2)}`;
    }
    if (heroAddBtn) {
        heroAddBtn.dataset.gameId = featured.id;
        heroAddBtn.addEventListener('click', () => {
            const added = addGameToCart(featured);
            heroAddBtn.textContent = added ? 'Agregado al carrito ✓' : 'Ya está en tu carrito';
        });
    }

    const group1 = homeMain.querySelector('[data-carousel-group="1"]');
    const group2 = homeMain.querySelector('[data-carousel-group="2"]');
    if (group1 && games.slice(1, 5).length > 0) {
        group1.replaceChildren(...games.slice(1, 5).map(g => renderGameCard(g, 'game-card--featured')));
    }
    if (group2 && games.slice(5, 9).length > 0) {
        group2.replaceChildren(...games.slice(5, 9).map(g => renderGameCard(g, 'game-card--featured')));
    }

    const carousel = homeMain.querySelector('[data-carousel]');
    const prevBtn = homeMain.querySelector('[data-carousel-prev]');
    const nextBtn = homeMain.querySelector('[data-carousel-next]');
    if (carousel && group1 && group2 && prevBtn && nextBtn) {
        const toggleSlide = () => {
            const current = carousel.dataset.carouselCurrent === '1' ? '2' : '1';
            carousel.dataset.carouselCurrent = current;
            group1.hidden = current !== '1';
            group2.hidden = current !== '2';
        };
        prevBtn.addEventListener('click', toggleSlide);
        nextBtn.addEventListener('click', toggleSlide);
    }

    const offersGrid = homeMain.querySelector('.home__section--offers .home__grid');
    if (offersGrid) {
        const ofertas = games.filter(g => g.descuento > 0);
        const listaOfertas = (ofertas.length > 0 ? ofertas : games).slice(0, 8);
        offersGrid.replaceChildren(...listaOfertas.map(g => renderGameCard(g, 'game-card--offer')));
    }
}

// ==================================================
// 2. TIENDA (pages/store.html)
// ==================================================

async function initStorePage() {
    const storeMain = document.querySelector('main.store');
    if (!storeMain) return;

    const currentFilters = {
        q: '',
        genero: '',
        orden: 'popular',
        prices: [],    // ['free', 'under10', 'under30', 'under60']
        types: [],     // ['singleplayer', 'multiplayer', 'online']
        features: []   // ['controller', 'achievements', 'cloud']
    };

    const normalizeText = (str = '') =>
        String(str)
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');

    // Mapeo de los values del HTML a palabras clave que pueden venir en tu API/BD
    const TAG_KEYWORDS = {
        singleplayer: ['un jugador', 'singleplayer', 'single-player', 'solitario'],
        multiplayer: ['multijugador', 'multiplayer', 'cooperativo', 'co-op', 'pvp'],
        online: ['en linea', 'online', 'multijugador', 'mmo'],
        controller: ['mando', 'controller', 'gamepad', 'control'],
        achievements: ['logros', 'achievements'],
        cloud: ['nube', 'cloud', 'guardado en la nube']
    };

    function getMaxPriceForAPI() {
        if (!currentFilters.prices.length) return 10000;
        const limits = { free: 0, under10: 10, under30: 30, under60: 60 };
        return Math.max(...currentFilters.prices.map(p => limits[p] ?? 10000));
    }

    function matchesPrice(game) {
        if (!currentFilters.prices.length) return true;
        const price = Number(game.precio_final ?? 0);

        return currentFilters.prices.some(rule => {
            if (rule === 'free') return price === 0;
            if (rule === 'under10') return price < 10;
            if (rule === 'under30') return price < 30;
            if (rule === 'under60') return price < 60;
            return true;
        });
    }

    function matchesTags(game, selectedValues) {
        if (!selectedValues.length) return true;

        // Reúne texto de categorías, tipo, características o descripción que devuelva tu API
        const gameText = normalizeText([
            ...(Array.isArray(game.categorias) ? game.categorias : []),
            ...(Array.isArray(game.tipo) ? game.tipo : [game.tipo]),
            ...(Array.isArray(game.caracteristicas) ? game.caracteristicas : [game.caracteristicas]),
            game.descripcion || ''
        ].filter(Boolean).join(' '));

        return selectedValues.every(val => {
            const keywords = TAG_KEYWORDS[val] || [val];
            return keywords.some(kw => gameText.includes(normalizeText(kw)));
        });
    }

    function aplicarFiltrosYOrden(games) {
        let result = games.filter(game => {
            // Búsqueda por texto (respaldo si el API/CheapShark no filtró)
            if (currentFilters.q) {
                const q = normalizeText(currentFilters.q);
                const titulo = normalizeText(game.titulo);
                if (!titulo.includes(q)) return false;
            }

            // Categoría superior
            if (currentFilters.genero) {
                const generoNorm = normalizeText(currentFilters.genero);
                const cats = (game.categorias || []).map(normalizeText);
                if (cats.length > 0 && !cats.some(c => c.includes(generoNorm))) {
                    return false;
                }
            }

            // Checkboxes del sidebar
            if (!matchesPrice(game)) return false;
            if (!matchesTags(game, currentFilters.types)) return false;
            if (!matchesTags(game, currentFilters.features)) return false;

            return true;
        });

        // Ordenamiento acorde a los <option> de store.html
        if (currentFilters.orden === 'price-low') {
            result.sort((a, b) => Number(a.precio_final) - Number(b.precio_final));
        } else if (currentFilters.orden === 'price-high') {
            result.sort((a, b) => Number(b.precio_final) - Number(a.precio_final));
        } else if (currentFilters.orden === 'name') {
            result.sort((a, b) => String(a.titulo).localeCompare(String(b.titulo)));
        }

        return result;
    }

    async function cargarYRenderizarTienda() {
        const apiParams = {
            q: currentFilters.q,
            genero: currentFilters.genero,
            max: getMaxPriceForAPI(),
            orden: currentFilters.orden
        };

        const rawGames = await fetchGamesFromAPI(apiParams);
        const filteredGames = aplicarFiltrosYOrden(rawGames);

        const sections = Array.from(storeMain.querySelectorAll('.store__section'));
        if (!sections.length) return;

        const hasActiveFilter = Boolean(
            currentFilters.q ||
            currentFilters.genero ||
            currentFilters.prices.length ||
            currentFilters.types.length ||
            currentFilters.features.length
        );

        // Si hay filtros activos, mostramos todos los resultados en la primera sección y ocultamos las demás
        if (hasActiveFilter) {
            sections.forEach((section, index) => {
                const grid = section.querySelector('.store__grid');
                if (index === 0) {
                    section.hidden = false;
                    if (!filteredGames.length) {
                        grid.innerHTML = `
                            <p style="grid-column: 1 / -1; color: #8f98a0; padding: 16px 0;">
                                No se encontraron videojuegos que coincidan con los filtros seleccionados.
                            </p>
                        `;
                    } else {
                        grid.replaceChildren(...filteredGames.map(g => renderGameCard(g)));
                    }
                } else {
                    section.hidden = true;
                }
            });
            return;
        }

        // Vista normal sin filtros: repartir por secciones como antes
        const ofertas = filteredGames.filter(g => g.descuento > 0);
        sections.forEach((section, index) => {
            section.hidden = false;
            const grid = section.querySelector('.store__grid');
            if (!grid) return;

            const isOfferSection = section.id === 'ofertas-especiales';
            const sourceList = isOfferSection && ofertas.length > 0 ? ofertas : filteredGames;
            const start = isOfferSection ? 0 : (index * 3) % Math.max(1, sourceList.length);
            const slice = sourceList.slice(start, start + 6);
            grid.replaceChildren(...slice.map(g => renderGameCard(g)));
        });
    }

    // 1. Buscador
    const searchForm = storeMain.querySelector('.store__search');
    const searchInput = storeMain.querySelector('#store-search');
    if (searchForm && searchInput) {
        searchForm.addEventListener('submit', (e) => {
            e.preventDefault();
            currentFilters.q = searchInput.value.trim();
            cargarYRenderizarTienda();
        });
    }

    // 2. Categorías superiores
    const categoryLinks = storeMain.querySelectorAll('.store__category');
    const categoryMap = {
        all: '',
        action: 'Acción',
        adventure: 'Aventura',
        rpg: 'RPG',
        strategy: 'Estrategia',
        sports: 'Deportes',
        indie: 'Indie'
    };

    categoryLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            categoryLinks.forEach(l => l.classList.remove('store__category--active'));
            link.classList.add('store__category--active');
            currentFilters.genero = categoryMap[link.dataset.category] || '';
            cargarYRenderizarTienda();
        });
    });

    // 3. Ordenamiento
    const sortSelect = storeMain.querySelector('.store__sort');
    if (sortSelect) {
        sortSelect.addEventListener('change', () => {
            currentFilters.orden = sortSelect.value;
            cargarYRenderizarTienda();
        });
    }

    // 4. Checkboxes del sidebar (Precio, Tipo de juego y Características)
    const sidebar = storeMain.querySelector('.store__sidebar');
    if (sidebar) {
        sidebar.addEventListener('change', (e) => {
            if (e.target.type !== 'checkbox') return;

            currentFilters.prices = Array.from(
                sidebar.querySelectorAll('input[name="price"]:checked')
            ).map(cb => cb.value);

            currentFilters.types = Array.from(
                sidebar.querySelectorAll('input[name="type"]:checked')
            ).map(cb => cb.value);

            currentFilters.features = Array.from(
                sidebar.querySelectorAll('input[name="features"]:checked')
            ).map(cb => cb.value);

            cargarYRenderizarTienda();
        });
    }

    await cargarYRenderizarTienda();
}

// ==================================================
// 3. DETALLES DEL JUEGO (pages/game-details.html?id=...)
// ==================================================

async function initGameDetailsPage() {
    const detailsMain = document.querySelector('main.game-details');
    if (!detailsMain) return;

    const params = new URLSearchParams(window.location.search);
    const gameId = params.get('id');
    let activeGame = null;
    const allGames = await fetchGamesFromAPI();

    if (gameId) {
        try {
            const res = await fetch(`${API_BASE_URL}/juegos/${encodeURIComponent(gameId)}`);
            if (res.ok) activeGame = await res.json();
        } catch { /* respaldo abajo */ }
    }

    if (!activeGame) {
        activeGame = allGames.find(g => String(g.id) === String(gameId)) || allGames[0];
    }

    if (activeGame) {
        // Extraer el Steam App ID desde el objeto o desde la URL de imagen para generar banners del mismo juego
        const matchAppId = activeGame.imagen_url?.match(/\/apps\/(\d+)\//);
        const appId = activeGame.steam_app_id || (matchAppId ? matchAppId[1] : null);
        const gameGallery = appId
            ? [
                  `${STEAM_CDN}/${appId}/header.jpg`,
                  `${STEAM_CDN}/${appId}/capsule_616x353.jpg`,
                  `${STEAM_CDN}/${appId}/library_hero.jpg`
              ]
            : [activeGame.imagen_url];

        document.title = `Steam | ${activeGame.titulo}`;

        const titleEl = detailsMain.querySelector('.game-details__title');
        const breadcrumbCurrent = detailsMain.querySelector('.game-details__breadcrumb span:last-child');
        const subtitleEl = detailsMain.querySelector('.game-details__subtitle');
        const coverImg = detailsMain.querySelector('.game-details__cover-image');
        const purchaseImg = detailsMain.querySelector('.game-details__purchase-image');
        const purchaseDesc = detailsMain.querySelector('.game-details__purchase-description');
        const priceEl = detailsMain.querySelector('.game-details__price');
        const descDiv = detailsMain.querySelector('.game-details__description');
        const tagsDiv = detailsMain.querySelector('.game-details__tags');
        const addCartBtn = detailsMain.querySelector('[data-action="add-to-cart"]');
        const wishBtn = detailsMain.querySelector('[data-action="add-to-wishlist"]');

        if (titleEl) titleEl.textContent = activeGame.titulo;
        if (breadcrumbCurrent) breadcrumbCurrent.textContent = activeGame.titulo;
        if (subtitleEl) subtitleEl.textContent = activeGame.descripcion;
        if (coverImg) {
            coverImg.src = activeGame.imagen_url;
            coverImg.alt = activeGame.titulo;
            coverImg.addEventListener('error', () => (coverImg.src = crearImagenFallback()), { once: true });
        }
        if (purchaseImg) {
            purchaseImg.src = activeGame.imagen_url;
            purchaseImg.alt = activeGame.titulo;
            purchaseImg.addEventListener('error', () => (purchaseImg.src = crearImagenFallback()), { once: true });
        }
        if (purchaseDesc) purchaseDesc.textContent = activeGame.descripcion;
        if (priceEl) {
            priceEl.textContent = activeGame.descuento > 0
                ? `$${Number(activeGame.precio_final).toFixed(2)} (-${activeGame.descuento}% antes $${Number(activeGame.precio_base).toFixed(2)})`
                : (Number(activeGame.precio_final) === 0 ? 'Gratis' : `$${Number(activeGame.precio_final).toFixed(2)}`);
        }
        if (descDiv) {
            descDiv.innerHTML = `<p>${activeGame.descripcion}</p><p>Disponible en formato digital con descarga inmediata en tu biblioteca de Steam.</p>`;
        }
        if (tagsDiv && activeGame.categorias) {
            tagsDiv.innerHTML = activeGame.categorias.map(c => `<span class="game-details__tag">${c}</span>`).join('');
        }

        // Reemplazar todas las capturas/imágenes de GTA VI por banners del mismo juego
        let imgIndex = 0;
        detailsMain.querySelectorAll('img').forEach(img => {
            if (img === coverImg || img === purchaseImg) return;
            if (img.closest('.game-card')) return;
            img.src = gameGallery[imgIndex % gameGallery.length];
            img.alt = `Imagen ${imgIndex + 1} de ${activeGame.titulo}`;
            img.addEventListener('error', () => {
                if (img.src !== activeGame.imagen_url) {
                    img.src = activeGame.imagen_url;
                } else {
                    img.src = crearImagenFallback();
                }
            }, { once: true });
            imgIndex++;
        });

        // Reemplazar tarjetas relacionadas del final por otros juegos reales de la API
        const relatedCards = detailsMain.querySelectorAll('.game-card');
        if (relatedCards.length > 0) {
            const otrosJuegos = allGames.filter(g => String(g.id) !== String(activeGame.id));
            relatedCards.forEach((card, i) => {
                const g = otrosJuegos[i % otrosJuegos.length];
                if (g) card.replaceWith(renderGameCard(g));
            });
        }

        if (addCartBtn) addCartBtn.dataset.gameId = activeGame.id;
        if (wishBtn) wishBtn.dataset.gameId = activeGame.id;
    }

    const addCartBtn = detailsMain.querySelector('[data-action="add-to-cart"]');
    if (addCartBtn) {
        addCartBtn.addEventListener('click', () => {
            const gameToAdd = activeGame || {
                id: addCartBtn.dataset.gameId,
                titulo: detailsMain.querySelector('.game-details__title')?.textContent.trim(),
                precio_final: parseFloat(detailsMain.querySelector('.game-details__price')?.textContent.replace('$', '')) || 59.99,
                precio_base: 59.99,
                descuento: 0,
                imagen_url: detailsMain.querySelector('.game-details__purchase-image')?.src || '',
                categorias: ['Acción']
            };
            const added = addGameToCart(gameToAdd);
            addCartBtn.textContent = added ? 'Agregado al carrito ✓' : 'Ya está en tu carrito';
        });
    }
}

// ==================================================
// 4. CARRITO (pages/cart.html)
// ==================================================

function initCartPage() {
    const cartContent = document.querySelector('[data-cart-content]');
    if (!cartContent) return;

    const listContainer = cartContent.querySelector('.panel__body--flush');
    const emptyBox = cartContent.querySelector('[data-cart-empty]');
    const footerBox = cartContent.querySelector('.cart__footer');

    const cart = getCart();
    cartContent.querySelectorAll('[data-cart-item]').forEach(el => el.remove());

    cart.forEach(item => {
        const article = document.createElement('article');
        article.className = 'cart-item';
        article.dataset.cartItem = '';
        article.dataset.gameId = item.id;
        article.dataset.price = item.price;
        if (item.oldPrice) article.dataset.oldPrice = item.oldPrice;

        article.innerHTML = `
            <a href="${getDetailsUrl(item.id)}" class="cart-item__image-link">
                <img src="${item.image}" alt="${item.title}" class="cart-item__image" width="184" height="86">
            </a>
            <div class="cart-item__info">
                <h3 class="cart-item__title"><a href="${getDetailsUrl(item.id)}">${item.title}</a></h3>
                <p class="cart-item__tags">${(item.tags || ['Acción']).map(t => `<span class="cart-item__tag">${t}</span>`).join('')}</p>
                <button type="button" class="cart-item__remove" data-action="remove-item">Eliminar</button>
            </div>
            <div class="cart-item__price">
                ${item.discount > 0 ? `<span class="cart-item__discount">-${item.discount}%</span>` : ''}
                <span class="cart-item__prices">
                    ${item.oldPrice ? `<span class="cart-item__price-old">$${Number(item.oldPrice).toFixed(2)}</span>` : ''}
                    <span class="cart-item__price-current">$${Number(item.price).toFixed(2)}</span>
                </span>
            </div>
        `;
        listContainer.insertBefore(article, emptyBox || footerBox);
    });

    const recalcular = () => {
        const items = cartContent.querySelectorAll('[data-cart-item]');
        let subtotal = 0;
        let total = 0;

        items.forEach(el => {
            const p = parseFloat(el.dataset.price) || 0;
            const old = parseFloat(el.dataset.oldPrice) || p;
            subtotal += old;
            total += p;
        });

        const discount = Math.max(0, subtotal - total);
        const countEl = document.querySelector('[data-cart-items-count]');
        const subEl = document.querySelector('[data-summary-subtotal]');
        const discEl = document.querySelector('[data-summary-discount]');
        const totEl = document.querySelector('[data-summary-total]');
        const checkoutBtn = document.querySelector('[data-action="checkout"]');

        if (countEl) countEl.textContent = items.length;
        updateCartCounter(items.length);
        if (subEl) subEl.textContent = `$${subtotal.toFixed(2)}`;
        if (discEl) discEl.textContent = discount > 0 ? `-$${discount.toFixed(2)}` : '$0.00';
        if (totEl) totEl.textContent = `$${total.toFixed(2)}`;

        if (emptyBox) emptyBox.hidden = items.length > 0;
        if (checkoutBtn) checkoutBtn.disabled = items.length === 0;
    };

    cartContent.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action="remove-item"]');
        if (!btn) return;
        const article = btn.closest('[data-cart-item]');
        if (article) {
            const id = article.dataset.gameId;
            article.remove();
            saveCart(getCart().filter(i => String(i.id) !== String(id)));
            recalcular();
        }
    });

    const checkoutBtn = document.querySelector('[data-action="checkout"]');
    if (checkoutBtn) {
        checkoutBtn.addEventListener('click', async () => {
            const user = getCurrentUser();
            if (!user) return;
            const currentItems = getCart();
            if (!currentItems.length) return;

            try {
                const res = await fetch(`${API_BASE_URL}/compras/checkout`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        usuario_id: user.id,
                        juegos_ids: currentItems.map(i => i.id)
                    })
                });
                const data = await res.json();
                if (!res.ok) {
                    alert(`No se pudo completar la compra: ${data.error}`);
                    return;
                }
                if (data.nuevo_saldo !== undefined) {
                    user.saldo = data.nuevo_saldo;
                    setCurrentUser(user);
                }
            } catch { /* modo local si no hay servidor */ }

            const lib = JSON.parse(localStorage.getItem(STORAGE_KEYS.LIBRARY) || '[]');
            localStorage.setItem(STORAGE_KEYS.LIBRARY, JSON.stringify([...lib, ...currentItems]));
            cartContent.querySelectorAll('[data-cart-item]').forEach(el => el.remove());
            saveCart([]);
            recalcular();
            alert('¡Compra realizada con éxito! Tus juegos se agregaron a tu biblioteca.');
        });
    }

    recalcular();
}

// ==================================================
// 5. BIBLIOTECA (pages/library.html) - JUEGOS REALES DEL USUARIO
// ==================================================

async function initLibraryPage() {
    const libraryMain = document.querySelector('main.library');
    const user = getCurrentUser();
    if (!libraryMain || !user) return;

    const sidebarList = libraryMain.querySelector('.library__list');
    const sidebarCount = libraryMain.querySelector('[data-library-count]');
    const headerCount = libraryMain.querySelector('.library__count');
    const gridContainer = libraryMain.querySelector('[data-library-container]');

    let juegosAdquiridos = [];

    try {
        const res = await fetch(`${API_BASE_URL}/usuarios/${encodeURIComponent(user.id)}/perfil`);
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.biblioteca)) {
                juegosAdquiridos = data.biblioteca.map(j => ({
                    id: j.id,
                    title: j.titulo,
                    image: j.imagen_url
                }));
            }
        }
    } catch { /* respaldo local */ }

    if (juegosAdquiridos.length === 0) {
        juegosAdquiridos = JSON.parse(localStorage.getItem(STORAGE_KEYS.LIBRARY) || '[]');
    }

    if (sidebarCount) sidebarCount.textContent = `(${juegosAdquiridos.length})`;
    if (headerCount) {
        headerCount.textContent = `${juegosAdquiridos.length} ${juegosAdquiridos.length === 1 ? 'juego adquirido' : 'juegos adquiridos'}`;
    }

    if (sidebarList) {
        sidebarList.innerHTML = juegosAdquiridos.map(j => `
            <li>
                <a href="#game-library-${j.id}" class="library__item">
                    <img src="${j.image}" alt="" class="library__item-image" width="32" height="32" loading="lazy">
                    <span class="library__item-name">${j.title}</span>
                </a>
            </li>
        `).join('');
    }

    if (gridContainer) {
        if (juegosAdquiridos.length === 0) {
            gridContainer.innerHTML = `
                <p style="grid-column: 1 / -1; color: #8f98a0;">
                    Aún no tienes videojuegos en tu biblioteca. Visita la <a href="store.html">Tienda</a> para adquirir tu primer juego.
                </p>
            `;
            return;
        }

        gridContainer.innerHTML = juegosAdquiridos.map(j => `
            <article class="game-card game-card--library library__card" id="game-library-${j.id}" data-game-id="${j.id}">
                <a href="${getDetailsUrl(j.id)}" class="game-card__link">
                    <div class="game-card__image-container">
                        <img src="${j.image}" alt="Portada de ${j.title}" class="game-card__image" loading="lazy">
                    </div>
                    <div class="game-card__content">
                        <h3 class="game-card__title">${j.title}</h3>
                    </div>
                </a>
            </article>
        `).join('');
    }
}

// ==================================================
// 6. SESIÓN, LOGIN, REGISTRO, PERFIL Y COMUNIDAD
// ==================================================

function initAuthUI() {
    const user = getCurrentUser();
    document.querySelectorAll('[data-auth-guest]').forEach(el => (el.hidden = Boolean(user)));
    document.querySelectorAll('[data-auth-user]').forEach(el => (el.hidden = !user));

    const headerAccount = document.querySelector('.header__account');
    const headerProfile = document.querySelector('.header__profile');
    if (user) {
        if (headerAccount) headerAccount.hidden = true;
        if (headerProfile) {
            headerProfile.hidden = false;
            const avatar = headerProfile.querySelector('.header__avatar');
            const username = headerProfile.querySelector('.header__username');
            if (avatar) avatar.textContent = user.username.charAt(0).toUpperCase();
            if (username) username.textContent = user.username;
        }
    } else {
        if (headerAccount) headerAccount.hidden = false;
        if (headerProfile) headerProfile.hidden = true;
    }
}

function initRegisterForm() {
    const form = document.querySelector('form[data-form="register"]');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = form.username.value.trim();
        const email = form.email.value.trim().toLowerCase();
        const pais = form.pais ? form.pais.value : '';
        const password = form.password.value;
        const confirm = form['confirm-password'].value;

        if (!pais) {
            alert('Por favor, selecciona tu país.');
            return;
        }
        if (password !== confirm) {
            alert('Las contraseñas no coinciden.');
            return;
        }

        try {
            const res = await fetch(`${API_BASE_URL}/auth/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, email, pais, password })
            });
            const data = await res.json();
            if (res.ok) {
                setCurrentUser(data.user);
                window.location.href = 'profile.html';
                return;
            }
            alert(data.error || 'Error al registrar usuario');
            return;
        } catch {
            const users = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS_DB) || '[]');
            const newUser = { id: Date.now(), username, email, pais, password, saldo: 150.00 };
            users.push(newUser);
            localStorage.setItem(STORAGE_KEYS.USERS_DB, JSON.stringify(users));
            setCurrentUser(newUser);
            window.location.href = 'profile.html';
        }
    });
}

function initLoginForm() {
    const form = document.querySelector('form[data-form="login"]');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = form.email.value.trim().toLowerCase();
        const password = form.password.value;

        try {
            const res = await fetch(`${API_BASE_URL}/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password })
            });
            const data = await res.json();
            if (res.ok) {
                setCurrentUser(data.user);
                window.location.href = 'profile.html';
                return;
            }
            alert(data.error || 'Credenciales incorrectas');
            return;
        } catch {
            const users = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS_DB) || '[]');
            const found = users.find(u => u.email === email && u.password === password);
            if (!found) {
                alert('Correo o contraseña incorrectos.');
                return;
            }
            setCurrentUser(found);
            window.location.href = 'profile.html';
        }
    });
}

async function initProfilePage() {
    const usernameEl = document.querySelector('[data-profile-username]');
    const user = getCurrentUser();
    if (!usernameEl || !user) return;

    usernameEl.textContent = user.username;
    const bigAvatar = document.querySelector('.profile__header .avatar');
    if (bigAvatar) bigAvatar.textContent = user.username.charAt(0).toUpperCase();

    const bioEl = document.querySelector('[data-profile-bio]');
    if (bioEl) {
        bioEl.textContent = `Saldo disponible en billetera: $${Number(user.saldo ?? 150).toFixed(2)} USD`;
    }

    const identity = document.querySelector('.profile__identity');
    if (identity && !identity.querySelector('[data-action="logout"]')) {
        const logoutBtn = document.createElement('button');
        logoutBtn.type = 'button';
        logoutBtn.className = 'button button--secondary';
        logoutBtn.dataset.action = 'logout';
        logoutBtn.textContent = 'Cerrar sesión';
        logoutBtn.style.marginTop = '12px';
        logoutBtn.addEventListener('click', () => {
            setCurrentUser(null);
            window.location.href = '../index.html';
        });
        identity.appendChild(logoutBtn);
    }
}

function initCommunityPage() {
    const form = document.querySelector('form[data-share-form]');
    if (!form) return;

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const user = getCurrentUser();
        if (!user) return;

        const tipo = form.querySelector('input[name="tipo"]:checked')?.value;
        const selectJuego = form.querySelector('#share-game');
        const juegoNombre = selectJuego.options[selectJuego.selectedIndex]?.text;
        const recomendacion = form.querySelector('input[name="recomendacion"]:checked')?.value;
        const texto = form.querySelector('#share-text').value.trim();

        if (!selectJuego.value || !texto || (tipo === 'resena' && !recomendacion)) {
            alert('Completa el juego, la recomendación y tu mensaje antes de publicar.');
            return;
        }

        const reviewsContainer = document.querySelector('#resenas .panel__body');
        if (reviewsContainer) {
            const isPositive = recomendacion !== 'no';
            const article = document.createElement('article');
            article.className = 'review';
            article.innerHTML = `
                <div class="review__author">
                    <span class="avatar avatar--blue" aria-hidden="true">${user.username.charAt(0).toUpperCase()}</span>
                    <h3 class="review__name"></h3>
                </div>
                <div class="review__body">
                    <div class="review__verdict">
                        <p class="review__rating ${isPositive ? 'review__rating--positive' : 'review__rating--negative'}">
                            ${tipo === 'comentario' ? '💬 Comentario' : (isPositive ? '👍 Recomendado' : '👎 No recomendado')}
                        </p>
                        <p class="review__hours">Recién publicada</p>
                    </div>
                    <p class="review__text"></p>
                    <div class="review__game"><p class="review__game-name"></p></div>
                </div>
            `;
            article.querySelector('.review__name').textContent = user.username;
            article.querySelector('.review__text').textContent = texto;
            article.querySelector('.review__game-name').textContent = juegoNombre;
            reviewsContainer.prepend(article);
        }
        form.reset();
    });
}