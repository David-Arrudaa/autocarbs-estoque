/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Rotas: Integrações Externas Seguras (/api/integracoes)
 * =========================================================
 * Substitui proxies públicos (corsproxy.io) por proxy autenticado
 * no servidor com validação estrita e timeout.
 */

const express = require('express');
const router = express.Router();
const { autenticarRequisicao, apiLimiter } = require('../../middlewares/auth');

router.use(autenticarRequisicao);
router.use(apiLimiter);

/**
 * Consulta placa via placas.app.br sem expor token ou dados a proxies públicos
 */
router.get('/placa/:placa', async (req, res, next) => {
    try {
        const placaLimpa = String(req.params.placa || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(placaLimpa)) {
            return res.status(400).json({ success: false, error: 'Formato de placa inválido.' });
        }

        const tokenPlacas = process.env.PLACAS_API_TOKEN || '';
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        try {
            const headers = {
                Accept: 'application/json',
                'Content-Type': 'application/json'
            };
            if (tokenPlacas) {
                headers['Authorization'] = `Bearer ${tokenPlacas}`;
            }

            const resp = await fetch('https://placas.app.br/api/v1/placas/numero', {
                method: 'POST',
                headers,
                body: JSON.stringify({ placa: placaLimpa }),
                signal: controller.signal
            });

            clearTimeout(timeoutId);

            if (!resp.ok) {
                return res.status(resp.status === 404 ? 404 : 502).json({
                    success: false,
                    error: resp.status === 404 ? 'Placa não encontrada.' : 'Serviço de consulta de placas indisponível.'
                });
            }

            const dados = await resp.json();
            return res.json({ success: true, dados });
        } catch (err) {
            clearTimeout(timeoutId);
            if (err.name === 'AbortError') {
                return res.status(504).json({ success: false, error: 'Tempo esgotado ao consultar placa.' });
            }
            return res.status(502).json({ success: false, error: 'Falha ao consultar serviço externo de placas.' });
        }
    } catch (err) {
        next(err);
    }
});

module.exports = router;
