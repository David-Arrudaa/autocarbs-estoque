const express    = require('express');
const cors       = require('cors');
const helmet     = require('helmet');
const morgan     = require('morgan');
const path       = require('path');
const fs         = require('fs');
const crypto     = require('crypto');
const rateLimit  = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const config     = require('./src/config/env');
const errorHandler = require('./src/middlewares/errorHandler');
const telemetry  = require('./src/services/telemetry.service');

// Rotas modulares do ERP
const authRoutes     = require('./src/modules/auth/auth.routes');
const clientesRoutes = require('./src/modules/clientes/clientes.routes');
const estoqueRoutes  = require('./src/modules/estoque/estoque.routes');
const cotacoesRoutes = require('./src/modules/cotacoes/cotacoes.routes');
const usuariosRoutes = require('./src/modules/usuarios/usuarios.routes');
const servicosRoutes = require('./src/modules/servicos/servicos.routes');
const osRoutes = require('./src/modules/os/os.routes');
const integracoesRoutes = require('./src/modules/integracoes/integracoes.routes');

const app = express();

// ─── 0. Trust Proxy — OBRIGATÓRIO para rate limiting funcionar no Vercel/Nginx ─
// Sem isso, req.ip aponta para o IP do proxy, tornando o rate limit ineficaz.
app.set('trust proxy', 1);

// ─── 0. Logger de Requisições HTTP (Morgan) ──────────────────────────────────
app.use(morgan('[:date[iso]] :method :url :status :response-time ms - :res[content-length]'));

// ─── 1. Segurança: Helmet (CSP + 14 headers de segurança) ─────────────────────
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc:    ["'self'"],
            scriptSrc:     ["'self'", "https://unpkg.com", "https://cdn.jsdelivr.net", "https://*.firebaseio.com", "'unsafe-inline'"],
            scriptSrcAttr: ["'unsafe-inline'"],
            styleSrc:      ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://fonts.googleapis.com"],
            fontSrc:       ["'self'", "https://unpkg.com", "https://cdn.jsdelivr.net", "https://fonts.gstatic.com", "data:"],
            imgSrc:        ["'self'", "data:", "blob:"],
            connectSrc:    ["'self'", "https://*.supabase.co", "https://viacep.com.br", "https://*.firebaseio.com", "wss://*.firebaseio.com", "https://*.googleapis.com", "https://*.firebaseapp.com"],
            frameSrc:      ["'self'", "https://*.firebaseio.com", "https://*.firebaseapp.com"],
            objectSrc:     ["'none'"]
        }
    },
    crossOriginOpenerPolicy:   { policy: 'same-origin' },
    crossOriginResourcePolicy: { policy: 'same-origin' }
}));

// ─── 2. CORS: origens explícitas (sem wildcard *.vercel.app ou substring localhost) ──
const VERCEL_PROJECT_ORIGIN_RE = /^https:\/\/autocarbs-estoque(?:-[a-z0-9-]+)?\.vercel\.app$/i;
const LOCALHOST_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

app.use(cors({
    origin: (origin, callback) => {
        // Permite requisições sem origin (navegação direta, mesmo domínio ou server-to-server)
        if (!origin) return callback(null, true);
        const isAllowedExplicit = config.allowedOrigins.includes(origin);
        const isProjectVercel = VERCEL_PROJECT_ORIGIN_RE.test(origin);
        const isLocalDev = config.nodeEnv !== 'production' && LOCALHOST_ORIGIN_RE.test(origin);

        if (isAllowedExplicit || isProjectVercel || isLocalDev) {
            return callback(null, true);
        }
        const err = new Error(`Origem não autorizada: ${origin}`);
        err.status = 403;
        return callback(err);
    },
    methods:     ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true
}));

// ─── 3. Parsers com limites ────────────────────────────────────────────────────
app.use(express.json({ limit: '50kb' }));
app.use(express.urlencoded({ extended: true, limit: '50kb' }));
app.use(cookieParser()); // Necessário para req.cookies funcionar no middleware de auth

// ─── 4. Arquivos estáticos do Frontend + Cache-Busting Automático ────────────
const PUBLIC_DIR = path.join(__dirname, 'public');
const DIST_DIR = path.join(PUBLIC_DIR, 'dist');
const MANIFEST_PATH = path.join(DIST_DIR, 'asset-manifest.json');

let cachedAssetHashes = null;
let cachedIndexHtml = null;

function obterHashesAssets() {
    if (cachedAssetHashes && config.nodeEnv === 'production') {
        return cachedAssetHashes;
    }

    const hashes = {};
    if (config.nodeEnv === 'production' && fs.existsSync(MANIFEST_PATH)) {
        try {
            const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8'));
            if (manifest && manifest.files) {
                for (const [relPath, meta] of Object.entries(manifest.files)) {
                    if (meta && meta.hash) hashes[relPath] = meta.hash;
                }
            }
        } catch (_) {}
    }

    cachedAssetHashes = hashes;
    return hashes;
}

function obterHashArquivo(relPath) {
    const cleanRel = relPath.replace(/^\/+/, '');
    const hashes = obterHashesAssets();
    if (hashes[cleanRel]) return hashes[cleanRel];

    const absPath = path.join(PUBLIC_DIR, cleanRel);
    if (!fs.existsSync(absPath)) return '0';
    const hash = crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex').slice(0, 10);
    hashes[cleanRel] = hash;
    return hash;
}

