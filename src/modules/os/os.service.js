/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Service: Gestão de Ordens de Serviço (OS)
 * =========================================================
 * Persistência primária no Supabase do Estoque (tabela 'ordens_servico').
 * Fallback local em 'data/ordens_servico.json' apenas se a tabela ainda
 * não tiver sido criada no Supabase (ambiente dev / pré-migração).
 * =========================================================
 */

const fs = require('fs');
const path = require('path');
const { supabase } = require('../../config/supabase');
const auditoriaService = require('../auditoria/auditoria.service');
const movimentacoesService = require('../estoque/movimentacoes.service');

const IS_VERCEL = Boolean(process.env.VERCEL);
const FILE_PATH = path.join(__dirname, '../../../data/ordens_servico.json');
const COLUNAS_ORDENACAO_OS = new Set(['id', 'numero', 'cliente_nome', 'data_inicial', 'valor_total', 'status', 'created_at', 'updated_at']);
const STATUS_PERMITIDOS = new Set(['orcamento', 'aberto', 'aberta', 'em_andamento', 'aguardando_pecas', 'aguardando_peca', 'finalizado', 'finalizada', 'faturado', 'faturada', 'cancelado', 'cancelada']);
const STATUS_BAIXA_ESTOQUE = new Set(['finalizado', 'finalizada', 'faturado', 'faturada']);

function normalizarProdutoId(item) {
    const raw = item && (item.produto_id ?? item.produtoId);
    if (raw === null || raw === undefined || raw === '') return null;
    const num = Number(raw);
    return Number.isInteger(num) && num > 0 ? num : null;
}

/**
 * Calcula exatamente os deltas de baixa e estorno de estoque para uma OS,
 * garantindo idempotência (nunca baixa duas vezes o mesmo item).
 */
function calcularMovimentacoesEstoqueOS(statusNovo, itensNovos = [], itensAntigos = []) {
    const statusNorm = String(statusNovo || '').toLowerCase();
    const deveEstarBaixado = STATUS_BAIXA_ESTOQUE.has(statusNorm);

    const mapaJaBaixado = new Map();
    const mapaNomes = new Map();

    for (const item of (Array.isArray(itensAntigos) ? itensAntigos : [])) {
        const pid = normalizarProdutoId(item);
        if (!pid) continue;
        if (item.nome) mapaNomes.set(pid, String(item.nome));
        if (item.baixado_estoque) {
            const qtdBaixada = Math.max(0, Number(item.qtd_baixada ?? item.qtd) || 0);
            if (qtdBaixada > 0) {
                mapaJaBaixado.set(pid, (mapaJaBaixado.get(pid) || 0) + qtdBaixada);
            }
        }
    }

    const mapaDesejado = new Map();
    if (deveEstarBaixado) {
        for (const item of (Array.isArray(itensNovos) ? itensNovos : [])) {
            const pid = normalizarProdutoId(item);
            if (!pid) continue;
            if (item.nome) mapaNomes.set(pid, String(item.nome));
            const qtd = Math.max(1, Number(item.qtd) || 1);
            mapaDesejado.set(pid, (mapaDesejado.get(pid) || 0) + qtd);
        }
    }

    const todosIds = new Set([...mapaJaBaixado.keys(), ...mapaDesejado.keys()]);
    const saidas = [];
    const estornos = [];

    for (const pid of todosIds) {
        const ja = mapaJaBaixado.get(pid) || 0;
        const desejado = mapaDesejado.get(pid) || 0;
        const delta = desejado - ja;
        const nome = mapaNomes.get(pid) || `Produto #${pid}`;

        if (delta > 0) {
            saidas.push({ produto_id: pid, qtd: delta, nome });
        } else if (delta < 0) {
            estornos.push({ produto_id: pid, qtd: Math.abs(delta), nome });
        }
    }

    return { deveEstarBaixado, saidas, estornos };
}

