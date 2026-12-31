/**
 * Roles de FactoNet:
 * - adminFactonet: personal de CycloNet (todo, y la contabilidad de CycloNet).
 * - adminInvoices: cliente de CycloNet (sus facturas y contratos).
 * - empresaFactonet: empresa que contrata FactoNet (su contabilidad) y, como
 *   cliente de CycloNet, sus facturas y contratos.
 * - contadorFactonet: contador invitado por la empresa (solo su contabilidad).
 * - socioComercial: socio que trae clientes con su código (solo sus comisiones).
 */
export const PARTNER_ROLE = 'socioComercial';
export const CLIENT_ROLES = ['adminInvoices', 'empresaFactonet'];
export const ACCOUNTING_ROLES = ['adminFactonet', 'empresaFactonet', 'contadorFactonet'];

/** Cobranza a sus propios clientes: la empresa y su contador (CycloNet cobra con las facturas de Authoriza). */
export const isCollectionsRole = (rol: string | null | undefined) => ['empresaFactonet', 'contadorFactonet'].includes(String(rol || ''));

/** Frente a CycloNet es cliente: ve y paga sus propias facturas. */
export const isClientRole = (rol: string | null | undefined) => CLIENT_ROLES.includes(String(rol || ''));
export const isAccountingRole = (rol: string | null | undefined) => ACCOUNTING_ROLES.includes(String(rol || ''));
