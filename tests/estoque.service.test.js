const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const EstoqueService = require('../src/modules/estoque/estoque.service');

describe('EstoqueService', () => {
    it('calcula preço de venda sugerido com margem padrão (85%) e margem customizada', () => {
        assert.equal(EstoqueService.calcularPrecoVendaSugerido(100), 185);
        assert.equal(EstoqueService.calcularPrecoVendaSugerido(50, 50), 75);
        assert.equal(EstoqueService.calcularPrecoVendaSugerido(0), 0);
        assert.equal(EstoqueService.calcularPrecoVendaSugerido(-10), 0);
    });

    it('processarEstatisticas separa corretamente zerados (inclusive minimo = 0), reposicao e ranking', () => {
        const produtos = [
            { id: 1, tipo: 'FILTRO', qtd: 0, minimo: 0, compra: 25, saidas: 12 },   // zerado mesmo com minimo 0
            { id: 2, tipo: 'PASTILHA', qtd: 0, minimo: 3, compra: 80, saidas: 5 },  // zerado E reposicao
            { id: 3, tipo: 'OLEO', qtd: 2, minimo: 5, compra: 30, saidas: 20 },     // reposicao (nao zerado)
            { id: 4, tipo: 'VELA', qtd: 10, minimo: 2, compra: 15, saidas: 0 }      // normal (sem saidas)
        ];

        const stats = EstoqueService.processarEstatisticas(produtos);

        assert.equal(stats.totalItens, 4);
        assert.equal(stats.valorTotalEstoque, (2 * 30) + (10 * 15)); // 210
        assert.deepEqual(stats.zerados.map(p => p.id), [1, 2]);
        assert.deepEqual(stats.reposicao.map(p => p.id), [2, 3]);
        assert.deepEqual(stats.ranking.map(p => p.id), [3, 1, 2]);
    });

    it('processarRelatorio filtra por status e calcula margem média', () => {
        const produtos = [
            { id: 1, tipo: 'OLEO', marca: 'MOTUL', modelo: '5W30', qtd: 4, minimo: 2, compra: 50, venda: 100, saidas: 8 },
            { id: 2, tipo: 'FILTRO', marca: 'TECFIL', modelo: 'PSL55', qtd: 0, minimo: 2, compra: 20, venda: 40, saidas: 3 }
        ];

        const relPositivo = EstoqueService.processarRelatorio(produtos, { status: 'positivo' });
        assert.equal(relPositivo.resumo.totalItens, 1);
        assert.equal(relPositivo.resumo.totalCusto, 200);
        assert.equal(relPositivo.resumo.totalVendaPotencial, 400);
        assert.equal(relPositivo.resumo.margemMediaPercentual, 100);

        const relZerado = EstoqueService.processarRelatorio(produtos, { status: 'zerado' });
        assert.equal(relZerado.resumo.totalItens, 1);
        assert.equal(relZerado.produtos[0].statusEstoque, 'zerado');
    });
});
