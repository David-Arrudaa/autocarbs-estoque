const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function carregarUI() {
    const uiPath = path.resolve(__dirname, '../public/js/ui.js');
    const code = fs.readFileSync(uiPath, 'utf-8');
    const sandbox = {
        console,
        window: {},
        document: {
            addEventListener: () => {},
            getElementById: () => null,
            querySelectorAll: () => [],
            createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, remove() {} }),
            body: { appendChild() {} }
        },
        setTimeout
    };
    vm.createContext(sandbox);
    vm.runInContext(`${code}\nthis.__UI = UI;`, sandbox);
    return sandbox.__UI;
}

describe('Frontend UI Helpers (public/js/ui.js)', () => {
    const UI = carregarUI();

    it('parseMoeda converte corretamente valores pt-BR, decimais com ponto e entradas vazias', () => {
        assert.equal(UI.parseMoeda('1.234,56'), 1234.56);
        assert.equal(UI.parseMoeda('30,50'), 30.5);
        assert.equal(UI.parseMoeda('30.50'), 30.5);
        assert.equal(UI.parseMoeda('R$ 1.250,90'), 1250.9);
        assert.equal(UI.parseMoeda('1.200'), 1200);
        assert.equal(UI.parseMoeda(''), 0);
        assert.equal(UI.parseMoeda(null), 0);
        assert.equal(UI.parseMoeda(undefined), 0);
        assert.equal(UI.parseMoeda(45.5), 45.5);
    });

    it('escapeHtml neutraliza payloads XSS comuns', () => {
        const payload = `<img src=x onerror="alert('xss')">&`;
        const escaped = UI.escapeHtml(payload);
        assert.equal(escaped.includes('<'), false);
        assert.equal(escaped.includes('>'), false);
        assert.equal(escaped.includes('"'), false);
        assert.equal(escaped.includes("'"), false);
        assert.equal(escaped, '&lt;img src=x onerror=&quot;alert(&#039;xss&#039;)&quot;&gt;&amp;');
    });
});
