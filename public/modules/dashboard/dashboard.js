/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Módulo: Dashboard Executivo com Indicadores Reais & Gráficos
 * =========================================================
 */

const Dashboard = {
    _carregando: false,
    _ultimaAtualizacao: 0,

    atualizarSaudacao() {
        const agora = new Date();
        const h = agora.getHours();
        const saudacao = h < 12 ? 'Bom dia' : (h < 18 ? 'Boa tarde' : 'Boa noite');
        const user = (window.obterUsuarioLogado && window.obterUsuarioLogado()) || window.usuarioLogado || {};
        const primeiroNome = user.nome ? String(user.nome).trim().split(' ')[0] : '';

        this.setText('dash-greeting', primeiroNome ? `${saudacao}, ${primeiroNome}` : 'Central da Oficina');

        const dataFmt = agora.toLocaleDateString('pt-BR', {
            weekday: 'long',
            day: '2-digit',
            month: 'long'
        });
        this.setText('dash-date-label', `AUTOCAR BS · ${dataFmt.toUpperCase()}`);
    },

    async carregar(forcar = false) {
        this.atualizarSaudacao();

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
                API.obterStats().catch(() => null),
                API.metricasClientes().catch(() => null)
            ]);

            const ordens = (resOS && Array.isArray(resOS.ordens)) ? resOS.ordens : [];
            const stats = (resStats && resStats.stats) ? resStats.stats : (window.Estoque?.listaStats || {});
            const metricasCli = (resClientes && resClientes.metricas) ? resClientes.metricas : {};

            this.renderizarKPIs(ordens, stats, metricasCli);
            this.renderizarGraficoEstoque(stats, metricasCli);
            this.renderizarGraficoOS(ordens);
            this.renderizarUltimasOS(ordens);
            this.renderizarAlertasEstoque(stats);

            const d = new Date();
            this.setText('dash-updated-at', `Às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);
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
        const valorEstoque = Number(stats.valorTotalEstoque) || 0;
        const totalClientes = Number(metricasCli.totalClientes || metricasCli.total_clientes || metricasCli.clientes) || 0;

        this.setText('dash-kpi-os-patio', String(osEmPatio + osOrcamentos));
        this.setText('dash-kpi-os-sub', `${osEmPatio} em andamento · ${osOrcamentos} orçamento${osOrcamentos !== 1 ? 's' : ''}`);

        this.setText('dash-kpi-faturamento', UI.formatCurrency(faturamentoMes));
        const ticketMedio = qtdFinalizadasMes > 0 ? faturamentoMes / qtdFinalizadasMes : 0;
        this.setText(
            'dash-kpi-faturamento-sub',
            qtdFinalizadasMes > 0
                ? `${qtdFinalizadasMes} OS no mês · ticket ${UI.formatCurrency(ticketMedio)}`
                : 'Nenhuma OS finalizada neste mês'
        );

        this.setText('dash-kpi-capital', UI.formatCurrency(valorEstoque));
        this.setText('dash-kpi-capital-sub', `${totalProdutos.toLocaleString('pt-BR')} peças · ${totalClientes.toLocaleString('pt-BR')} clientes`);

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
    },

    renderizarGraficoEstoque(stats, metricasCli) {
        const total = Number(stats.totalItens) || 0;
        const zerados = Array.isArray(stats.zerados) ? stats.zerados.length : 0;
        const reposicao = Array.isArray(stats.reposicao) ? stats.reposicao.length : 0;
        const positivos = Math.max(0, total - zerados);
        const pct = total > 0 ? Math.round((positivos / total) * 100) : 0;

        const circ = 2 * Math.PI * 46; // ~289.02
        const filled = (pct / 100) * circ;
        const circle = document.getElementById('dash-donut-ok');
        if (circle) {
            circle.setAttribute('stroke-dasharray', `${filled.toFixed(1)} ${circ.toFixed(1)}`);
            circle.setAttribute('stroke', pct >= 60 ? '#16A34A' : (pct >= 25 ? '#CAA151' : '#93272C'));
        }

        const totalClientes = Number(metricasCli.totalClientes || metricasCli.total_clientes || metricasCli.clientes) || 0;
        this.setText('dash-clientes-chip', `${totalClientes.toLocaleString('pt-BR')} clientes`);
        this.setText('dash-donut-pct', `${pct}%`);
        this.setText('dash-leg-ok', positivos.toLocaleString('pt-BR'));
        this.setText('dash-leg-repor', reposicao.toLocaleString('pt-BR'));
        this.setText('dash-leg-zero', zerados.toLocaleString('pt-BR'));
    },

    renderizarGraficoOS(ordens) {
        const grupos = [
            { key: 'orcamento', label: 'Orçamentos', cor: '#CAA151', count: 0 },
            { key: 'andamento', label: 'Em Andamento', cor: '#10181E', count: 0 },
            { key: 'finalizado', label: 'Finalizadas', cor: '#16A34A', count: 0 },
            { key: 'cancelado', label: 'Canceladas', cor: '#94A3B8', count: 0 }
        ];

        for (const os of ordens) {
            const st = String(os.status || 'orcamento').toLowerCase();
            if (st === 'orcamento') grupos[0].count++;
            else if (['aberto', 'aberta', 'em_andamento', 'aguardando_pecas', 'aguardando_peca'].includes(st)) grupos[1].count++;
            else if (['finalizado', 'finalizada', 'faturado', 'faturada'].includes(st)) grupos[2].count++;
            else grupos[3].count++;
        }

        const total = ordens.length;
        this.setText('dash-os-total-chip', `${total} OS`);

        const segBar = document.getElementById('dash-os-seg-bar');
        if (segBar) {
            if (total === 0) {
                segBar.innerHTML = `<div style="width:100%; background:#E5E7EB;"></div>`;
            } else {
                segBar.innerHTML = grupos
                    .filter(g => g.count > 0)
                    .map(g => `<div style="width:${((g.count / total) * 100).toFixed(1)}%; background:${g.cor};" title="${g.label}: ${g.count}"></div>`)
                    .join('');
            }
        }

        const grid = document.getElementById('dash-os-funnel-grid');
        if (grid) {
            grid.innerHTML = grupos.map(g => `
                <div class="dash-funnel-item">
                    <span class="dash-funnel-dot" style="background:${g.cor};"></span>
                    <span class="dash-funnel-lbl">${g.label}</span>
                    <strong>${g.count}</strong>
                </div>
            `).join('');
        }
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

    async novaOS() {
        if (window.Estoque) await Estoque.alternarAba('os');
        setTimeout(() => {
            if (window.OSModule && typeof OSModule.abrirCadastro === 'function') {
                OSModule.abrirCadastro();
            }
        }, 80);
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
