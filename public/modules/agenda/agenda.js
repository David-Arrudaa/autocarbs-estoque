/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Módulo Nativo: Agenda da Oficina (agenda.js)
 * - Sincronização bidirecional em tempo real com Firebase RTDB (NexTime)
 * - Autocomplete de Nome, Contato, Modelo e Placa direto do banco de Clientes
 * - Visões Semana (Seg–Sex), Dia e Lista + Drag-and-Drop + WhatsApp + Abrir OS
 * =========================================================
 */

const AgendaModule = {
    _firebaseCarregado: false,
    _fbApp: null,
    _fbDb: null,
    _fbAuth: null,
    _fbMods: null,
    _unsubDb: null,
    _unsubAuth: null,

    agendamentos: [],
    visao: 'semana', // 'semana' | 'dia' | 'lista'
    dataReferencia: new Date(),
    termoBusca: '',
    idEdicao: null,
    draggedId: null,
    clientesEncontrados: [],
    timerBuscaCliente: null,

    FERIADOS_FIXOS: ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '12-25'],
    DIAS_SEMANA: ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'],
    MESES_CURTOS: ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'],

    FIREBASE_CONFIG: {
        apiKey: 'AIzaSyBPSZquA9uEKirobLOBNLrUteLdoH86UUk',
        authDomain: 'autocarbs-agenda.firebaseapp.com',
        databaseURL: 'https://autocarbs-agenda-default-rtdb.firebaseio.com',
        projectId: 'autocarbs-agenda',
        storageBucket: 'autocarbs-agenda.firebasestorage.app',
        messagingSenderId: '447429592718',
        appId: '1:447429592718:web:401840e32ef6371c81ebdf'
    },

    async iniciar() {
        this.ajustarDataInicialParaDiaUtil();

        if (!this._clickForaRegistrado) {
            this._clickForaRegistrado = true;
            document.addEventListener('click', (e) => {
                if (!e.target.closest('.agenda-cliente-search-box')) {
                    const dd = document.getElementById('ag-dropdown-clientes');
                    if (dd) dd.classList.add('hidden');
                }
            });
        }

        await this.inicializarFirebase();
        this.renderizar();
    },

    ajustarDataInicialParaDiaUtil() {
        if (this._dataAjustada) return;
        this._dataAjustada = true;
        const d = new Date();
        if (d.getDay() === 6) d.setDate(d.getDate() + 2); // Sábado -> Segunda
        else if (d.getDay() === 0) d.setDate(d.getDate() + 1); // Domingo -> Segunda
        this.dataReferencia = d;
    },

    async inicializarFirebase() {
        if (this._firebaseCarregado) return;
        try {
            const [appMod, dbMod, authMod] = await Promise.all([
                import('https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js'),
                import('https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js'),
                import('https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js')
            ]);

            this._fbMods = { ...appMod, ...dbMod, ...authMod };
            this._fbApp = appMod.getApps().length
                ? appMod.getApps()[0]
                : appMod.initializeApp(this.FIREBASE_CONFIG);
            this._fbDb = dbMod.getDatabase(this._fbApp);
            this._fbAuth = authMod.getAuth(this._fbApp);
            this._firebaseCarregado = true;

            this._unsubAuth = authMod.onAuthStateChanged(this._fbAuth, (user) => {
                const authBox = document.getElementById('agenda-firebase-auth-box');
                const mainBox = document.getElementById('agenda-main-content');

                if (user) {
                    if (authBox) authBox.classList.add('hidden');
                    if (mainBox) mainBox.classList.remove('hidden');
                    this.assinarAgendamentos();
                } else {
                    if (this._unsubDb) {
                        this._unsubDb();
                        this._unsubDb = null;
                    }
                    this.agendamentos = [];
                    if (authBox) authBox.classList.remove('hidden');
                    if (mainBox) mainBox.classList.add('hidden');
                }
            });
        } catch (err) {
            console.error('[AgendaModule] Falha ao carregar Firebase SDK:', err);
            const board = document.getElementById('agenda-board-container');
            if (board) {
                board.innerHTML = `<div class="agenda-loading-state"><i class="ph ph-warning-circle"></i><span>Não foi possível conectar ao servidor da Agenda. Verifique sua conexão.</span></div>`;
            }
        }
    },

    assinarAgendamentos() {
        if (!this._fbDb || !this._fbMods) return;
        if (this._unsubDb) {
            this._unsubDb();
            this._unsubDb = null;
        }

        const { ref, onValue } = this._fbMods;
        const agendamentosRef = ref(this._fbDb, 'agendamentos');

        this._unsubDb = onValue(
            agendamentosRef,
            (snapshot) => {
                const data = snapshot.val();
                this.agendamentos = data
                    ? Object.entries(data).map(([k, v]) => ({ ...v, id: String(v.id || k) }))
                    : [];
                this.renderizar();
            },
            (err) => {
                console.error('[AgendaModule] Erro ao ler agendamentos:', err);
            }
        );
    },

    async conectarFirebase() {
        const email = (document.getElementById('agenda-fb-email')?.value || '').trim();
        const senha = document.getElementById('agenda-fb-senha')?.value || '';
        const errEl = document.getElementById('agenda-fb-erro');
        const btn = document.getElementById('btn-agenda-fb-entrar');

        if (errEl) errEl.classList.add('hidden');
        if (!email || !senha || !this._fbAuth || !this._fbMods) return;

        if (btn) btn.disabled = true;
        try {
            await this._fbMods.signInWithEmailAndPassword(this._fbAuth, email, senha);
        } catch (err) {
            if (errEl) {
                errEl.textContent = 'E-mail ou senha da Agenda incorretos. Use o mesmo login do NexTime.';
                errEl.classList.remove('hidden');
            }
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    // =========================================================
    // Datas & Navegação
    // =========================================================
    formatarChaveData(d) {
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}`;
    },

    obterSegundaDaSemana(dataRef) {
        const d = new Date(dataRef);
        const day = d.getDay();
        const diff = day === 0 ? -6 : (1 - day);
        d.setDate(d.getDate() + diff);
        d.setHours(0, 0, 0, 0);
        return d;
    },

    mudarVisao(novaVisao) {
        this.visao = novaVisao;
        ['semana', 'dia', 'lista'].forEach(v => {
            const btn = document.getElementById(`agenda-btn-view-${v}`);
            if (btn) btn.classList.toggle('active', v === novaVisao);
        });
        this.renderizar();
    },

    navegar(delta) {
        const d = new Date(this.dataReferencia);
        if (this.visao === 'semana') {
            d.setDate(d.getDate() + (delta * 7));
        } else {
            d.setDate(d.getDate() + delta);
            // Pula fim de semana na visão diária
            if (d.getDay() === 6) d.setDate(d.getDate() + (delta > 0 ? 2 : -1));
            if (d.getDay() === 0) d.setDate(d.getDate() + (delta > 0 ? 1 : -2));
        }
        this.dataReferencia = d;
        this.renderizar();
    },

    irParaHoje() {
        const d = new Date();
        if (d.getDay() === 6) d.setDate(d.getDate() + 2);
        else if (d.getDay() === 0) d.setDate(d.getDate() + 1);
        this.dataReferencia = d;
        this.renderizar();
    },

    pesquisar() {
        const input = document.getElementById('input-busca-agenda');
        const btnClear = document.getElementById('btn-clear-busca-agenda');
        this.termoBusca = (input ? input.value : '').trim().toLowerCase();
        if (btnClear) btnClear.classList.toggle('hidden', !this.termoBusca);
        this.renderizar();
    },

    limparBusca() {
        const input = document.getElementById('input-busca-agenda');
        const btnClear = document.getElementById('btn-clear-busca-agenda');
        if (input) input.value = '';
        if (btnClear) btnClear.classList.add('hidden');
        this.termoBusca = '';
        this.renderizar();
    },

    aoSair() {
        const input = document.getElementById('input-busca-agenda');
        const btnClear = document.getElementById('btn-clear-busca-agenda');
        if (input) input.value = '';
        if (btnClear) btnClear.classList.add('hidden');
        this.termoBusca = '';
    },

    filtrarAgendamentos(lista) {
        if (!this.termoBusca) return lista;
        return lista.filter(a => {
            const texto = `${a.client || ''} ${a.car || ''} ${a.plate || ''} ${a.phone || ''} ${a.desc || ''}`.toLowerCase();
            return texto.includes(this.termoBusca);
        });
    },

    // =========================================================
    // Renderização (Semana / Dia / Lista)
    // =========================================================
    renderizar() {
        const container = document.getElementById('agenda-board-container');
        if (!container) return;

        const hojeKey = this.formatarChaveData(new Date());
        const filtrados = this.filtrarAgendamentos(this.agendamentos);
        const labelEl = document.getElementById('agenda-period-label');

        if (this.visao === 'semana') {
            const seg = this.obterSegundaDaSemana(this.dataReferencia);
            const diasUteis = [];
            for (let i = 0; i < 5; i++) {
                const d = new Date(seg);
                d.setDate(seg.getDate() + i);
                diasUteis.push(d);
            }

            if (labelEl) {
                const dIni = diasUteis[0];
                const dFim = diasUteis[4];
                labelEl.textContent = `${String(dIni.getDate()).padStart(2, '0')} ${this.MESES_CURTOS[dIni.getMonth()]} – ${String(dFim.getDate()).padStart(2, '0')} ${this.MESES_CURTOS[dFim.getMonth()]} ${dFim.getFullYear()}`;
            }

            container.innerHTML = `
                <div class="agenda-week-grid">
                    ${diasUteis.map(d => this.renderizarColunaDia(d, filtrados, hojeKey)).join('')}
                </div>
            `;
        } else if (this.visao === 'dia') {
            const d = this.dataReferencia;
            if (labelEl) {
                labelEl.textContent = `${this.DIAS_SEMANA[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')} de ${this.MESES_CURTOS[d.getMonth()]} ${d.getFullYear()}`;
            }
            container.innerHTML = `
                <div class="agenda-day-single">
                    ${this.renderizarColunaDia(d, filtrados, hojeKey)}
                </div>
            `;
        } else {
            // Visão Lista: próximos agendamentos ordenados por data + hora
            if (labelEl) labelEl.textContent = `Próximos Agendamentos (${filtrados.length})`;
            const ordenados = [...filtrados]
                .filter(a => (a.date || '') >= hojeKey || this.termoBusca)
                .sort((a, b) => `${a.date || ''} ${a.time || ''}`.localeCompare(`${b.date || ''} ${b.time || ''}`));

            if (ordenados.length === 0) {
                container.innerHTML = `<div class="agenda-loading-state"><i class="ph ph-calendar-blank"></i><span>Nenhum agendamento encontrado.</span></div>`;
                return;
            }

            container.innerHTML = `
                <div class="erp-list-card">
                    <div class="erp-list-table-wrap">
                        <table class="erp-list-table">
                            <thead>
                                <tr>
                                    <th class="col-code">Data / Hora</th>
                                    <th class="col-main">Cliente & Observação</th>
                                    <th class="col-meta">Veículo</th>
                                    <th class="col-center">Placa</th>
                                    <th class="col-actions">Ações</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${ordenados.map(a => this.renderizarLinhaLista(a)).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>
            `;
        }
    },

    renderizarColunaDia(dateObj, lista, hojeKey) {
        const key = this.formatarChaveData(dateObj);
        const isToday = key === hojeKey;
        const itens = lista
            .filter(a => a.date === key)
            .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));

        const weekday = this.DIAS_SEMANA[dateObj.getDay()];
        const dateLabel = `${String(dateObj.getDate()).padStart(2, '0')} ${this.MESES_CURTOS[dateObj.getMonth()]}`;

        return `
            <div class="agenda-day-col ${isToday ? 'is-today' : ''}"
                 data-date="${key}"
                 ondragover="AgendaModule.onDragOver(event)"
                 ondragleave="AgendaModule.onDragLeave(event)"
                 ondrop="AgendaModule.onDrop(event, '${key}')">
                <div class="agenda-day-header">
                    <div class="agenda-day-title">
                        <span class="agenda-day-weekday">${weekday}</span>
                        <span class="agenda-day-date">${dateLabel}${isToday ? ' · Hoje' : ''}</span>
                    </div>
                    <div class="agenda-day-header-right">
                        <span class="agenda-day-count">${itens.length}</span>
                        <button type="button" class="agenda-day-add-btn" onclick="AgendaModule.abrirModal('${key}')" title="Agendar neste dia">
                            <i class="ph-bold ph-plus"></i>
                        </button>
                    </div>
                </div>
                <div class="agenda-day-body">
                    ${itens.length === 0
                        ? `<div class="agenda-day-empty">Sem agendamentos</div>`
                        : itens.map(a => this.renderizarCard(a)).join('')}
                </div>
            </div>
        `;
    },

    renderizarCard(a) {
        const idSafe = UI.escapeHtml(a.id);
        const time = UI.escapeHtml(a.time || '--:--');
        const client = UI.escapeHtml(a.client || 'Cliente');
        const car = UI.escapeHtml((a.car || '').toUpperCase());
        const plate = UI.escapeHtml((a.plate || '').toUpperCase());
        const desc = UI.escapeHtml(a.desc || '');

        return `
            <div class="agenda-item-card"
                 draggable="true"
                 ondragstart="AgendaModule.onDragStart(event, '${idSafe}')"
                 ondragend="AgendaModule.onDragEnd(event)">
                <div class="agenda-card-top">
                    <span class="agenda-time-pill"><i class="ph-bold ph-clock"></i> ${time}</span>
                    <div class="agenda-card-actions">
                        <button type="button" class="agenda-mini-btn is-whats" onclick="AgendaModule.enviarWhatsApp('${idSafe}')" title="Confirmar no WhatsApp">
                            <i class="ph-bold ph-whatsapp-logo"></i>
                        </button>
                        <button type="button" class="agenda-mini-btn is-os" onclick="AgendaModule.abrirOSDoAgendamento('${idSafe}')" title="Criar OS com este agendamento">
                            <i class="ph-bold ph-clipboard-text"></i>
                        </button>
                        <button type="button" class="agenda-mini-btn" onclick="AgendaModule.editar('${idSafe}')" title="Editar">
                            <i class="ph ph-pencil-simple"></i>
                        </button>
                        <button type="button" class="agenda-mini-btn is-del" onclick="AgendaModule.excluir('${idSafe}')" title="Excluir">
                            <i class="ph ph-trash"></i>
                        </button>
                    </div>
                </div>
                <div class="agenda-card-client">${client}</div>
                <div class="agenda-card-vehicle">
                    <span>${car}</span>
                    ${plate ? `<span class="agenda-plate-tag">${plate}</span>` : ''}
                </div>
                ${desc ? `<div class="agenda-card-desc">${desc}</div>` : ''}
            </div>
        `;
    },

    renderizarLinhaLista(a) {
        const idSafe = UI.escapeHtml(a.id);
        const [y, m, d] = String(a.date || '').split('-');
        const dataFmt = (y && m && d) ? `${d}/${m}/${y}` : '-';

        return `
            <tr>
                <td class="col-code">
                    <span class="erp-code-badge">${dataFmt} ${UI.escapeHtml(a.time || '')}</span>
                </td>
                <td class="col-main">
                    <div class="erp-cell-stack">
                        <span class="erp-cell-primary">${UI.escapeHtml(a.client || '')}</span>
                        <div class="erp-cell-secondary">
                            <span>${UI.escapeHtml(a.phone || '')}</span>
                            ${a.desc ? `<span>· ${UI.escapeHtml(a.desc)}</span>` : ''}
                        </div>
                    </div>
                </td>
                <td class="col-meta">${UI.escapeHtml((a.car || '').toUpperCase())}</td>
                <td class="col-center"><span class="agenda-plate-tag">${UI.escapeHtml((a.plate || '').toUpperCase())}</span></td>
                <td class="col-actions">
                    <div class="erp-actions">
                        <button type="button" class="erp-action-btn" onclick="AgendaModule.enviarWhatsApp('${idSafe}')" title="WhatsApp"><i class="ph-bold ph-whatsapp-logo"></i></button>
                        <button type="button" class="erp-action-btn" onclick="AgendaModule.abrirOSDoAgendamento('${idSafe}')" title="Gerar OS"><i class="ph ph-clipboard-text"></i></button>
                        <button type="button" class="erp-action-btn is-edit" onclick="AgendaModule.editar('${idSafe}')" title="Editar"><i class="ph ph-pencil-simple"></i></button>
                        <button type="button" class="erp-action-btn is-delete" onclick="AgendaModule.excluir('${idSafe}')" title="Excluir"><i class="ph ph-trash"></i></button>
                    </div>
                </td>
            </tr>
        `;
    },

    // =========================================================
    // Drag & Drop entre dias (sincroniza no Firebase)
    // =========================================================
    onDragStart(e, id) {
        this.draggedId = id;
        if (e.currentTarget) e.currentTarget.classList.add('is-dragging');
        if (e.dataTransfer) e.dataTransfer.setData('text/plain', id);
    },

    onDragEnd(e) {
        if (e.currentTarget) e.currentTarget.classList.remove('is-dragging');
        document.querySelectorAll('.agenda-day-col.is-drag-over').forEach(el => el.classList.remove('is-drag-over'));
    },

    onDragOver(e) {
        e.preventDefault();
        if (e.currentTarget) e.currentTarget.classList.add('is-drag-over');
    },

    onDragLeave(e) {
        if (e.currentTarget) e.currentTarget.classList.remove('is-drag-over');
    },

    async onDrop(e, novaData) {
        e.preventDefault();
        if (e.currentTarget) e.currentTarget.classList.remove('is-drag-over');
        const id = this.draggedId || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
        this.draggedId = null;
        if (!id || !novaData) return;

        const item = this.agendamentos.find(a => String(a.id) === String(id));
        if (!item || item.date === novaData) return;

        const erroData = this.validarDataAgendamento(novaData, item.date);
        if (erroData) {
            if (window.DialogModal) DialogModal.alert(erroData, { title: 'Data inválida', type: 'warning' });
            return;
        }

        if (this._fbDb && this._fbMods) {
            const { ref, update } = this._fbMods;
            await update(ref(this._fbDb, `agendamentos/${item.id}`), { date: novaData });
        }
    },

    // =========================================================
    // Modal & Autocomplete do Banco de Clientes
    // =========================================================
    abrirModal(dataInicial = null) {
        this.idEdicao = null;
        const form = document.getElementById('form-agenda-agendamento');
        if (form) form.reset();

        const hojeKey = this.formatarChaveData(new Date());
        const inputDate = document.getElementById('ag-date');
        if (inputDate) {
            inputDate.min = hojeKey;
            inputDate.value = dataInicial || this.formatarChaveData(this.dataReferencia);
        }
        const inputTime = document.getElementById('ag-time');
        if (inputTime) inputTime.value = '07:30';

        const titulo = document.getElementById('modal-agenda-titulo');
        if (titulo) titulo.innerHTML = `<i class="ph-bold ph-calendar-plus"></i><span>Novo Agendamento</span>`;
        const btnSalvar = document.getElementById('btn-ag-salvar');
        if (btnSalvar) btnSalvar.innerHTML = `<i class="ph-bold ph-check"></i><span>CONFIRMAR AGENDAMENTO</span>`;

        this.limparVinculoCliente(false);
        this.mostrarErroForm('');
        UI.abrirModal('modal-agenda-agendamento');
        setTimeout(() => document.getElementById('ag-busca-cliente')?.focus(), 60);
    },

    editar(id) {
        const item = this.agendamentos.find(a => String(a.id) === String(id));
        if (!item) return;

        this.idEdicao = String(item.id);
        document.getElementById('ag-id').value = item.id;
        document.getElementById('ag-date').value = item.date || '';
        document.getElementById('ag-time').value = item.time || '07:30';
        document.getElementById('ag-client').value = item.client || '';
        document.getElementById('ag-phone').value = item.phone || '';
        document.getElementById('ag-car').value = item.car || '';
        document.getElementById('ag-plate').value = item.plate || '';
        document.getElementById('ag-desc').value = item.desc || '';

        const inputBusca = document.getElementById('ag-busca-cliente');
        if (inputBusca) inputBusca.value = '';
        const dd = document.getElementById('ag-dropdown-clientes');
        if (dd) dd.classList.add('hidden');

        const titulo = document.getElementById('modal-agenda-titulo');
        if (titulo) titulo.innerHTML = `<i class="ph-bold ph-pencil-simple"></i><span>Editar Agendamento</span>`;
        const btnSalvar = document.getElementById('btn-ag-salvar');
        if (btnSalvar) btnSalvar.innerHTML = `<i class="ph-bold ph-check"></i><span>SALVAR ALTERAÇÕES</span>`;

        this.mostrarErroForm('');
        UI.abrirModal('modal-agenda-agendamento');
    },

    fecharModal() {
        UI.fecharModal('modal-agenda-agendamento');
    },

    aoDigitarBuscaCliente(valor) {
        const termo = (valor || '').trim();
        const btnLimpar = document.getElementById('ag-btn-limpar-cliente');
        const dd = document.getElementById('ag-dropdown-clientes');

        if (btnLimpar) btnLimpar.classList.toggle('hidden', !termo);
        clearTimeout(this.timerBuscaCliente);

        if (termo.length < 2) {
            if (dd) dd.classList.add('hidden');
            return;
        }

        this.timerBuscaCliente = setTimeout(async () => {
            try {
                const res = await API.listarClientes({ busca: termo, pagina: 1, limite: 8 });
                this.clientesEncontrados = (res && Array.isArray(res.clientes)) ? res.clientes : [];
                this.renderizarDropdownClientes();
            } catch (err) {
                console.error('[AgendaModule] Erro ao buscar clientes:', err);
            }
        }, 250);
    },

    renderizarDropdownClientes() {
        const dd = document.getElementById('ag-dropdown-clientes');
        if (!dd) return;

        if (this.clientesEncontrados.length === 0) {
            dd.innerHTML = `<div class="agenda-cli-item" style="color:#64748B; cursor:default;">Nenhum cliente encontrado — você pode digitar os dados manualmente abaixo.</div>`;
            dd.classList.remove('hidden');
            return;
        }

        dd.innerHTML = this.clientesEncontrados.map((c, cIdx) => {
            const veiculos = Array.isArray(c.veiculos) ? c.veiculos : [];
            const veicHtml = veiculos.length > 0
                ? `<div class="agenda-cli-veiculos">
                    ${veiculos.map((v, vIdx) => {
                        const mod = [v.marca, v.modelo].filter(Boolean).join(' ').trim().toUpperCase() || 'VEÍCULO';
                        const placa = (v.placa || '').toUpperCase();
                        return `<button type="button" class="agenda-cli-veic-pill" onclick="event.stopPropagation(); AgendaModule.selecionarCliente(${cIdx}, ${vIdx})">
                            <i class="ph ph-car"></i> ${UI.escapeHtml(mod)}${placa ? ` · <strong>${UI.escapeHtml(placa)}</strong>` : ''}
                        </button>`;
                    }).join('')}
                   </div>`
                : '';

            return `
                <div class="agenda-cli-item" onclick="AgendaModule.selecionarCliente(${cIdx}, 0)">
                    <div class="agenda-cli-head">
                        <strong>${UI.escapeHtml(c.nome || '')}</strong>
                        <span>${UI.escapeHtml(c.telefone || 'Sem telefone')}</span>
                    </div>
                    ${veicHtml}
                </div>
            `;
        }).join('');

        dd.classList.remove('hidden');
    },

    selecionarCliente(cIdx, vIdx = 0) {
        const cliente = this.clientesEncontrados[cIdx];
        if (!cliente) return;

        const veiculos = Array.isArray(cliente.veiculos) ? cliente.veiculos : [];
        const veiculo = veiculos[vIdx] || veiculos[0] || null;

        document.getElementById('ag-client').value = (cliente.nome || '').trim().toUpperCase();
        document.getElementById('ag-phone').value = (cliente.telefone || '').trim();

        if (veiculo) {
            const modelo = [veiculo.marca, veiculo.modelo].filter(Boolean).join(' ').trim().toUpperCase();
            document.getElementById('ag-car').value = modelo;
            document.getElementById('ag-plate').value = (veiculo.placa || '').trim().toUpperCase();
        } else {
            document.getElementById('ag-car').value = '';
            document.getElementById('ag-plate').value = '';
        }

        const inputBusca = document.getElementById('ag-busca-cliente');
        if (inputBusca) inputBusca.value = cliente.nome || '';
        const btnLimpar = document.getElementById('ag-btn-limpar-cliente');
        if (btnLimpar) btnLimpar.classList.remove('hidden');
        const dd = document.getElementById('ag-dropdown-clientes');
        if (dd) dd.classList.add('hidden');
    },

    limparVinculoCliente(limparCampos = true) {
        const inputBusca = document.getElementById('ag-busca-cliente');
        if (inputBusca) inputBusca.value = '';
        const btnLimpar = document.getElementById('ag-btn-limpar-cliente');
        if (btnLimpar) btnLimpar.classList.add('hidden');
        const dd = document.getElementById('ag-dropdown-clientes');
        if (dd) dd.classList.add('hidden');

        if (limparCampos) {
            document.getElementById('ag-client').value = '';
            document.getElementById('ag-phone').value = '';
            document.getElementById('ag-car').value = '';
            document.getElementById('ag-plate').value = '';
        }
    },

    validarDataAgendamento(dateStr, dataOriginal = null) {
        const hoje = this.formatarChaveData(new Date());
        if (dateStr < hoje && dateStr !== dataOriginal) {
            return 'Não é permitido realizar ou mover agendamentos para datas passadas.';
        }
        const [ano, mes, dia] = dateStr.split('-');
        const d = new Date(Number(ano), Number(mes) - 1, Number(dia));
        if (d.getDay() === 0 || d.getDay() === 6) {
            return 'A oficina não funciona aos finais de semana. Escolha um dia útil (Seg–Sex).';
        }
        if (this.FERIADOS_FIXOS.includes(`${mes}-${dia}`)) {
            return 'Não é permitido realizar agendamentos em feriados nacionais.';
        }
        return null;
    },

    mostrarErroForm(msg) {
        const el = document.getElementById('ag-form-erro');
        if (!el) return;
        if (!msg) {
            el.classList.add('hidden');
            el.textContent = '';
        } else {
            el.textContent = msg;
            el.classList.remove('hidden');
        }
    },

    async salvar() {
        const date = (document.getElementById('ag-date')?.value || '').trim();
        const time = (document.getElementById('ag-time')?.value || '').trim();
        const client = (document.getElementById('ag-client')?.value || '').trim();
        const phone = (document.getElementById('ag-phone')?.value || '').trim();
        const car = (document.getElementById('ag-car')?.value || '').trim().toUpperCase();
        const plate = (document.getElementById('ag-plate')?.value || '').trim().toUpperCase();
        const desc = (document.getElementById('ag-desc')?.value || '').trim();

        if (!date || !time || !client || !phone || !car || !plate) {
            this.mostrarErroForm('Preencha todos os campos obrigatórios (Data, Horário, Cliente, Contato, Modelo e Placa).');
            return;
        }

        const original = this.idEdicao
            ? this.agendamentos.find(a => String(a.id) === String(this.idEdicao))
            : null;
        const erroData = this.validarDataAgendamento(date, original ? original.date : null);
        if (erroData) {
            this.mostrarErroForm(erroData);
            return;
        }

        if (!this._fbDb || !this._fbMods) {
            this.mostrarErroForm('Conexão com a Agenda ainda não foi estabelecida.');
            return;
        }

        const btn = document.getElementById('btn-ag-salvar');
        if (btn) btn.disabled = true;

        try {
            const { ref, set, update } = this._fbMods;
            if (this.idEdicao) {
                await update(ref(this._fbDb, `agendamentos/${this.idEdicao}`), {
                    id: this.idEdicao,
                    date,
                    time,
                    client,
                    phone,
                    car,
                    plate,
                    desc
                });
            } else {
                const novoId = Date.now().toString();
                await set(ref(this._fbDb, `agendamentos/${novoId}`), {
                    id: novoId,
                    groupId: novoId,
                    date,
                    time,
                    client,
                    phone,
                    car,
                    plate,
                    desc
                });
            }
            this.fecharModal();
        } catch (err) {
            console.error('[AgendaModule] Erro ao salvar:', err);
            this.mostrarErroForm('Erro ao salvar no banco da Agenda. Verifique sua conexão.');
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async excluir(id) {
        const item = this.agendamentos.find(a => String(a.id) === String(id));
        if (!item) return;

        let confirmado = false;
        if (window.DialogModal && typeof DialogModal.confirm === 'function') {
            confirmado = await DialogModal.confirm(
                `Deseja excluir o agendamento de ${item.client} (${item.car} · ${item.plate})?`,
                { title: 'Excluir Agendamento', confirmText: 'Excluir', type: 'danger' }
            );
        } else {
            confirmado = true;
        }
        if (!confirmado || !this._fbDb || !this._fbMods) return;

        const { ref, remove } = this._fbMods;
        await remove(ref(this._fbDb, `agendamentos/${item.id}`));
    },

    enviarWhatsApp(id) {
        const a = this.agendamentos.find(x => String(x.id) === String(id));
        if (!a) return;

        const limpo = String(a.phone || '').replace(/\D/g, '');
        const fone = limpo.length === 11 ? `55${limpo}` : limpo;
        const primeiroNome = (a.client || '').trim().split(' ')[0] || 'Cliente';
        const nomeFmt = primeiroNome.charAt(0).toUpperCase() + primeiroNome.slice(1).toLowerCase();
        const [ano, mes, dia] = String(a.date || '').split('-');
        const dataFmt = (ano && mes && dia) ? `${dia}/${mes}/${ano}` : a.date;

        const msg = `Olá ${nomeFmt}, tudo bem? Aqui é da AutoCar BS.\n\nPassando para lembrar do nosso agendamento do dia ${dataFmt} às ${a.time} para o veículo ${(a.car || '').toUpperCase()} (${(a.plate || '').toUpperCase()}), podemos confirmar?`;
        window.open(`https://wa.me/${fone}?text=${encodeURIComponent(msg)}`, '_blank');
    },

    async abrirOSDoAgendamento(id) {
        const a = this.agendamentos.find(x => String(x.id) === String(id));
        if (!a || !window.Estoque) return;

        await Estoque.alternarAba('os');
        setTimeout(() => {
            if (!window.OSModule || typeof OSModule.abrirCadastro !== 'function') return;
            OSModule.abrirCadastro();
            OSModule.setInputValue('os_cliente_nome', (a.client || '').toUpperCase());
            OSModule.setInputValue('os_cliente_telefone', a.phone || '');
            OSModule.setInputValue('os_veiculo_modelo', (a.car || '').toUpperCase());
            OSModule.setInputValue('os_veiculo_placa', (a.plate || '').toUpperCase());
            if (a.desc) OSModule.setInputValue('os_descricao_problema', a.desc);
        }, 120);
    }
};

window.AgendaModule = AgendaModule;
