/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Módulo: Controle de Pátio — Quadro Kanban (patio.js)
 * - Integrado em tempo real às Ordens de Serviço (/api/os)
 * - Colunas personalizáveis (criar, renomear, mudar cor e apagar)
 * - Drag & Drop atualizando status real da OS no banco + baixa/estorno de estoque
 * =========================================================
 */

const PatioModule = {
    STORAGE_COLUNAS_KEY: 'autocar_patio_colunas_v1',
    STORAGE_CARD_COL_KEY: 'autocar_patio_card_col_v1',
    STORAGE_MECANICOS_KEY: 'autocar_patio_mecanicos_v1',
    STORAGE_MECANICOS_OCULTOS_KEY: 'autocar_patio_mecanicos_ocultos_v1',

    COLUNAS_PADRAO: [
        { id: 'orcamento',        titulo: 'Orçamento',        cor: '#CAA151', statusDestino: 'orcamento',        aceita: ['orcamento'] },
        { id: 'aberto',           titulo: 'Entrada / Pátio',  cor: '#3B82F6', statusDestino: 'aberto',           aceita: ['aberto'] },
        { id: 'em_andamento',     titulo: 'Em Serviço',       cor: '#93272C', statusDestino: 'em_andamento',     aceita: ['em_andamento'], destaque: true },
        { id: 'aguardando_pecas', titulo: 'Aguard. Peças',    cor: '#F59E0B', statusDestino: 'aguardando_pecas', aceita: ['aguardando_pecas'] },
        { id: 'finalizado',       titulo: 'Pronto / Entregue', cor: '#16A34A', statusDestino: 'finalizado',      aceita: ['finalizado', 'faturado'] }
    ],

    colunas: [],
    mapaCardColuna: {}, // { [osId]: colId }
    ordens: [],
    termoBusca: '',
    diasFinalizadas: '7',
    draggedId: null,
    draggedColId: null,
    _carregado: false,

    async iniciar() {
        this.carregarConfigColunas();
        if (this._carregado) {
            this.renderizar();
            this.carregar(false);
        } else {
            await this.carregar(true);
        }
    },

    // =========================================================
    // Persistência das Colunas Personalizadas
    // =========================================================
    carregarConfigColunas() {
        try {
            const salvo = localStorage.getItem(this.STORAGE_COLUNAS_KEY);
            if (salvo) {
                const parsed = JSON.parse(salvo);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    this.colunas = parsed;
                }
            }
        } catch (_) {}

        if (!Array.isArray(this.colunas) || this.colunas.length === 0) {
            this.colunas = this.COLUNAS_PADRAO.map((c) => ({ ...c, aceita: [...c.aceita] }));
        }

        try {
            const mapaSalvo = localStorage.getItem(this.STORAGE_CARD_COL_KEY);
            if (mapaSalvo) {
                const parsedMap = JSON.parse(mapaSalvo);
                if (parsedMap && typeof parsedMap === 'object') {
                    this.mapaCardColuna = parsedMap;
                }
            }
        } catch (_) {
            this.mapaCardColuna = {};
        }
    },

    salvarConfigColunas() {
        try {
            localStorage.setItem(this.STORAGE_COLUNAS_KEY, JSON.stringify(this.colunas));
            localStorage.setItem(this.STORAGE_CARD_COL_KEY, JSON.stringify(this.mapaCardColuna));
        } catch (_) {}
    },

    abrirModalColuna(colId = null) {
        const form = document.getElementById('form-patio-coluna');
        if (form) form.reset();

        const editEl = document.getElementById('patio-col-edit-id');
        const nomeEl = document.getElementById('patio-col-nome');
        const statusEl = document.getElementById('patio-col-status');
        const posEl = document.getElementById('patio-col-posicao');
        const tituloModal = document.getElementById('modal-patio-col-titulo');

        const idxAtual = colId ? this.colunas.findIndex((c) => c.id === colId) : -1;
        const totalPosicoes = colId ? this.colunas.length : (this.colunas.length + 1);
        if (posEl) {
            posEl.innerHTML = Array.from({ length: totalPosicoes }, (_, i) =>
                `<option value="${i}">${i + 1}ª posição${i === 0 ? ' (início)' : (i === totalPosicoes - 1 ? ' (final)' : '')}</option>`
            ).join('');
            posEl.value = String(idxAtual >= 0 ? idxAtual : totalPosicoes - 1);
        }

        if (colId) {
            const col = this.colunas[idxAtual];
            if (!col) return;
            if (editEl) editEl.value = col.id;
            if (nomeEl) nomeEl.value = col.titulo || '';
            if (statusEl) statusEl.value = col.statusDestino || 'em_andamento';
            this.selecionarCorColuna(col.cor || '#93272C');
            if (tituloModal) tituloModal.innerHTML = `<i class="ph-bold ph-pencil-simple"></i><span>Editar Coluna</span>`;
        } else {
            if (editEl) editEl.value = '';
            if (statusEl) statusEl.value = 'em_andamento';
            this.selecionarCorColuna('#DC2626');
            if (tituloModal) tituloModal.innerHTML = `<i class="ph-bold ph-columns-plus-right"></i><span>Nova Coluna no Pátio</span>`;
        }

        UI.abrirModal('modal-patio-coluna');
        setTimeout(() => nomeEl?.focus(), 60);
    },

    fecharModalColuna() {
        UI.fecharModal('modal-patio-coluna');
    },

    selecionarCorColuna(hex) {
        const corInput = document.getElementById('patio-col-cor');
        if (corInput) corInput.value = hex;
        document.querySelectorAll('#patio-color-picker .patio-color-swatch').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.cor === hex);
        });
    },

    salvarColuna() {
        const editId = (document.getElementById('patio-col-edit-id')?.value || '').trim();
        const titulo = (document.getElementById('patio-col-nome')?.value || '').trim();
        const statusDestino = (document.getElementById('patio-col-status')?.value || 'em_andamento').trim();
        const cor = (document.getElementById('patio-col-cor')?.value || '#93272C').trim();
        const posDesejada = parseInt(document.getElementById('patio-col-posicao')?.value ?? '-1', 10);

        if (!titulo) return;

        const aceita = statusDestino === 'finalizado' ? ['finalizado', 'faturado'] : [statusDestino];

        if (editId) {
            const idxAtual = this.colunas.findIndex((c) => c.id === editId);
            if (idxAtual >= 0) {
                const col = this.colunas[idxAtual];
                col.titulo = titulo;
                col.cor = cor;
                col.statusDestino = statusDestino;
                col.aceita = aceita;
                if (Number.isFinite(posDesejada) && posDesejada >= 0 && posDesejada < this.colunas.length && posDesejada !== idxAtual) {
                    const [removida] = this.colunas.splice(idxAtual, 1);
                    this.colunas.splice(posDesejada, 0, removida);
                }
            }
        } else {
            const novaCol = {
                id: `col_${Date.now()}`,
                titulo,
                cor,
                statusDestino,
                aceita,
                custom: true
            };
            if (Number.isFinite(posDesejada) && posDesejada >= 0 && posDesejada <= this.colunas.length) {
                this.colunas.splice(posDesejada, 0, novaCol);
            } else {
                this.colunas.push(novaCol);
            }
        }

        this.salvarConfigColunas();
        this.fecharModalColuna();
        this.renderizar();
    },

    async apagarColuna(colId) {
        if (this.colunas.length <= 1) {
            if (window.DialogModal) {
                DialogModal.alert('O quadro precisa manter pelo menos 1 coluna.', { title: 'Ação não permitida', type: 'warning' });
            }
            return;
        }

        const col = this.colunas.find((c) => c.id === colId);
        if (!col) return;

        let confirmado = false;
        if (window.DialogModal && typeof DialogModal.confirm === 'function') {
            confirmado = await DialogModal.confirm(
                `Deseja apagar a coluna "${col.titulo}"?\n\nAs Ordens de Serviço NÃO serão apagadas — os veículos serão reagrupados nas demais colunas.`,
                { title: 'Apagar Coluna', confirmText: 'Apagar Coluna', type: 'danger' }
            );
        } else {
            confirmado = true;
        }
        if (!confirmado) return;

        this.colunas = this.colunas.filter((c) => c.id !== colId);

        // Limpa vínculos de cards que apontavam para a coluna removida
        Object.keys(this.mapaCardColuna).forEach((osId) => {
            if (this.mapaCardColuna[osId] === colId) {
                delete this.mapaCardColuna[osId];
            }
        });

        this.salvarConfigColunas();
        this.renderizar();
    },

    async restaurarColunasPadrao() {
        let confirmado = true;
        if (window.DialogModal && typeof DialogModal.confirm === 'function') {
            confirmado = await DialogModal.confirm(
                'Deseja restaurar as 5 colunas padrão do Pátio (Orçamento, Entrada, Em Serviço, Aguard. Peças e Pronto)?',
                { title: 'Restaurar Colunas Padrão', confirmText: 'Restaurar', type: 'warning' }
            );
        }
        if (!confirmado) return;

        this.colunas = this.COLUNAS_PADRAO.map((c) => ({ ...c, aceita: [...c.aceita] }));
        this.mapaCardColuna = {};
        this.salvarConfigColunas();
        this.fecharModalColuna();
        this.renderizar();
    },

    // =========================================================
    // Carregamento de OS & Filtros
    // =========================================================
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
        return Math.max(0, Math.floor((Date.now() - dt.getTime()) / 86400000));
    },

    dentroDoPeriodoFinalizadas(os) {
        if (this.diasFinalizadas === 'todas') return true;
        const diasLimite = Number(this.diasFinalizadas) || 7;
        const ref = os.atualizado_em || os.data_fechamento || os.data_abertura || os.criado_em;
        if (!ref) return true;
        const dt = new Date(ref);
        if (Number.isNaN(dt.getTime())) return true;
        return ((Date.now() - dt.getTime()) / 86400000) <= diasLimite;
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
                String(o.responsavel || '').toLowerCase().includes(termo)
            );
        });
    },

    obterNomeMecanico(os) {
        const resp = String(os.responsavel || '').trim().toUpperCase();
        if (!resp || resp === 'AUTOCAR BS') return '';
        return resp;
    },

    /**
     * Resolve em qual coluna do Kanban cada OS deve aparecer:
     * 1) Se o usuário arrastou para uma coluna específica cujo status ainda bate com o da OS, mantém lá.
     * 2) Caso contrário, usa a primeira coluna que aceita o status da OS.
     */
    resolverColunaDaOS(os) {
        const st = String(os.status || 'orcamento').toLowerCase();
        const colSalvaId = this.mapaCardColuna[String(os.id)];
        if (colSalvaId) {
            const colSalva = this.colunas.find((c) => c.id === colSalvaId);
            if (colSalva && Array.isArray(colSalva.aceita) && colSalva.aceita.includes(st)) {
                return colSalva.id;
            }
        }
        const colMatch = this.colunas.find((c) => Array.isArray(c.aceita) && c.aceita.includes(st));
        return colMatch ? colMatch.id : null;
    },

    renderizar() {
        const board = document.getElementById('patio-kanban-board');
        if (!board) return;

        const filtradas = this.obterOrdensFiltradas();

        const ativas = filtradas.filter((o) => !['finalizado', 'faturado', 'cancelado'].includes(String(o.status || '').toLowerCase()));

        const elCount = document.getElementById('patio-count-ativos');
        if (elCount) elCount.textContent = String(ativas.length);

        // Agrupa OS por coluna resolvida
        const porColuna = {};
        this.colunas.forEach((c) => { porColuna[c.id] = []; });

        filtradas.forEach((os) => {
            const st = String(os.status || 'orcamento').toLowerCase();
            if ((st === 'finalizado' || st === 'faturado') && !this.dentroDoPeriodoFinalizadas(os)) {
                return;
            }
            const colId = this.resolverColunaDaOS(os);
            if (colId && porColuna[colId]) {
                porColuna[colId].push(os);
            }
        });

        const podeApagar = this.colunas.length > 1;

        const CORES_CLARAS = new Set(['#EAB308', '#38BDF8', '#FACC15', '#FDE047']);

        board.innerHTML = this.colunas.map((col) => {
            const itens = porColuna[col.id] || [];
            const idSafe = UI.escapeHtml(col.id);
            const corHex = String(col.cor || '#10181E').trim().toUpperCase();
            const corSafe = UI.escapeHtml(corHex);
            const isClara = CORES_CLARAS.has(corHex);
            const corTexto = isClara ? '#10181E' : '#FFFFFF';

            return `
                <div class="patio-col ${isClara ? 'is-light-header' : ''}"
                     data-col-id="${idSafe}"
                     style="--col-accent: ${corSafe}; --col-text: ${corTexto};"
                     ondragover="PatioModule.onDragOver(event)"
                     ondragleave="PatioModule.onDragLeave(event)"
                     ondrop="PatioModule.onDrop(event, '${idSafe}')">
                    <div class="patio-col-header"
                         draggable="true"
                         ondragstart="PatioModule.onColDragStart(event, '${idSafe}')"
                         ondragend="PatioModule.onColDragEnd(event)"
                         title="Arraste para reordenar esta coluna">
                        <div class="patio-col-title">
                            <div class="patio-col-title-text">
                                <span class="patio-col-name" title="${UI.escapeHtml(col.titulo)}">${UI.escapeHtml(col.titulo)}</span>
                            </div>
                        </div>
                        <div class="patio-col-header-right">
                            <span class="patio-col-count">${itens.length}</span>
                            <button type="button" class="patio-col-hdr-btn" onclick="PatioModule.abrirModalColuna('${idSafe}')" title="Editar coluna">
                                <i class="ph ph-pencil-simple"></i>
                            </button>
                            ${podeApagar ? `<button type="button" class="patio-col-hdr-btn is-del" onclick="PatioModule.apagarColuna('${idSafe}')" title="Apagar coluna"><i class="ph ph-trash"></i></button>` : ''}
                        </div>
                    </div>
                    <div class="patio-col-body">
                        ${itens.length > 0
                            ? itens.map((o) => this.renderizarCard(o, col)).join('')
                            : `<div class="patio-col-empty">Nenhum veículo aqui</div>`}
                    </div>
                </div>
            `;
        }).join('');
    },

    renderizarCard(os, col) {
        const idNum = Number(os.id);
        const numero = UI.escapeHtml(String(os.numero || os.id));
        const placa = UI.escapeHtml((os.veiculo_placa || 'SEM PLACA').toUpperCase());
        const modelo = UI.escapeHtml((os.veiculo_modelo || 'VEÍCULO NÃO INFORMADO').toUpperCase());
        const cliente = UI.escapeHtml(os.cliente_nome || 'CLIENTE');
        const problema = (os.descricao_problema || os.observacoes || '').trim();
        const mecanico = this.obterNomeMecanico(os);

        const optionsMove = this.colunas.map((c) => {
            const sel = c.id === col.id ? 'selected' : '';
            return `<option value="${UI.escapeHtml(c.id)}" ${sel}>Mover: ${UI.escapeHtml(c.titulo)}</option>`;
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

                <div class="patio-card-footer">
                    <button type="button" class="patio-mec-btn ${mecanico ? 'has-mec' : ''}" onclick="PatioModule.abrirModalMecanico(${idNum})" title="${mecanico ? 'Alterar mecânico responsável' : 'Definir mecânico responsável'}">
                        <i class="ph-bold ph-wrench"></i>
                        <span>${mecanico ? UI.escapeHtml(mecanico) : '+ Mecânico'}</span>
                    </button>
                    <div class="patio-card-actions">
                        <button type="button" class="patio-btn-mini is-view" onclick="PatioModule.abrirOS(${idNum})" title="Abrir Ordem de Serviço">
                            <i class="ph-bold ph-eye"></i>
                        </button>
                    </div>
                </div>

                <select class="patio-move-select" onchange="PatioModule.moverParaColuna(${idNum}, this.value)" aria-label="Mover veículo de coluna">
                    ${optionsMove}
                </select>
            </div>
        `;
    },

    // =========================================================
    // Drag & Drop de Cards e Reordenação de Colunas
    // =========================================================
    onColDragStart(e, colId) {
        if (e.target.closest('button')) {
            e.preventDefault();
            return;
        }
        this.draggedColId = colId;
        this.draggedId = null;
        const colEl = e.currentTarget?.closest('.patio-col');
        if (colEl) colEl.classList.add('is-col-dragging');
        if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', `col:${colId}`);
        }
    },

    onColDragEnd() {
        this.draggedColId = null;
        document.querySelectorAll('.patio-col.is-col-dragging, .patio-col.is-col-drag-over').forEach((el) => {
            el.classList.remove('is-col-dragging', 'is-col-drag-over');
        });
    },

    onDragStart(e, id) {
        this.draggedId = id;
        this.draggedColId = null;
        if (e.currentTarget) e.currentTarget.classList.add('is-dragging');
        if (e.dataTransfer) e.dataTransfer.setData('text/plain', String(id));
    },

    onDragEnd(e) {
        if (e.currentTarget) e.currentTarget.classList.remove('is-dragging');
        document.querySelectorAll('.patio-col.is-drag-over, .patio-col.is-col-drag-over').forEach((el) => {
            el.classList.remove('is-drag-over', 'is-col-drag-over');
        });
    },

    onDragOver(e) {
        e.preventDefault();
        if (!e.currentTarget) return;
        if (this.draggedColId) {
            if (e.currentTarget.dataset.colId !== this.draggedColId) {
                e.currentTarget.classList.add('is-col-drag-over');
            }
        } else {
            e.currentTarget.classList.add('is-drag-over');
        }
    },

    onDragLeave(e) {
        if (e.currentTarget) {
            e.currentTarget.classList.remove('is-drag-over', 'is-col-drag-over');
        }
    },

    async onDrop(e, colDestinoId) {
        e.preventDefault();
        if (e.currentTarget) {
            e.currentTarget.classList.remove('is-drag-over', 'is-col-drag-over');
        }

        // Reordenação de coluna
        const rawTransfer = e.dataTransfer ? e.dataTransfer.getData('text/plain') : '';
        const colOrigemId = this.draggedColId || (rawTransfer.startsWith('col:') ? rawTransfer.slice(4) : null);
        if (colOrigemId) {
            this.draggedColId = null;
            if (colOrigemId !== colDestinoId) {
                const idxOrigem = this.colunas.findIndex((c) => c.id === colOrigemId);
                const idxDestino = this.colunas.findIndex((c) => c.id === colDestinoId);
                if (idxOrigem >= 0 && idxDestino >= 0) {
                    const [movida] = this.colunas.splice(idxOrigem, 1);
                    this.colunas.splice(idxDestino, 0, movida);
                    this.salvarConfigColunas();
                    this.renderizar();
                }
            }
            return;
        }

        // Movimentação de card (veículo)
        const id = this.draggedId || Number(rawTransfer);
        this.draggedId = null;
        if (!id || !colDestinoId) return;
        await this.moverParaColuna(id, colDestinoId);
    },

    async moverParaColuna(id, colDestinoId) {
        const os = this.ordens.find((o) => Number(o.id) === Number(id));
        const colDestino = this.colunas.find((c) => c.id === colDestinoId);
        if (!os || !colDestino) return;

        const statusAtual = String(os.status || 'orcamento').toLowerCase();
        const colAnterior = this.mapaCardColuna[String(id)];
        const novoStatus = colDestino.statusDestino;

        // Salva a coluna escolhida pelo usuário (permite múltiplas colunas com o mesmo status, ex: Elevador 1 / Elevador 2)
        this.mapaCardColuna[String(id)] = colDestino.id;
        this.salvarConfigColunas();

        const precisaAtualizarStatus =
            statusAtual !== novoStatus &&
            !(novoStatus === 'finalizado' && statusAtual === 'faturado');

        if (!precisaAtualizarStatus) {
            this.renderizar();
            return;
        }

        // Atualização otimista
        os.status = novoStatus;
        this.renderizar();

        try {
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

                // Rollback visual e de coluna
                os.status = statusAtual;
                if (colAnterior) this.mapaCardColuna[String(id)] = colAnterior;
                else delete this.mapaCardColuna[String(id)];
                this.salvarConfigColunas();
                this.renderizar();
            }
        } catch (err) {
            os.status = statusAtual;
            if (colAnterior) this.mapaCardColuna[String(id)] = colAnterior;
            else delete this.mapaCardColuna[String(id)];
            this.salvarConfigColunas();
            this.renderizar();
            if (window.DialogModal) {
                DialogModal.alert(err?.message || 'Falha de conexão ao mover a OS.', { title: 'Erro', type: 'danger' });
            }
        }
    },

    // =========================================================
    // Mecânico Responsável (salva no campo `responsavel` da OS)
    // =========================================================
    obterMecanicosOcultos() {
        try {
            const lista = JSON.parse(localStorage.getItem(this.STORAGE_MECANICOS_OCULTOS_KEY) || '[]');
            return new Set(Array.isArray(lista) ? lista.map((n) => String(n).trim().toUpperCase()) : []);
        } catch (_) {
            return new Set();
        }
    },

    obterSugestoesMecanicos() {
        const ocultos = this.obterMecanicosOcultos();
        const set = new Set();
        try {
            const salvos = JSON.parse(localStorage.getItem(this.STORAGE_MECANICOS_KEY) || '[]');
            if (Array.isArray(salvos)) {
                salvos.forEach((n) => {
                    const norm = String(n || '').trim().toUpperCase();
                    if (norm && !ocultos.has(norm)) set.add(norm);
                });
            }
        } catch (_) {}

        this.ordens.forEach((o) => {
            const m = this.obterNomeMecanico(o);
            if (m && !ocultos.has(m)) set.add(m);
        });

        return Array.from(set).sort();
    },

    registrarMecanicoRecente(nome) {
        const norm = String(nome || '').trim().toUpperCase();
        if (!norm) return;
        try {
            const ocultos = this.obterMecanicosOcultos();
            if (ocultos.delete(norm)) {
                localStorage.setItem(this.STORAGE_MECANICOS_OCULTOS_KEY, JSON.stringify(Array.from(ocultos)));
            }
            const atual = this.obterSugestoesMecanicos();
            if (!atual.includes(norm)) atual.push(norm);
            localStorage.setItem(this.STORAGE_MECANICOS_KEY, JSON.stringify(atual.slice(0, 20)));
        } catch (_) {}
    },

    excluirMecanicoSugestao(nome) {
        const norm = String(nome || '').trim().toUpperCase();
        if (!norm) return;
        try {
            const ocultos = this.obterMecanicosOcultos();
            ocultos.add(norm);
            localStorage.setItem(this.STORAGE_MECANICOS_OCULTOS_KEY, JSON.stringify(Array.from(ocultos)));

            const salvos = JSON.parse(localStorage.getItem(this.STORAGE_MECANICOS_KEY) || '[]');
            const filtrados = Array.isArray(salvos)
                ? salvos.filter((n) => String(n || '').trim().toUpperCase() !== norm)
                : [];
            localStorage.setItem(this.STORAGE_MECANICOS_KEY, JSON.stringify(filtrados));
        } catch (_) {}

        this.renderizarChipsMecanicos();
    },

    renderizarChipsMecanicos() {
        const sugestoes = this.obterSugestoesMecanicos();
        const wrap = document.getElementById('patio-mec-sugestoes-wrap');
        const chips = document.getElementById('patio-mec-chips');
        if (!wrap || !chips) return;

        if (sugestoes.length > 0) {
            wrap.classList.remove('hidden');
            chips.innerHTML = sugestoes.map((nome) => {
                const escaped = UI.escapeHtml(nome);
                const jsSafe = escaped.replace(/'/g, "\\'");
                return `
                    <span class="patio-mec-chip">
                        <button type="button" class="patio-mec-chip-select" onclick="PatioModule.escolherMecanicoRapido('${jsSafe}')">
                            <i class="ph ph-wrench"></i> ${escaped}
                        </button>
                        <button type="button" class="patio-mec-chip-del" onclick="event.stopPropagation(); PatioModule.excluirMecanicoSugestao('${jsSafe}')" title="Remover da seleção rápida">
                            <i class="ph-bold ph-x"></i>
                        </button>
                    </span>
                `;
            }).join('');
        } else {
            wrap.classList.add('hidden');
            chips.innerHTML = '';
        }
    },

    abrirModalMecanico(id) {
        const os = this.ordens.find((o) => Number(o.id) === Number(id));
        if (!os) return;

        document.getElementById('patio-mec-os-id').value = String(os.id);
        const input = document.getElementById('patio-mec-nome');
        if (input) input.value = this.obterNomeMecanico(os);

        const info = document.getElementById('patio-mec-veiculo-info');
        if (info) {
            info.textContent = `OS #${os.numero || os.id} · ${(os.veiculo_modelo || '').toUpperCase()} (${(os.veiculo_placa || '').toUpperCase()})`;
        }

        this.renderizarChipsMecanicos();

        UI.abrirModal('modal-patio-mecanico');
        setTimeout(() => input?.focus(), 60);
    },

    fecharModalMecanico() {
        UI.fecharModal('modal-patio-mecanico');
    },

    escolherMecanicoRapido(nome) {
        const input = document.getElementById('patio-mec-nome');
        if (input) input.value = nome;
        this.salvarMecanico();
    },

    limparMecanico() {
        const input = document.getElementById('patio-mec-nome');
        if (input) input.value = '';
        this.salvarMecanico();
    },

    async salvarMecanico() {
        const id = Number(document.getElementById('patio-mec-os-id')?.value);
        const nome = (document.getElementById('patio-mec-nome')?.value || '').trim().toUpperCase();
        const os = this.ordens.find((o) => Number(o.id) === id);
        if (!os) return;

        const btn = document.getElementById('btn-patio-mec-salvar');
        if (btn) btn.disabled = true;

        const responsavelFinal = nome || 'AUTOCAR BS';
        const anterior = os.responsavel;
        os.responsavel = responsavelFinal;
        if (nome) this.registrarMecanicoRecente(nome);
        this.fecharModalMecanico();
        this.renderizar();

        try {
            const detRes = await API.obterOS(id);
            const osCompleta = detRes?.os || detRes?.ordem || os;
            const res = await API.salvarOS({ ...osCompleta, id, responsavel: responsavelFinal });
            if (res?.os) {
                const idx = this.ordens.findIndex((o) => Number(o.id) === id);
                if (idx >= 0) this.ordens[idx] = res.os;
                this.renderizar();
            }
        } catch (err) {
            os.responsavel = anterior;
            this.renderizar();
            if (window.DialogModal) {
                DialogModal.alert(err?.message || 'Não foi possível salvar o mecânico responsável.', { title: 'Erro', type: 'danger' });
            }
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    // =========================================================
    // Ações Rápidas (Ver OS, Nova OS)
    // =========================================================
    async abrirOS(id) {
        if (!window.Estoque) return;
        await Estoque.alternarAba('os');
        setTimeout(() => {
            if (window.OSModule && typeof OSModule.visualizarOS === 'function') {
                OSModule.visualizarOS(id);
            }
        }, 80);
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
