# Fundação PWA — RSBUILD OS

**Escopo:** manifesto e metadados de instalação, sem Service Worker e sem estratégia de cache nesta etapa.

## Implementado

- Manifesto servido pelo App Router em `/manifest.webmanifest`.
- Identidade do aplicativo: RSBUILD OS / RSBUILD.
- Escopo e início na raiz (`/`), modo `standalone`, orientação livre e idioma `pt-BR`.
- Cores de inicialização e interface alinhadas à identidade institucional.
- Ícone vetorial institucional existente em `public/brand/rsbuild-s-white.svg`, declarado como SVG escalável.
- Metadados de aplicação e suporte de web app para a integração Apple.
- Viewport e `theme-color` definidos por exportação própria do Next.js.

## Limites de segurança

- Nenhum Service Worker foi criado nesta etapa.
- Nenhuma resposta de API, sessão, Supabase ou dado financeiro é armazenado em cache.
- O aplicativo continua dependente de conectividade e dos serviços autenticados.
- O manifesto não concede permissões nem altera autenticação, autorização, isolamento por organização ou persistência.
- Não há promessa de funcionamento offline.

## Pendências para homologação e etapas seguintes

- Confirmar a resposta HTTP e o conteúdo servido em `/manifest.webmanifest` no deployment.
- Verificar instalação em Chrome/Edge desktop e Android.
- Validar o fluxo "Adicionar à Tela de Início" no Safari/iOS.
- Produzir e homologar ícones rasterizados dedicados (incluindo os tamanhos convencionais 192×192 e 512×512 e o Apple Touch Icon) antes de declarar suporte completo de instalação em todos os dispositivos.
- Verificar nome, ícone, splash e comportamento standalone em dispositivos reais.
- Tratar Service Worker, allowlist de recursos estáticos, atualização e cache seguro em PR separada.

## Critérios de aceite

- [ ] `/manifest.webmanifest` responde com JSON válido e MIME adequado.
- [ ] Campos `name`, `short_name`, `start_url`, `scope`, `display`, `theme_color` e `icons` coerentes.
- [ ] Ícone vetorial carregado sem erro.
- [ ] Instalação validada em desktop e Android.
- [ ] Adição à tela inicial validada em iOS.
- [ ] Nenhum cache de conteúdo autenticado ou financeiro introduzido.
- [ ] Build, typecheck e CI concluídos.
