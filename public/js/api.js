/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Cliente de API HTTP (Comunicação com o Servidor Node.js)
 * =========================================================
 */

const API = {
    BASE_URL: '/api',

    /**
     * O token de sessão agora viaja em cookie HttpOnly definido pelo servidor.
     * O browser envia o cookie automaticamente em cada requisição (credentials: 'include').
     * getToken() retorna null — mantido apenas para compatibilidade com código legado.
     */
    getToken() {
        return null;
    },

    /**
     * setToken(null) é chamado no logout para limpar qualquer token legado do localStorage.
     * O cookie HttpOnly é limpo pelo endpoint POST /api/auth/logout no servidor.
     */
    setToken(token) {
        if (!token) {
            // Remove token legado caso ainda exista no localStorage de sessões antigas
            localStorage.removeItem('autocar_token');
        }
    },

    _authExpiredDispatchedAt: 0,

    async request(endpoint, options = {}, retentativas = 1) {
        const url = `${this.BASE_URL}${endpoint}`;
        const headers = {
            'Content-Type': 'application/json',
            ...(options.headers || {})
        };

        const timeoutMs = options.timeoutMs || 15000;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        // Permite sinal externo combinado com timeout
        if (options.signal) {
            if (options.signal.aborted) {
                clearTimeout(timeoutId);
                controller.abort();
            } else {
                options.signal.addEventListener('abort', () => controller.abort(), { once: true });
            }
        }

        try {
            const response = await fetch(url, {
                ...options,
                headers,
                signal: controller.signal,
                credentials: 'include' // OBRIGATÓRIO: envia o cookie HttpOnly em cada request
            });

            clearTimeout(timeoutId);

            // Se a sessão expirou no servidor (exceto tentativa de login e verificação de sessão inicial)
            if (response.status === 401 && !endpoint.includes('/auth/login') && !endpoint.includes('/auth/me')) {
                this.setToken(null);
                const agora = Date.now();
                if (agora - this._authExpiredDispatchedAt > 2000) {
                    this._authExpiredDispatchedAt = agora;
                    window.dispatchEvent(new CustomEvent('auth:expired'));
                }
                throw new Error('Sessão expirada. Faça login novamente.');
            }

            const contentType = response.headers.get('content-type') || '';
            let data = null;
            if (contentType.includes('application/json')) {
                data = await response.json();
            } else {
                const texto = await response.text();
                if (!response.ok) {
                    throw new Error(`Erro HTTP ${response.status} ao comunicar com o servidor.`);
                }
                data = { success: true, raw: texto };
            }

            if (!response.ok || (data && data.success === false)) {
                const apiErr = new Error((data && (data.error || data.mensagem)) || 'Erro ao processar solicitação.');
                apiErr.status = response.status;
                if (data && data.code) apiErr.code = data.code;
                if (data && data.detalhes) apiErr.detalhes = data.detalhes;
                throw apiErr;
            }

            return data;
        } catch (err) {
            clearTimeout(timeoutId);

            if (err.name === 'AbortError') {
                if (options.signal && options.signal.aborted) {
                    throw err; // Cancelado intencionalmente por nova busca
                }
                throw new Error('Tempo limite esgotado ao aguardar resposta do servidor.');
            }

            // Se for falha de rede/conexão transitória em requisição GET ou segura, tenta mais 1 vez após 400ms
            const ehMetodoSeguro = !options.method || options.method === 'GET';
            const ehErroConexao = err.name === 'TypeError' || (err.message && err.message.toLowerCase().includes('failed to fetch'));
            if (ehMetodoSeguro && ehErroConexao && retentativas > 0) {
                await new Promise(r => setTimeout(r, 400));
                return this.request(endpoint, options, retentativas - 1);
            }

            console.error(`Erro na requisição [${endpoint}]:`, err);
            throw err;
        }
    },

    async consultarPlaca(placa) {
        return this.request(`/integracoes/placa/${encodeURIComponent(placa)}`, { method: 'GET' }, 0);
    },

    // --- AUTENTICAÇÃO ---
    async login(emailOuPin, senha) {
        const payload = senha !== undefined 
            ? { email: emailOuPin, senha }
            : (typeof emailOuPin === 'object' ? emailOuPin : { pin: emailOuPin });
        return this.request('/auth/login', {
            method: 'POST',
            body: JSON.stringify(payload)
        });
    },

    async verificarSessao() {
        return this.request('/auth/me', {
            method: 'GET'
        });
    },

    async logout() {
        try {
            await this.request('/auth/logout', { method: 'POST' });
        } catch (e) {
            console.warn('Falha na requisição de logout:', e);
        }
        this.setToken(null);
    },

    // --- ESTOQUE ---
    async listarProdutos(page = 1, limit = 20, busca = '') {
        const query = new URLSearchParams({
            page: String(page),
            limit: String(limit),
            busca: busca || ''
        }).toString();
        return this.request(`/estoque?${query}`, { method: 'GET' });
    },

    async obterStats() {
        return this.request('/estoque/stats', { method: 'GET' });
    },

    async obterCurvaABC(params = {}) {
        const query = new URLSearchParams();
        if (params.periodo) query.append('periodo', params.periodo);
        if (params.de) query.append('de', params.de);
        if (params.ate) query.append('ate', params.ate);
        const qStr = query.toString();
        return this.request(`/estoque/curva-abc${qStr ? '?' + qStr : ''}`, { method: 'GET' });
    },

    async obterRelatorio(filtros = {}) {
        const query = new URLSearchParams(filtros).toString();
        return this.request(`/estoque/relatorio?${query}`, { method: 'GET' });
    },

    async cadastrarProduto(dados) {
        return this.request('/estoque', {
            method: 'POST',
            body: JSON.stringify(dados)
        });
    },

    async atualizarProduto(id, dados) {
        return this.request(`/estoque/${id}`, {
            method: 'PUT',
            body: JSON.stringify(dados)
        });
    },

    async registrarEntrada(id, qtd, devolucao = false) {
        return this.request(`/estoque/${id}/entrada`, {
            method: 'POST',
            body: JSON.stringify({ qtd, devolucao })
        });
    },

    async registrarSaida(id, qtd, venda = true) {
        return this.request(`/estoque/${id}/saida`, {
            method: 'POST',
            body: JSON.stringify({ qtd, venda })
        });
    },

    async excluirProduto(id, senhaSupervisor) {
        return this.request(`/estoque/${id}`, {
            method: 'DELETE',
            body: JSON.stringify({ senhaSupervisor })
        });
    },

    async sincronizarCotacao(dados) {
        return this.request('/estoque/sincronizar-cotacao', {
            method: 'POST',
            body: JSON.stringify(dados)
        });
    },

    // ─── MÓDULO DE COTAÇÕES & ORÇAMENTOS ─────────────────────────────────
    async salvarCotacao(dados) {
        return this.request('/cotacoes', {
            method: 'POST',
            body: JSON.stringify(dados)
        });
    },

    async listarCotacoes(busca = '') {
        const q = busca ? `?busca=${encodeURIComponent(busca)}` : '';
        return this.request(`/cotacoes${q}`, { method: 'GET' });
    },

    async obterCotacao(id) {
        return this.request(`/cotacoes/${id}`, { method: 'GET' });
    },

    async excluirCotacao(id) {
        return this.request(`/cotacoes/${id}`, { method: 'DELETE' });
    },

    // ─── MÓDULO DE USUÁRIOS (RBAC) ───────────────────────────────────────
    async listarUsuarios() {
        return this.request('/usuarios', { method: 'GET' });
    },

    async cadastrarUsuario(dados) {
        return this.request('/usuarios', {
            method: 'POST',
            body: JSON.stringify(dados)
        });
    },

    async atualizarUsuario(id, dados) {
        return this.request(`/usuarios/${id}`, {
            method: 'PUT',
            body: JSON.stringify(dados)
        });
    },

    async alternarStatusUsuario(id, ativo) {
        return this.request(`/usuarios/${id}/status`, {
            method: 'PUT',
            body: JSON.stringify({ ativo })
        });
    },

    async alterarSenhaUsuario(id, senha) {
        return this.request(`/usuarios/${id}/senha`, {
            method: 'PUT',
            body: JSON.stringify({ senha })
        });
    },

    async alterarPinUsuario(id, pin) {
        return this.alterarSenhaUsuario(id, pin);
    },

    async excluirUsuario(id) {
        return this.request(`/usuarios/${id}`, {
            method: 'DELETE'
        });
    },

    // ─── MÓDULO DE CLIENTES & VEÍCULOS ──────────────────────────────────
    async listarClientes(params = {}) {
        const qs = new URLSearchParams();
        if (params.busca) qs.set('busca', params.busca);
        if (params.pagina) qs.set('pagina', params.pagina);
        if (params.limite) qs.set('limite', params.limite);
        if (params.ordenarPor) qs.set('ordenarPor', params.ordenarPor);
        if (params.ordem) qs.set('ordem', params.ordem);
        const queryStr = qs.toString() ? `?${qs.toString()}` : '';
        return this.request(`/clientes${queryStr}`, { method: 'GET' });
    },

    async obterCliente(id) {
        return this.request(`/clientes/${id}`, { method: 'GET' });
    },

    async salvarCliente(dados) {
        if (dados.id) {
            return this.request(`/clientes/${dados.id}`, {
                method: 'PUT',
                body: JSON.stringify(dados)
            });
        }
        return this.request('/clientes', {
            method: 'POST',
            body: JSON.stringify(dados)
        });
    },

    async excluirCliente(id) {
        return this.request(`/clientes/${id}`, {
            method: 'DELETE'
        });
    },

    async metricasClientes() {
        return this.request('/clientes/metricas', { method: 'GET' });
    },

    async obterUltimaEntradaVeiculo(placa, clienteId = null) {
        const qs = new URLSearchParams();
        if (placa) qs.set('placa', placa);
        if (clienteId) qs.set('clienteId', clienteId);
        return this.request(`/clientes/veiculo/ultima-entrada?${qs.toString()}`, { method: 'GET' });
    },

    // ─── MÓDULO DE SERVIÇOS & MÃO DE OBRA ───────────────────────────────
    async listarServicos(params = {}) {
        const qs = new URLSearchParams();
        if (params.busca) qs.set('busca', params.busca);
        if (params.categoria) qs.set('categoria', params.categoria);
        if (params.pagina) qs.set('pagina', params.pagina);
        if (params.limite) qs.set('limite', params.limite);
        if (params.ordenarPor) qs.set('ordenarPor', params.ordenarPor);
        if (params.ordem) qs.set('ordem', params.ordem);
        const queryStr = qs.toString() ? `?${qs.toString()}` : '';
        return this.request(`/servicos${queryStr}`, { method: 'GET' });
    },

    async obterServico(id) {
        return this.request(`/servicos/${id}`, { method: 'GET' });
    },

    async salvarServico(dados) {
        if (dados.id) {
            return this.request(`/servicos/${dados.id}`, {
                method: 'PUT',
                body: JSON.stringify(dados)
            });
        }
        return this.request('/servicos', {
            method: 'POST',
            body: JSON.stringify(dados)
        });
    },

    async excluirServico(id) {
        return this.request(`/servicos/${id}`, {
            method: 'DELETE'
        });
    },

    async metricasServicos() {
        return this.request('/servicos/metricas/resumo', { method: 'GET' });
    },

    // ─── MÓDULO DE ORDENS DE SERVIÇO (OS) ───────────────────────────────
    async listarOS(params = {}) {
        const qs = new URLSearchParams();
        if (params.busca) qs.set('busca', params.busca);
        if (params.status) qs.set('status', params.status);
        if (params.dataInicial) qs.set('dataInicial', params.dataInicial);
        if (params.dataFinal) qs.set('dataFinal', params.dataFinal);
        if (params.pagina) qs.set('pagina', params.pagina);
        if (params.limite) qs.set('limite', params.limite);
        if (params.ordenarPor) qs.set('ordenarPor', params.ordenarPor);
        if (params.ordem) qs.set('ordem', params.ordem);
        const queryStr = qs.toString() ? `?${qs.toString()}` : '';
        return this.request(`/os${queryStr}`, { method: 'GET' });
    },

    async obterOS(id) {
        return this.request(`/os/${id}`, { method: 'GET' });
    },

    async salvarOS(dados) {
        if (dados.id) {
            return this.request(`/os/${dados.id}`, {
                method: 'PUT',
                body: JSON.stringify(dados)
            });
        }
        return this.request('/os', {
            method: 'POST',
            body: JSON.stringify(dados)
        });
    },

    async excluirOS(id) {
        return this.request(`/os/${id}`, {
            method: 'DELETE'
        });
    }
};

window.API = API;

