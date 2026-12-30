/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Core Engine: ViewLoader (Carregamento de Módulos Dinâmicos)
 * =========================================================
 * Permite uma arquitetura SPA ultra-organizada e modular, onde
 * cada módulo (Estoque, Cotação, Equipe, Scanner, etc.) tem
 * seu próprio arquivo HTML (.view.html), sem inflar o index.html.
 */

const ViewLoader = {
    _cache: new Map(),
    _inFlight: new Map(),
    _loadedModules: new Set(),

    /** Skeleton HTML exibido apenas se o carregamento demorar > 120ms */
    _skeletonHTML: `
        <div class="vl-skeleton-wrapper">
            <div class="vl-skeleton-toolbar">
                <div class="vl-sk vl-sk-search"></div>
                <div class="vl-sk vl-sk-btn"></div>
                <div class="vl-sk vl-sk-btn vl-sk-btn-sm"></div>
            </div>
            <div class="vl-skeleton-table">
                <div class="vl-sk vl-sk-header"></div>
                <div class="vl-sk vl-sk-row"></div>
                <div class="vl-sk vl-sk-row vl-sk-row-alt"></div>
                <div class="vl-sk vl-sk-row"></div>
                <div class="vl-sk vl-sk-row vl-sk-row-alt"></div>
                <div class="vl-sk vl-sk-row"></div>
                <div class="vl-sk vl-sk-row vl-sk-row-alt"></div>
                <div class="vl-sk vl-sk-row"></div>
            </div>
        </div>
    `,

    /**
     * Carrega o fragmento HTML de um módulo e injeta no container do DOM.
     * Deduplica chamadas concorrentes e evita flash de skeleton em redes rápidas.
     */
    async loadView(moduleName, targetId, customFileName = null) {
        const container = document.getElementById(targetId);
        if (!container) {
            console.warn(`[ViewLoader] Container #${targetId} não encontrado no DOM.`);
            return false;
        }

        const key = `${moduleName}:${targetId}`;

        // Já está montado no DOM -> 0ms
        if (this._loadedModules.has(key) && container.children.length > 0) {
            return true;
        }

        // Se já existe um carregamento em andamento para este módulo, reutiliza a mesma Promise
        if (this._inFlight.has(key)) {
            return this._inFlight.get(key);
        }

        const fileName = customFileName || `${moduleName}.view.html`;
        const path = `modules/${moduleName}/${fileName}`;

        const promise = (async () => {
            // Só exibe skeleton se a requisição demorar mais de 120ms (evita piscar)
            let skeletonTimer = null;
            if (!this._cache.has(path) && !container.classList.contains('hidden')) {
                skeletonTimer = setTimeout(() => {
                    if (!this._loadedModules.has(key)) {
                        container.innerHTML = this._skeletonHTML;
                    }
                }, 120);
            }

            try {
                let html = this._cache.get(path);
                if (!html) {
                    const res = await fetch(path, { cache: 'no-cache' });
                    if (!res.ok) {
                        throw new Error(`Falha HTTP ao carregar view [${res.status}]: ${path}`);
                    }
                    html = await res.text();
                    this._cache.set(path, html);
                }

                if (skeletonTimer) clearTimeout(skeletonTimer);
                container.innerHTML = html;
                this._loadedModules.add(key);

                window.dispatchEvent(new CustomEvent('view:loaded', {
                    detail: { module: moduleName, targetId }
                }));

                return true;
            } catch (err) {
                if (skeletonTimer) clearTimeout(skeletonTimer);
                console.error(`[ViewLoader] Erro ao carregar view "${moduleName}":`, err);
                container.innerHTML = '';
                return false;
            } finally {
                this._inFlight.delete(key);
            }
        })();

        this._inFlight.set(key, promise);
        return promise;
    },

    /**
     * Carrega múltiplos módulos em paralelo na inicialização
     * @param {Array<{module: string, targetId: string, customFileName?: string}>} modules
     */
    async loadAll(modules) {
        return Promise.all(modules.map(m => this.loadView(m.module, m.targetId, m.customFileName)));
    }
};

window.ViewLoader = ViewLoader;
