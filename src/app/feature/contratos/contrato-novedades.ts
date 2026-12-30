import { Contract, ContractNovelty, ContractNoveltyType } from '../../shared/model/contract.model';

/** En este orden salen los botones de filtro: primero lo más grave. Mismos textos que en Authoriza. */
const FILTROS: [ContractNoveltyType, string][] = [
  ['SUSPENDED', 'Suspendidos'],
  ['OVERDUE', 'En mora'],
  ['EXPIRED', 'Vencidos'],
  ['PAYMENT_REVIEW', 'Pago por verificar'],
  ['EXPIRING', 'Vencen en 30 días'],
  ['ISSUE_PENDING', 'Por emitir'],
  ['CYCLONET_SIGNATURE', 'Falta firma de CycloNet'],
  ['CLIENT_SIGNATURE', 'Falta firma del cliente'],
];

export interface FiltroNovedad {
  type: ContractNoveltyType;
  label: string;
  count: number;
  grave: boolean;
}

/** Un filtro por cada novedad presente en los contratos, con cuántos la tienen. */
export function filtrosDeNovedad(contratos: Contract[]): FiltroNovedad[] {
  return FILTROS.map(([type, label]) => {
    const con = contratos.filter((c) => c.novelties?.some((n) => n.type === type));
    return { type, label, count: con.length, grave: con.some((c) => c.novelties!.some((n) => n.type === type && n.severity === 'high')) };
  }).filter((f) => f.count > 0);
}

/** Texto de la novedad en la fila: «En mora hace 12 días · $ 85.000». */
export function textoNovedad(n: ContractNovelty): string {
  const days = n.days ?? 0;
  const count = n.count ?? 0;
  const dias = `${days} ${days === 1 ? 'día' : 'días'}`;
  const valor = n.amount ? ` · $\u00a0${n.amount.toLocaleString('es-CO')}` : '';
  switch (n.type) {
    case 'SUSPENDED': return 'Servicio suspendido';
    case 'OVERDUE': return `${count > 1 ? `${count} facturas en mora` : 'En mora'} hace ${dias}${valor}`;
    case 'EXPIRED': return `Venció hace ${dias} y sigue activo`;
    case 'PAYMENT_REVIEW': return `${count > 1 ? `${count} pagos` : 'Pago'} por verificar${valor}`;
    case 'EXPIRING': return days === 0 ? 'Vence hoy' : `Vence en ${dias}`;
    case 'ISSUE_PENDING': return 'Falta emitirlo';
    default: return FILTROS.find(([type]) => type === n.type)?.[1] ?? '';
  }
}

/** 0: algo grave · 1: algo por hacer · 2: al día. */
export function nivelNovedad(c: Contract): number {
  const list = c.novelties || [];
  return list.some((n) => n.severity === 'high') ? 0 : list.length ? 1 : 2;
}

/** Con novedades primero; dentro de cada grupo se conserva el orden que traía la lista. */
export function novedadesPrimero(contratos: Contract[]): Contract[] {
  return [...contratos].sort((a, b) => nivelNovedad(a) - nivelNovedad(b));
}
