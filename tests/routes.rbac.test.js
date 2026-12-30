const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test_secret_autocarbs_2026';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example-estoque.supabase.co';
process.env.SUPABASE_KEY = process.env.SUPABASE_KEY || 'test-key';
process.env.SUPABASE_CLIENTES_URL = process.env.SUPABASE_CLIENTES_URL || 'https://example-clientes.supabase.co';
process.env.SUPABASE_CLIENTES_KEY = process.env.SUPABASE_CLIENTES_KEY || 'test-key';
process.env.PIN_ACESSO = process.env.PIN_ACESSO || '2569';
process.env.PIN_SUPERVISOR = process.env.PIN_SUPERVISOR || '0177';

const app = require('../server');
const { gerarTokenSessao } = require('../src/middlewares/auth');

let server;
let baseUrl;

describe('API Routes & RBAC Integration', () => {
    before(async () => {
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
    });

    after(async () => {
        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }
    });

    it('bloqueia acesso sem autenticação (401) nas rotas protegidas da API', async () => {
        const rotas = [
            '/api/health',
            '/api/usuarios',
            '/api/clientes',
            '/api/os',
            '/api/estoque',
            '/api/servicos',
            '/api/cotacoes'
        ];

        for (const rota of rotas) {
            const res = await fetch(`${baseUrl}${rota}`);
            assert.equal(res.status, 401, `Esperado 401 em ${rota}, recebido ${res.status}`);
        }
    });

    it('aplica RBAC corretamente: operador recebe 403 em rotas administrativas/restritas', async () => {
        const tokenOperador = gerarTokenSessao({ id: 10, nome: 'Mecânico', role: 'operador' });
        const headers = { Authorization: `Bearer ${tokenOperador}`, 'Content-Type': 'application/json' };

        // Operador pode acessar /api/health
        const healthRes = await fetch(`${baseUrl}/api/health`, { headers });
        assert.equal(healthRes.status, 200);

        // Operador NÃO pode listar ou criar usuários (admin)
        const usersRes = await fetch(`${baseUrl}/api/usuarios`, { headers });
        assert.equal(usersRes.status, 403);

        // Operador NÃO pode excluir cliente (supervisor/admin)
        const delCli = await fetch(`${baseUrl}/api/clientes/999`, { method: 'DELETE', headers });
        assert.equal(delCli.status, 403);

        // Operador NÃO pode excluir OS (supervisor/admin)
        const delOs = await fetch(`${baseUrl}/api/os/999`, { method: 'DELETE', headers });
        assert.equal(delOs.status, 403);

        // Operador NÃO pode cadastrar serviço (supervisor/admin)
        const postSrv = await fetch(`${baseUrl}/api/servicos`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ nome: 'Teste' })
        });
        assert.equal(postSrv.status, 403);

        // Supervisor também não pode acessar gestão de equipe (admin-only)
        const tokenSupervisor = gerarTokenSessao({ id: 11, nome: 'Gerente', role: 'supervisor' });
        const supUsersRes = await fetch(`${baseUrl}/api/usuarios`, {
            headers: { Authorization: `Bearer ${tokenSupervisor}` }
        });
        assert.equal(supUsersRes.status, 403);
    });

    it('retorna 404 JSON padronizado para endpoints /api/* inexistentes', async () => {
        const res = await fetch(`${baseUrl}/api/rota-que-nao-existe`);
        assert.equal(res.status, 404);
        const body = await res.json();
        assert.equal(body.success, false);
        assert.match(body.error, /Endpoint não encontrado/i);
    });

    it('serve index.html com cache-busting automático por hash de conteúdo', async () => {
        const res = await fetch(`${baseUrl}/`);
        assert.equal(res.status, 200);
        const html = await res.text();
        assert.match(html, /css\/brand-theme\.css\?v=[a-f0-9]{8,10}/);
        assert.match(html, /modules\/estoque\/estoque\.js\?v=[a-f0-9]{8,10}/);
    });

    it('protege /agenda-app/ exigindo autenticação do ERP (401 sem token, 200 autenticado)', async () => {
        const resSemAuth = await fetch(`${baseUrl}/agenda-app/`);
        assert.equal(resSemAuth.status, 401);

        const token = gerarTokenSessao({ id: 99, nome: 'Operador', role: 'operador' });
        const resComAuth = await fetch(`${baseUrl}/agenda-app/`, {
            headers: { Cookie: `autocar_session=${token}` }
        });
        assert.equal(resComAuth.status, 200);
    });
});
