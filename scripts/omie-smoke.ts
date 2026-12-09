/**
 * Smoke test somente leitura da API Omie.
 *
 * Não imprime credenciais, nomes, CNPJ, números de conta nem títulos.
 * Sai com código 1 se as variáveis não existirem ou se a consulta falhar.
 *
 *   OMIE_APP_KEY=... OMIE_APP_SECRET=... npm run omie:smoke
 *
 * Mês opcional (padrão novembro/2026):
 *   OMIE_SMOKE_YEAR=2026 OMIE_SMOKE_MONTH=11 npm run omie:smoke
 */
import {
  containsSecret,
  DEFAULT_OMIE_READ_MONTH,
  readOmieEnvCredentials,
  redactSecrets,
} from "../lib/omie/read-only-policy";
import { runOmieSmoke } from "../lib/omie/read-only-service";

async function main(): Promise<void> {
  const credentials = readOmieEnvCredentials(process.env);
  if (!credentials) {
    console.error("Defina OMIE_APP_KEY e OMIE_APP_SECRET no ambiente. Este script não imprime credenciais.");
    process.exitCode = 1;
    return;
  }

  const year = Number(process.env.OMIE_SMOKE_YEAR ?? DEFAULT_OMIE_READ_MONTH.year);
  const month = Number(process.env.OMIE_SMOKE_MONTH ?? DEFAULT_OMIE_READ_MONTH.month);
  const report = await runOmieSmoke(credentials, year, month);
  const serialized = JSON.stringify(report, null, 2);
  if (containsSecret(serialized, credentials)) {
    console.error("Relatório descartado porque continha material de credencial.");
    process.exitCode = 1;
    return;
  }
  console.log(serialized);
}

main().catch((error: unknown) => {
  const credentials = readOmieEnvCredentials(process.env);
  const raw = error instanceof Error ? error.message : "Falha no smoke test de leitura do Omie.";
  const message = credentials ? redactSecrets(raw, [credentials.appKey, credentials.appSecret]) : raw;
  console.error(message);
  process.exitCode = 1;
});
