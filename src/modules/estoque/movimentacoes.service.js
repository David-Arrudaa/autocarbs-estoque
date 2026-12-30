/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Service: Movimentações de Estoque & Curva ABC
 * =========================================================
 * Persistência primária no Supabase do Estoque (tabela 'movimentacoes'),
 * garantindo funcionamento 100% resiliente na Vercel Serverless.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const supabase = require('../../config/supabase');

const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = path.join(__dirname, '../../../data');
const FILE_PATH = path.join(DATA_DIR, 'movimentacoes.json');

class MovimentacoesService {
    constructor() {
        this.cache = null;
        this.salvando = false;
    }

    /**
     * Carrega fallback local apenas quando fora da Vercel
     */
    carregarFallbackLocal() {
        if (this.cache) return this.cache;
        if (IS_VERCEL) {
            this.cache = [];
            return this.cache;
        }
        try {
            if (fs.existsSync(FILE_PATH)) {
                const raw = fs.readFileSync(FILE_PATH, 'utf-8');
                this.cache = JSON.parse(raw || '[]');
            } else {
                this.cache = [];
            }
        } catch (err) {
            console.error('[MovimentacoesService] Erro ao ler fallback local:', err.message);
            this.cache = [];
        }
        return this.cache;
    }

    async persistirFallbackLocal() {
        if (IS_VERCEL || this.salvando) return;
        this.salvando = true;
        try {
            if (!fs.existsSync(DATA_DIR)) {
                await fs.promises.mkdir(DATA_DIR, { recursive: true });
            }
            const tmpFile = `${FILE_PATH}.tmp_${Date.now()}`;
            await fs.promises.writeFile(tmpFile, JSON.stringify(this.cache || [], null, 2), 'utf-8');
            await fs.promises.rename(tmpFile, FILE_PATH);
        } catch (err) {
            console.error('[MovimentacoesService] Falha ao persistir fallback local:', err.message);
        } finally {
            this.salvando = false;
        }
    }

