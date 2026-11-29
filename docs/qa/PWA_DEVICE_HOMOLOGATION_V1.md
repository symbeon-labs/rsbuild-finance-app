# PWA — protocolo de homologação em dispositivos V1

## Objetivo

Estabelecer uma homologação reproduzível da experiência PWA do RSBUILD OS em navegadores e dispositivos reais. Este documento define cenários, evidências obrigatórias, critérios de aprovação e limites conhecidos. A existência deste protocolo ou a aprovação de CI não significa que os testes físicos foram executados.

## Escopo

Validar em conjunto as entregas das PRs #189–#193:

- responsividade do shell em desktop, tablet e smartphone;
- manifesto, ícones e instalação;
- abertura em janela standalone e comportamento das safe areas;
- Service Worker e fronteiras de cache;
- navegação por toque, teclado e leitor de tela;
- temas Sand e Dark;
- autenticação, logout e isolamento entre organizações.

Fora do escopo: operação offline, cache de HTML/API/dados privados, alteração de regras financeiras, permissões, RLS ou fluxos de negócio.

## Matriz de ambientes

Registrar versão exata do sistema operacional, navegador, dispositivo, data, URL/commit testado e responsável.

| Plataforma | Navegador mínimo da rodada | Cenários obrigatórios |
|---|---|---|
| Android | Chrome estável | instalação, prompt aceito/dispensado, standalone, orientação, safe areas |
| iPhone | Safari estável | guia de instalação, Adicionar à Tela de Início, standalone, safe areas |
| iPad | Safari estável | instalação, retrato/paisagem, navegação e layout |
| Windows/macOS | Chrome e Edge estáveis | instalação quando elegível, janela standalone, redimensionamento |
| Desktop adicional | Firefox e Safari macOS, quando disponíveis | experiência web responsiva; não presumir suporte ao prompt PWA |

Resoluções de referência para viewport e emulação: 360×800, 390×844, 430×932, 768×1024, 1024×768, 1366×768 e 1440×900. Emulação complementa, mas não substitui dispositivos físicos.

## Pré-condições

- Usar ambiente de homologação autorizado e conta de teste.
- Confirmar que a versão implantada corresponde ao SHA registrado.
- Não usar dados financeiros reais ou credenciais compartilhadas.
- Preparar duas organizações de teste com dados claramente distintos e usuários autorizados em cada uma.
- Registrar se o navegador está em navegação normal ou privada; não misturar resultados.
- Antes de testar instalação, remover instalações antigas e limpar apenas os dados do site de teste quando necessário.
- Confirmar que o ambiente está servido por HTTPS.

## Casos de teste

### PWA-01 — Manifesto e recursos

1. Abrir `/manifest.webmanifest`.
2. Confirmar nome, nome curto, idioma pt-BR, start_url, scope e display standalone.
3. Confirmar ícones 192×192 e 512×512 e Apple Touch Icon.
4. Verificar ausência de erros de manifesto no DevTools.

**Aprovação:** manifesto válido, recursos carregados e ícones sem distorção ou corte.

### PWA-02 — Instalação Android/Chromium

1. Abrir o ambiente no Chrome Android.
2. Confirmar que a instalação só é oferecida quando o navegador disponibiliza o evento nativo.
3. Acionar Instalar e registrar o resultado.
4. Repetir dispensando o prompt.
5. Abrir pelo ícone instalado.

**Aprovação:** prompt acionado por gesto do usuário; após instalação, abre em standalone e não reapresenta aviso de instalação. Registrar separadamente se o navegador não tornou o app elegível para instalação.

### PWA-03 — Instalação iOS/iPadOS

1. Abrir o endereço no Safari.
2. Confirmar que o guia explica Compartilhar → Adicionar à Tela de Início.
3. Adicionar o app e abri-lo pelo ícone.
4. Repetir em iPad, se disponível.

**Aprovação:** instruções compreensíveis, ícone/título corretos e abertura sem a barra normal do Safari, conforme suporte do sistema.

### PWA-04 — Desktop instalado

1. No Chrome e Edge, verificar elegibilidade para instalação.
2. Instalar quando o navegador oferecer a ação.
3. Abrir pela aplicação instalada.
4. Redimensionar a janela e alternar entre maximizada e janela menor.

**Aprovação:** janela standalone funcional, sem cortes, sobreposição ou perda de navegação. Se não elegível, registrar como não aplicável, não como falha.

### PWA-05 — Responsividade e orientação

Executar nos viewports de referência e nos dispositivos reais disponíveis:
- retrato e paisagem em smartphone/tablet;
- navegação e conteúdo sem overflow horizontal involuntário;
- tabelas com rolagem interna, sem deslocar a página inteira;
- botões e controles sem sobreposição;
- modais e formulários utilizáveis;
- cabeçalho, sidebar, rodapé e ações críticas visíveis.

**Aprovação:** nenhum controle essencial inacessível, cortado ou encoberto. Defeitos devem conter screenshot, viewport e passos de reprodução.

### PWA-06 — Safe areas e viewport dinâmico

1. Testar notch, ilha dinâmica e indicador inferior quando disponíveis.
2. Abrir teclado virtual em campos de formulário.
3. Abrir e fechar diálogos e menus.
4. Alternar orientação.

