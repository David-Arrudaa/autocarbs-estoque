/**
 * =========================================================
 * AUTOCAR BS - Frontend Asset Build Pipeline (esbuild)
 * =========================================================
 * Minifica todos os arquivos CSS e JS de `public/` para `public/dist/`
 * preservando a estrutura de pastas e gera `public/dist/asset-manifest.json`
 * com hashes SHA-256 de conteúdo para cache-busting automático e imutável.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DIST_DIR = path.join(PUBLIC_DIR, 'dist');
const IGNORE_DIRS = new Set(['dist', 'assets', 'agenda-app', 'node_modules']);

function coletarAssets(dir, acc = []) {
    if (!fs.existsSync(dir)) return acc;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (IGNORE_DIRS.has(entry.name)) continue;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            coletarAssets(fullPath, acc);
        } else if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.css'))) {
            acc.push(fullPath);
        }
    }
    return acc;
}

function hashConteudo(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 10);
}

async function build() {
    const inicio = Date.now();
    if (fs.existsSync(DIST_DIR)) {
        fs.rmSync(DIST_DIR, { recursive: true, force: true });
    }
    fs.mkdirSync(DIST_DIR, { recursive: true });

    const arquivos = coletarAssets(PUBLIC_DIR);
    const manifest = {};
    let totalOriginal = 0;
    let totalMinificado = 0;

    for (const absPath of arquivos) {
        const relPath = path.relative(PUBLIC_DIR, absPath).replace(/\\/g, '/');
        const outPath = path.join(DIST_DIR, relPath);
        const loader = relPath.endsWith('.css') ? 'css' : 'js';

        fs.mkdirSync(path.dirname(outPath), { recursive: true });

        const raw = fs.readFileSync(absPath, 'utf-8');
        const originalBytes = Buffer.byteLength(raw, 'utf-8');

        const result = await esbuild.transform(raw, {
            loader,
            minify: true,
            target: loader === 'js' ? ['es2020'] : undefined,
            legalComments: 'none'
        });

        fs.writeFileSync(outPath, result.code, 'utf-8');
        const minBytes = Buffer.byteLength(result.code, 'utf-8');
        const hash = hashConteudo(Buffer.from(result.code, 'utf-8'));

        manifest[relPath] = {
            hash,
            originalBytes,
            minBytes
        };

        totalOriginal += originalBytes;
        totalMinificado += minBytes;
    }

    const manifestPath = path.join(DIST_DIR, 'asset-manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify({
        generatedAt: new Date().toISOString(),
        files: manifest
    }, null, 2), 'utf-8');

    const economiaPct = totalOriginal > 0
        ? (((totalOriginal - totalMinificado) / totalOriginal) * 100).toFixed(1)
        : '0.0';
    const duracaoMs = Date.now() - inicio;

    console.log(`✅ Build de assets concluído em ${duracaoMs}ms`);
    console.log(`   📦 Arquivos minificados: ${arquivos.length}`);
    console.log(`   📉 Tamanho: ${(totalOriginal / 1024).toFixed(1)} KB -> ${(totalMinificado / 1024).toFixed(1)} KB (-${economiaPct}%)`);
    console.log(`   🗺️  Manifesto: public/dist/asset-manifest.json`);
}

build().catch((err) => {
    console.error('❌ Falha no build de assets:', err);
    process.exit(1);
});
