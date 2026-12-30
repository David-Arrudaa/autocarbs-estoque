const express    = require('express');
const cors       = require('cors');
const helmet     = require('helmet');
const morgan     = require('morgan');
const path       = require('path');
const cookieParser = require('cookie-parser');
const config     = require('./src/config/env');
const errorHandler = require('./src/middlewares/errorHandler');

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
            scriptSrc:     ["'self'", "https://unpkg.com", "https://cdn.jsdelivr.net", "'unsafe-inline'"],
            scriptSrcAttr: ["'unsafe-inline'"],
            styleSrc:      ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://fonts.googleapis.com"],
            fontSrc:       ["'self'", "https://unpkg.com", "https://cdn.jsdelivr.net", "https://fonts.gstatic.com", "data:"],
            imgSrc:        ["'self'", "data:", "blob:"],
            connectSrc:    ["'self'", "https://*.supabase.co", "https://viacep.com.br"],
            frameSrc:      ["'none'"],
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

// ─── 4. Arquivos estáticos do Frontend ───────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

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

// ─── 7. 404 JSON para rotas /api/* inexistentes + Fallback SPA ───────────────
app.all('/api/*', (req, res) => {
    return res.status(404).json({
        success: false,
        error: `Endpoint não encontrado: ${req.method} ${req.path}`
    });
});

app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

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
