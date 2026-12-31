/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Módulo: Controle de Pátio — Quadro Kanban (patio.js)
 * - Integrado em tempo real às Ordens de Serviço (/api/os)
 * - Drag & Drop entre colunas atualizando status real no banco
 * - Respeita baixa/estorno automático de estoque e confirmação de saldo negativo
 * =========================================================
 */

const PatioModule = {
    ordens: [],
    termoBusca: '',
    diasFinalizadas: '7',
    draggedId: null,
    _carregado: false,

    COLUNAS: [
        { key: 'orcamento',        titulo: 'Orçamento',        icone: 'ph-file-text',     statusDestino: 'orcamento',        aceita: ['orcamento'] },
        { key: 'aberto',           titulo: 'Entrada / Pátio',  icone: 'ph-sign-in',       statusDestino: 'aberto',           aceita: ['aberto'] },
        { key: 'em_andamento',     titulo: 'Em Serviço',       icone: 'ph-wrench',        statusDestino: 'em_andamento',     aceita: ['em_andamento'] },
        { key: 'aguardando_pecas', titulo: 'Aguard. Peças',    icone: 'ph-package',       statusDestino: 'aguardando_pecas', aceita: ['aguardando_pecas'] },
        { key: 'finalizado',       titulo: 'Pronto / Entregue', icone: 'ph-check-circle', statusDestino: 'finalizado',       aceita: ['finalizado', 'faturado'] }
    ],

    async iniciar() {
        if (this._carregado) {
            this.renderizar();
            this.carregar(false);
        } else {
            await this.carregar(true);
        }
    },

    async carregar(mostrarSpinner = false) {
        const icon = document.getElementById('patio-reload-icon');
        if (icon) icon.classList.add('ph-spin');

        if (mostrarSpinner && !this._carregado) {
            const board = document.getElementById('patio-kanban-board');
            if (board) {
                board.innerHTML = `<div class="patio-loading"><i class="ph ph-spinner ph-spin"></i><span>Carregando veículos no pátio...</span></div>`;
            }
        }

        try {
            const res = await API.listarOS({ limite: 200, pagina: 1, ordenarPor: 'id', ordem: 'desc' });
            const lista = Array.isArray(res?.ordens) ? res.ordens : (Array.isArray(res?.data) ? res.data : []);
            this.ordens = lista.filter((o) => String(o.status || '').toLowerCase() !== 'cancelado');
            this._carregado = true;
            this.renderizar();
        } catch (err) {
            console.error('[PatioModule] Erro ao carregar pátio:', err);
            const board = document.getElementById('patio-kanban-board');
            if (board && !this._carregado) {
                board.innerHTML = `<div class="patio-loading"><i class="ph ph-warning-circle"></i><span>Erro ao carregar o pátio. Tente novamente.</span></div>`;
            }
        } finally {
            if (icon) icon.classList.remove('ph-spin');
        }
    },

    filtrarBusca(valor) {
        this.termoBusca = (valor || '').trim().toLowerCase();
        const btnClear = document.getElementById('btn-limpar-busca-patio');
        if (btnClear) btnClear.classList.toggle('hidden', !this.termoBusca);
        this.renderizar();
    },

    limparBusca() {
        this.termoBusca = '';
        const input = document.getElementById('input-busca-patio');
        if (input) input.value = '';
        const btnClear = document.getElementById('btn-limpar-busca-patio');
        if (btnClear) btnClear.classList.add('hidden');
        this.renderizar();
    },

    aoSair() {
        if (this.termoBusca) {
            this.limparBusca();
        } else {
            const input = document.getElementById('input-busca-patio');
            if (input) input.value = '';
        }
    },

    alterarFiltroFinalizadas(valor) {
        this.diasFinalizadas = valor || '7';
        this.renderizar();
    },

    formatarMoeda(v) {
        return (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    },

    calcularDiasNoPatio(os) {
        const ref = os.data_abertura || os.criado_em || os.data;
        if (!ref) return 0;
        const dt = new Date(ref);
        if (Number.isNaN(dt.getTime())) return 0;
        const diffMs = Date.now() - dt.getTime();
        return Math.max(0, Math.floor(diffMs / 86400000));
    },

    dentroDoPeriodoFinalizadas(os) {
        if (this.diasFinalizadas === 'todas') return true;
        const diasLimite = Number(this.diasFinalizadas) || 7;
        const ref = os.atualizado_em || os.data_fechamento || os.data_abertura || os.criado_em;
        if (!ref) return true;
        const dt = new Date(ref);
        if (Number.isNaN(dt.getTime())) return true;
        const diffDias = (Date.now() - dt.getTime()) / 86400000;
        return diffDias <= diasLimite;
    },

    obterOrdensFiltradas() {
        const termo = this.termoBusca;
        return this.ordens.filter((o) => {
            if (!termo) return true;
            return (
                String(o.numero || o.id || '').toLowerCase().includes(termo) ||
                String(o.cliente_nome || '').toLowerCase().includes(termo) ||
                String(o.veiculo_placa || '').toLowerCase().includes(termo) ||
                String(o.veiculo_modelo || '').toLowerCase().includes(termo) ||
                String(o.mecanico_responsavel || '').toLowerCase().includes(termo)
            );
        });
    },

    renderizar() {
        const board = document.getElementById('patio-kanban-board');
        if (!board) return;

        const filtradas = this.obterOrdensFiltradas();

        // Resumo dos veículos ativos no pátio (exclui finalizadas/faturadas)
        const ativas = filtradas.filter((o) => !['finalizado', 'faturado', 'cancelado'].includes(String(o.status || '').toLowerCase()));
        const totalValorAtivas = ativas.reduce((acc, o) => acc + (Number(o.valor_total) || 0), 0);

        const elCount = document.getElementById('patio-count-ativos');
        const elValor = document.getElementById('patio-valor-ativos');
        if (elCount) elCount.textContent = String(ativas.length);
        if (elValor) elValor.textContent = this.formatarMoeda(totalValorAtivas);

        board.innerHTML = this.COLUNAS.map((col) => {
            const itens = filtradas.filter((o) => {
                const st = String(o.status || 'orcamento').toLowerCase();
                if (!col.aceita.includes(st)) return false;
                if (col.key === 'finalizado' && !this.dentroDoPeriodoFinalizadas(o)) return false;
                return true;
            });

            const somaCol = itens.reduce((acc, o) => acc + (Number(o.valor_total) || 0), 0);

            return `
                <div class="patio-col"
                     data-col="${col.key}"
                     ondragover="PatioModule.onDragOver(event)"
                     ondragleave="PatioModule.onDragLeave(event)"
                     ondrop="PatioModule.onDrop(event, '${col.statusDestino}')">
                    <div class="patio-col-header">
                        <div class="patio-col-title">
                            <i class="ph-bold ${col.icone}"></i>
                            <div class="patio-col-title-text">
                                <span class="patio-col-name">${col.titulo}</span>
                                <span class="patio-col-sub">${this.formatarMoeda(somaCol)}</span>
                            </div>
                        </div>
                        <span class="patio-col-count">${itens.length}</span>
                    </div>
                    <div class="patio-col-body">
                        ${itens.length > 0
                            ? itens.map((o) => this.renderizarCard(o, col.key)).join('')
                            : `<div class="patio-col-empty">Nenhum veículo aqui</div>`}
                    </div>
                </div>
            `;
        }).join('');
    },

    renderizarCard(os, colKey) {
        const idNum = Number(os.id);
        const numero = UI.escapeHtml(String(os.numero || os.id));
        const placa = UI.escapeHtml((os.veiculo_placa || 'SEM PLACA').toUpperCase());
        const modelo = UI.escapeHtml((os.veiculo_modelo || 'VEÍCULO NÃO INFORMADO').toUpperCase());
        const cliente = UI.escapeHtml(os.cliente_nome || 'CLIENTE');
        const problema = (os.descricao_problema || os.observacoes || '').trim();
        const mecanico = (os.mecanico_responsavel || '').trim();
        const dias = this.calcularDiasNoPatio(os);
        const ageLabel = dias === 0 ? 'Hoje' : (dias === 1 ? 'Há 1 dia' : `Há ${dias} dias`);
        const isAlert = colKey !== 'finalizado' && dias >= 3;

        const optionsMove = this.COLUNAS.map((c) => {
            const sel = c.key === colKey ? 'selected' : '';
            return `<option value="${c.statusDestino}" ${sel}>Mover: ${c.titulo}</option>`;
        }).join('');

        return `
            <div class="patio-card"
                 draggable="true"
                 ondragstart="PatioModule.onDragStart(event, ${idNum})"
                 ondragend="PatioModule.onDragEnd(event)">
                <div class="patio-card-top">
                    <span class="patio-os-num">#${numero}</span>
                    <span class="patio-plate">${placa}</span>
                </div>

                <div class="patio-car-title">${modelo}</div>

                <div class="patio-client-row" title="${cliente}">
                    <i class="ph ph-user"></i>
                    <span>${cliente}</span>
                </div>

                ${problema ? `<div class="patio-desc-box" title="${UI.escapeHtml(problema)}">${UI.escapeHtml(problema)}</div>` : ''}

                <div class="patio-meta-row">
                    <span class="patio-age-badge ${isAlert ? 'is-alert' : ''}">
                        <i class="ph ${isAlert ? 'ph-warning-circle' : 'ph-clock'}"></i>
                        ${ageLabel}
                    </span>
                    ${mecanico ? `<span class="patio-mec-tag" title="${UI.escapeHtml(mecanico)}"><i class="ph ph-wrench"></i> ${UI.escapeHtml(mecanico)}</span>` : ''}
                </div>

                <div class="patio-card-footer">
                    <span class="patio-card-total">${this.formatarMoeda(os.valor_total)}</span>
                    <div class="patio-card-actions">
                        <button type="button" class="patio-btn-mini is-whats" onclick="PatioModule.enviarWhatsApp(${idNum})" title="Avisar cliente no WhatsApp">
                            <i class="ph-bold ph-whatsapp-logo"></i>
                        </button>
                        <button type="button" class="patio-btn-mini is-view" onclick="PatioModule.abrirOS(${idNum})" title="Visualizar / Editar OS">
                            <i class="ph-bold ph-eye"></i>
                        </button>
                    </div>
                </div>

                <select class="patio-move-select" onchange="PatioModule.moverParaStatus(${idNum}, this.value)" aria-label="Mover status da OS">
                    ${optionsMove}
                </select>
            </div>
        `;
    },

    // =========================================================
    // Drag & Drop entre colunas
    // =========================================================
    onDragStart(e, id) {
        this.draggedId = id;
        if (e.currentTarget) e.currentTarget.classList.add('is-dragging');
        if (e.dataTransfer) e.dataTransfer.setData('text/plain', String(id));
    },

    onDragEnd(e) {
        if (e.currentTarget) e.currentTarget.classList.remove('is-dragging');
        document.querySelectorAll('.patio-col.is-drag-over').forEach((el) => el.classList.remove('is-drag-over'));
    },

    onDragOver(e) {
        e.preventDefault();
        if (e.currentTarget) e.currentTarget.classList.add('is-drag-over');
    },

    onDragLeave(e) {
        if (e.currentTarget) e.currentTarget.classList.remove('is-drag-over');
    },

    async onDrop(e, novoStatus) {
        e.preventDefault();
        if (e.currentTarget) e.currentTarget.classList.remove('is-drag-over');
        const id = this.draggedId || Number(e.dataTransfer && e.dataTransfer.getData('text/plain'));
        this.draggedId = null;
        if (!id || !novoStatus) return;
        await this.moverParaStatus(id, novoStatus);
    },

    async moverParaStatus(id, novoStatus) {
        const os = this.ordens.find((o) => Number(o.id) === Number(id));
        if (!os) return;

        const statusAtual = String(os.status || 'orcamento').toLowerCase();
        if (statusAtual === novoStatus) return;
        if (novoStatus === 'finalizado' && statusAtual === 'faturado') return;

        // Atualização otimista na tela
        os.status = novoStatus;
        this.renderizar();

        try {
            // Busca OS completa para enviar payload íntegro (com itens_pecas e itens_servicos)
            const detRes = await API.obterOS(id);
            const osCompleta = detRes?.os || detRes?.ordem || os;
            const payload = { ...osCompleta, id: Number(id), status: novoStatus };

            try {
                const res = await API.salvarOS(payload);
                if (res?.os) {
                    const idx = this.ordens.findIndex((o) => Number(o.id) === Number(id));
                    if (idx >= 0) this.ordens[idx] = res.os;
                }
                this.renderizar();
                if (window.Dashboard && typeof Dashboard.carregar === 'function') {
                    Dashboard.carregar(false);
                }
            } catch (err) {
                const isEstoqueNegativo =
                    err?.code === 'ESTOQUE_INSUFICIENTE' ||
                    (Array.isArray(err?.itensInsuficientes) && err.itensInsuficientes.length > 0) ||
                    /estoque insuficiente/i.test(err?.message || '');

                if (isEstoqueNegativo && window.DialogModal && typeof DialogModal.confirm === 'function') {
                    const listaItens = Array.isArray(err?.itensInsuficientes)
                        ? err.itensInsuficientes.map((i) => `• ${i.nome} (disp: ${i.disponivel}, solic: ${i.solicitado})`).join('\n')
                        : (err?.message || '');

                    const confirmar = await DialogModal.confirm(
                        `Algumas peças desta OS ficarão com estoque negativo:\n\n${listaItens}\n\nDeseja finalizar a OS mesmo assim e regularizar o estoque depois?`,
                        { title: 'Confirmar Estoque Negativo', confirmText: 'Finalizar mesmo assim', type: 'warning' }
                    );

                    if (confirmar) {
                        const resForce = await API.salvarOS({ ...payload, permitir_estoque_negativo: true });
                        if (resForce?.os) {
                            const idx = this.ordens.findIndex((o) => Number(o.id) === Number(id));
                            if (idx >= 0) this.ordens[idx] = resForce.os;
                        }
                        this.renderizar();
                        if (window.Estoque && typeof Estoque.carregarEstoque === 'function') {
                            Estoque.carregarEstoque();
                        }
                        return;
                    }
                } else if (window.DialogModal) {
                    DialogModal.alert(err?.message || 'Não foi possível atualizar o status da OS.', { title: 'Erro ao mover', type: 'danger' });
                }

                // Rollback visual
                os.status = statusAtual;
                this.renderizar();
            }
        } catch (err) {
            os.status = statusAtual;
            this.renderizar();
            if (window.DialogModal) {
                DialogModal.alert(err?.message || 'Falha de conexão ao mover a OS.', { title: 'Erro', type: 'danger' });
            }
        }
    },

    // =========================================================
    // Ações Rápidas (Ver OS, Nova OS, WhatsApp)
    // =========================================================
    async abrirOS(id) {
        if (!window.Estoque) return;
        await Estoque.alternarAba('os');
        setTimeout(() => {
            if (window.OSModule && typeof OSModule.visualizar === 'function') {
                OSModule.visualizar(id);
            }
        }, 120);
    },

    async abrirNovaOS() {
        if (!window.Estoque) return;
        await Estoque.alternarAba('os');
        setTimeout(() => {
            if (window.OSModule && typeof OSModule.abrirCadastro === 'function') {
                OSModule.abrirCadastro();
            }
        }, 120);
    },

    enviarWhatsApp(id) {
        const os = this.ordens.find((o) => Number(o.id) === Number(id));
        if (!os) return;

        const limpo = String(os.cliente_telefone || '').replace(/\D/g, '');
        if (!limpo) {
            if (window.DialogModal) {
                DialogModal.alert('Esta OS não possui telefone cadastrado para enviar WhatsApp.', { title: 'Sem telefone', type: 'warning' });
            }
            return;
        }
        const fone = limpo.length === 11 || limpo.length === 10 ? `55${limpo}` : limpo;
        const primeiroNome = (os.cliente_nome || '').trim().split(' ')[0] || 'Cliente';
        const nomeFmt = primeiroNome.charAt(0).toUpperCase() + primeiroNome.slice(1).toLowerCase();

        const mapaStatus = {
            orcamento: 'em orçamento aguardando sua aprovação',
            aberto: 'em nossa oficina (entrada registrada)',
            em_andamento: 'em execução no box da oficina',
            aguardando_pecas: 'aguardando chegada de peças para continuidade',
            finalizado: 'pronto para retirada',
            faturado: 'pronto e faturado para retirada'
        };
        const statusTxt = mapaStatus[String(os.status || '').toLowerCase()] || 'em acompanhamento';

        const msg = `Olá ${nomeFmt}, tudo bem? Aqui é da AutoCar BS.\n\nPassando para atualizar sobre a OS #${os.numero || os.id} do seu ${(os.veiculo_modelo || 'veículo').toUpperCase()} (${(os.veiculo_placa || '').toUpperCase()}): ele está *${statusTxt}*.`;
        window.open(`https://wa.me/${fone}?text=${encodeURIComponent(msg)}`, '_blank');
    }
};

window.PatioModule = PatioModule;