function marcarItensEstoque(itensPecas = [], deveEstarBaixado = false) {
    return itensPecas.map(item => {
        const pid = normalizarProdutoId(item);
        if (!pid) {
            return { ...item, baixado_estoque: false, qtd_baixada: 0 };
        }
        return {
            ...item,
            produto_id: pid,
            baixado_estoque: Boolean(deveEstarBaixado),
            qtd_baixada: deveEstarBaixado ? Math.max(1, Number(item.qtd) || 1) : 0
        };
    });
}

function escaparFiltroOr(valor) {
    return String(valor || '')
        .replace(/[,()*]/g, '')
        .replace(/[\\%_]/g, (c) => `\\${c}`);
}

class OSService {
    constructor() {
        this.supabaseTabelaDisponivel = null;
    }

    async testarSupabase() {
        if (this.supabaseTabelaDisponivel === true) return true;
        try {
            const { error } = await supabase.from('ordens_servico').select('id').limit(1);
            if (!error) {
                this.supabaseTabelaDisponivel = true;
                return true;
            }
            if (error.code === '42P01' || String(error.message || '').includes('schema cache')) {
                this.supabaseTabelaDisponivel = false;
                return false;
            }
        } catch (_) {}
        return false;
    }

    lerArquivoJSON() {
        try {
            if (!fs.existsSync(FILE_PATH)) return [];
            const data = fs.readFileSync(FILE_PATH, 'utf-8');
            return JSON.parse(data || '[]');
        } catch (err) {
            console.error('[OSService] Erro ao ler ordens_servico.json:', err.message);
            return [];
        }
    }

