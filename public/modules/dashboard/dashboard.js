/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Módulo: Dashboard Gerencial da Oficina (Pátio, Execução & Faturamento)
 * =========================================================
 */

const Dashboard = {
    _carregando: false,
    _ultimaAtualizacao: 0,

    atualizarCabecalho() {
        const agora = new Date();
        const mesAno = agora.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
        const mesCap = mesAno.charAt(0).toUpperCase() + mesAno.slice(1);
        this.setText('dash-mes-label', mesCap);

        const dataFmt = agora.toLocaleDateString('pt-BR', {
            weekday: 'long',
            day: '2-digit',
            month: 'long'
        });
        this.setText('dash-date-label', `AUTOCAR BS · ${dataFmt.toUpperCase()}`);
    },

    async carregar(forcar = false) {
        this.atualizarCabecalho();

        const agora = Date.now();
        if (this._carregando || (!forcar && this._ultimaAtualizacao && (agora - this._ultimaAtualizacao) < 8000)) {
            return;
        }
        this._carregando = true;

        const iconReload = document.getElementById('dash-reload-icon');
        if (iconReload) iconReload.classList.add('ph-spin');

        try {
            const resOS = await API.listarOS({ pagina: 1, limite: 200, ordenarPor: 'id', ordem: 'desc' }).catch(() => null);
            const ordens = (resOS && Array.isArray(resOS.ordens)) ? resOS.ordens : [];

            this.renderizarMetricasOficina(ordens);
            this.renderizarGrafico6Meses(ordens);
            this.renderizarCarrosNoPatio(ordens);
            this.renderizarOrcamentosPendentes(ordens);

            const d = new Date();
            this.setText('dash-updated-at', `Atualizado ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);
            this._ultimaAtualizacao = Date.now();
        } catch (err) {
            console.error('[Dashboard] Erro ao carregar indicadores:', err);
        } finally {
            this._carregando = false;
            if (iconReload) iconReload.classList.remove('ph-spin');
        }
    },

    obterDataOS(os) {
        const ref = os.data_inicial || os.created_at || os.updated_at;
        if (!ref) return null;
        // Evita shift de timezone em datas YYYY-MM-DD
        const str = String(ref).includes('T') ? String(ref) : `${ref}T12:00:00`;
        const d = new Date(str);
        return isNaN(d.getTime()) ? null : d;
    },

    renderizarMetricasOficina(ordens) {
        const agora = new Date();
        const mesAtual = agora.getMonth();
        const anoAtual = agora.getFullYear();

        const stEmServico = new Set(['aberto', 'aberta', 'em_andamento']);
        const stAguardando = new Set(['aguardando_pecas', 'aguardando_peca']);
        const stFinalizado = new Set(['finalizado', 'finalizada', 'faturado', 'faturada']);

        let emServico = 0;
        let aguardandoPeca = 0;
        let qtdOrcamentos = 0;
        let valorOrcamentos = 0;

        let faturamentoMes = 0;
        let servicosMes = 0;
        let pecasMes = 0;
        let descontosMes = 0;
        let entreguesMes = 0;

        let totalNaoCanceladas = 0;
        let totalAprovadas = 0;

        for (const os of ordens) {
            const st = String(os.status || 'orcamento').toLowerCase();
            const valTotal = Number(os.valor_total) || 0;

            if (st !== 'cancelado' && st !== 'cancelada') {
                totalNaoCanceladas++;
                if (st !== 'orcamento') totalAprovadas++;
            }

            if (stEmServico.has(st)) {
                emServico++;
            } else if (stAguardando.has(st)) {
                aguardandoPeca++;
            } else if (st === 'orcamento') {
                qtdOrcamentos++;
                valorOrcamentos += valTotal;
            } else if (stFinalizado.has(st)) {
                const d = this.obterDataOS(os);
                if (d && d.getMonth() === mesAtual && d.getFullYear() === anoAtual) {
                    faturamentoMes += valTotal;
                    servicosMes += Number(os.valor_servicos) || 0;
                    pecasMes += Number(os.valor_pecas) || 0;
                    descontosMes += Number(os.valor_desconto) || 0;
                    entreguesMes++;
                }
            }
        }

        const totalPatio = emServico + aguardandoPeca;
        const ticketMedio = entreguesMes > 0 ? faturamentoMes / entreguesMes : 0;
        const taxaAprovacao = totalNaoCanceladas > 0 ? Math.round((totalAprovadas / totalNaoCanceladas) * 100) : 0;

        this.setText('dash-kpi-patio', String(totalPatio));
        this.setText('dash-kpi-patio-sub', `${emServico} em serviço · ${aguardandoPeca} aguard. peça`);

        this.setText('dash-kpi-faturamento', UI.formatCurrency(faturamentoMes));
        this.setText('dash-kpi-faturamento-sub', `${entreguesMes} carro${entreguesMes !== 1 ? 's' : ''} entregue${entreguesMes !== 1 ? 's' : ''} no mês`);

        this.setText('dash-kpi-orcamentos', UI.formatCurrency(valorOrcamentos));
        this.setText('dash-kpi-orcamentos-sub', `${qtdOrcamentos} orçamento${qtdOrcamentos !== 1 ? 's' : ''} em negociação`);

        this.setText('dash-kpi-ticket', UI.formatCurrency(ticketMedio));
        this.setText('dash-kpi-ticket-sub', `Taxa de aprovação: ${taxaAprovacao}%`);

        // Donut SVG: Mão de Obra vs Peças
        const brutoMes = servicosMes + pecasMes;
        const pctServicos = brutoMes > 0 ? Math.round((servicosMes / brutoMes) * 100) : 0;
        const circ = 2 * Math.PI * 46;
        const filled = (pctServicos / 100) * circ;

        const circle = document.getElementById('dash-donut-servicos');
        if (circle) {
            circle.setAttribute('stroke-dasharray', `${filled.toFixed(1)} ${circ.toFixed(1)}`);
        }

        this.setText('dash-entregues-chip', `${entreguesMes} entregue${entreguesMes !== 1 ? 's' : ''}`);
        this.setText('dash-donut-pct', `${pctServicos}%`);
        this.setText('dash-leg-servicos', UI.formatCurrency(servicosMes));
        this.setText('dash-leg-pecas', UI.formatCurrency(pecasMes));
        this.setText('dash-leg-desconto', UI.formatCurrency(descontosMes));
    },

    renderizarGrafico6Meses(ordens) {
        const container = document.getElementById('dash-chart-6m');
        if (!container) return;

        const stFinalizado = new Set(['finalizado', 'finalizada', 'faturado', 'faturada']);
        const agora = new Date();
        const meses = [];

        for (let i = 5; i >= 0; i--) {
            const d = new Date(agora.getFullYear(), agora.getMonth() - i, 1);
            const label = d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '').toUpperCase();
            meses.push({
                ano: d.getFullYear(),
                mes: d.getMonth(),
                label,
                total: 0,
                atual: i === 0
            });
        }

        for (const os of ordens) {
            const st = String(os.status || '').toLowerCase();
            if (!stFinalizado.has(st)) continue;
            const d = this.obterDataOS(os);
            if (!d) continue;
            const slot = meses.find(m => m.ano === d.getFullYear() && m.mes === d.getMonth());
            if (slot) slot.total += Number(os.valor_total) || 0;
        }

        const total6m = meses.reduce((acc, m) => acc + m.total, 0);
        const maxVal = Math.max(...meses.map(m => m.total), 1);
        this.setText('dash-6m-total', UI.formatCurrency(total6m));

        container.innerHTML = meses.map(m => {
            const hPct = m.total > 0 ? Math.max(10, Math.round((m.total / maxVal) * 100)) : 4;
            const valFmt = m.total >= 1000
                ? `R$ ${(m.total / 1000).toFixed(1).replace('.', ',')}k`
                : (m.total > 0 ? `R$ ${Math.round(m.total)}` : '-');

            return `
                <div class="dash-bar-col ${m.atual ? 'is-current' : ''}">
                    <span class="dash-bar-val">${valFmt}</span>
                    <div class="dash-bar-track">
                        <div class="dash-bar-fill" style="height:${hPct}%;" title="${m.label}: ${UI.formatCurrency(m.total)}"></div>
                    </div>
                    <span class="dash-bar-lbl">${m.label}</span>
                </div>
            `;
        }).join('');
    },

    renderizarCarrosNoPatio(ordens) {
        const container = document.getElementById('dash-carros-patio');
        if (!container) return;

        const stPatio = new Set(['aberto', 'aberta', 'em_andamento', 'aguardando_pecas', 'aguardando_peca']);
        const noPatio = ordens.filter(os => stPatio.has(String(os.status || '').toLowerCase())).slice(0, 6);

        if (noPatio.length === 0) {
            container.innerHTML = `<div class="dash-empty">Nenhum veículo em execução no pátio no momento.</div>`;
            return;
        }

        const statusMap = {
            aberto: { texto: 'Aberta', cls: 'st-aberto' },
            aberta: { texto: 'Aberta', cls: 'st-aberto' },
            em_andamento: { texto: 'Em Serviço', cls: 'st-andamento' },
            aguardando_pecas: { texto: 'Aguard. Peça', cls: 'st-aguardando' },
            aguardando_peca: { texto: 'Aguard. Peça', cls: 'st-aguardando' }
        };

        container.innerHTML = noPatio.map(os => {
            const st = statusMap[String(os.status || '').toLowerCase()] || statusMap.aberto;
            const veiculo = UI.escapeHtml(os.veiculo_modelo || 'Veículo não informado');
            const placa = UI.escapeHtml(os.veiculo_placa || '-');
            const cliente = UI.escapeHtml(os.cliente_nome || 'Cliente');
            const valor = UI.formatCurrency(os.valor_total || 0);

            return `
                <button type="button" class="dash-list-item" onclick="Dashboard.abrirOS(${Number(os.id)})">
                    <div class="dash-list-left">
                        <span class="dash-plate-pill">${placa}</span>
                        <div class="dash-list-texts">
                            <strong>${veiculo}</strong>
                            <span>${cliente} · OS #${UI.escapeHtml(os.numero || os.id)}</span>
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

    renderizarOrcamentosPendentes(ordens) {
        const container = document.getElementById('dash-orcamentos-pendentes');
        if (!container) return;

        const orcamentos = ordens.filter(os => String(os.status || '').toLowerCase() === 'orcamento').slice(0, 6);

        if (orcamentos.length === 0) {
            container.innerHTML = `<div class="dash-empty">Nenhum orçamento aguardando aprovação.</div>`;
            return;
        }

        container.innerHTML = orcamentos.map(os => {
            const veiculo = UI.escapeHtml(os.veiculo_modelo || 'Veículo não informado');
            const placa = UI.escapeHtml(os.veiculo_placa || '-');
            const cliente = UI.escapeHtml(os.cliente_nome || 'Cliente');
            const valor = UI.formatCurrency(os.valor_total || 0);

            return `
                <button type="button" class="dash-list-item" onclick="Dashboard.abrirOS(${Number(os.id)})">
                    <div class="dash-list-left">
                        <span class="dash-os-num">#${UI.escapeHtml(os.numero || os.id)}</span>
                        <div class="dash-list-texts">
                            <strong>${cliente}</strong>
                            <span>${veiculo} · ${placa}</span>
                        </div>
                    </div>
                    <div class="dash-list-right">
                        <span class="dash-st-pill st-orcamento">Orçamento</span>
                        <strong class="dash-money">${valor}</strong>
                    </div>
                </button>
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

    setText(id, val) {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    }
};

window.Dashboard = Dashboard;
