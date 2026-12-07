const path = require('path');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

// Servir el frontend (index.html, pages/, css/, scripts/, assets/) desde la raíz del proyecto
app.use(express.static(path.join(__dirname, '..')));

const pool = process.env.DATABASE_URL
    ? new Pool({
          connectionString: process.env.DATABASE_URL,
          ssl: { rejectUnauthorized: false }
      })
    : new Pool({
          user: process.env.DB_USER || 'neondb',
          host: process.env.DB_HOST || 'localhost',
          database: process.env.DB_NAME || 'steam_db',
          password: process.env.DB_PASSWORD || 'npg_uJreWiyYz19R',
          port: Number(process.env.DB_PORT) || 5432
      });

const CHEAPSHARK_DEALS_URL = 'https://www.cheapshark.com/api/1.0/deals?storeID=1&pageSize=30&sortBy=Metacritic';
const STEAM_CDN = 'https://cdn.cloudflare.steamstatic.com/steam/apps';

// ============================================================================
// PREPARAR COLUMNAS EXTRA Y SINCRONIZAR CHEAPSHARK -> POSTGRESQL AL ARRANCAR
// ============================================================================
async function inicializarYSincronizarAPI() {
    try {
        await pool.query(`
            ALTER TABLE VIDEOJUEGO
                ADD COLUMN IF NOT EXISTS steam_app_id VARCHAR(30) UNIQUE,
                ADD COLUMN IF NOT EXISTS imagen_url TEXT,
                ADD COLUMN IF NOT EXISTS porcentaje_descuento INT DEFAULT 0,
                ADD COLUMN IF NOT EXISTS descripcion TEXT;
        `);

        // Verificar si ya hay juegos sincronizados
        const { rows } = await pool.query(`SELECT COUNT(*)::int AS total FROM VIDEOJUEGO`);
        if (rows[0].total >= 12) {
            console.log(`Catálogo listo en PostgreSQL (${rows[0].total} juegos).`);
            return;
        }

        console.log('Sincronizando catálogo real desde CheapShark API hacia PostgreSQL...');
        const resp = await fetch(CHEAPSHARK_DEALS_URL);
        if (!resp.ok) throw new Error(`CheapShark HTTP ${resp.status}`);
        const deals = await resp.json();

        // Asegurar categorías base
        const categoriasBase = ['Acción', 'Aventura', 'RPG', 'Estrategia', 'Deportes', 'Indie'];
        for (const cat of categoriasBase) {
            await pool.query(
                `INSERT INTO CATEGORIA (nombre)
                 SELECT $1 WHERE NOT EXISTS (SELECT 1 FROM CATEGORIA WHERE lower(nombre) = lower($1))`,
                [cat]
            );
        }

        const catRes = await pool.query(`SELECT categoria_id, nombre FROM CATEGORIA`);
        const categorias = catRes.rows;

        for (let i = 0; i < deals.length; i++) {
            const deal = deals[i];
            if (!deal.steamAppID) continue;

            const precioNormal = parseFloat(deal.normalPrice) || 19.99;
            const precioOferta = parseFloat(deal.salePrice) || precioNormal;
            const descuento = precioNormal > 0
                ? Math.max(0, Math.round((1 - precioOferta / precioNormal) * 100))
                : 0;
            const imagen = `${STEAM_CDN}/${deal.steamAppID}/header.jpg`;
            const desc = `Calificación Metacritic: ${deal.metacriticScore || 'N/A'}/100. Reseñas en Steam: ${deal.steamRatingText || 'Muy positivas'}.`;

            const insertGame = await pool.query(
                `INSERT INTO VIDEOJUEGO (titulo, precio_base, porcentaje_descuento, steam_app_id, imagen_url, descripcion)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 ON CONFLICT (steam_app_id) DO UPDATE
                 SET precio_base = EXCLUDED.precio_base,
                     porcentaje_descuento = EXCLUDED.porcentaje_descuento,
                     imagen_url = EXCLUDED.imagen_url
                 RETURNING videojuego_id`,
                [deal.title.slice(0, 100), precioNormal, descuento, String(deal.steamAppID), imagen, desc]
            );

            const juegoId = insertGame.rows[0]?.videojuego_id;
            if (juegoId && categorias.length > 0) {
                const cat = categorias[i % categorias.length];
                await pool.query(
                    `INSERT INTO VIDEOJUEGO_CATEGORIA (fk_videojuego_id, fk_categoria_id)
                     SELECT $1, $2 WHERE NOT EXISTS (
                         SELECT 1 FROM VIDEOJUEGO_CATEGORIA WHERE fk_videojuego_id = $1 AND fk_categoria_id = $2
                     )`,
                    [juegoId, cat.categoria_id]
                );
            }
        }

        console.log('Sincronización CheapShark -> PostgreSQL completada con éxito.');
    } catch (err) {
        console.warn('Aviso al sincronizar CheapShark/BD:', err.message);
    }
}

