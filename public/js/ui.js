/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Módulo de Utilidades de Interface, Notificações e Acessibilidade
 * =========================================================
 */

const UI = {
    /**
     * Sanitiza qualquer string para impedir ataques XSS (Cross-Site Scripting)
     */
    escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    },

    /**
     * Formata um valor numérico em moeda brasileira (R$ 0,00)
     */
    formatCurrency(value) {
        const num = Number(value) || 0;
        return num.toLocaleString('pt-BR', {
            style: 'currency',
            currency: 'BRL'
        });
    },

    /**
     * Alias em português para formatCurrency
     */
    formatarMoeda(value) {
        return this.formatCurrency(value);
    },

    /**
     * Aplica máscara de moeda em tempo real no input
     */
    mascaraMoeda(input) {
        let v = input.value.replace(/\D/g, '');
        v = (Number(v) / 100).toFixed(2) + '';
        v = v.replace('.', ',');
        v = v.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        input.value = v;
    },

    /**
     * Converte texto de moeda (pt-BR ou decimal com ponto) para número float seguro.
     * Exemplos: "1.234,56" -> 1234.56 | "30,50" -> 30.5 | "30.50" -> 30.5
     */
    parseMoeda(str) {
        if (str === null || str === undefined || str === '') return 0;
        if (typeof str === 'number') return Number.isFinite(str) ? str : 0;
        let limpo = String(str).replace(/[^\d.,-]/g, '').trim();
        if (!limpo) return 0;

        if (limpo.includes(',')) {
            // Padrão brasileiro: pontos são milhares, vírgula é decimal
            limpo = limpo.replace(/\./g, '').replace(',', '.');
        } else if ((limpo.match(/\./g) || []).length === 1) {
            // Um único ponto: se tiver 1 ou 2 dígitos após o ponto, trata como decimal (ex: 30.50)
            const partes = limpo.split('.');
            if (partes[1].length > 2) {
                limpo = limpo.replace(/\./g, '');
            }
        } else {
            // Múltiplos pontos sem vírgula: separadores de milhar
            limpo = limpo.replace(/\./g, '');
        }
        const num = parseFloat(limpo);
        return Number.isFinite(num) ? num : 0;
    },

    /**
     * Alias de compatibilidade para parseMoeda
     */
    lerMoeda(str) {
        return this.parseMoeda(str);
    },

    /**
     * Controle da barra de progresso / carregamento
     */
    setLoading(ativo) {
        const bar = document.getElementById('load-bar');
        if (!bar) return;
        
        if (ativo) {
            bar.style.width = '70%';
        } else {
            bar.style.width = '100%';
            setTimeout(() => {
                bar.style.width = '0%';
            }, 250);
        }
    },

    /**
     * Abre um modal pelo ID, aplicando atributos de acessibilidade
     */
    abrirModal(id) {
        const el = document.getElementById(id);
        if (el) {
            el.classList.remove('hidden');
            el.style.display = '';
            el.setAttribute('role', 'dialog');
            el.setAttribute('aria-modal', 'true');
            // Foca o primeiro input do modal se houver
            const firstInput = el.querySelector('input:not([type="hidden"]), select, textarea, button.btn-primary');
            if (firstInput) {
                setTimeout(() => firstInput.focus(), 80);
            }
        }
    },

    /**
     * Fecha um modal pelo ID
     */
    fecharModal(id) {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add('hidden');
            if (el.style.display && el.style.display !== 'none') {
                el.style.display = 'none';
            }
        }
    },

    /**
     * Sistema de notificações Toast
     * Desativado conforme solicitação do usuário: não exibir avisos/toasts visuais flutuantes em nenhum lugar
     * @param {string} mensagem - Texto da notificação
     * @param {'success'|'error'|'warning'|'info'} tipo - Tipo do toast
     * @param {number} duracao - Tempo em ms
     */
    toast(mensagem, tipo = 'info', duracao = 4000) {
        if (tipo === 'error') {
            console.error(`[Aviso ${tipo}]:`, mensagem);
        } else {
            console.log(`[Aviso ${tipo}]:`, mensagem);
        }

        // Mantém avisos de sucesso/info silenciosos, mas exibe alertas visuais discretos para erros e avisos
        if (tipo !== 'error' && tipo !== 'warning') return;

        let container = document.getElementById('ui-toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'ui-toast-container';
            container.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:99999;display:flex;flex-direction:column;gap:8px;max-width:360px;pointer-events:none;';
            document.body.appendChild(container);
        }

        const item = document.createElement('div');
        const bg = tipo === 'error' ? '#fef2f2' : '#fffbeb';
        const border = tipo === 'error' ? '#fecaca' : '#fde68a';
        const color = tipo === 'error' ? '#991b1b' : '#92400e';
        item.style.cssText = `background:${bg};border:1px solid ${border};color:${color};padding:10px 14px;border-radius:8px;font-size:0.875rem;font-weight:600;box-shadow:0 8px 20px rgba(0,0,0,0.12);pointer-events:auto;transition:opacity 0.2s ease;`;
        item.textContent = String(mensagem || '');
        container.appendChild(item);

        setTimeout(() => {
            item.style.opacity = '0';
            setTimeout(() => item.remove(), 220);
        }, duracao);
    },

    /**
     * Cópia para área de transferência moderna (navigator.clipboard)
     * com fallback seguro caso permissão não seja concedida.
     * @param {string} texto
     * @param {HTMLTextAreaElement|HTMLInputElement} [fallbackInput]
     */
    async copiarParaClipboard(texto, fallbackInput) {
        if (navigator.clipboard && window.isSecureContext) {
            try {
                await navigator.clipboard.writeText(texto);
                return true;
            } catch (err) {
                console.warn('Clipboard API rejeitada, tentando fallback:', err);
            }
        }
        if (fallbackInput) {
            fallbackInput.select();
            document.execCommand('copy');
            return true;
        }
        return false;
    }
};

// ─── Atalho global da tecla ESC para fechar qualquer modal ativo ─────────────
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const modalScanner = document.getElementById('modal-scanner');
        if (modalScanner && !modalScanner.classList.contains('hidden') && window.ScannerModule && typeof ScannerModule.fecharCameraScanner === 'function') {
            ScannerModule.fecharCameraScanner();
        }
        const modais = document.querySelectorAll('.modal-overlay:not(.hidden)');
        modais.forEach(modal => {
            if (modal.style.display !== 'none') {
                modal.classList.add('hidden');
                modal.style.display = 'none';
            }
        });
        // Fecha sidebar no mobile se estiver aberta
        const sidebar = document.getElementById('app-sidebar');
        const backdrop = document.querySelector('.sidebar-backdrop');
        if (sidebar) {
            sidebar.classList.remove('mobile-open', 'open');
        }
        if (backdrop && backdrop.classList.contains('active')) {
            backdrop.classList.remove('active');
        }
    }
});

window.UI = UI;
