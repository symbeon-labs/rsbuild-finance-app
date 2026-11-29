# PWA — Service Worker seguro V1

## Objetivo

Adicionar controle de atualização e cache restrito a recursos estáticos imutáveis do build, sem oferecer modo offline para páginas ou dados operacionais.

## Política de cache

O Service Worker só intercepta requisições que atendam simultaneamente a todos os critérios:

- método GET;
- mesma origem da aplicação;
- não ser navegação/documento;
- caminho iniciado por `/_next/static/`.

Uma resposta só entra no cache quando:

- status HTTP 200;
- resposta do mesmo origin (`basic`);
- `Cache-Control` contém `public` e `immutable`;
- `Vary` não é `*`;
- MIME corresponde a CSS, JavaScript, fontes ou imagens.

O cache é versionado (`rsbuild-static-v1`). Na ativação, versões anteriores com o prefixo exclusivo RSBUILD são removidas.

## Fora do cache — bloqueio explícito

Nunca são interceptados nem armazenados pelo Service Worker:

- navegações e documentos HTML;
- rotas `/api/*);
- autenticação, sessão e callbacks;
- Supabase, REST, RPC, Storage ou Realtime;
- respostas financeiras, extratos, títulos, conciliação e dados por organização;
- qualquer recurso de outra origem;
- respostas sem cabeçalhos públicos e imutáveis.

Não há precache, fallback offline, cache de páginas, cache de dados dinâmicos ou promessa de funcionamento offline. Se a rede falhar, a aplicação e suas rotas dinâmicas continuam dependentes da conectividade.

## Atualizações

- O registro ocorre somente em produção.
- O Service Worker não força `skipWaiting` durante a instalação.
- Quando uma nova versão fica aguardando, a interface oferece uma ação explícita.
- Só após a ação do usuário o worker ativa a versão nova e a página recarrega.
- Falhas no registro/verificação são silenciosas e não bloqueiam a aplicação.

## Headers

`/sw.js` deve ser servido com `Cache-Control: no-cache, no-store, must-revalidate` para que o navegador sempre possa verificar atualizações do script.

## Validação

Os testes automatizados verificam os limites estáticos do worker e o comportamento de atualização. Ainda é necessária homologação em navegador real para confirmar cache storage, atualização com abas abertas, logout/login, alternância entre organizações e comportamento sob falha de rede.

## Não objetivos

- Não implementar offline-first.
- Não persistir sessão, tokens ou dados financeiros.
- Não alterar autenticação, autorização, RLS, isolamento multiempresa ou contratos de API.
- Não adicionar bibliotecas de cache ou dependências.
