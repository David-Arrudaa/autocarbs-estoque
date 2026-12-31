/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Módulo: Menu Lateral & Navegação Modular (Sidebar ERP)
 * =========================================================
 * Arquitetura desacoplada para controle da barra lateral,
 * acordeons de módulos, gaveta mobile (drawer), modo mini/colapsado
 * e breadcrumbs contextuais.
 */

const Sidebar = {
    // Registro declarativo dos módulos do ERP
    modulos: {
        dashboard: {
            id: 'group-dashboard',
            nome: 'Dashboard',
            tipo: 'standalone',
            submodulos: {
                dashboard: {
                    id: 'tab-btn-dashboard',
                    titulo: 'Dashboard Principal',
                    subtitulo: 'Indicadores operacionais, financeiros e fluxo de serviços da oficina',
                    moduloBreadcrumb: 'VISÃO GERAL',
                    submoduloBreadcrumb: 'DASHBOARD',
                    mostrarBotaoCadastrar: false
                }
            }
        },
        clientes: {
            id: 'group-clientes',
            nome: 'Clientes',
            tipo: 'standalone',
            submodulos: {
                clientes: {
                    id: 'tab-btn-clientes',
                    titulo: 'Gestão de Clientes & Veículos',
                    subtitulo: 'Cadastro unificado de clientes, frotas e histórico automotivo',
                    moduloBreadcrumb: 'CADASTROS',
                    submoduloBreadcrumb: 'CLIENTES',
                    mostrarBotaoCadastrar: false
                }
            }
        },
        estoque: {
            id: 'group-estoque',
            nome: 'Produtos / Estoque',
            tipo: 'standalone', // Módulo direto em 1 clique
            submodulos: {
                produtos: {
                    id: 'tab-btn-produtos',
                    titulo: 'Estoque de Peças & Produtos',
                    subtitulo: 'Controle físico de estoque, entradas, baixas e etiquetas',
                    moduloBreadcrumb: 'ESTOQUE',
                    submoduloBreadcrumb: 'PRODUTOS',
                    mostrarBotaoCadastrar: false
                }
            }
        },
        servicos: {
            id: 'group-servicos',
            nome: 'Serviços',
            tipo: 'standalone',
            submodulos: {
                servicos: {
                    id: 'tab-btn-servicos',
                    titulo: 'Catálogo de Serviços',
                    subtitulo: 'Tabela de mão de obra, serviços tabelados e tempo padrão de execução',
                    moduloBreadcrumb: 'OFICINA',
                    submoduloBreadcrumb: 'SERVIÇOS',
                    mostrarBotaoCadastrar: false
                }
            }
        },
        os: {
            id: 'group-os',
            nome: 'Ordens de Serviço',
            tipo: 'standalone',
            submodulos: {
                os: {
                    id: 'tab-btn-os',
                    titulo: 'Ordens de Serviço (OS)',
                    subtitulo: 'Acompanhamento em tempo real do fluxo de oficina, orçamentos e checklists',
                    moduloBreadcrumb: 'OFICINA',
                    submoduloBreadcrumb: 'ORDENS DE SERVIÇO',
                    mostrarBotaoCadastrar: false
                }
            }
        },
        agenda: {
            id: 'group-agenda',
            nome: 'Agenda',
            tipo: 'standalone',
            submodulos: {
                agenda: {
                    id: 'tab-btn-agenda',
                    titulo: 'Agenda da Oficina',
                    subtitulo: 'Agendamentos, previsões de entrada e organização diária dos boxes',
                    moduloBreadcrumb: 'OFICINA',
                    submoduloBreadcrumb: 'AGENDA',
                    mostrarBotaoCadastrar: false
                }
            }
        },
        patio: {
            id: 'group-patio',
            nome: 'Pátio',
            tipo: 'standalone',
            submodulos: {
                patio: {
                    id: 'tab-btn-patio',
                    titulo: 'Controle de Pátio',
                    subtitulo: 'Acompanhamento visual dos veículos na oficina e status de execução',
                    moduloBreadcrumb: 'OFICINA',
                    submoduloBreadcrumb: 'PÁTIO',
                    mostrarBotaoCadastrar: false
                }
            }
        },
        cotacao: {
            id: 'group-cotacao',
            nome: 'Cotação de Peças',
            tipo: 'standalone',
            submodulos: {
                cotacao: {
                    id: 'tab-btn-cotacao',
                    titulo: 'Cotação de Peças & Orçamentos',
                    subtitulo: 'Cote com múltiplos fornecedores e gere orçamentos para clientes',
                    moduloBreadcrumb: 'ORÇAMENTOS',
                    submoduloBreadcrumb: 'COTAÇÃO',
                    mostrarBotaoCadastrar: false
                }
            }
        },
        relatorios: {
            id: 'group-relatorios',
            nome: 'Relatórios',
            tipo: 'grupo', // Acordeon com Relatório Geral, Reposição e Curva ABC
            submodulos: {
                relatorios: {
                    id: 'tab-btn-relatorios',
                    titulo: 'Relatório Geral de Estoque',
                    subtitulo: 'Análise executiva financeira, discriminada de peças e impressão A4',
                    moduloBreadcrumb: 'RELATÓRIOS',
                    submoduloBreadcrumb: 'ESTOQUE',
                    mostrarBotaoCadastrar: false
                },
                reposicao: {
                    id: 'tab-btn-reposicao',
                    titulo: 'Reposição & Ordem de Compra',
                    subtitulo: 'Itens com saldo abaixo do estoque mínimo parametrizado',
                    moduloBreadcrumb: 'RELATÓRIOS',
                    submoduloBreadcrumb: 'REPOSIÇÃO',
                    mostrarBotaoCadastrar: false
                },
                saidas: {
                    id: 'tab-btn-saidas',
                    titulo: 'Curva ABC (Giro)',
                    subtitulo: 'Classificação estratégica de giro, relevância financeira e controle de ruptura',
                    moduloBreadcrumb: 'RELATÓRIOS · ESTOQUE',
                    submoduloBreadcrumb: 'CURVA ABC',
                    mostrarBotaoCadastrar: false
                },
                financeiro: {
                    id: 'tab-btn-financeiro',
                    titulo: 'Relatório Financeiro',
                    subtitulo: 'Acompanhamento de receitas, faturamento e indicadores financeiros da oficina',
                    moduloBreadcrumb: 'RELATÓRIOS',
                    submoduloBreadcrumb: 'FINANCEIRO',
                    mostrarBotaoCadastrar: false
                }
            }
        },
        usuarios: {
            id: 'group-usuarios',
            nome: 'Equipe',
            tipo: 'standalone',
            somenteRole: ['admin'],
            submodulos: {
                usuarios: {
                    id: 'tab-btn-usuarios',
                    titulo: 'Equipe & Acessos',
                    subtitulo: 'Gerencie operadores, mecânicos e níveis de acesso do sistema',
                    moduloBreadcrumb: 'CONFIGURAÇÕES',
                    submoduloBreadcrumb: 'EQUIPE',
                    mostrarBotaoCadastrar: false
                }
            }
        }
    },

    abaAtiva: 'produtos',
    moduloAtivo: 'estoque',
    collapsed: false,
    flyoutCloseTimer: null,

    /**
     * Inicializa eventos, listeners globais e estado persistido da sidebar
     */
    init() {
        // Recuperar preferência de menu colapsado no desktop
        try {
            const salvo = localStorage.getItem('autocar_sidebar_collapsed');
            if (salvo === 'true' && window.innerWidth > 992) {
                this.setCollapsed(true);
            }
        } catch {
            // Ignora se localStorage estiver indisponível
        }

        // Fechar gaveta no mobile ao clicar fora (backdrop)
        const backdrop = document.getElementById('sidebar-backdrop');
        if (backdrop) {
            backdrop.addEventListener('click', () => this.fecharDrawer());
        }

        // Fechar gaveta ao pressionar a tecla ESC
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                this.fecharDrawer();
                this.fecharFlyouts();
            }
        });

        // Configura controle robusto de mouse hover com tolerância para os flyouts
        this.initFlyoutHandlers();

        // Controle responsivo ao redimensionar
        window.addEventListener('resize', () => {
            if (window.innerWidth > 992) {
                this.fecharDrawer();
            }
        });

        // Recuperar e aplicar aba ativa salva para evitar qualquer salto de tela no refresh (F5)
        try {
            const hash = window.location.hash ? window.location.hash.replace('#', '') : '';
            const abasValidas = ['dashboard', 'clientes', 'produtos', 'reposicao', 'servicos', 'os', 'agenda', 'patio', 'cotacao', 'relatorios', 'saidas', 'financeiro', 'usuarios'];
            const abaSalva = (hash && abasValidas.includes(hash))
                ? hash
                : localStorage.getItem('autocar_active_tab');

            if (abaSalva && abasValidas.includes(abaSalva)) {
                this.atualizarNavegacao(abaSalva);
            }
        } catch (_) {}
    },

    /**
     * Manipuladores de mouse para os flyouts com tolerância de tempo (grace period de 250ms).
     * Evita que o menu feche no meio do caminho enquanto o usuário move o cursor até a opção!
     */
    initFlyoutHandlers() {
        const groups = document.querySelectorAll('.sidebar-module-group');
        groups.forEach(group => {
            const submodules = group.querySelector('.sidebar-submodules');
            if (!submodules) return;

            group.addEventListener('mouseenter', () => {
                if (!this.collapsed) return;
                clearTimeout(this.flyoutCloseTimer);
                submodules.classList.remove('flyout-closed');
                group.classList.add('flyout-active');
            });

            group.addEventListener('mouseleave', () => {
                if (!this.collapsed) return;
                // Margem de segurança de 250ms antes de fechar para o mouse cruzar o espaço
                this.flyoutCloseTimer = setTimeout(() => {
                    group.classList.remove('flyout-active');
                    submodules.classList.remove('flyout-closed');
                }, 250);
            });
        });
    },

    // ==========================================
    // Controle do Modo Mini / Colapsado (Apenas Ícones)
    // ==========================================
    toggleCollapse() {
        this.setCollapsed(!this.collapsed);
    },

    setCollapsed(collapsed) {
        this.collapsed = !!collapsed;
        const sidebar = document.getElementById('app-sidebar');
        const icon = document.getElementById('icon-sidebar-collapse');
        const btn = document.getElementById('btn-sidebar-collapse');

        if (sidebar) {
            if (this.collapsed) {
                sidebar.classList.add('collapsed');
            } else {
                sidebar.classList.remove('collapsed');
            }
        }

        if (icon) {
            icon.className = this.collapsed ? 'ph ph-caret-right' : 'ph ph-caret-left';
        }

        if (btn) {
            btn.title = this.collapsed ? 'Expandir Menu' : 'Recolher Menu (apenas ícones)';
        }

        try {
            localStorage.setItem('autocar_sidebar_collapsed', this.collapsed ? 'true' : 'false');
        } catch {
            // Ignora erro de storage
        }
    },

    /**
     * Fecha imediatamente qualquer caixa flutuante (flyout) no modo reduzido
     * após o usuário clicar em uma subpasta/opção.
     */
    fecharFlyouts() {
        clearTimeout(this.flyoutCloseTimer);
        const groups = document.querySelectorAll('.sidebar-module-group');
        groups.forEach(group => {
            group.classList.remove('flyout-active');
            const sub = group.querySelector('.sidebar-submodules');
            if (sub) {
                sub.classList.add('flyout-closed');
            }
        });
        if (document.activeElement && typeof document.activeElement.blur === 'function') {
            document.activeElement.blur();
        }
        // Remove a classe temporária após 300ms
        setTimeout(() => {
            document.querySelectorAll('.sidebar-submodules').forEach(el => el.classList.remove('flyout-closed'));
        }, 300);
    },

    /**
     * Clique no botão do Módulo Produtos / Estoque (Standalone):
     * Navega diretamente para o estoque geral com 1 clique
     */
    onModuloEstoqueClick() {
        if (window.Estoque) Estoque.alternarAba('produtos');
        this.fecharFlyouts();
    },

    /**
     * Clique no botão do Módulo Relatórios:
     * - Se colapsado: navega diretamente para relatórios (mantendo a aba ativa atual)
     * - Se expandido: abre ou fecha o acordeon
     */
    onModuloRelatoriosClick() {
        if (this.collapsed) {
            const abaRel = ['relatorios', 'reposicao', 'saidas', 'financeiro'].includes(this.abaAtiva)
                ? this.abaAtiva
                : 'relatorios';
            if (window.Estoque) Estoque.alternarAba(abaRel);
            this.fecharFlyouts();
        } else {
            this.toggleGrupo('relatorios');
        }
    },

    toggleSubgrupo(subgrupoId) {
        const el = document.getElementById(`subgroup-${subgrupoId}`);
        if (el) el.classList.toggle('open');
    },

    // ==========================================
    // Controle da Gaveta Mobile (Drawer)
    // ==========================================
    toggleDrawer() {
        const sidebar = document.getElementById('app-sidebar');
        const backdrop = document.getElementById('sidebar-backdrop');
        if (sidebar) sidebar.classList.toggle('open');
        if (backdrop) backdrop.classList.toggle('active');
    },

    abrirDrawer() {
        const sidebar = document.getElementById('app-sidebar');
        const backdrop = document.getElementById('sidebar-backdrop');
        if (sidebar) sidebar.classList.add('open');
        if (backdrop) backdrop.classList.add('active');
    },

    fecharDrawer() {
        const sidebar = document.getElementById('app-sidebar');
        const backdrop = document.getElementById('sidebar-backdrop');
        if (sidebar) sidebar.classList.remove('open');
        if (backdrop) backdrop.classList.remove('active');
    },

    // ==========================================
    // Controle de Acordeons dos Módulos
    // ==========================================
    toggleGrupo(grupoId) {
        const el = document.getElementById(`group-${grupoId}`);
        if (!el) return;

        const estaAberto = el.classList.contains('open');

        if (!estaAberto) {
            this.fecharOutrosGrupos(grupoId);
            el.classList.add('open');
        } else {
            el.classList.remove('open');
        }
    },

    abrirGrupo(grupoId) {
        const el = document.getElementById(`group-${grupoId}`);
        if (el) el.classList.add('open');
    },

    fecharGrupo(grupoId) {
        const el = document.getElementById(`group-${grupoId}`);
        if (el) el.classList.remove('open');
    },

    fecharOutrosGrupos(grupoAtualId) {
        Object.keys(this.modulos).forEach(modKey => {
            if (modKey !== grupoAtualId) {
                const el = document.getElementById(this.modulos[modKey].id);
                if (el) {
                    el.classList.remove('open');
                }
            }
        });
    },

    fecharTodosGrupos() {
        Object.values(this.modulos).forEach(modConfig => {
            const el = document.getElementById(modConfig.id);
            if (el) {
                el.classList.remove('open');
            }
        });
    },

    // ==========================================
    // Atualização de Navegação e Estados Ativos
    // ==========================================
    /**
     * Atualiza toda a hierarquia visual da sidebar quando uma aba é clicada.
     * Quando o usuário NÃO estiver dentro do módulo Estoque,
     * a árvore retrátil do Estoque é automaticamente recolhida (fechada)!
     */
    async atualizarNavegacao(aba) {
        this.abaAtiva = aba;

        try {
            localStorage.setItem('autocar_active_tab', aba);
            if (window.history && window.history.replaceState) {
                window.history.replaceState(null, '', `#${aba}`);
            }
        } catch (_) {}

        // Encontra o módulo pai desta aba
        let moduloPaiKey = null;
        let submoduloInfo = null;

        for (const [modKey, modConfig] of Object.entries(this.modulos)) {
            if (modConfig.submodulos && modConfig.submodulos[aba]) {
                moduloPaiKey = modKey;
                submoduloInfo = modConfig.submodulos[aba];
                break;
            }
        }

        this.moduloAtivo = moduloPaiKey;

        // Atualiza classes ativas e abre/fecha os grupos
        Object.entries(this.modulos).forEach(([modKey, modConfig]) => {
            const elGrupo = document.getElementById(modConfig.id);
            if (!elGrupo) return;

            if (modKey === moduloPaiKey) {
                elGrupo.classList.add('is-active-module');
                if (modConfig.tipo === 'grupo' && !this.collapsed) {
                    elGrupo.classList.add('open');
                }
            } else {
                elGrupo.classList.remove('is-active-module');
                elGrupo.classList.remove('open');
            }
        });

        // Mantém subpasta Relatórios > Estoque aberta quando uma de suas abas estiver ativa
        const subEst = document.getElementById('subgroup-rel-estoque');
        if (subEst && ['relatorios', 'reposicao', 'saidas'].includes(aba)) {
            subEst.classList.add('open');
        }

        // Atualiza destaque no botão da aba clicada
        document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
        const btnAtivo = document.getElementById(`tab-btn-${aba}`);
        if (btnAtivo) btnAtivo.classList.add('active');

        // Atualiza Header Superior / Topbar (Breadcrumbs e Títulos) IMEDIATAMENTE (0ms)
        if (submoduloInfo) {
            const elTitulo = document.getElementById('page-title');
            const elSubtitulo = document.getElementById('page-subtitle');
            const elBreadMod = document.getElementById('breadcrumb-module');
            const elBreadSub = document.getElementById('breadcrumb-submodule');
            const btnHeaderCadastrar = document.getElementById('btn-header-cadastrar');

            if (elTitulo) elTitulo.innerText = submoduloInfo.titulo;
            if (elSubtitulo) elSubtitulo.innerText = submoduloInfo.subtitulo;
            if (elBreadMod) elBreadMod.innerText = submoduloInfo.moduloBreadcrumb;
            if (elBreadSub) elBreadSub.innerText = submoduloInfo.submoduloBreadcrumb;

            if (btnHeaderCadastrar) {
                btnHeaderCadastrar.style.display = submoduloInfo.mostrarBotaoCadastrar ? 'inline-flex' : 'none';
            }
        }

        // Fecha flyout/drawer imediatamente para não travar a transição visual
        if (this.collapsed) {
            this.fecharFlyouts();
        }
        if (window.innerWidth <= 992) {
            this.fecharDrawer();
        }

        // Alterna os painéis visíveis do ERP
        document.querySelectorAll('.tab-pane').forEach(pane => pane.classList.add('hidden'));

        // Ao sair de qualquer aba de listagem, limpa automaticamente o campo de busca
        if (aba !== 'clientes' && window.Clientes && typeof Clientes.aoSair === 'function') {
            Clientes.aoSair();
        }
        if (aba !== 'produtos' && window.Estoque && typeof Estoque.aoSair === 'function') {
            Estoque.aoSair();
        }
        if (aba !== 'servicos' && window.Servicos && typeof Servicos.aoSair === 'function') {
            Servicos.aoSair();
        }
        if (aba !== 'os' && window.OSModule && typeof OSModule.aoSair === 'function') {
            OSModule.aoSair();
        }
        if (aba !== 'usuarios' && window.Usuarios && typeof Usuarios.aoSair === 'function') {
            Usuarios.aoSair();
        }
        if (aba !== 'agenda' && window.AgendaModule && typeof AgendaModule.aoSair === 'function') {
            AgendaModule.aoSair();
        }
        if (aba !== 'patio' && window.PatioModule && typeof PatioModule.aoSair === 'function') {
            PatioModule.aoSair();
        }

        const paneAtivo = document.getElementById(`tab-pane-${aba}`);
        if (paneAtivo) {
            paneAtivo.classList.remove('hidden');
            if (paneAtivo.dataset.module && window.ViewLoader) {
                await ViewLoader.loadView(paneAtivo.dataset.module, paneAtivo.id);
            }
            if (aba === 'dashboard' && window.Dashboard && typeof Dashboard.carregar === 'function') {
                Dashboard.carregar();
            } else if (aba === 'agenda' && window.AgendaModule && typeof AgendaModule.iniciar === 'function') {
                AgendaModule.iniciar();
            } else if (aba === 'patio' && window.PatioModule && typeof PatioModule.iniciar === 'function') {
                PatioModule.iniciar();
            } else if (aba === 'clientes' && window.Clientes) {
                if (typeof Clientes.aoClicarMenu === 'function') {
                    Clientes.aoClicarMenu();
                } else if (typeof Clientes.iniciar === 'function') {
                    Clientes.iniciar();
                }
            } else if (aba === 'servicos' && window.Servicos) {
                if (typeof Servicos.aoClicarMenu === 'function') {
                    Servicos.aoClicarMenu();
                } else if (typeof Servicos.iniciar === 'function') {
                    Servicos.iniciar();
                }
            } else if (aba === 'os' && window.OSModule) {
                if (typeof OSModule.aoClicarMenuOS === 'function') {
                    OSModule.aoClicarMenuOS();
                } else if (typeof OSModule.iniciar === 'function') {
                    OSModule.iniciar();
                }
            } else if (aba === 'produtos' && window.Estoque) {
                if (typeof Estoque.aoClicarMenuProdutos === 'function') {
                    Estoque.aoClicarMenuProdutos();
                } else {
                    if (typeof Estoque.voltarParaLista === 'function') Estoque.voltarParaLista();
                    if (typeof Estoque.carregarEstoque === 'function') Estoque.carregarEstoque();
                }
            } else if (aba === 'relatorios' && window.Estoque && typeof Estoque.carregarRelatorio === 'function') {
                Estoque.carregarRelatorio();
            } else if (aba === 'saidas' && window.Estoque && typeof Estoque.calcularCurvaABC === 'function') {
                Estoque.calcularCurvaABC();
                Estoque.renderizarCardsABC();
                Estoque.renderizarTabelaRanking();
            } else if (aba === 'reposicao' && window.Estoque && typeof Estoque.renderizarTabelaReposicao === 'function') {
                Estoque.renderizarTabelaReposicao();
            } else if (aba === 'cotacao' && window.Cotacao) {
                if (typeof Cotacao.iniciar === 'function') {
                    Cotacao.iniciar();
                }
                const m1 = document.getElementById('cot-laborModal');
                const m2 = document.getElementById('cot-historyModal');
                if (m1) m1.style.display = 'none';
                if (m2) m2.style.display = 'none';
            } else if (aba === 'usuarios' && window.Usuarios && typeof Usuarios.carregarLista === 'function') {
                Usuarios.carregarLista();
                const mUser = document.getElementById('modal-novo-usuario');
                const mPin = document.getElementById('modal-alterar-pin');
                if (mUser) mUser.classList.add('hidden');
                if (mPin) mPin.classList.add('hidden');
            }
        }
    },

    registrarModulo(key, config) {
        this.modulos[key] = config;
    }
};

window.Sidebar = Sidebar;