// ============================================================================
// ENDPOINTS DE CATÁLOGO Y DETALLE (POSTGRESQL + CHEAPSHARK)
// ============================================================================

app.get('/api/juegos', async (req, res) => {
    const { q = '', genero = '', min = 0, max = 10000, orden = 'titulo_asc' } = req.query;
    try {
        const result = await pool.query(
            `SELECT
                v.videojuego_id AS id,
                v.steam_app_id,
                v.titulo,
                v.precio_base::float AS precio_base,
                COALESCE(v.porcentaje_descuento, 0) AS descuento,
                ROUND(v.precio_base * (1 - COALESCE(v.porcentaje_descuento, 0) / 100.0), 2)::float AS precio_final,
                COALESCE(v.imagen_url, '') AS imagen_url,
                COALESCE(v.descripcion, '') AS descripcion,
                COALESCE(
                    ARRAY_AGG(DISTINCT c.nombre) FILTER (WHERE c.nombre IS NOT NULL),
                    ARRAY['Acción']::varchar[]
                ) AS categorias
             FROM VIDEOJUEGO v
             LEFT JOIN VIDEOJUEGO_CATEGORIA vc ON v.videojuego_id = vc.fk_videojuego_id
             LEFT JOIN CATEGORIA c ON vc.fk_categoria_id = c.categoria_id
             WHERE ($1 = '' OR v.titulo ILIKE '%' || $1 || '%')
               AND ROUND(v.precio_base * (1 - COALESCE(v.porcentaje_descuento, 0) / 100.0), 2) BETWEEN $2 AND $3
             GROUP BY v.videojuego_id
             HAVING ($4 = '' OR EXISTS (
                 SELECT 1 FROM VIDEOJUEGO_CATEGORIA vc2
                 JOIN CATEGORIA c2 ON vc2.fk_categoria_id = c2.categoria_id
                 WHERE vc2.fk_videojuego_id = v.videojuego_id AND lower(c2.nombre) = lower($4)
             ))
             ORDER BY
                CASE WHEN $5 = 'price-low'  THEN ROUND(v.precio_base * (1 - COALESCE(v.porcentaje_descuento, 0) / 100.0), 2) END ASC,
                CASE WHEN $5 = 'price-high' THEN ROUND(v.precio_base * (1 - COALESCE(v.porcentaje_descuento, 0) / 100.0), 2) END DESC,
                CASE WHEN $5 = 'discount'   THEN COALESCE(v.porcentaje_descuento, 0) END DESC,
                v.titulo ASC`,
            [q.trim(), Number(min), Number(max), genero.trim(), orden]
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/juegos/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const { rows } = await pool.query(
            `SELECT
                v.videojuego_id AS id,
                v.steam_app_id,
                v.titulo,
                v.precio_base::float AS precio_base,
                COALESCE(v.porcentaje_descuento, 0) AS descuento,
                ROUND(v.precio_base * (1 - COALESCE(v.porcentaje_descuento, 0) / 100.0), 2)::float AS precio_final,
                COALESCE(v.imagen_url, '') AS imagen_url,
                COALESCE(v.descripcion, '') AS descripcion,
                COALESCE(
                    ARRAY_AGG(DISTINCT c.nombre) FILTER (WHERE c.nombre IS NOT NULL),
                    ARRAY['Acción', 'Aventura']::varchar[]
                ) AS categorias
             FROM VIDEOJUEGO v
             LEFT JOIN VIDEOJUEGO_CATEGORIA vc ON v.videojuego_id = vc.fk_videojuego_id
             LEFT JOIN CATEGORIA c ON vc.fk_categoria_id = c.categoria_id
             WHERE v.videojuego_id::text = $1 OR v.steam_app_id = $1
             GROUP BY v.videojuego_id
             LIMIT 1`,
            [id]
        );

        if (!rows[0]) {
            return res.status(404).json({ error: 'Videojuego no encontrado' });
        }

        const juego = rows[0];

        // Enriquecer en vivo con ofertas de CheapShark si tiene steam_app_id
        if (juego.steam_app_id) {
            try {
                const csResp = await fetch(`https://www.cheapshark.com/api/1.0/games?steamAppID=${juego.steam_app_id}`);
                if (csResp.ok) {
                    const csData = await csResp.json();
                    juego.cheapshark_info = csData[0] || null;
                }
            } catch { /* ignorar si no hay internet */ }
        }

        res.json(juego);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ============================================================================
// ENDPOINTS DE AUTENTICACIÓN, BILLETERA, BIBLIOTECA Y COMPRA
// ============================================================================

app.post('/api/auth/register', async (req, res) => {
    const { username, email, pais, password } = req.body;
    try {
        const hash = await bcrypt.hash(password, 10);
        const result = await pool.query(
            `INSERT INTO USUARIO (nombre, correo, pais, contrasena_hash)
             VALUES ($1, $2, $3, $4)
             RETURNING *`,
            [username, email, pais, hash]
        );
        // Dar saldo de bienvenida de $150 para pruebas en exposición
        await pool.query(
          `CALL pr_recargar_billetera($1::INT, $2::NUMERIC)`,
        [result.rows[0].usuario_id, 150.00]
        );
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body;
    try {
        const result = await pool.query(
            `SELECT u.usuario_id, u.nombre, u.correo, u.contrasena_hash, COALESCE(b.saldo, 0)::float AS saldo
             FROM USUARIO u
             LEFT JOIN BILLETERA b ON u.usuario_id = b.fk_usuario_id
             WHERE u.correo = lower(trim($1))`,
            [email]
        );
        const user = result.rows[0];
        if (!user || !(await bcrypt.compare(password, user.contrasena_hash))) {
            return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
        }
        res.json({
            user: { id: user.usuario_id, username: user.nombre, email: user.correo, saldo: user.saldo }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/usuarios/:id/perfil', async (req, res) => {
    try {
        const saldoRes = await pool.query(`SELECT * FROM fn_consultar_saldo_usuario($1)`, [req.params.id]);
        const bibRes = await pool.query(
            `SELECT v.videojuego_id AS id, v.titulo, v.imagen_url, bu.fecha_adquisicion
             FROM BIBLIOTECA_USUARIO bu
             JOIN VIDEOJUEGO v ON bu.fk_videojuego_id = v.videojuego_id
             WHERE bu.fk_usuario_id = $1
             ORDER BY bu.fecha_adquisicion DESC`,
            [req.params.id]
        );
        res.json({
            resumen: saldoRes.rows[0] || null,
            biblioteca: bibRes.rows
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/compras/checkout', async (req, res) => {
    const { usuario_id, juegos_ids } = req.body;
    try {
        const idsNumericos = juegos_ids.map(Number).filter(n => !Number.isNaN(n));
        await pool.query(`CALL pr_procesar_compra($1, $2::int[])`, [usuario_id, idsNumericos]);
        const saldoRes = await pool.query(`SELECT * FROM fn_consultar_saldo_usuario($1)`, [usuario_id]);
        res.json({
            ok: true,
            mensaje: 'Compra completada y juegos añadidos a tu biblioteca.',
            nuevo_saldo: saldoRes.rows[0]?.saldo_actual
        });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, async () => {
    console.log(`Servidor corriendo en http://localhost:${PORT}`);
    await inicializarYSincronizarAPI();
});