function renderIndexHtml() {
    if (cachedIndexHtml && config.nodeEnv === 'production') {
        return cachedIndexHtml;
    }

    const rawHtml = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf-8');
    // Injeta hash SHA-256 real em todos os assets locais CSS/JS (elimina ?v= manual)
    const rendered = rawHtml.replace(
        /(href|src)=["']((?:css|js|modules|modals)\/[^"'?]+\.(?:css|js))(?:\?v=[^"']*)?["']/gi,
        (_, attr, relPath) => `${attr}="${relPath}?v=${obterHashArquivo(relPath)}"`
    );

    if (config.nodeEnv === 'production') {
        cachedIndexHtml = rendered;
    }
    return rendered;
}

function enviarIndexHtml(req, res) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.type('html').send(renderIndexHtml());
}

// Rota raiz sempre servida com hashes automáticos (antes do express.static)
app.get(['/', '/index.html'], enviarIndexHtml);

// Módulo Agenda (NexTime) servido sob autenticação obrigatória do ERP
const { autenticarRequisicao: protegerAgenda } = require('./src/middlewares/auth');
const AGENDA_APP_DIR = path.join(PUBLIC_DIR, 'agenda-app');
app.use('/agenda-app', protegerAgenda, express.static(AGENDA_APP_DIR));

// Em produção com build `public/dist/`, serve assets minificados com cache imutável
if (config.nodeEnv === 'production' && fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR, {
        index: false,
        setHeaders: (res, filePath) => {
            if (filePath.endsWith('.js') || filePath.endsWith('.css')) {
                res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
        }
    }));
}

// Fallback estático para views HTML, imagens e ambiente dev sem build
app.use(express.static(PUBLIC_DIR, { index: false }));

// ─── 5. Módulos da API (Arquitetura ERP Modular) ──────────────────────────
app.use('/api/auth',     authRoutes);
app.use('/api/clientes', clientesRoutes);
app.use('/api/estoque',  estoqueRoutes);
app.use('/api/cotacoes', cotacoesRoutes);
app.use('/api/usuarios', usuariosRoutes);
app.use('/api/servicos',    servicosRoutes);
app.use('/api/os',          osRoutes);
app.use('/api/integracoes', integracoesRoutes);

// ─── 6. Health check & Keep-Alive Anti-Pausa do Supabase ─────────────────────
const { verificarToken } = require('./src/middlewares/auth');
const { supabase, supabaseClientes } = require('./src/config/supabase');

app.get('/api/health', verificarToken, (req, res) => {
    res.json({
        status: 'online',
        timestamp: new Date().toISOString()
    });
});

// Cron Keep-Alive (Vercel Cron a cada 3 dias): leitura leve para evitar pausa automática no plano gratuito
app.get('/api/cron/keep-alive', async (req, res) => {
    const cronSecret = process.env.CRON_SECRET;
    const authHeader = req.headers.authorization || '';
    const isVercelCron = Boolean(req.headers['x-vercel-cron']);

    if (cronSecret && authHeader !== `Bearer ${cronSecret}` && !isVercelCron) {
        return res.status(401).json({ success: false, error: 'Não autorizado.' });
    }

    const resultado = { estoque: false, clientes: false, timestamp: new Date().toISOString() };
    try {
        const { error: errEst } = await supabase.from('produtos').select('id').limit(1);
        resultado.estoque = !errEst;
    } catch (_) {}
    try {
        const { error: errCli } = await supabaseClientes.from('clientes').select('id').limit(1);
        resultado.clientes = !errCli;
    } catch (_) {}

    return res.json({ success: true, ...resultado });
});

// Telemetria leve de erros não tratados do frontend (rate-limited)
const clientErrorLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false
});

app.post('/api/telemetry/client-error', clientErrorLimiter, (req, res) => {
    telemetry.captureClientError(req.body || {}, req);
    return res.status(204).end();
});

// ─── 7. 404 JSON para rotas /api/* inexistentes + Fallback SPA ───────────────
app.all('/api/*', (req, res) => {
    return res.status(404).json({
        success: false,
        error: `Endpoint não encontrado: ${req.method} ${req.path}`
    });
});

app.get('*', enviarIndexHtml);

// ─── 8. Handler global de erros ───────────────────────────────────────────────
app.use(errorHandler);

// ─── 9. Inicialização e Exportação (Compatível com Local & Vercel Serverless) ─
if (require.main === module) {
    const server = app.listen(config.port, () => {
        console.log(`=============================================`);
        console.log(`🚀 AutoCar BS ERP - Oficina & Estoque`);
        console.log(`📡 Servidor: http://localhost:${config.port}`);
        console.log(`🌍 Ambiente: ${config.nodeEnv}`);
        console.log(`🔒 Origens permitidas: ${config.allowedOrigins.join(', ')}`);
        console.log(`🛡️  Segurança: Helmet + CORS restrito + Body limit 50kb`);
        console.log(`=============================================`);
    });

    process.on('SIGTERM', () => {
        console.log('SIGTERM recebido — encerrando servidor com graceful shutdown...');
        server.close(() => {
            console.log('Servidor encerrado.');
            process.exit(0);
        });
    });

    process.on('SIGINT', () => {
        console.log('\nSIGINT recebido — encerrando servidor...');
        server.close(() => process.exit(0));
    });
}

module.exports = app;
