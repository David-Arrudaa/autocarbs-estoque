const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

// Garante variáveis mínimas para rodar testes isoladamente sem .env
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test_secret_autocarbs_2026';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example-estoque.supabase.co';
process.env.SUPABASE_KEY = process.env.SUPABASE_KEY || 'test-key';

const {
    gerarTokenSessao,
    validarTokenSessao,
    exigirRole
} = require('../src/middlewares/auth');

function mockRes() {
    const res = { statusCode: 200, body: null };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (payload) => { res.body = payload; return res; };
    return res;
}

describe('Auth & RBAC Middleware', () => {
    it('gera e valida token de sessão com id, nome e role corretos', () => {
        const token = gerarTokenSessao({ id: 42, nome: 'David', role: 'admin' });
        assert.equal(typeof token, 'string');
        assert.equal(token.split('.').length, 2);

        const payload = validarTokenSessao(token);
        assert.ok(payload);
        assert.equal(payload.id, 42);
        assert.equal(payload.nome, 'David');
        assert.equal(payload.role, 'admin');
        assert.ok(payload.exp > Date.now());
    });

    it('rejeita token com assinatura adulterada ou de tamanho diferente sem lançar RangeError', () => {
        const token = gerarTokenSessao({ id: 1, nome: 'Teste', role: 'operador' });
        const [payloadB64] = token.split('.');

        // Assinatura curta (antes causava RangeError no timingSafeEqual)
        assert.equal(validarTokenSessao(`${payloadB64}.abc`), false);
        // Assinatura do mesmo tamanho mas inválida
        assert.equal(validarTokenSessao(`${payloadB64}.${'0'.repeat(64)}`), false);
        // Token ausente / malformado
        assert.equal(validarTokenSessao(null), false);
        assert.equal(validarTokenSessao(''), false);
        assert.equal(validarTokenSessao('apenas-uma-parte'), false);
    });

    it('rejeita token expirado', () => {
        const payloadExpirado = {
            id: 7,
            nome: 'Expirado',
            role: 'operador',
            exp: Date.now() - 5000,
            rnd: '12345678'
        };
        const str = Buffer.from(JSON.stringify(payloadExpirado)).toString('base64');
        const sig = crypto.createHmac('sha256', process.env.SESSION_SECRET).update(str).digest('hex');
        assert.equal(validarTokenSessao(`${str}.${sig}`), false);
    });

    it('exigirRole bloqueia operador (403), libera supervisor quando permitido e libera admin sempre', () => {
        const mwSup = exigirRole('supervisor', 'admin');
        const mwAdm = exigirRole('admin');

        // Sem usuário -> 401
        const resUnauth = mockRes();
        let nextCalled = false;
        mwSup({}, resUnauth, () => { nextCalled = true; });
        assert.equal(nextCalled, false);
        assert.equal(resUnauth.statusCode, 401);

        // Operador -> 403
        const resOp = mockRes();
        mwSup({ user: { role: 'operador' } }, resOp, () => { nextCalled = true; });
        assert.equal(nextCalled, false);
        assert.equal(resOp.statusCode, 403);

        // Supervisor -> passa em supervisor/admin, bloqueia em admin-only
        let supPassed = false;
        mwSup({ user: { role: 'supervisor' } }, mockRes(), () => { supPassed = true; });
        assert.equal(supPassed, true);

        const resSupAdm = mockRes();
        mwAdm({ user: { role: 'supervisor' } }, resSupAdm, () => {});
        assert.equal(resSupAdm.statusCode, 403);

        // Admin -> passa sempre
        let admPassed = false;
        mwAdm({ user: { role: 'admin' } }, mockRes(), () => { admPassed = true; });
        assert.equal(admPassed, true);
    });
});
