/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Módulo: Dashboard Executivo com Indicadores Reais
 * =========================================================
 */

const Dashboard = {
    _carregando: false,
    _ultimaAtualizacao: 0,

    async carregar(forcar = false) {
        // Evita rajada de chamadas repetidas se recém-atualizado (< 8s) e não forçado
        const agora = Date.now();
        if (this._carregando || (!forcar && this._ultimaAtualizacao && (agora - this._ultimaAtualizacao) < 8000)) {
            return;
        }
        this._carregando = true;

        const iconReload = document.getElementById('dash-reload-icon');
        if (iconReload) iconReload.classList.add('ph-spin');

        try {
            const [resOS, resStats, resClientes] = await Promise.all([
                API.listarOS({ pagina: 1, limite: 100, ordenarPor: 'id', ordem: 'desc' }).catch(() => null),
                API.obterEstatisticas().catch(() => null),
                API.metricasClientes().catch(() => null)
            ]);

            const ordens = (resOS && Array.isArray(resOS.ordens)) ? resOS.ordens : [];
            const stats = (resStats && resStats.stats) ? resStats.stats : (window.Estoque?.listaStats || {});
            const metricasCli = (resClientes && resClientes.metricas) ? resClientes.metricas : {};

            this.renderizarKPIs(ordens, stats, metricasCli);
            this.renderizarUltimasOS(ordens);
            this.renderizarAlertasEstoque(stats);

            const elHora = document.getElementById('dash-updated-at');
            if (elHora) {
                const d = new Date();
                elHora.textContent = `Atualizado às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
            }

            this._ultimaAtualizacao = Date.now();
        } catch (err) {
            console.error('[Dashboard] Erro ao carregar indicadores:', err);
        } finally {
            this._carregando = false;
            if (iconReload) iconReload.classList.remove('ph-spin');
        }
    },

    renderizarKPIs(ordens, stats, metricasCli) {
        const agora = new Date();
        const mesAtual = agora.getMonth();
        const anoAtual = agora.getFullYear();

        const statusAbertos = new Set(['aberto', 'aberta', 'em_andamento', 'aguardando_pecas', 'aguardando_peca']);
        const statusFinalizados = new Set(['finalizado', 'finalizada', 'faturado', 'faturada']);

        let osEmPatio = 0;
        let osOrcamentos = 0;
        let faturamentoMes = 0;
        let qtdFinalizadasMes = 0;

        for (const os of ordens) {
            const st = String(os.status || '').toLowerCase();
            if (statusAbertos.has(st)) osEmPatio++;
            else if (st === 'orcamento') osOrcamentos++;

            if (statusFinalizados.has(st)) {
                const refDateStr = os.updated_at || os.created_at || os.data_inicial;
                const d = refDateStr ? new Date(refDateStr) : null;
                if (d && !isNaN(d.getTime()) && d.getMonth() === mesAtual && d.getFullYear() === anoAtual) {
                    faturamentoMes += Number(os.valor_total) || 0;
                    qtdFinalizadasMes++;
                }
            }
        }

        const negativos = Array.isArray(stats.negativos)
            ? stats.negativos
            : (stats.zerados || []).filter(p => (Number(p.qtd) || 0) < 0);
        const reposicao = Array.isArray(stats.reposicao) ? stats.reposicao : [];
        const zerados = Array.isArray(stats.zerados) ? stats.zerados : [];
        const totalProdutos = Number(stats.totalItens) || 0;
        const totalClientes = Number(metricasCli.totalClientes || metricasCli.total_clientes || metricasCli.clientes) || 0;

        this.setText('dash-kpi-os-patio', String(osEmPatio + osOrcamentos));
        this.setText('dash-kpi-os-sub', `${osEmPatio} em andamento · ${osOrcamentos} orçamento${osOrcamentos !== 1 ? 's' : ''}`);

        this.setText('dash-kpi-faturamento', window.UI ? UI.formatCurrency(faturamentoMes) : `R$ ${faturamentoMes.toFixed(2)}`);
        this.setText('dash-kpi-faturamento-sub', `${qtdFinalizadasMes} OS finalizada${qtdFinalizadasMes !== 1 ? 's' : ''} no mês`);

        const totalAlertas = negativos.length > 0 ? negativos.length : (reposicao.length > 0 ? reposicao.length : zerados.length);
        const labelAlertas = negativos.length > 0
            ? `${negativos.length} negativo${negativos.length !== 1 ? 's' : ''} para regularizar`
            : `${reposicao.length} reposição · ${zerados.length} zerado${zerados.length !== 1 ? 's' : ''}`;

        this.setText('dash-kpi-estoque-alertas', String(totalAlertas));
        this.setText('dash-kpi-estoque-sub', labelAlertas);

        const cardAlerta = document.getElementById('dash-card-estoque-alerta');
        if (cardAlerta) {
            cardAlerta.classList.toggle('is-alert', negativos.length > 0);
            cardAlerta.dataset.targetFilter = negativos.length > 0 ? 'negativos' : (reposicao.length > 0 ? 'repor' : 'zerados');
        }

        this.setText('dash-kpi-clientes', totalClientes > 0 ? totalClientes.toLocaleString('pt-BR') : '-');
        this.setText('dash-kpi-clientes-sub', `${totalProdutos.toLocaleString('pt-BR')} itens no estoque`);
    },

    renderizarUltimasOS(ordens) {
        const container = document.getElementById('dash-ultimas-os');
        if (!container) return;

        const recentes = ordens.slice(0, 5);
        if (recentes.length === 0) {
            container.innerHTML = `<div class="dash-empty">Nenhuma ordem de serviço registrada ainda.</div>`;
            return;
        }

        const statusLabels = {
            orcamento: { texto: 'Orçamento', cls: 'st-orcamento' },
            aberto: { texto: 'Aberta', cls: 'st-aberto' },
            aberta: { texto: 'Aberta', cls: 'st-aberto' },
            em_andamento: { texto: 'Em Andamento', cls: 'st-andamento' },
            aguardando_pecas: { texto: 'Aguard. Peças', cls: 'st-aguardando' },
            aguardando_peca: { texto: 'Aguard. Peças', cls: 'st-aguardando' },
            finalizado: { texto: 'Finalizada', cls: 'st-finalizado' },
            finalizada: { texto: 'Finalizada', cls: 'st-finalizado' },
            faturado: { texto: 'Faturada', cls: 'st-finalizado' },
            faturada: { texto: 'Faturada', cls: 'st-finalizado' },
            cancelado: { texto: 'Cancelada', cls: 'st-cancelado' },
            cancelada: { texto: 'Cancelada', cls: 'st-cancelado' }
        };

        container.innerHTML = recentes.map(os => {
            const st = statusLabels[String(os.status || 'orcamento').toLowerCase()] || statusLabels.orcamento;
            const numero = UI.escapeHtml(os.numero || os.id);
            const cliente = UI.escapeHtml(os.cliente_nome || 'Cliente');
            const veiculo = UI.escapeHtml([os.veiculo_modelo, os.veiculo_placa].filter(Boolean).join(' · ') || 'Veículo não informado');
            const valor = UI.formatCurrency(os.valor_total || 0);

            return `
                <button type="button" class="dash-list-item" onclick="Dashboard.abrirOS(${Number(os.id)})">
                    <div class="dash-list-left">
                        <span class="dash-os-num">#${numero}</span>
                        <div class="dash-list-texts">
                            <strong>${cliente}</strong>
                            <span>${veiculo}</span>
                        </div>
                    </div>
                    <div class="dash-list-right">
                        <span class="dash-st-pill ${st.cls}">${st.texto}</span>
                        <strong class="dash-money">${valor}</strong>
                    </div>
                </button>
            `;
        }).join('');
    },

    renderizarAlertasEstoque(stats) {
        const container = document.getElementById('dash-alertas-estoque');
        if (!container) return;

        const negativos = Array.isArray(stats.negativos)
            ? stats.negativos
            : (stats.zerados || []).filter(p => (Number(p.qtd) || 0) < 0);
        const reposicao = Array.isArray(stats.reposicao) ? stats.reposicao : [];
        const zerados = Array.isArray(stats.zerados) ? stats.zerados : [];

        // Prioridade: negativos -> reposição -> zerados (deduplicado, top 5)
        const vistos = new Set();
        const criticos = [];
        for (const p of [...negativos, ...reposicao, ...zerados]) {
            if (!p || vistos.has(p.id)) continue;
            vistos.add(p.id);
            criticos.push(p);
            if (criticos.length >= 5) break;
        }

        if (criticos.length === 0) {
            container.innerHTML = `<div class="dash-empty"><i class="ph ph-check-circle" style="color:#16A34A;"></i> Estoque em dia! Nenhum item crítico no momento.</div>`;
            return;
        }

        container.innerHTML = criticos.map(p => {
            const qtd = Number(p.qtd) || 0;
            const nome = UI.escapeHtml(`${p.tipo || ''} ${p.modelo || ''}`.trim() || 'Produto');
            const marca = UI.escapeHtml(p.marca || 'Sem marca');
            const badgeCls = qtd < 0 ? 'is-neg' : (qtd === 0 ? 'is-zero' : 'is-low');
            const badgeTxt = qtd < 0 ? `${qtd} un` : (qtd === 0 ? 'Zerado' : `${qtd} un`);

            return `
                <div class="dash-list-item is-static">
                    <div class="dash-list-left">
                        <span class="dash-stock-badge ${badgeCls}">${badgeTxt}</span>
                        <div class="dash-list-texts">
                            <strong>${nome}</strong>
                            <span>${marca}</span>
                        </div>
                    </div>
                    <button type="button" class="dash-quick-entry" onclick="Dashboard.darEntradaProduto(${Number(p.id)})" title="Dar entrada rápida no estoque">
                        <i class="ph-bold ph-plus"></i>
                        <span>Entrada</span>
                    </button>
                </div>
            `;
        }).join('');
    },

    async abrirOS(id) {
        if (!id) return;
        if (window.Estoque) await Estoque.alternarAba('os');
        setTimeout(() => {
            if (window.OSModule && typeof OSModule.visualizarOS === 'function') {
                OSModule.visualizarOS(id);
            }
        }, 80);
    },

    abrirEstoqueAlerta() {
        const card = document.getElementById('dash-card-estoque-alerta');
        const filtro = (card && card.dataset.targetFilter) || 'zerados';
        if (window.Estoque) {
            Estoque.alternarAba('produtos');
            setTimeout(() => {
                if (typeof Estoque.filtrarStatusGeral === 'function') {
                    Estoque.filtrarStatusGeral(filtro);
                }
            }, 80);
        }
    },

    darEntradaProduto(id) {
        if (window.Estoque && typeof Estoque.abrirEntrada === 'function') {
            Estoque.abrirEntrada(id);
        }
    },

    setText(id, val) {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    }
};

window.Dashboard = Dashboard;
