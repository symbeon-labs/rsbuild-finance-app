begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(9);

select has_table('public', 'rubi_whatsapp_identities', 'identidades WhatsApp existem');
select has_table('public', 'rubi_whatsapp_messages', 'mensagens WhatsApp existem');
select has_table('public', 'rubi_whatsapp_daily_audit_config', 'config auditoria diária existe');
select ok(
  (select relrowsecurity from pg_class where relname = 'rubi_whatsapp_identities'),
  'RLS ligada nas identidades'
);
select ok(
  not has_table_privilege('anon', 'public.rubi_whatsapp_identities', 'SELECT'),
  'anon sem leitura de identidades'
);
select ok(
  not has_table_privilege('authenticated', 'public.rubi_whatsapp_messages', 'SELECT'),
  'authenticated sem leitura crua de mensagens'
);

insert into public.organizations (id, legal_name, display_name, slug, execution_environment)
values
  ('f7411111-7111-4711-8711-711111111111', 'QA Teste', 'QA Teste', 'whatsapp_qa', 'qa'),
  ('f7422222-7222-4722-8722-722222222222', 'Prod Teste', 'Prod Teste', 'whatsapp_prod', 'production')
on conflict (slug) do nothing;

select lives_ok(
  $$insert into public.rubi_whatsapp_identities
      (organization_id, display_name, phone_e164, role)
    select id, 'Operadora QA', '+5571999990001', 'operator'
    from public.organizations where slug = 'whatsapp_qa'$$,
  'identidade nasce no QA pendente de opt-in'
);

select throws_ok(
  $$insert into public.rubi_whatsapp_identities
      (organization_id, display_name, phone_e164, role)
    select id, 'Operadora Prod', '+5571999990002', 'operator'
    from public.organizations where slug = 'whatsapp_prod'$$,
  'P0001', 'whatsapp_qa_only',
  'produção recusa identidade nesta fatia'
);

select throws_ok(
  $$insert into public.rubi_whatsapp_identities
      (organization_id, display_name, phone_e164, role)
    select id, 'Duplicada', '+5571999990001', 'viewer'
    from public.organizations where slug = 'whatsapp_qa'$$,
  '23505', null,
  'telefone vigente é único'
);

select * from finish();
rollback;