**Aprovação:** conteúdo e ações não ficam sob recortes, barras do sistema ou teclado; rolagem continua funcional.

### PWA-07 — Temas e navegação

1. Repetir fluxos em Sand e Dark.
2. Navegar por toque entre módulos/seções permitidos.
3. Usar Tab, Shift+Tab, Enter e Espaço em desktop com teclado.
4. Verificar foco visível, estado ativo e contraste.
5. Testar leitor de tela quando disponível.

**Aprovação:** estado ativo identificável, foco não perdido, texto/ícones legíveis e navegação limitada às permissões existentes.

### PWA-08 — Autenticação e isolamento multiempresa

1. Entrar com usuário de teste da organização A.
2. Conferir apenas dados autorizados da organização A.
3. Sair e confirmar retorno ao estado não autenticado.
4. Entrar com usuário da organização B.
5. Confirmar que dados e contexto da organização A não aparecem.
6. Repetir abrindo/fechando a aplicação instalada.

**Aprovação:** sessão e organização corretas em cada entrada; nenhuma informação de outra organização reaparece por cache, histórico ou estado visual. Qualquer vazamento bloqueia a homologação.

### PWA-09 — Service Worker e cache seguro

1. No ambiente efetivamente testado, abrir DevTools → Application e confirmar se o Service Worker está registrado. Registrar explicitamente o tipo de ambiente: QA, Preview ou produção; não extrapolar o resultado de um ambiente para outro.
2. Inspecionar Cache Storage.
3. Confirmar que apenas recursos estáticos elegíveis de `/_next/static/` são armazenados.
4. Confirmar ausência de HTML, navegações, `/api/*`, autenticação, endpoints Supabase, extratos, títulos, conciliação e dados por organização.
5. Simular uma nova versão e confirmar que a atualização aguarda ação explícita do usuário.
6. Confirmar que falha de rede não é apresentada como suporte offline.

**Aprovação:** cache restrito à política da PR #192; nenhum dado privado armazenado. Não executar testes destrutivos em contas ou dados de produção.

### PWA-10 — Regressão operacional

Executar com dados de teste, na PWA instalada e na versão web do mesmo ambiente, os seguintes fluxos autorizados pelo perfil de homologação:

1. Abrir o workspace e confirmar carregamento do contexto da organização autenticada.
2. Navegar entre os módulos disponíveis para o perfil, abrindo e retornando de cada módulo.
3. Consultar movimentações, aplicar filtros disponíveis e abrir ao menos um registro.
4. Consultar títulos, aplicar filtros disponíveis e abrir ao menos um registro.
5. Abrir e utilizar formulários autorizados, preenchendo campos e validando interações sem enviar operações financeiras reais.
6. Fechar completamente a PWA e reabri-la pelo ícone; confirmar persistência visual da sessão apenas quando a sessão ainda for válida e confirmar que o contexto/organização exibido permanece correto. Se houver expiração ou logout, exigir autenticação novamente.

Registrar resultado por etapa e anexar evidência dos estados inicial e final. Não confirmar transações financeiras reais nem alterar dados de produção.

**Aprovação:** os seis fluxos concluem sem regressões introduzidas pela camada PWA; navegação, filtros, formulários e contexto da sessão permanecem coerentes. Falhas preexistentes devem ser registradas separadamente e não podem ser classificadas como aprovadas.

## Registro de evidências

Para cada caso, preencher:

| Campo | Registro |
|---|---|
| Caso | PWA-XX |
| Resultado | PASS / FAIL / BLOCKED / NOT APPLICABLE |
| Dispositivo e SO | modelo e versão |
| Navegador | nome e versão |
| Ambiente | URL e ambiente |
| Commit | SHA implantado |
| Data/hora | horário local |
| Responsável | pessoa que executou |
| Evidência | screenshot, vídeo, log ou link |
| Defeito | passos, resultado esperado/obtido e severidade |

Não marcar PASS sem evidência observável. NOT APPLICABLE exige justificativa. BLOCKED exige dependência identificada. Toda falha deve virar issue/PR vinculada ao caso.

## Critérios de saída

A homologação só pode ser considerada concluída quando:

- todos os casos aplicáveis da matriz estiverem registrados;
- não houver falha crítica/alta em instalação, navegação, autenticação ou isolamento;
- os limites de cache forem confirmados;
- screenshots cobrirem tamanhos e orientações prioritários;
- defeitos remanescentes tiverem responsável, severidade e decisão explícita;
- a versão final e o SHA homologado estiverem registrados.

## Estado inicial desta rodada

**PENDENTE — execução em dispositivos reais.** Este documento prepara a execução e não declara aprovação de Android, iOS, iPadOS, Windows ou macOS. CI, testes estáticos e emulação não substituem a homologação física.

## Relação com entregas anteriores

- #189: auditoria responsiva e matriz de viewports.
- #190: correções estruturais responsivas.
- #191: manifesto e metadados de instalação.
- #192: Service Worker com cache restrito.
- #193: prompt de instalação, guia iOS e ajustes de navegação/safe areas.
