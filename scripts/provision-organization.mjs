#!/usr/bin/env node
/**
 * Cria uma organização nova, sem copiar Mundo do Sabor.
 *
 * A validação espelha lib/organization-provisioning.ts. Mude os dois juntos.
 *
 * Simulação (padrão, não abre rede):
 *   node scripts/provision-organization.mjs \
 *     --slug nova_empresa \
 *     --legal-name "Nova Empresa Ltda" \
 *     --display-name "Nova Empresa" \\\n *     --environment production|qa|sandbox
 *
 * Gravação manual, só depois de conferir o host:
 *   node scripts/provision-organization.mjs ... --apply --confirm-host <host-do-supabase>
 *
 * Exige NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SECRET_KEY apenas no --apply.
 * Não convida usuário, não concede módulo e não grava segredo Omie.
 * Se o slug já existe, a linha não é atualizada.
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

const SLUG = /^[a-z][a-z0-9_]{1,62}$/;
const RESERVED = new Set(["rsbuild", "hub_acai", "mundo_sabor", "hub_acai_qa", "mundo_sabor_qa"]);

function args(argv) {
  const out = { apply: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--apply") out.apply = true;
    else if (token.startsWith("--")) {
      const key = token.slice(2);
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) throw new Error(`Falta o valor de --${key}.`);
      out[key] = value;
      i += 1;
    }
  }
  return out;
}

function planFrom(input) {
  const slug = String(input.slug ?? "").trim().toLowerCase();
  const legalName = String(input["legal-name"] ?? "").trim().replace(/\s+/g, " ");
  const displayName = String(input["display-name"] ?? "").trim().replace(/\s+/g, " ");
  const environment = String(input.environment ?? "production").trim().toLowerCase();
  if (!["production", "qa", "sandbox"].includes(environment)) throw new Error("Ambiente precisa ser production, qa ou sandbox.");
  if (!SLUG.test(slug)) throw new Error("Slug fora do formato ^[a-z][a-z0-9_]{1,62}$.");
  if (RESERVED.has(slug)) throw new Error(`O slug ${slug} é reservado. Este script não altera um workspace existente.`);
  if (legalName.length < 2 || displayName.length < 2) throw new Error("Informe --legal-name e --display-name.");
  return { slug, legalName, displayName, environment };
}

function loadEnv() {
  const envFile = {};
  try {
    for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (match && !line.trim().startsWith("#")) envFile[match[1]] = match[2].replace(/^["']|["']$/g, "");
    }
  } catch {}
  return {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL || envFile.NEXT_PUBLIC_SUPABASE_URL,
    secret: process.env.SUPABASE_SECRET_KEY || envFile.SUPABASE_SECRET_KEY
  };
}

const input = args(process.argv.slice(2));
const plan = planFrom(input);

if (!input.apply) {
  console.log(JSON.stringify({
    mode: "dry-run",
    organization: { slug: plan.slug, legal_name: plan.legalName, display_name: plan.displayName, execution_environment: plan.environment, status: "active" },
    writes: false,
    next: [
      "scripts/provision-users.mjs <email> " + plan.slug + " owner",
      "Conceder licenças no ambiente certo (QA e operacional são organizações distintas).",
      "Cadastrar contas e relacionamentos no tenant. Não copiar o cadastro do Mundo do Sabor."
    ]
  }, null, 2));
  process.exit(0);
}

const { url, secret } = loadEnv();
if (!url || !secret) {
  console.error("Para --apply, defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SECRET_KEY.");
  process.exit(1);
}
const host = new URL(url).host;
if (input["confirm-host"] !== host) {
  console.error(`--confirm-host precisa ser exatamente ${host}. Nada foi gravado.`);
  process.exit(1);
}

const admin = createClient(url, secret, { auth: { autoRefreshToken: false, persistSession: false } });
const existing = await admin.from("organizations").select("id,slug,status").eq("slug", plan.slug).maybeSingle();
if (existing.error) {
  console.error(`Leitura falhou: ${existing.error.message}`);
  process.exit(1);
}
if (existing.data) {
  console.log(JSON.stringify({ mode: "unchanged", organizationId: existing.data.id, slug: existing.data.slug }, null, 2));
  process.exit(0);
}

const inserted = await admin.from("organizations").insert({
  legal_name: plan.legalName,
  display_name: plan.displayName,
  slug: plan.slug,
  execution_environment: plan.environment,
  status: "active"
}).select("id,slug,status").single();
if (inserted.error) {
  console.error(`Inserção falhou: ${inserted.error.message}`);
  process.exit(1);
}
console.log(JSON.stringify({ mode: "created", organization: inserted.data }, null, 2));
