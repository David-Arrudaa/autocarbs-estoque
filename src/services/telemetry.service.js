/**
 * =========================================================
 * AUTOCAR BS - ERP OFICINA
 * Service: Observabilidade & Monitoramento de Erros
 * =========================================================
 * - Emite logs estruturados em JSON para Vercel Logs / stdout.
 * - Integração nativa (zero dependências) com Sentry via Envelope API
 *   ativada automaticamente quando `process.env.SENTRY_DSN` está configurado.
 */

const crypto = require('crypto');

function parseSentryDsn(dsn) {
    if (!dsn || typeof dsn !== 'string') return null;
    try {
        const url = new URL(dsn.trim());
        const publicKey = url.username;
        const projectId = url.pathname.replace(/^\/+/, '').split('/')[0];
        if (!publicKey || !projectId) return null;
        return {
            endpoint: `${url.protocol}//${url.host}/api/${projectId}/envelope/`,
            publicKey,
            dsn: dsn.trim()
        };
    } catch {
        return null;
    }
}

const sentryConfig = parseSentryDsn(process.env.SENTRY_DSN);

function enviarParaSentry(payload) {
    if (!sentryConfig || typeof fetch !== 'function') return;

    const eventId = crypto.randomUUID().replace(/-/g, '');
    const sentAt = new Date().toISOString();

    const header = JSON.stringify({
        event_id: eventId,
        sent_at: sentAt,
        dsn: sentryConfig.dsn
    });

    const itemHeader = JSON.stringify({ type: 'event' });
    const eventBody = JSON.stringify({
        event_id: eventId,
        timestamp: sentAt,
        platform: 'node',
        level: payload.level || 'error',
        environment: process.env.NODE_ENV || 'development',
        logger: payload.source || 'autocarbs-erp',
        message: payload.message,
        tags: {
            source: payload.source || 'backend',
            method: payload.method || '',
            path: payload.path || ''
        },
        extra: payload.extra || {}
    });

    const envelope = `${header}\n${itemHeader}\n${eventBody}`;

    fetch(sentryConfig.endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-sentry-envelope',
            'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=autocarbs-erp/1.0, sentry_key=${sentryConfig.publicKey}`
        },
        body: envelope
    }).catch(() => {
        // Telemetria nunca deve quebrar o fluxo da aplicação
    });
}

function captureException(err, req = null, extra = {}) {
    const entry = {
        timestamp: new Date().toISOString(),
        level: 'error',
        source: 'backend',
        message: err?.message || String(err),
        code: err?.code || null,
        status: err?.status || 500,
        method: req?.method || null,
        path: req?.originalUrl || req?.path || null,
        userRole: req?.user?.role || null,
        stack: err?.stack ? String(err.stack).split('\n').slice(0, 6).join('\n') : null,
        extra
    };

    console.error(JSON.stringify(entry));
    enviarParaSentry(entry);
    return entry;
}

function captureClientError(report = {}, req = null) {
    const entry = {
        timestamp: new Date().toISOString(),
        level: 'error',
        source: 'frontend',
        message: String(report.message || 'Erro não identificado no frontend').slice(0, 500),
        method: 'CLIENT',
        path: String(report.url || report.source || '').slice(0, 300),
        userRole: req?.user?.role || null,
        extra: {
            sourceFile: String(report.source || '').slice(0, 200),
            line: Number(report.line) || null,
            column: Number(report.column) || null,
            stack: String(report.stack || '').slice(0, 1200),
            userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 200)
        }
    };

    console.error(JSON.stringify(entry));
    enviarParaSentry(entry);
    return entry;
}

module.exports = {
    captureException,
    captureClientError,
    isSentryEnabled: Boolean(sentryConfig)
};
