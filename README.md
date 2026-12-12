# Rodagem

Gestão de frota, motoristas e serviços para pequenas e médias transportadoras de mercadorias.

## O que faz (MVP)

- **Painel do dia**: serviços em curso e planeados, veículos na oficina, prazos a vencer.
- **Frota**: tratores, rígidos e reboques, com documentos e validades (inspeção, seguro, IUC, licença, tacógrafo…).
- **Motoristas**: dados, carta, CAM, cartão de condutor e outros documentos com validade.
- **Serviços**: do pedido à faturação (`Pedido → Planeado → Em curso → Entregue → Faturado`, este último ao registar a fatura), com atribuição de camião, reboque e motorista. Avisa quando há documentos expirados ou sobreposição com outro serviço.
- **Tacógrafo**: registo das descargas do cartão (28 dias) e da unidade do veículo (90 dias), com prazos.
- **Alertas**: todos os prazos num só sítio, e resumo diário por email aos gerentes.
- **Área do motorista** (telemóvel): os seus serviços, marcar carga e entrega, comunicar incidentes.
- **Utilizadores e perfis**: gerente, gestor de tráfego, administrativo, motorista, oficina.
- **Quadro de planeamento**: semana por camião, arrastar e largar, sugestão do melhor camião para cada pedido (livre, perto, documentos em dia, carroçaria certa), espaços livres com o sítio onde o camião fica e aviso de cargas de retorno.
- **Assistente de cargas**: colar uma oferta (Wtransnet, email, WhatsApp), a IA preenche os campos (opcional), pontuação 0–100 explicável, camião sugerido, proposta pronta para WhatsApp/email, funil Nova → Contactada → Proposta → Aceite, e ao aceitar cria o serviço já planeado.
- **App do motorista**: ordem de serviço com moradas, Navegar e Ligar, "Carreguei", "Vou atrasar", "Problema" e registo da entrega com foto da guia CMR.
- **Área do motorista**: Hoje, Semana (segunda a domingo, com "Visto" para serviços novos ou alterados; o escritório vê a hora), Abastecer (foto do talão, lida pela IA se estiver ligada; preço/litro e consumo) e Documentos (validades próprias e do camião).
- **Arquivo (OneDrive)**: o gerente liga a conta Microsoft da empresa (Outlook pessoal ou Microsoft 365) e escolhe uma pasta; todo o escritório e a contabilista (perfil Contabilista, que só vê o Arquivo) veem, pesquisam e abrem esses ficheiros no Rodagem, sem a palavra-passe da conta. Os ficheiros ficam sempre guardados no OneDrive. Acesso só de leitura; o resto do OneDrive fica escondido. Configuração: registo da aplicação em entra.microsoft.com e as variáveis `MS_CLIENT_ID`, `MS_CLIENT_SECRET` e `CHAVE_CIFRA` (ver Arquivo › Configurar).
- **Financeiro** (gerente e administrativo):
  - **Custos**: combustível, portagens, manutenção… por camião, com recibo; os abastecimentos dos motoristas chegam "por conferir". Custos fixos mensais (leasing, salários, seguros).
  - **Rentabilidade**: receitas, custos, margem e €/km de cada camião no mês, km em vazio e o que explica o resultado.
  - **Evolução**: 12 meses de receitas, custos e margem, custos por categoria e peso de cada cliente.
  - **Contas a receber**: registo das faturas emitidas (os serviços passam a "Faturado"), pagamentos totais ou parciais, prazo por cliente (90 dias por omissão), antiguidade da dívida, quanto tempo cada cliente demora a pagar, lembrete pronto para WhatsApp/email e alertas de faturas vencidas.
  - Exportação CSV (abre no Excel) de custos, faturas, serviços por faturar e evolução.

Fora do âmbito: GPS, descarga dos ficheiros do tacógrafo e faturação certificada. O Rodagem guarda as datas e avisa; esses sistemas continuam a ser os da empresa.

## Arquitetura

Monólito modular em **Next.js (App Router) + TypeScript**, renderizado no servidor, com **PostgreSQL**.

```
src/
  app/            páginas (escritório em (app)/, motorista em (app)/motorista)
  modules/        regras de negócio por módulo: queries.ts (leitura) e actions.ts (server actions)
    frota/ motoristas/ documentos/ clientes/ servicos/ tacografo/ alertas/ contas/
  lib/            base de dados, autenticação, perfis, validação, formatação
  components/     componentes de interface partilhados
migrations/       SQL versionado, aplicado no arranque (scripts/migrate.mjs)
```

- **Multi-empresa**: todas as tabelas têm `empresa_id` e todas as consultas filtram pela empresa do utilizador autenticado.
- **Autenticação**: email e palavra-passe (scrypt), sessões guardadas na base de dados, cookie `httpOnly`.
- **Alertas**: calculados no momento a partir das datas (não há tabela de alertas que possa ficar desatualizada).

## Correr localmente

Requisitos: Node 20.9+ e PostgreSQL.

```bash
cp .env.example .env.local   # e preencher DATABASE_URL
npm install
npm run migrate
npm run dev
```

Abrir http://localhost:3000 e registar a empresa: quem regista fica como gerente.

## Deploy no Render

O ficheiro `render.yaml` descreve a infraestrutura (região Frankfurt):

- **Web Service** `rodagem` (Node): `npm install --include=dev && npm run build`, arranca com `npm run start:render` (aplica migrações e inicia o servidor). Health check em `/api/health`.
- **PostgreSQL** `rodagem-db`.

Variáveis de ambiente: `DATABASE_URL`, `CRON_SECRET`, e opcionalmente `RESEND_API_KEY` + `ALERT_EMAIL_FROM` para o email diário.

IA para ler ofertas (opcional; sem isto as ofertas preenchem-se à mão):

| Variável | Valor |
|---|---|
| `IA_FORNECEDOR` | `anthropic`, `gemini` ou `openai` |
| `IA_CHAVE` | chave da API desse fornecedor |
| `IA_MODELO` | opcional (por omissão: `claude-haiku-5-5`, `gemini-2.5-flash`, `gpt-4o-mini`) |

O plano gratuito do Gemini serve para testes, mas a Google usa esses dados para melhorar os seus produtos: com dados reais de clientes, usa um plano pago.

Distâncias: geocodificação com o Nominatim (OpenStreetMap), com cache na tabela `locais`; os km são uma estimativa (linha reta × 1,25).

### Serviço web no plano gratuito: o que ter em conta

A base de dados já está num plano pago (sem expiração).

- O serviço adormece após 15 minutos sem uso e demora cerca de um minuto a acordar.
- Não há Cron Jobs gratuitos: o resumo diário corre pelo GitHub Actions (`.github/workflows/alertas.yml`). Configura os segredos `RODAGEM_URL` e `CRON_SECRET` no repositório.

### Passar ao plano pago

1. ~~Base de dados → plano pago~~ (feito em dezembro de 2026).
2. Web Service → `starter` (deixa de adormecer).
3. Criar um Cron Job no Render que faça `POST /api/cron/alertas` com `Authorization: Bearer $CRON_SECRET`, e desativar o workflow do GitHub.

## Próximos passos

- Anexos (fotos de guias, PDFs) em armazenamento S3 na UE.
- Importar extratos de cartão frota e portagens (CSV) para não registar custos à mão.
- Notificações push e modo offline na app do motorista.
- Row Level Security no Postgres como segunda barreira entre empresas.
