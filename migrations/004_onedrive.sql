-- Ligação da empresa a uma conta OneDrive (Microsoft Graph), para partilhar uma pasta com o escritório.
CREATE TABLE onedrive_ligacoes (
  empresa_id     uuid PRIMARY KEY REFERENCES empresas(id) ON DELETE CASCADE,
  conta_nome     text,
  conta_email    text,
  refresh_token  text NOT NULL,            -- cifrado (AES-256-GCM, chave CHAVE_CIFRA)
  pasta_id       text,                     -- pasta partilhada; NULL até o gerente escolher
  pasta_nome     text,
  pasta_caminho  text,                     -- caminho no OneDrive (descodificado), para validar o acesso
  erro           text,                     -- preenchido quando a Microsoft recusa renovar o acesso
  ligado_por     uuid REFERENCES utilizadores(id) ON DELETE SET NULL,
  ligado_em      timestamptz NOT NULL DEFAULT now(),
  atualizado_em  timestamptz NOT NULL DEFAULT now()
);
