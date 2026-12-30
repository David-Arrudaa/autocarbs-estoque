const telemetry = require('../services/telemetry.service');

/**
 * Middleware global de tratamento de erros.
 *
 * Separa erros "seguros" (que podem ser mostrados ao usuário) de erros internos
 * (que ficam apenas nos logs do servidor). Isso evita vazar informações de
 * estrutura interna do banco ou do Supabase para clientes externos.
 */
function errorHandler(err, req, res, next) {
    const isDbUnreachable =
        String(err.message || '').includes('fetch failed') ||
        String(err.details || '').includes('ENOTFOUND') ||
        String(err.code || '') === 'ENOTFOUND';

    const status = isDbUnreachable ? 503 : (err.status || 500);

    // Log estruturado + envio opcional para Sentry em erros de servidor (5xx)
    if (status >= 500) {
        telemetry.captureException(err, req, { isDbUnreachable });
    } else {
        console.warn(`[${new Date().toISOString()}] WARN ${status} ${req.method} ${req.path}: ${err.message}`);
    }

    // Erros com status < 500 são erros de negócio/validação — podem ir para o cliente
    const isSafeError = status < 500;

    let clientMessage = 'Ocorreu um erro interno. Tente novamente ou contate o suporte.';
    if (isSafeError) {
        clientMessage = err.message;
    } else if (isDbUnreachable) {
        clientMessage = 'Não foi possível conectar ao banco de dados (Supabase). Verifique sua internet ou se o projeto não está pausado no painel do Supabase.';
    }

    res.status(status).json({
        success: false,
        error: clientMessage,
        ...(isSafeError && err.code && { code: err.code }),
        ...(isSafeError && err.detalhes && { detalhes: err.detalhes }),
        // Stack trace APENAS em desenvolvimento — nunca em produção
        ...(process.env.NODE_ENV === 'development' && { stack: err.stack, _internal: err.message })
    });
}

module.exports = errorHandler;
