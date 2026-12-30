/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Service: Gestão de Clientes & Veículos
 * =========================================================
 * Integração com a base de dados dedicada de clientes (Supabase 2).
 */

const { supabaseClientes } = require('../../config/supabase');
const auditoriaService = require('../auditoria/auditoria.service');
const osService = require('../os/os.service');

const COLUNAS_ORDENACAO_CLIENTES = new Set(['id', 'nome', 'cpf', 'telefone', 'created_at']);

function escaparIlike(valor) {
    // Escapa caracteres especiais de ILIKE e remove metacaracteres de filtro PostgREST (, ( ) *)
    return String(valor)
        .replace(/[,()*]/g, '')
        .replace(/[\\%_]/g, (c) => `\\${c}`);
}

class ClientesService {
    /**
     * Lista clientes com veículos vinculados, suporte a busca e paginação
     */
    async listar({ busca = '', pagina = 1, limite = 15, ordenarPor = 'nome', ordem = 'asc' }) {
        const termoBusca = (busca || '').trim();
        const page = Math.max(1, parseInt(pagina) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(limite) || 15));
        const offset = (page - 1) * limit;
        const colunaOrdenacao = COLUNAS_ORDENACAO_CLIENTES.has(ordenarPor) ? ordenarPor : 'nome';

        // 1. Navegação padrão sem filtro de busca: consulta ultra-rápida e enxuta (sem joins pesados)
        if (!termoBusca) {
            const ascending = String(ordem || 'asc').toLowerCase() === 'asc';
            const { data, count, error } = await supabaseClientes
                .from('clientes')
                .select('id, nome, cpf, telefone', { count: 'exact' })
                .order(colunaOrdenacao, { ascending })
                .range(offset, offset + limit - 1);

            if (error) throw error;

            return {
                clientes: data || [],
                paginacao: {
                    total: count || 0,
                    pagina: page,
                    limite: limit,
                    totalPaginas: Math.ceil((count || 0) / limit) || 1
                }
            };
        }

        // 2. Quando há termo de busca: pesquisa inteligente por Nome, CPF, Telefone E Placa de Veículo!
        const safe = escaparIlike(termoBusca);
        const ascending = String(ordem || 'asc').toLowerCase() === 'asc';

        // Busca nos clientes por nome, CPF ou telefone (traz todos os dados dos veículos: ano, chassi, cor, km, etc.)
        let queryClientes = supabaseClientes
            .from('clientes')
            .select('id, nome, cpf, telefone, veiculos(*)', { count: 'exact' })
            .or(`nome.ilike.%${safe}%,cpf.ilike.%${safe}%,telefone.ilike.%${safe}%`)
            .order(colunaOrdenacao, { ascending })
            .range(offset, offset + limit - 1);

        const { data, count, error } = await queryClientes;
        if (error) throw error;

        let clientesFinais = data || [];
        let totalCount = count || 0;

        // Busca complementar em veículos por PLACA (com ou sem hífen, maiúscula/minúscula)
        try {
            const limpoPlaca = termoBusca.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
            let condicoesPlaca = [`placa.ilike.%${safe}%`];
            if (limpoPlaca && limpoPlaca !== termoBusca.toUpperCase()) {
                condicoesPlaca.push(`placa.ilike.%${escaparIlike(limpoPlaca)}%`);
            }
            if (limpoPlaca.length >= 3) {
                const comHifen = limpoPlaca.slice(0, 3) + '-' + limpoPlaca.slice(3);
                condicoesPlaca.push(`placa.ilike.%${escaparIlike(comHifen)}%`);
            }

            const { data: veiculosMatch } = await supabaseClientes
                .from('veiculos')
                .select('cliente_id, placa, modelo, marca')
                .or(condicoesPlaca.join(','));

            if (veiculosMatch && veiculosMatch.length > 0) {
                const clientIds = [...new Set(veiculosMatch.map(v => v.cliente_id))];
                const existingIds = new Set(clientesFinais.map(c => c.id));
                const missingIds = clientIds.filter(id => !existingIds.has(id));

                if (missingIds.length > 0) {
                    const { data: clientesPorPlaca } = await supabaseClientes
                        .from('clientes')
                        .select('id, nome, cpf, telefone, veiculos(*)')
                        .in('id', missingIds);

                    if (clientesPorPlaca && clientesPorPlaca.length > 0) {
                        clientesFinais = [...clientesFinais, ...clientesPorPlaca];
                        totalCount += clientesPorPlaca.length;
                    }
                }
            }
        } catch (_) {}

