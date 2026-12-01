-- Rodagem — gestão financeira: custos, abastecimentos, faturação e recebimentos; semana do motorista.

-- Prazo de pagamento combinado com cada cliente (por omissão 90 dias).
ALTER TABLE clientes ADD COLUMN prazo_pagamento_dias integer NOT NULL DEFAULT 90 CHECK (prazo_pagamento_dias BETWEEN 0 AND 365);

-- Quilómetros estimados do serviço (origem → destino), guardados para não recalcular.
ALTER TABLE servicos ADD COLUMN km integer;

-- O motorista confirma que viu um serviço novo ou alterado.
ALTER TABLE servicos ADD COLUMN visto_motorista_em timestamptz;

-- Recibos (combustível, faturas de oficina) também são anexos; o escritório pode juntar PDF.
ALTER TABLE anexos DROP CONSTRAINT IF EXISTS anexos_tipo_check;
ALTER TABLE anexos ADD CONSTRAINT anexos_tipo_check CHECK (tipo IN ('guia', 'avaria', 'recibo', 'outro'));

-- Custos variáveis: combustível, portagens, manutenção…
CREATE TABLE custos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id     uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  veiculo_id     uuid REFERENCES veiculos(id) ON DELETE SET NULL,
  motorista_id   uuid REFERENCES motoristas(id) ON DELETE SET NULL,
  servico_id     uuid REFERENCES servicos(id) ON DELETE SET NULL,
  data           date NOT NULL,
  categoria      text NOT NULL CHECK (categoria IN ('combustivel', 'adblue', 'portagens', 'manutencao', 'pneus',
                                                    'lavagem', 'ajudas_custo', 'multas', 'estacionamento', 'outros')),
  descricao      text,
  fornecedor     text,
  valor          numeric(12, 2) NOT NULL CHECK (valor >= 0),   -- sem IVA
  iva            numeric(12, 2) NOT NULL DEFAULT 0 CHECK (iva >= 0),
  litros         numeric(10, 2),
  km             integer,
  pago_por       text NOT NULL DEFAULT 'empresa' CHECK (pago_por IN ('empresa', 'motorista')),
  origem         text NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'motorista', 'importado')),
  conferido      boolean NOT NULL DEFAULT true,
  anexo_id       uuid REFERENCES anexos(id) ON DELETE SET NULL,
  utilizador_id  uuid REFERENCES utilizadores(id) ON DELETE SET NULL,
  criado_em      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX custos_empresa_data_idx ON custos (empresa_id, data);
CREATE INDEX custos_veiculo_idx ON custos (veiculo_id, data);

-- Custos fixos mensais (leasing, salários, seguros…), por camião ou gerais da empresa.
CREATE TABLE custos_fixos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id     uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  veiculo_id     uuid REFERENCES veiculos(id) ON DELETE CASCADE,
  categoria      text NOT NULL CHECK (categoria IN ('leasing', 'salarios', 'seguros', 'iuc', 'gps', 'outros')),
  descricao      text,
  valor_mensal   numeric(12, 2) NOT NULL CHECK (valor_mensal >= 0),
  inicio         date NOT NULL,
  fim            date,
  criado_em      timestamptz NOT NULL DEFAULT now(),
  CHECK (fim IS NULL OR fim >= inicio)
);
CREATE INDEX custos_fixos_empresa_idx ON custos_fixos (empresa_id);

-- Faturas (a fatura oficial continua a ser emitida no programa certificado; aqui guarda-se a referência).
CREATE TABLE faturas (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id       uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cliente_id       uuid REFERENCES clientes(id) ON DELETE SET NULL,
  numero           text NOT NULL,
  data_emissao     date NOT NULL,
  prazo_dias       integer NOT NULL CHECK (prazo_dias BETWEEN 0 AND 365),
  data_vencimento  date NOT NULL,
  valor            numeric(12, 2) NOT NULL CHECK (valor >= 0),
  notas            text,
  utilizador_id    uuid REFERENCES utilizadores(id) ON DELETE SET NULL,
  criado_em        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, numero)
);
CREATE INDEX faturas_empresa_venc_idx ON faturas (empresa_id, data_vencimento);

ALTER TABLE servicos ADD COLUMN fatura_id uuid REFERENCES faturas(id) ON DELETE SET NULL;
CREATE INDEX servicos_fatura_idx ON servicos (fatura_id);

CREATE TABLE recebimentos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id     uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  fatura_id      uuid NOT NULL REFERENCES faturas(id) ON DELETE CASCADE,
  data           date NOT NULL,
  valor          numeric(12, 2) NOT NULL CHECK (valor > 0),
  notas          text,
  utilizador_id  uuid REFERENCES utilizadores(id) ON DELETE SET NULL,
  criado_em      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recebimentos_fatura_idx ON recebimentos (fatura_id);
