/**
 * 403 esperado de módulo não licenciado não é incidente de auditoria.
 * Negação de organização ou de papel continua registrada.
 */
export function shouldRecordAccessDenial(reason: string): boolean {
  return reason !== "capability_not_entitled";
}