        // Higieniza e deduplica veículos por placa e clientes por ID
        const mapaClientes = new Map();
        clientesFinais.forEach(c => {
            if (!c) return;
            const clienteId = c.id;
            if (mapaClientes.has(clienteId)) return;

            const veiculosOriginais = Array.isArray(c.veiculos) ? c.veiculos : [];
            const placasVistas = new Set();
            const veiculosUnicos = [];

            veiculosOriginais.forEach(v => {
                const placaNorm = String(v.placa || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
                const chave = placaNorm || String(v.modelo || '').trim().toUpperCase();
                if (chave && !placasVistas.has(chave)) {
                    placasVistas.add(chave);
                    veiculosUnicos.push(v);
                }
            });

            mapaClientes.set(clienteId, {
                ...c,
                veiculos: veiculosUnicos
            });
        });

        const clientesDeduplicados = Array.from(mapaClientes.values());

        return {
            clientes: clientesDeduplicados,
            paginacao: {
                total: totalCount,
                pagina: page,
                limite: limit,
                totalPaginas: Math.ceil(totalCount / limit) || 1
            }
        };
    }

    /**
     * Busca os dados da entrada mais recente de um veículo pela placa
     * (compara Checklists de Entrada no Supabase Clientes + Ordens de Serviço no Supabase Estoque)
     * para preencher automaticamente KM mais recente, Chassi e Ano na criação de OS.
     */
    async obterUltimaEntradaVeiculo({ placa = '', clienteId = null } = {}) {
        const placaLimpa = String(placa || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        if (!placaLimpa) {
            return { km: '', chassi: '', ano: '', origem: null };
        }

        const placaComHifen = placaLimpa.length >= 4
            ? `${placaLimpa.slice(0, 3)}-${placaLimpa.slice(3)}`
            : placaLimpa;
        const safeLimpa = escaparIlike(placaLimpa);
        const safeHifen = escaparIlike(placaComHifen);

        const condicoesChecklist = [`placa_veiculo.ilike.%${safeLimpa}%`];
        if (safeHifen !== safeLimpa) {
            condicoesChecklist.push(`placa_veiculo.ilike.%${safeHifen}%`);
        }

        // Consulta Checklists de Entrada (leitura apenas) + OS anteriores em paralelo
        const [resChecklists, resOS] = await Promise.all([
            supabaseClientes
                .from('historico_checklists')
                .select('id, placa_veiculo, dados_checklist, created_at')
                .or(condicoesChecklist.join(','))
                .order('created_at', { ascending: false })
                .limit(15)
                .then(r => r.data || [])
                .catch(() => []),
            osService.listar({ busca: placaLimpa, limite: 20, ordenarPor: 'id', ordem: 'desc' })
                .then(r => r?.ordens || [])
                .catch(() => [])
        ]);

        const normalizarPlaca = (p) => String(p || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        const candidatos = [];

        // 1. Extrai entradas válidas dos Checklists de Entrada
        for (const chk of resChecklists) {
            const dados = chk.dados_checklist || {};
            const placaItem = normalizarPlaca(chk.placa_veiculo || dados.veiculo_placa);
            if (placaItem && placaItem !== placaLimpa) continue;

            const km = String(dados.veiculo_km || chk.km || '').trim();
            const chassi = String(dados.veiculo_chassi || '').trim().toUpperCase();
            const ano = String(dados.veiculo_ano_modelo || dados.veiculo_ano || '').trim();
            const ts = chk.created_at ? Date.parse(chk.created_at) : 0;

            candidatos.push({
                km,
                chassi,
                ano,
                ts: Number.isFinite(ts) ? ts : 0,
                origem: 'checklist'
            });
        }

        // 2. Extrai entradas válidas das Ordens de Serviço
        for (const os of resOS) {
            const placaOs = normalizarPlaca(os.veiculo_placa || os.placa);
            if (placaOs !== placaLimpa) continue;

            const km = String(os.veiculo_km || '').trim();
            const chassi = String(os.veiculo_chassi || '').trim().toUpperCase();
            const ano = String(os.veiculo_ano || '').trim();
            const ts = os.created_at
                ? Date.parse(os.created_at)
                : (os.data_inicial ? Date.parse(os.data_inicial) : 0);

            candidatos.push({
                km,
                chassi,
                ano,
                ts: Number.isFinite(ts) ? ts : 0,
                origem: 'os'
            });
        }

        // Ordena do mais recente para o mais antigo
        candidatos.sort((a, b) => b.ts - a.ts);

        const maisRecenteComKm = candidatos.find(c => c.km && c.km !== '-' && c.km !== '0');
        const maisRecenteComChassi = candidatos.find(c => c.chassi && c.chassi !== '-');
        const maisRecenteComAno = candidatos.find(c => c.ano && c.ano !== '-');

        return {
            km: maisRecenteComKm ? maisRecenteComKm.km : '',
            chassi: maisRecenteComChassi ? maisRecenteComChassi.chassi : '',
            ano: maisRecenteComAno ? maisRecenteComAno.ano : '',
            origem: maisRecenteComKm ? maisRecenteComKm.origem : null
        };
    }

    /**
     * Obtém um cliente por ID com veículos e histórico recente de OS/checklists
     */
    async obterPorId(id) {
        const { data: cliente, error } = await supabaseClientes
            .from('clientes')
            .select('*, veiculos(*)')
            .eq('id', id)
            .single();

        if (error) throw error;
        if (!cliente) return null;

        // 1. Busca histórico de checklists desse cliente no banco de clientes
        let historico_checklists = [];
        try {
            const { data: checklists } = await supabaseClientes
                .from('historico_checklists')
                .select('*')
                .ilike('cliente_nome', `%${escaparIlike(cliente.nome)}%`)
                .order('created_at', { ascending: false })
                .limit(50);

            historico_checklists = checklists || [];
        } catch (_) {}

        // 2. Busca histórico de Ordens de Serviço (OS) através do osService
        let ordens_servico = [];
        try {
            const todasOSRes = await osService.listar({ limite: 1000 });
            const todasOS = todasOSRes?.ordens || [];

            const clienteIdStr = String(cliente.id);
            const nomeClienteNorm = (cliente.nome || '').trim().toUpperCase();
            const placasCliente = new Set(
                (cliente.veiculos || [])
                    .map(v => (v.placa || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase())
                    .filter(Boolean)
            );

            ordens_servico = todasOS.filter(os => {
                // Match por cliente_id
                if (os.cliente_id && String(os.cliente_id) === clienteIdStr) {
                    return true;
                }
                // Match por nome exato do cliente (evita vazamento entre homônimos como "JOSE" e "MARIA JOSE")
                const osNome = (os.cliente_nome || '').trim().toUpperCase();
                if (osNome && nomeClienteNorm && osNome === nomeClienteNorm) {
                    return true;
                }
                // Match por placa vinculada aos veículos do cliente
                const placaOs = (os.veiculo_placa || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
                if (placaOs && placasCliente.has(placaOs)) {
                    return true;
                }
                return false;
            }).map(os => ({
                ...os,
                veiculo: os.veiculo_modelo || os.veiculo || 'VEÍCULO NÃO INFORMADO',
                placa: os.veiculo_placa || os.placa || '-',
                total: os.valor_total !== undefined ? os.valor_total : (os.total || 0),
                os_itens: Array.isArray(os.os_itens) && os.os_itens.length > 0
                    ? os.os_itens
                    : [...(os.itens_pecas || []).map(p => ({ descricao: p.nome || p.descricao, quantidade: p.qtd || 1, valor_unitario: p.preco || 0, valor_total: (p.qtd || 1) * (p.preco || 0) })),
                       ...(os.itens_servicos || []).map(s => ({ descricao: s.nome || s.descricao, quantidade: 1, valor_unitario: s.preco || 0, valor_total: s.preco || 0 }))]
            }));
        } catch (err) {
            console.error('[ClientesService] Erro ao buscar OS vinculadas:', err.message);
        }

        return {
            ...cliente,
            historico: historico_checklists, // compatibilidade
            historico_checklists,
            ordens_servico
        };
    }

    /**
     * Cria ou atualiza um cliente com seus veículos
     */
    async salvar(dados, usuarioSessao) {
        let id = null;
        if (dados.id !== undefined && dados.id !== null && String(dados.id).trim() !== '') {
            const parsedId = Number(dados.id);
            if (!Number.isInteger(parsedId) || parsedId <= 0) {
                const erro = new Error('ID de cliente inválido.');
                erro.status = 400;
                throw erro;
            }
            id = parsedId;
        }
        const nome = (dados.nome || '').trim().toUpperCase();
        const cpf = (dados.cpf || '').trim();
        const telefone = (dados.telefone || '').trim();
        const cep = (dados.cep || '').trim();
        const endereco = (dados.endereco || '').trim().toUpperCase();
        const numero = (dados.numero || '').trim();
        const bairro = (dados.bairro || '').trim().toUpperCase();
        const cidade = (dados.cidade || '').trim().toUpperCase();
        const uf = (dados.uf || '').trim().toUpperCase();
        const atualizarVeiculos = Array.isArray(dados.veiculos);
        const veiculos = atualizarVeiculos ? dados.veiculos : [];

        if (!nome) {
            const erro = new Error('Nome do cliente é obrigatório.');
            erro.status = 400;
            throw erro;
        }

        // Validação de unicidade de CPF (se informado)
        if (cpf) {
            let queryCpf = supabaseClientes
                .from('clientes')
                .select('id, nome')
                .eq('cpf', cpf);

            if (id) {
                queryCpf = queryCpf.neq('id', id);
            }

            const { data: conflito } = await queryCpf.maybeSingle();
            if (conflito) {
                const erro = new Error(`Este CPF já pertence ao cliente: ${conflito.nome}`);
                erro.status = 409;
                throw erro;
            }
        }

        let clienteIdFinal = id;

        if (!id) {
            // INSERT
            const { data: novoCliente, error: errInsert } = await supabaseClientes
                .from('clientes')
                .insert([{ nome, cpf, telefone, cep, endereco, numero, bairro, cidade, uf }])
                .select()
                .single();

            if (errInsert) throw errInsert;
            clienteIdFinal = novoCliente.id;

            try {
                auditoriaService.registrar({
                    usuario: usuarioSessao,
                    acao: 'CRIACAO',
                    tabela: 'clientes',
                    registroId: clienteIdFinal,
                    detalhes: { nome, cpf, telefone }
                });
            } catch (_) {}
        } else {
            // UPDATE
            const { error: errUpdate } = await supabaseClientes
                .from('clientes')
                .update({ nome, cpf, telefone, cep, endereco, numero, bairro, cidade, uf })
                .eq('id', id);

            if (errUpdate) throw errUpdate;

            // Só substitui veículos se a lista foi explicitamente enviada no payload
            if (atualizarVeiculos) {
                await supabaseClientes
                    .from('veiculos')
                    .delete()
                    .eq('cliente_id', clienteIdFinal);
            }

            try {
                auditoriaService.registrar({
                    usuario: usuarioSessao,
                    acao: 'EDICAO',
                    tabela: 'clientes',
                    registroId: clienteIdFinal,
                    detalhes: { nome, cpf, telefone }
                });
            } catch (_) {}
        }

        // Insere veículos vinculados apenas quando enviados
        if (atualizarVeiculos && veiculos.length > 0) {
            const veiculosFormatados = veiculos.map(v => ({
                cliente_id: clienteIdFinal,
                placa: (v.placa || '').toUpperCase().trim(),
                chassi: (v.chassi || '').toUpperCase().trim(),
                marca: (v.marca || '').toUpperCase().trim(),
                modelo: (v.modelo || '').toUpperCase().trim(),
                ano: (v.ano || '').trim(),
                cor: (v.cor || '').toUpperCase().trim(),
                combustivel: (v.combustivel || '').toUpperCase().trim()
            })).filter(v => !!v.placa);

            if (veiculosFormatados.length > 0) {
                const { error: errVeiculos } = await supabaseClientes
                    .from('veiculos')
                    .insert(veiculosFormatados);

                if (errVeiculos) throw errVeiculos;
            }
        }

        return this.obterPorId(clienteIdFinal);
    }

    /**
     * Exclui um cliente por ID (remove veículos em cascata se configurado)
     */
    async excluir(id, usuarioSessao) {
        const cliente = await this.obterPorId(id);
        if (!cliente) {
            const erro = new Error('Cliente não encontrado.');
            erro.status = 404;
            throw erro;
        }

        // Deleta os veículos primeiro por precaução caso não haja cascade nativo
        await supabaseClientes.from('veiculos').delete().eq('cliente_id', id);

        const { error } = await supabaseClientes
            .from('clientes')
            .delete()
            .eq('id', id);

        if (error) throw error;

        try {
            auditoriaService.registrar({
                usuario: usuarioSessao,
                acao: 'EXCLUSAO',
                tabela: 'clientes',
                registroId: id,
                detalhes: { nome: cliente.nome, cpf: cliente.cpf }
            });
        } catch (_) {}

        return { success: true, id };
    }

    /**
     * Retorna indicadores para o dashboard do módulo de clientes
     */
    async obterMetricas() {
        const [cCount, vCount, hCount] = await Promise.all([
            supabaseClientes.from('clientes').select('*', { count: 'exact', head: true }),
            supabaseClientes.from('veiculos').select('*', { count: 'exact', head: true }),
            supabaseClientes.from('historico_checklists').select('*', { count: 'exact', head: true })
        ]);

        return {
            totalClientes: cCount.count || 0,
            totalVeiculos: vCount.count || 0,
            totalChecklists: hCount.count || 0
        };
    }
}

module.exports = new ClientesService();
