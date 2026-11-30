# Fundação PWA — RSBUILD OS

**Escopo:** manifesto e metadados de instalação, sem Service Worker e sem estratégia de cache nesta etapa.

## Implementado

- Manifesto servido pelo App Router em `/manifest.webmanifest`.
- Identidade do aplicativo: RSBUILD OS / RSBUILD.
- Escopo e início na raiz (`/`), modo `standalone`, orientação livre e idioma `pt-BR`.
- Cores de inicialização e interface alinhadas à identidade institucional.
- Ícone vetorial institucional em `public/brand/rsbuild-s-white.svg`, mantido como alternativa escalável.
- Ícones rasterizados institucionais:
  - `public/icons/icon-192.png` — 192×192, manifesto e instalação.
  - `public/icons/icon-512.png` — 512×512, manifesto e instalação.
  - `public/icons/apple-touch-icon.png` — 180×180, tela inicial Apple.
- Metadados de aplicação, Apple Web App, Apple Touch Icon e viewport/theme-color definidos pelo Next.js.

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
- Homologar visualmente ícones, splash e comportamento standalone em dispositivos reais.
- Tratar Service Worker, allowlist de recursos estáticos, atualização e cache seguro em PR separada.

## Critérios de aceite

- [ ] `/manifest.webmanifest` responde com JSON válido e MIME adequado.
- [ ] Campos `name`, `short_name`, `start_url`, `scope`, `display`, `theme_color` e `icons` coerentes.
- [x] Ícones rasterizados 192×192, 512×512 e Apple Touch Icon adicionados ao repositório.
- [ ] Instalação validada em desktop e Android.
- [ ] Adição à tela inicial validada em iOS.
- [ ] Nenhum cache de conteúdo autenticado ou financeiro introduzido.
- [ ] Build, typecheck e CI concluídos.