    /**
     * Registra uma movimentação de estoque no Supabase do Estoque
     */
    async registrarMovimento({
        produtoId,
        qtd,
        isVenda = true,
        tipo = '',
        modelo = '',
        marca = '',
        codigo = '',
        valorUnitario = 0,
        origem = 'MANUAL',
        veiculo = null,
        timestamp = new Date().toISOString()
    }) {
        const qtdNum = Math.max(1, Number(qtd) || 1);
        const vlrUnit = Math.max(0, Number(valorUnitario) || 0);
        const vlrTotal = Number((qtdNum * vlrUnit).toFixed(2));
        const criadoEm = timestamp || new Date().toISOString();

        const registroDb = {
            produto_id: Number(produtoId) || 0,
            tipo: String(tipo || '').trim().toUpperCase(),
            modelo: String(modelo || '').trim(),
            marca: String(marca || '').trim(),
            codigo: String(codigo || '').trim(),
            qtd: qtdNum,
            valor_unitario: vlrUnit,
            valor_total: vlrTotal,
            is_venda: Boolean(isVenda),
            origem: String(origem || 'MANUAL'),
            veiculo: veiculo ? String(veiculo).trim() : null,
            criado_em: criadoEm
        };

        try {
            const { data, error } = await supabase
                .from('movimentacoes')
                .insert([registroDb])
                .select()
                .single();

            if (!error && data) {
                return data;
            }
            if (error && error.code !== '42P01' && !String(error.message || '').includes('schema cache')) {
                console.error('[MovimentacoesService] Erro ao inserir no Supabase:', error.message);
            }
        } catch (err) {
            console.error('[MovimentacoesService] Falha de rede ao gravar movimentação:', err.message);
        }

        // Fallback local (apenas ambiente dev caso a tabela ainda não tenha sido criada)
        const movimentoLocal = {
            id: `mov_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
            produtoId: String(produtoId),
            tipo: registroDb.tipo,
            modelo: registroDb.modelo,
            marca: registroDb.marca,
            codigo: registroDb.codigo,
            qtd: qtdNum,
            valorUnitario: vlrUnit,
            valorTotal: vlrTotal,
            isVenda: Boolean(isVenda),
            origem: registroDb.origem,
            veiculo: registroDb.veiculo,
            timestamp: criadoEm
        };
        const lista = this.carregarFallbackLocal();
        lista.push(movimentoLocal);
        await this.persistirFallbackLocal();
        return movimentoLocal;
    }

    /**
     * Busca movimentações de venda do período no Supabase (com fallback local se tabela não existir)
     */
    async obterMovimentos({ de, ate, produtoId = null } = {}) {
        try {
            let query = supabase
                .from('movimentacoes')
                .select('produto_id, qtd, valor_unitario, valor_total, is_venda, criado_em')
                .eq('is_venda', true);

            if (produtoId) {
                query = query.eq('produto_id', Number(produtoId));
            }
            if (de) {
                query = query.gte('criado_em', de instanceof Date ? de.toISOString() : new Date(de).toISOString());
            }
            if (ate) {
                query = query.lte('criado_em', ate instanceof Date ? ate.toISOString() : new Date(ate).toISOString());
            }

            const { data, error } = await query.limit(10000);
            if (!error && Array.isArray(data)) {
                return data.map(m => ({
                    produtoId: String(m.produto_id),
                    qtd: Number(m.qtd) || 0,
                    valorUnitario: Number(m.valor_unitario) || 0,
                    valorTotal: Number(m.valor_total) || ((Number(m.qtd) || 0) * (Number(m.valor_unitario) || 0)),
                    isVenda: Boolean(m.is_venda),
                    timestamp: m.criado_em
                }));
            }
        } catch (err) {
            console.warn('[MovimentacoesService] Fallback local em obterMovimentos:', err.message);
        }

        const lista = this.carregarFallbackLocal();
        const dataInicio = de ? new Date(de) : null;
        const dataFim = ate ? new Date(ate) : null;

        return lista.filter(m => {
            if (!m.isVenda) return false;
            if (produtoId && String(m.produtoId) !== String(produtoId)) return false;
            const dataMov = new Date(m.timestamp);
            if (dataInicio && dataMov < dataInicio) return false;
            if (dataFim && dataMov > dataFim) return false;
            return true;
        });
    }

    /**
     * Calcula as métricas agregadas de saídas para uma lista de produtos por período (Curva ABC)
     */
    async calcularMetricasPeriodo({ periodo = 'anual', de = null, ate = null, produtos = [] }) {
        const agora = new Date();
        let dataInicio = null;
        let dataFim = null;
        let rotuloPeriodo = 'Anual (Consolidado)';

        if (periodo === '30dias') {
            dataInicio = new Date(agora.getTime() - 30 * 24 * 60 * 60 * 1000);
            dataFim = new Date();
            rotuloPeriodo = 'Últimos 30 Dias';
        } else if (periodo === '90dias') {
            dataInicio = new Date(agora.getTime() - 90 * 24 * 60 * 60 * 1000);
            dataFim = new Date();
            rotuloPeriodo = 'Últimos 90 Dias';
        } else if (periodo === 'personalizado') {
            if (de) {
                const [y, m, d] = de.split('-').map(Number);
                dataInicio = new Date(y, m - 1, d, 0, 0, 0, 0);
            }
            if (ate) {
                const [y, m, d] = ate.split('-').map(Number);
                dataFim = new Date(y, m - 1, d, 23, 59, 59, 999);
            } else {
                dataFim = new Date();
            }
            rotuloPeriodo = `Personalizado (${de || 'Início'} até ${ate || 'Hoje'})`;
        } else {
            rotuloPeriodo = `Ano ${agora.getFullYear()} (Consolidado)`;
        }

        const agrupado = {};
        if (dataInicio || dataFim) {
            const movs = await this.obterMovimentos({ de: dataInicio, ate: dataFim });
            for (const m of movs) {
                const pid = String(m.produtoId);
                if (!agrupado[pid]) {
                    agrupado[pid] = { saidas: 0, faturamento: 0 };
                }
                agrupado[pid].saidas += Number(m.qtd) || 0;
                agrupado[pid].faturamento += Number(m.valorTotal) || ((Number(m.qtd) || 0) * (Number(m.valorUnitario) || 0));
            }
        }

        const ranking = [];
        for (const p of produtos) {
            const venda = Number(p.venda) || 0;
            const compra = Number(p.compra) || 0;
            const qtd = Number(p.qtd) || 0;
            const minimo = Number(p.minimo) || 0;

            let saidas = 0;
            let faturamento = 0;

            if (periodo === 'anual') {
                const pid = String(p.id);
                const doPeriodo = agrupado[pid]?.saidas || 0;
                saidas = Math.max(Number(p.saidas) || 0, doPeriodo);
                faturamento = saidas * venda;
            } else {
                const pid = String(p.id);
                saidas = agrupado[pid]?.saidas || 0;
                faturamento = agrupado[pid]?.faturamento || (saidas * venda);
            }

            if (saidas > 0) {
                ranking.push({
                    id: p.id,
                    tipo: p.tipo,
                    marca: p.marca,
                    modelo: p.modelo,
                    codigo: p.codigo,
                    qtd,
                    minimo,
                    compra,
                    venda,
                    saidas,
                    faturamento,
                    periodoSaidas: saidas,
                    periodoFaturamento: faturamento
                });
            }
        }

        ranking.sort((a, b) => b.saidas - a.saidas);

        return {
            periodo,
            rotuloPeriodo,
            dataInicio: dataInicio ? dataInicio.toISOString() : null,
            dataFim: dataFim ? dataFim.toISOString() : null,
            totalItensComSaida: ranking.length,
            ranking
        };
    }
}

module.exports = new MovimentacoesService();
