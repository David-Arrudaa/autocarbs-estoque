/**
 * Verificador automático de sintaxe JavaScript (CI/CD).
 * Percorre server.js, src/, public/, scripts/ e tests/ executando `node --check`.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TARGETS = ['server.js', 'src', 'public', 'scripts', 'tests'];
const IGNORE_DIRS = new Set(['node_modules', 'dist', 'agenda-app', '.git', '.vercel']);

function coletarArquivosJs(targetPath, acc = []) {
    if (!fs.existsSync(targetPath)) return acc;
    const stat = fs.statSync(targetPath);

    if (stat.isFile()) {
        if (targetPath.endsWith('.js')) acc.push(targetPath);
        return acc;
    }

    if (stat.isDirectory()) {
        for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
            if (IGNORE_DIRS.has(entry.name)) continue;
            coletarArquivosJs(path.join(targetPath, entry.name), acc);
        }
    }
    return acc;
}

const arquivos = [];
for (const target of TARGETS) {
    coletarArquivosJs(path.join(ROOT, target), arquivos);
}

let falhas = 0;
for (const arquivo of arquivos) {
    const relativo = path.relative(ROOT, arquivo);
    try {
        execFileSync(process.execPath, ['--check', arquivo], { stdio: 'pipe' });
    } catch (err) {
        falhas++;
        console.error(`❌ Erro de sintaxe em ${relativo}:`);
        console.error(err.stderr?.toString() || err.message);
    }
}

if (falhas > 0) {
    console.error(`\n💥 ${falhas} arquivo(s) com erro de sintaxe.`);
    process.exit(1);
}

console.log(`✅ Sintaxe validada com sucesso em ${arquivos.length} arquivos JS.`);