    salvarArquivoJSON(lista) {
        if (IS_VERCEL) return false;
        try {
            const dir = path.dirname(FILE_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(FILE_PATH, JSON.stringify(lista, null, 2), 'utf-8');
            return true;
        } catch (err) {
            console.error('[OSService] Erro ao gravar ordens_servico.json:', err.message);
            return false;
        }
    }

    normalizarRegistro(os) {
        if (!os) return null;
        return {
            id: Number(os.id),
            numero: String(os.numero || os.id),
            cliente_id: os.cliente_id ? Number(os.cliente_id) : null,
            cliente_nome: (os.cliente_nome || os.cliente || 'CLIENTE NÃO IDENTIFICADO').trim().toUpperCase(),
            cliente_telefone: os.cliente_telefone || '',
            veiculo_modelo: (os.veiculo_modelo || os.veiculo || '').trim().toUpperCase(),
            veiculo_ano: String(os.veiculo_ano || os.ano || '').trim(),
            veiculo_placa: (os.veiculo_placa || os.placa || '').trim().toUpperCase(),
            veiculo_km: String(os.veiculo_km || os.km || ''),
            veiculo_chassi: (os.veiculo_chassi || os.chassi || '').trim().toUpperCase(),
            responsavel: (os.responsavel || os.usuario_nome || 'AUTOCAR BS').trim().toUpperCase(),
            criado_por: (os.criado_por || os.usuario_criacao || os.responsavel || 'AUTOCAR BS').trim().toUpperCase(),
            usuario_criacao: (os.usuario_criacao || os.criado_por || os.responsavel || 'AUTOCAR BS').trim().toUpperCase(),
            atualizado_por: os.atualizado_por || null,
            usuario_id: os.usuario_id || null,
            usuario_nome: os.usuario_nome || (os.responsavel && os.responsavel !== 'AUTOCAR BS' ? os.responsavel : null),
            data_inicial: os.data_inicial || (os.created_at ? String(os.created_at).split('T')[0] : new Date().toISOString().split('T')[0]),
            data_final: os.data_final || '',
            valor_pecas: Number(os.valor_pecas) || 0,
            valor_servicos: Number(os.valor_servicos) || 0,
            valor_desconto: Number(os.valor_desconto) || 0,
            valor_total: Number(os.valor_total !== undefined ? os.valor_total : (os.total || 0)),
            status: (os.status || 'orcamento').toLowerCase(),
            termo_garantia: os.termo_garantia || '90 dias',
            descricao_problema: os.descricao_problema || os.observacao || '',
            laudo_tecnico: os.relatorio_tecnico || os.laudo_tecnico || '',
            relatorio_tecnico: os.relatorio_tecnico || os.laudo_tecnico || '',
            itens_pecas: Array.isArray(os.itens_pecas) ? os.itens_pecas : [],
            itens_servicos: Array.isArray(os.itens_servicos) ? os.itens_servicos : [],
            observacoes: os.observacoes || '',
            created_at: os.created_at || new Date().toISOString(),
            updated_at: os.updated_at || new Date().toISOString()
        };
    }

    /**
     * Lista ordens de serviço com paginação e filtros diretamente no Supabase do Estoque
     */
    async listar({ pagina = 1, limite = 15, busca = '', status = '', dataInicial = '', dataFinal = '', ordenarPor = 'id', ordem = 'desc' }) {
        const pag = Math.max(1, parseInt(pagina, 10) || 1);
        const lim = Math.max(1, Math.min(100, parseInt(limite, 10) || 15));
        const colOrd = COLUNAS_ORDENACAO_OS.has(ordenarPor) ? ordenarPor : 'id';
        const ascending = String(ordem || 'desc').toLowerCase() === 'asc';

        const useSupabase = await this.testarSupabase();
        if (useSupabase) {
            let query = supabase.from('ordens_servico').select('*', { count: 'exact' });

            if (busca && busca.trim()) {
                const safe = escaparFiltroOr(busca.trim());
                if (safe) {
                    query = query.or(
                        `numero.ilike.%${safe}%,cliente_nome.ilike.%${safe}%,veiculo_modelo.ilike.%${safe}%,veiculo_placa.ilike.%${safe}%,responsavel.ilike.%${safe}%`
                    );
                }
            }
            if (status && status !== 'todos') {
                query = query.eq('status', String(status).toLowerCase());
            }
            if (dataInicial) {
                query = query.gte('data_inicial', dataInicial);
            }
            if (dataFinal) {
                query = query.lte('data_inicial', dataFinal);
            }

            const offset = (pag - 1) * lim;
            const { data, count, error } = await query
                .order(colOrd, { ascending })
                .range(offset, offset + lim - 1);

            if (error) throw error;

            const total = count || 0;
            return {
                ordens: (data || []).map(os => this.normalizarRegistro(os)),
                total,
                pagina: pag,
                limite: lim,
                totalPaginas: Math.ceil(total / lim) || 1
            };
        }

        // Fallback local (apenas antes da migration SQL ser executada)
        let lista = this.lerArquivoJSON().map(os => this.normalizarRegistro(os));
        if (busca && busca.trim()) {
            const termo = busca.trim().toLowerCase();
            lista = lista.filter(os =>
                String(os.numero || os.id || '').toLowerCase().includes(termo) ||
                String(os.cliente_nome || '').toLowerCase().includes(termo) ||
                String(os.veiculo_modelo || '').toLowerCase().includes(termo) ||
                String(os.veiculo_placa || '').toLowerCase().includes(termo) ||
                String(os.responsavel || '').toLowerCase().includes(termo)
            );
        }
        if (status && status !== 'todos') lista = lista.filter(os => os.status === status);
        if (dataInicial) lista = lista.filter(os => (os.data_inicial || '') >= dataInicial);
        if (dataFinal) lista = lista.filter(os => (os.data_inicial || '') <= dataFinal);

        lista.sort((a, b) => {
            let valA = a[colOrd] !== undefined ? a[colOrd] : a.id;
            let valB = b[colOrd] !== undefined ? b[colOrd] : b.id;
            if (typeof valA === 'string') valA = valA.toLowerCase();
            if (typeof valB === 'string') valB = valB.toLowerCase();
            if (valA < valB) return ascending ? -1 : 1;
            if (valA > valB) return ascending ? 1 : -1;
            return 0;
        });

        const total = lista.length;
        const inicio = (pag - 1) * lim;
        return {
            ordens: lista.slice(inicio, inicio + lim),
            total,
            pagina: pag,
            limite: lim,
            totalPaginas: Math.ceil(total / lim) || 1
        };
    }

    /**
     * Obtém uma OS completa por ID ou Número
     */
    async obterPorId(id) {
        const idLimpo = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
        if (!idLimpo) return null;

        const useSupabase = await this.testarSupabase();
        if (useSupabase) {
            const isNumeric = /^\d+$/.test(idLimpo);
            let query = supabase.from('ordens_servico').select('*');
            query = isNumeric ? query.or(`id.eq.${idLimpo},numero.eq.${idLimpo}`) : query.eq('numero', idLimpo);

            const { data, error } = await query.maybeSingle();
            if (error) throw error;
            return data ? this.normalizarRegistro(data) : null;
        }

        const locais = this.lerArquivoJSON();
        const encontrado = locais.find(os => String(os.id) === idLimpo || String(os.numero) === idLimpo);
        return encontrado ? this.normalizarRegistro(encontrado) : null;
    }

    /**
     * Aplica baixas e estornos de estoque de forma atômica via RPCs do Supabase Estoque,
     * com rollback automático em caso de erro. Quando `permitirNegativo` é true (após confirmação
     * do operador), permite que o saldo fique negativo para regularização posterior na entrada.
     */
    async aplicarMovimentacoesEstoque({ saidas = [], estornos = [] }, contextoOS = {}, { permitirNegativo = false } = {}) {
        const resumo = { baixados: 0, estornados: 0, negativos: [] };
        if (saidas.length === 0 && estornos.length === 0) return resumo;

        const saidasAplicadas = [];
        const veiculoRef = [
            contextoOS.numero ? `OS #${contextoOS.numero}` : 'OS',
            contextoOS.placa || contextoOS.veiculo || ''
        ].filter(Boolean).join(' - ');

        try {
            for (const s of saidas) {
                let linha = null;

                const { data, error } = await supabase.rpc('registrar_saida_estoque', {
                    p_produto_id: s.produto_id,
                    p_qtd: s.qtd,
                    p_venda: true
                });

                if (error) {
                    const msg = String(error.message || '');
                    if (msg.includes('ESTOQUE_INSUFICIENTE')) {
                        const saldoAtual = Number(msg.split(':')[1] ?? 0);
                        const saldoResultante = saldoAtual - s.qtd;

                        if (!permitirNegativo) {
                            const errSaldo = new Error(
                                `Estoque insuficiente para "${s.nome}" (atual: ${saldoAtual}, necessário: ${s.qtd}, ficará: ${saldoResultante}).`
                            );
                            errSaldo.status = 409;
                            errSaldo.code = 'ESTOQUE_INSUFICIENTE';
                            errSaldo.detalhes = {
                                produto_id: s.produto_id,
                                produto: s.nome,
                                saldoAtual,
                                necessario: s.qtd,
                                saldoResultante
                            };
                            throw errSaldo;
                        }

                        // Operador confirmou finalizar deixando negativo para regularizar depois
                        const { data: prodAtual, error: errBusca } = await supabase
                            .from('produtos')
                            .select('id, tipo, modelo, marca, codigo, venda, qtd, saidas')
                            .eq('id', s.produto_id)
                            .maybeSingle();

                        if (errBusca) throw errBusca;
                        if (!prodAtual) continue;

                        const novaQtdNegativa = (Number(prodAtual.qtd) || 0) - s.qtd;
                        const novasSaidas = (Number(prodAtual.saidas) || 0) + s.qtd;

                        const { error: errUpd } = await supabase
                            .from('produtos')
                            .update({ qtd: novaQtdNegativa, saidas: novasSaidas })
                            .eq('id', s.produto_id);

                        if (errUpd) {
                            if (errUpd.code === '23514') {
                                const errCheck = new Error(
                                    'O banco de dados do Estoque ainda possui uma trava impedindo saldo negativo na tabela produtos. Execute o SQL de liberação de estoque negativo no Supabase do Estoque.'
                                );
                                errCheck.status = 400;
                                throw errCheck;
                            }
                            throw errUpd;
                        }

                        linha = { ...prodAtual, nova_qtd: novaQtdNegativa };
                        resumo.negativos.push({ produto_id: s.produto_id, nome: s.nome, nova_qtd: novaQtdNegativa });
                    } else {
                        throw error;
                    }
                } else {
                    linha = Array.isArray(data) ? data[0] : data;
                }

                if (!linha) continue; // Produto não existe mais no catálogo

                saidasAplicadas.push(s);
                resumo.baixados += s.qtd;

                movimentacoesService.registrarMovimento({
                    produtoId: linha.id,
                    tipo: linha.tipo,
                    modelo: linha.modelo,
                    marca: linha.marca || '',
                    codigo: linha.codigo || '',
                    qtd: s.qtd,
                    valorUnitario: Number(linha.venda) || 0,
                    isVenda: true,
                    origem: 'OS',
                    veiculo: veiculoRef
                }).catch(() => {});
            }
        } catch (err) {
            // Rollback atômico das saídas já aplicadas nesta mesma operação
            for (const aplicada of saidasAplicadas) {
                await supabase.rpc('registrar_entrada_estoque', {
                    p_produto_id: aplicada.produto_id,
                    p_qtd: aplicada.qtd,
                    p_devolucao: true
                }).catch(() => {});
            }
            throw err;
        }

        for (const e of estornos) {
            const { error } = await supabase.rpc('registrar_entrada_estoque', {
                p_produto_id: e.produto_id,
                p_qtd: e.qtd,
                p_devolucao: true
            });
            if (!error) {
                resumo.estornados += e.qtd;
            }
        }

        return resumo;
    }

    /**
     * Cria ou atualiza uma Ordem de Serviço (Supabase-first no banco do Estoque)
     */
    async salvar(dados, usuarioInfo = null) {
        const agora = new Date().toISOString();
        const usuarioObj = (usuarioInfo && typeof usuarioInfo === 'object')
            ? usuarioInfo
            : { id: usuarioInfo || null, nome: 'Operador Padrão' };
        const usuarioId = usuarioObj.id && String(usuarioObj.id).length === 36 ? usuarioObj.id : null;
        const usuarioNome = usuarioObj.nome ? String(usuarioObj.nome).trim().toUpperCase() : null;

        // Cálculo autoritativo de totais no servidor
        const itensPecas = (Array.isArray(dados.itens_pecas) ? dados.itens_pecas : []).map(p => {
            const qtd = Math.max(1, Number(p.qtd) || 1);
            const preco = Math.max(0, Number(p.preco) || 0);
            return { ...p, qtd, preco, subtotal: Number((qtd * preco).toFixed(2)) };
        });
        const itensServicos = (Array.isArray(dados.itens_servicos) ? dados.itens_servicos : []).map(s => {
            const qtd = Math.max(1, Number(s.qtd) || 1);
            const preco = Math.max(0, Number(s.preco) || 0);
            return { ...s, qtd, preco, subtotal: Number((qtd * preco).toFixed(2)) };
        });

        const valorPecas = Number(itensPecas.reduce((acc, p) => acc + p.subtotal, 0).toFixed(2));
        const valorServicos = Number(itensServicos.reduce((acc, s) => acc + s.subtotal, 0).toFixed(2));
        const valorDesconto = Math.max(0, Number(dados.valor_desconto) || 0);
        const valorTotal = Number(Math.max(0, (valorPecas + valorServicos) - valorDesconto).toFixed(2));
        const statusNormalizado = STATUS_PERMITIDOS.has(String(dados.status || '').toLowerCase())
            ? String(dados.status).toLowerCase()
            : null;

        const useSupabase = await this.testarSupabase();

        if (dados.id) {
            const registroAntigo = await this.obterPorId(dados.id);
            if (!registroAntigo) {
                const erro = new Error('Ordem de serviço não encontrada para edição.');
                erro.status = 404;
                throw erro;
            }

            const criadorOriginal = (registroAntigo.criado_por || registroAntigo.usuario_criacao || registroAntigo.responsavel || usuarioNome || 'AUTOCAR BS').trim().toUpperCase();
            const relatorioTexto = dados.relatorio_tecnico !== undefined
                ? dados.relatorio_tecnico
                : (dados.laudo_tecnico !== undefined ? dados.laudo_tecnico : (registroAntigo.relatorio_tecnico || registroAntigo.laudo_tecnico || ''));

            const statusFinal = statusNormalizado || registroAntigo.status || 'orcamento';
            const permitirNegativo = Boolean(dados.permitir_estoque_negativo);
            const planoEstoque = calcularMovimentacoesEstoqueOS(statusFinal, itensPecas, registroAntigo.itens_pecas);
            const resumoEstoque = useSupabase
                ? await this.aplicarMovimentacoesEstoque(planoEstoque, {
                    numero: dados.numero || registroAntigo.numero || registroAntigo.id,
                    placa: dados.veiculo_placa !== undefined ? dados.veiculo_placa : registroAntigo.veiculo_placa,
                    veiculo: dados.veiculo_modelo !== undefined ? dados.veiculo_modelo : registroAntigo.veiculo_modelo
                }, { permitirNegativo })
                : { baixados: 0, estornados: 0, negativos: [] };
            const itensPecasMarcados = marcarItensEstoque(itensPecas, planoEstoque.deveEstarBaixado);

            const updatePayload = {
                numero: String(dados.numero || registroAntigo.numero || registroAntigo.id),
                cliente_id: dados.cliente_id !== undefined ? (dados.cliente_id ? Number(dados.cliente_id) : null) : registroAntigo.cliente_id,
                cliente_nome: dados.cliente_nome !== undefined ? String(dados.cliente_nome || 'CLIENTE NÃO IDENTIFICADO').trim().toUpperCase() : registroAntigo.cliente_nome,
                cliente_telefone: dados.cliente_telefone !== undefined ? String(dados.cliente_telefone || '').trim() : registroAntigo.cliente_telefone,
                veiculo_modelo: dados.veiculo_modelo !== undefined ? String(dados.veiculo_modelo || '').trim().toUpperCase() : registroAntigo.veiculo_modelo,
                veiculo_ano: dados.veiculo_ano !== undefined ? String(dados.veiculo_ano || '').trim() : registroAntigo.veiculo_ano,
                veiculo_placa: dados.veiculo_placa !== undefined ? String(dados.veiculo_placa || '').trim().toUpperCase() : registroAntigo.veiculo_placa,
                veiculo_km: dados.veiculo_km !== undefined ? String(dados.veiculo_km || '').trim() : registroAntigo.veiculo_km,
                veiculo_chassi: dados.veiculo_chassi !== undefined ? String(dados.veiculo_chassi || '').trim().toUpperCase() : registroAntigo.veiculo_chassi,
                data_inicial: dados.data_inicial !== undefined ? String(dados.data_inicial || '') : registroAntigo.data_inicial,
                data_final: dados.data_final !== undefined ? String(dados.data_final || '') : registroAntigo.data_final,
                status: statusFinal,
                termo_garantia: dados.termo_garantia !== undefined ? String(dados.termo_garantia || '90 dias') : registroAntigo.termo_garantia,
                descricao_problema: dados.descricao_problema !== undefined ? String(dados.descricao_problema || '').trim() : registroAntigo.descricao_problema,
                observacoes: dados.observacoes !== undefined ? String(dados.observacoes || '').trim() : registroAntigo.observacoes,
                itens_pecas: itensPecasMarcados,
                itens_servicos: itensServicos,
                criado_por: criadorOriginal,
                usuario_criacao: criadorOriginal,
                responsavel: dados.responsavel !== undefined
                    ? String(dados.responsavel || 'AUTOCAR BS').trim().toUpperCase()
                    : (registroAntigo.responsavel || criadorOriginal),
                atualizado_por: usuarioNome || null,
                laudo_tecnico: String(relatorioTexto || '').trim(),
                relatorio_tecnico: String(relatorioTexto || '').trim(),
                valor_pecas: valorPecas,
                valor_servicos: valorServicos,
                valor_desconto: valorDesconto,
                valor_total: valorTotal,
                updated_at: agora
            };

            let atualizado = { ...registroAntigo, ...updatePayload };
            if (useSupabase) {
                const { data, error } = await supabase
                    .from('ordens_servico')
                    .update(updatePayload)
                    .eq('id', registroAntigo.id)
                    .select()
                    .single();
                if (error) throw error;
                if (data) atualizado = this.normalizarRegistro(data);
            } else {
                const lista = this.lerArquivoJSON();
                const idx = lista.findIndex(os => String(os.id) === String(registroAntigo.id));
                if (idx !== -1) lista[idx] = atualizado;
                else lista.unshift(atualizado);
                this.salvarArquivoJSON(lista);
            }

            auditoriaService.registrar({
                usuario: usuarioObj,
                acao: 'EDICAO',
                tabela: 'ordens_servico',
                registroId: String(atualizado.id),
                detalhes: {
                    numero: atualizado.numero,
                    cliente: atualizado.cliente_nome,
                    status: atualizado.status,
                    total: atualizado.valor_total,
                    estoque: resumoEstoque
                }
            }).catch(() => {});

            return { ...atualizado, estoque_movimento: resumoEstoque };
        }

        // Nova OS
        let respNova = (dados.responsavel || '').trim();
        if (!respNova || respNova.toUpperCase() === 'AUTOCAR BS') {
            respNova = usuarioNome || (dados.usuario_nome ? dados.usuario_nome.trim() : '') || 'AUTOCAR BS';
        }
        const nomeCriador = (usuarioNome || respNova).toUpperCase();
        const relatorioTextoNovo = String(dados.relatorio_tecnico !== undefined ? dados.relatorio_tecnico : (dados.laudo_tecnico || '')).trim();
        const statusNovoOS = statusNormalizado || 'orcamento';
        const permitirNegativoNovo = Boolean(dados.permitir_estoque_negativo);
        const planoEstoqueNovo = calcularMovimentacoesEstoqueOS(statusNovoOS, itensPecas, []);
        const resumoEstoqueNovo = useSupabase
            ? await this.aplicarMovimentacoesEstoque(planoEstoqueNovo, {
                numero: dados.numero || 'NOVA',
                placa: dados.veiculo_placa,
                veiculo: dados.veiculo_modelo
            }, { permitirNegativo: permitirNegativoNovo })
            : { baixados: 0, estornados: 0, negativos: [] };
        const itensPecasNovosMarcados = marcarItensEstoque(itensPecas, planoEstoqueNovo.deveEstarBaixado);

        const baseNovaOS = {
            cliente_id: dados.cliente_id ? Number(dados.cliente_id) : null,
            cliente_nome: (dados.cliente_nome || 'CLIENTE NÃO IDENTIFICADO').trim().toUpperCase(),
            cliente_telefone: (dados.cliente_telefone || '').trim(),
            veiculo_modelo: (dados.veiculo_modelo || '').trim().toUpperCase(),
            veiculo_ano: (dados.veiculo_ano || '').trim(),
            veiculo_placa: (dados.veiculo_placa || '').trim().toUpperCase(),
            veiculo_km: (dados.veiculo_km || '').trim(),
            veiculo_chassi: (dados.veiculo_chassi || '').trim().toUpperCase(),
            responsavel: nomeCriador,
            criado_por: nomeCriador,
            usuario_criacao: nomeCriador,
            usuario_id: usuarioId,
            usuario_nome: nomeCriador,
            data_inicial: dados.data_inicial || agora.split('T')[0],
            data_final: dados.data_final || '',
            valor_pecas: valorPecas,
            valor_servicos: valorServicos,
            valor_desconto: valorDesconto,
            valor_total: valorTotal,
            status: statusNovoOS,
            termo_garantia: dados.termo_garantia || '90 dias',
            descricao_problema: (dados.descricao_problema || '').trim(),
            laudo_tecnico: relatorioTextoNovo,
            relatorio_tecnico: relatorioTextoNovo,
            itens_pecas: itensPecasNovosMarcados,
            itens_servicos: itensServicos,
            observacoes: (dados.observacoes || '').trim(),
            created_at: agora,
            updated_at: agora
        };

        let criada = null;
        if (useSupabase) {
            // Gera próximo número sequencial de OS consultando o maior ID no banco
            let numeroOS = dados.numero ? String(dados.numero).trim() : '';
            if (!numeroOS) {
                const { data: ultima } = await supabase
                    .from('ordens_servico')
                    .select('id')
                    .order('id', { ascending: false })
                    .limit(1)
                    .maybeSingle();
                const proximoNum = Math.max(Number(ultima?.id || 1350), 1350) + 1;
                numeroOS = String(proximoNum);
            }

            const { data, error } = await supabase
                .from('ordens_servico')
                .insert([{ ...baseNovaOS, numero: numeroOS }])
                .select()
                .single();
            if (error) throw error;
            criada = this.normalizarRegistro(data);
        } else {
            const lista = this.lerArquivoJSON();
            const maxId = lista.reduce((max, os) => Math.max(max, Number(os.id) || 0), 1350);
            const novoId = maxId + 1;
            criada = { id: novoId, numero: String(dados.numero || novoId), ...baseNovaOS };
            lista.unshift(criada);
            this.salvarArquivoJSON(lista);
        }

        auditoriaService.registrar({
            usuario: usuarioObj,
            acao: 'CRIACAO',
            tabela: 'ordens_servico',
            registroId: String(criada.id),
            detalhes: { numero: criada.numero, cliente: criada.cliente_nome, status: criada.status, total: criada.valor_total }
        }).catch(() => {});

        return { ...criada, estoque_movimento: resumoEstoqueNovo };
    }

    /**
     * Exclui uma OS (Supabase-first no banco do Estoque)
     * Estorna automaticamente peças já baixadas do estoque antes de remover a OS.
     */
    async excluir(id, usuarioInfo = null) {
        const existente = await this.obterPorId(id);
        if (!existente) {
            const erro = new Error('Ordem de serviço não encontrada para exclusão.');
            erro.status = 404;
            throw erro;
        }

        const useSupabase = await this.testarSupabase();
        if (useSupabase) {
            const planoEstorno = calcularMovimentacoesEstoqueOS('cancelado', [], existente.itens_pecas);
            await this.aplicarMovimentacoesEstoque(planoEstorno, {
                numero: existente.numero,
                placa: existente.veiculo_placa,
                veiculo: existente.veiculo_modelo
            });

            const { error } = await supabase.from('ordens_servico').delete().eq('id', existente.id);
            if (error) throw error;
        } else {
            const lista = this.lerArquivoJSON();
            const idx = lista.findIndex(os => String(os.id) === String(existente.id));
            if (idx !== -1) {
                lista.splice(idx, 1);
                this.salvarArquivoJSON(lista);
            }
        }

        const usuarioObj = (usuarioInfo && typeof usuarioInfo === 'object')
            ? usuarioInfo
            : { id: usuarioInfo || null, nome: 'Supervisor' };

        auditoriaService.registrar({
            usuario: usuarioObj,
            acao: 'EXCLUSAO',
            tabela: 'ordens_servico',
            registroId: String(existente.id),
            detalhes: { numero: existente.numero, cliente: existente.cliente_nome }
        }).catch(() => {});

        return true;
    }
}

const instance = new OSService();
instance.calcularMovimentacoesEstoqueOS = calcularMovimentacoesEstoqueOS;
instance.marcarItensEstoque = marcarItensEstoque;
module.exports = instance;
