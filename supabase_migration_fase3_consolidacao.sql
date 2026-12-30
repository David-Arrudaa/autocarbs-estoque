-- =============================================================================
-- AUTOCAR BS ERP - OFICINA & ESTOQUE
-- MIGRAÇÃO DE CONSOLIDAÇÃO (FASE 2) — EXECUTAR NO SUPABASE DO ESTOQUE
-- =============================================================================
-- IMPORTANTE: Execute este script SOMENTE no SQL Editor do projeto Supabase
-- de ESTOQUE (kbevcnghakaukullqqag). NÃO executar no banco de Clientes.
-- Script 100% idempotente (pode ser rodado com segurança mais de uma vez).
-- =============================================================================

-- 1. ATUALIZAÇÃO DA TABELA USUÁRIOS (email, senha_hash e token_version)
ALTER TABLE public.usuarios
    ADD COLUMN IF NOT EXISTS email VARCHAR(150),
    ADD COLUMN IF NOT EXISTS senha_hash VARCHAR(255),
    ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_email_unique
    ON public.usuarios (LOWER(email))
    WHERE email IS NOT NULL;

-- 2. TABELA DE ORDENS DE SERVIÇO (OS) — 100% EM BANCO (FIM DO data/ordens_servico.json)
CREATE TABLE IF NOT EXISTS public.ordens_servico (
    id BIGSERIAL PRIMARY KEY,
    numero VARCHAR(50) NOT NULL UNIQUE,
    cliente_id BIGINT,
    cliente_nome VARCHAR(200) NOT NULL DEFAULT 'CLIENTE NÃO IDENTIFICADO',
    cliente_telefone VARCHAR(60) DEFAULT '',
    veiculo_modelo VARCHAR(160) DEFAULT '',
    veiculo_ano VARCHAR(20) DEFAULT '',
    veiculo_placa VARCHAR(20) DEFAULT '',
    veiculo_km VARCHAR(40) DEFAULT '',
    veiculo_chassi VARCHAR(60) DEFAULT '',
    responsavel VARCHAR(120) DEFAULT 'AUTOCAR BS',
    criado_por VARCHAR(120) DEFAULT 'AUTOCAR BS',
    usuario_criacao VARCHAR(120) DEFAULT 'AUTOCAR BS',
    atualizado_por VARCHAR(120),
    usuario_id UUID REFERENCES public.usuarios(id) ON DELETE SET NULL,
    usuario_nome VARCHAR(120),
    data_inicial VARCHAR(20),
    data_final VARCHAR(20) DEFAULT '',
    valor_pecas NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    valor_servicos NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    valor_desconto NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    valor_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    status VARCHAR(40) NOT NULL DEFAULT 'orcamento',
    termo_garantia VARCHAR(120) DEFAULT '90 dias',
    descricao_problema TEXT DEFAULT '',
    laudo_tecnico TEXT DEFAULT '',
    relatorio_tecnico TEXT DEFAULT '',
    itens_pecas JSONB NOT NULL DEFAULT '[]'::jsonb,
    itens_servicos JSONB NOT NULL DEFAULT '[]'::jsonb,
    observacoes TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Garante todas as colunas caso a tabela ordens_servico já existisse com schema antigo
ALTER TABLE public.ordens_servico
    ADD COLUMN IF NOT EXISTS numero VARCHAR(50),
    ADD COLUMN IF NOT EXISTS cliente_id BIGINT,
    ADD COLUMN IF NOT EXISTS cliente_nome VARCHAR(200) DEFAULT 'CLIENTE NÃO IDENTIFICADO',
    ADD COLUMN IF NOT EXISTS cliente_telefone VARCHAR(60) DEFAULT '',
    ADD COLUMN IF NOT EXISTS veiculo_modelo VARCHAR(160) DEFAULT '',
    ADD COLUMN IF NOT EXISTS veiculo_ano VARCHAR(20) DEFAULT '',
    ADD COLUMN IF NOT EXISTS veiculo_placa VARCHAR(20) DEFAULT '',
    ADD COLUMN IF NOT EXISTS veiculo_km VARCHAR(40) DEFAULT '',
    ADD COLUMN IF NOT EXISTS veiculo_chassi VARCHAR(60) DEFAULT '',
    ADD COLUMN IF NOT EXISTS responsavel VARCHAR(120) DEFAULT 'AUTOCAR BS',
    ADD COLUMN IF NOT EXISTS criado_por VARCHAR(120) DEFAULT 'AUTOCAR BS',
    ADD COLUMN IF NOT EXISTS usuario_criacao VARCHAR(120) DEFAULT 'AUTOCAR BS',
    ADD COLUMN IF NOT EXISTS atualizado_por VARCHAR(120),
    ADD COLUMN IF NOT EXISTS usuario_id UUID,
    ADD COLUMN IF NOT EXISTS usuario_nome VARCHAR(120),
    ADD COLUMN IF NOT EXISTS data_inicial VARCHAR(20),
    ADD COLUMN IF NOT EXISTS data_final VARCHAR(20) DEFAULT '',
    ADD COLUMN IF NOT EXISTS valor_pecas NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS valor_servicos NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS valor_desconto NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS valor_total NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS status VARCHAR(40) DEFAULT 'orcamento',
    ADD COLUMN IF NOT EXISTS termo_garantia VARCHAR(120) DEFAULT '90 dias',
    ADD COLUMN IF NOT EXISTS descricao_problema TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS laudo_tecnico TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS relatorio_tecnico TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS itens_pecas JSONB DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS itens_servicos JSONB DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS observacoes TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Preenche numero em registros antigos que estavam sem numero
UPDATE public.ordens_servico SET numero = id::TEXT WHERE numero IS NULL;

-- Ajusta sequência somente se id for serial/identity numérico
DO $$
DECLARE
    v_seq TEXT;
    v_max BIGINT;
BEGIN
    v_seq := pg_get_serial_sequence('public.ordens_servico', 'id');
    IF v_seq IS NOT NULL THEN
        SELECT GREATEST(COALESCE(MAX(id::BIGINT), 1350), 1350) INTO v_max FROM public.ordens_servico;
        PERFORM setval(v_seq, v_max);
    END IF;
EXCEPTION WHEN OTHERS THEN
    -- Ignora se id for UUID ou não-serial
    NULL;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_os_numero ON public.ordens_servico(numero);
CREATE INDEX IF NOT EXISTS idx_os_cliente_id ON public.ordens_servico(cliente_id);
CREATE INDEX IF NOT EXISTS idx_os_placa ON public.ordens_servico(veiculo_placa);
CREATE INDEX IF NOT EXISTS idx_os_status ON public.ordens_servico(status);
CREATE INDEX IF NOT EXISTS idx_os_created_at ON public.ordens_servico(created_at DESC);

-- 3. TABELA DE MOVIMENTAÇÕES DE ESTOQUE (CURVA ABC PERSISTENTE NA VERCEL)
CREATE TABLE IF NOT EXISTS public.movimentacoes (
    id BIGSERIAL PRIMARY KEY,
    produto_id BIGINT NOT NULL,
    tipo VARCHAR(150) DEFAULT '',
    modelo VARCHAR(150) DEFAULT '',
    marca VARCHAR(100) DEFAULT '',
    codigo VARCHAR(80) DEFAULT '',
    qtd INTEGER NOT NULL CHECK (qtd > 0),
    valor_unitario NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    valor_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    is_venda BOOLEAN NOT NULL DEFAULT true,
    origem VARCHAR(40) NOT NULL DEFAULT 'MANUAL',
    veiculo VARCHAR(120),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.movimentacoes
    ADD COLUMN IF NOT EXISTS produto_id BIGINT,
    ADD COLUMN IF NOT EXISTS tipo VARCHAR(150) DEFAULT '',
    ADD COLUMN IF NOT EXISTS modelo VARCHAR(150) DEFAULT '',
    ADD COLUMN IF NOT EXISTS marca VARCHAR(100) DEFAULT '',
    ADD COLUMN IF NOT EXISTS codigo VARCHAR(80) DEFAULT '',
    ADD COLUMN IF NOT EXISTS qtd INTEGER DEFAULT 1,
    ADD COLUMN IF NOT EXISTS valor_unitario NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS valor_total NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS is_venda BOOLEAN DEFAULT true,
    ADD COLUMN IF NOT EXISTS origem VARCHAR(40) DEFAULT 'MANUAL',
    ADD COLUMN IF NOT EXISTS veiculo VARCHAR(120),
    ADD COLUMN IF NOT EXISTS criado_em TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_movimentacoes_produto ON public.movimentacoes(produto_id);
CREATE INDEX IF NOT EXISTS idx_movimentacoes_criado_em ON public.movimentacoes(criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_movimentacoes_venda ON public.movimentacoes(is_venda, criado_em DESC);

-- 4. RPC ATÔMICA: ENTRADA DE ESTOQUE (ELIMINA RACE CONDITION / LOST UPDATES)
CREATE OR REPLACE FUNCTION public.registrar_entrada_estoque(
    p_produto_id BIGINT,
    p_qtd INTEGER,
    p_devolucao BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    id BIGINT,
    tipo TEXT,
    modelo TEXT,
    qtd_anterior INTEGER,
    nova_qtd INTEGER,
    novas_saidas INTEGER
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_qtd_ant INTEGER;
    v_row RECORD;
BEGIN
    IF p_qtd IS NULL OR p_qtd <= 0 THEN
        RAISE EXCEPTION 'Quantidade informada é inválida.' USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(p.qtd, 0) INTO v_qtd_ant
    FROM public.produtos p
    WHERE p.id = p_produto_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    UPDATE public.produtos p
    SET
        qtd = COALESCE(p.qtd, 0) + p_qtd,
        saidas = CASE
            WHEN p_devolucao THEN GREATEST(0, COALESCE(p.saidas, 0) - p_qtd)
            ELSE COALESCE(p.saidas, 0)
        END
    WHERE p.id = p_produto_id
    RETURNING p.id, p.tipo::TEXT, p.modelo::TEXT, p.qtd, p.saidas
    INTO v_row;

    id := v_row.id;
    tipo := v_row.tipo;
    modelo := v_row.modelo;
    qtd_anterior := v_qtd_ant;
    nova_qtd := v_row.qtd;
    novas_saidas := v_row.saidas;
    RETURN NEXT;
END;
$$;

-- 5. RPC ATÔMICA: SAÍDA DE ESTOQUE (IMPEDE ESTOQUE NEGATIVO SOB CONCORRÊNCIA)
CREATE OR REPLACE FUNCTION public.registrar_saida_estoque(
    p_produto_id BIGINT,
    p_qtd INTEGER,
    p_venda BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    id BIGINT,
    tipo TEXT,
    modelo TEXT,
    marca TEXT,
    codigo TEXT,
    venda NUMERIC,
    qtd_anterior INTEGER,
    nova_qtd INTEGER,
    novas_saidas INTEGER
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_qtd_ant INTEGER;
    v_row RECORD;
BEGIN
    IF p_qtd IS NULL OR p_qtd <= 0 THEN
        RAISE EXCEPTION 'Quantidade informada é inválida.' USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(p.qtd, 0) INTO v_qtd_ant
    FROM public.produtos p
    WHERE p.id = p_produto_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    IF v_qtd_ant < p_qtd THEN
        RAISE EXCEPTION 'ESTOQUE_INSUFICIENTE:%', v_qtd_ant USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.produtos p
    SET
        qtd = COALESCE(p.qtd, 0) - p_qtd,
        saidas = CASE
            WHEN p_venda THEN COALESCE(p.saidas, 0) + p_qtd
            ELSE COALESCE(p.saidas, 0)
        END
    WHERE p.id = p_produto_id AND COALESCE(p.qtd, 0) >= p_qtd
    RETURNING p.id, p.tipo::TEXT, p.modelo::TEXT, p.marca::TEXT, p.codigo::TEXT, p.venda, p.qtd, p.saidas
    INTO v_row;

    id := v_row.id;
    tipo := v_row.tipo;
    modelo := v_row.modelo;
    marca := v_row.marca;
    codigo := v_row.codigo;
    venda := v_row.venda;
    qtd_anterior := v_qtd_ant;
    nova_qtd := v_row.qtd;
    novas_saidas := v_row.saidas;
    RETURN NEXT;
END;
$$;
