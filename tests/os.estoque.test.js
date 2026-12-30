const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example-estoque.supabase.co';
process.env.SUPABASE_KEY = process.env.SUPABASE_KEY || 'test-key';

const osService = require('../src/modules/os/os.service');
const movimentacoesService = require('../src/modules/estoque/movimentacoes.service');
const { calcularMovimentacoesEstoqueOS, marcarItensEstoque } = osService;

describe('OSService — Baixa & Estorno Automático de Estoque', () => {
    it('integração com movimentacoesService expõe registrarMovimento como função async', () => {
        assert.equal(typeof movimentacoesService.registrarMovimento, 'function');
    });
    it('não baixa estoque em status de orçamento ou em andamento', () => {
        const pecas = [{ produto_id: 10, nome: 'Filtro de Óleo', qtd: 2 }];
        const plano = calcularMovimentacoesEstoqueOS('orcamento', pecas, []);
        assert.equal(plano.deveEstarBaixado, false);
        assert.deepEqual(plano.saidas, []);
        assert.deepEqual(plano.estornos, []);
    });

    it('gera baixa exata ao finalizar OS e ignora peças avulsas sem produto_id', () => {
        const pecas = [
            { produto_id: 10, nome: 'Filtro de Óleo', qtd: 2 },
            { produto_id: null, nome: 'Peça avulsa manual', qtd: 3 }
        ];
        const plano = calcularMovimentacoesEstoqueOS('finalizado', pecas, []);
        assert.equal(plano.deveEstarBaixado, true);
        assert.deepEqual(plano.saidas, [{ produto_id: 10, qtd: 2, nome: 'Filtro de Óleo' }]);
        assert.deepEqual(plano.estornos, []);
    });

    it('é idempotente: salvar OS já finalizada sem alterar peças não baixa duas vezes', () => {
        const pecasAntigas = marcarItensEstoque(
            [{ produto_id: 10, nome: 'Filtro de Óleo', qtd: 2 }],
            true
        );
        const pecasNovas = [{ produto_id: 10, nome: 'Filtro de Óleo', qtd: 2 }];
        const plano = calcularMovimentacoesEstoqueOS('finalizado', pecasNovas, pecasAntigas);

        assert.equal(plano.deveEstarBaixado, true);
        assert.deepEqual(plano.saidas, []);
        assert.deepEqual(plano.estornos, []);
    });

    it('calcula apenas o delta ao editar quantidades ou remover peças em OS finalizada', () => {
        const pecasAntigas = marcarItensEstoque([
            { produto_id: 10, nome: 'Filtro', qtd: 2 },
            { produto_id: 20, nome: 'Vela', qtd: 4 },
            { produto_id: 30, nome: 'Correia', qtd: 1 }
        ], true);

        const pecasNovas = [
            { produto_id: 10, nome: 'Filtro', qtd: 5 },  // +3 -> saída de 3
            { produto_id: 20, nome: 'Vela', qtd: 1 }     // -3 -> estorno de 3
            // produto 30 removido -> estorno de 1
        ];

        const plano = calcularMovimentacoesEstoqueOS('faturado', pecasNovas, pecasAntigas);
        assert.deepEqual(plano.saidas, [{ produto_id: 10, qtd: 3, nome: 'Filtro' }]);
        assert.deepEqual(plano.estornos, [
            { produto_id: 20, qtd: 3, nome: 'Vela' },
            { produto_id: 30, qtd: 1, nome: 'Correia' }
        ]);
    });

    it('estorna 100% das peças já baixadas ao cancelar ou reabrir uma OS', () => {
        const pecasAntigas = marcarItensEstoque([
            { produto_id: 10, nome: 'Filtro', qtd: 2 },
            { produto_id: 20, nome: 'Óleo 5W30', qtd: 4 }
        ], true);

        const plano = calcularMovimentacoesEstoqueOS('cancelado', pecasAntigas, pecasAntigas);
        assert.equal(plano.deveEstarBaixado, false);
        assert.deepEqual(plano.saidas, []);
        assert.deepEqual(plano.estornos, [
            { produto_id: 10, qtd: 2, nome: 'Filtro' },
            { produto_id: 20, qtd: 4, nome: 'Óleo 5W30' }
        ]);
    });
});
