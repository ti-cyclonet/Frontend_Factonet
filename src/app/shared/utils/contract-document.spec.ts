import { contractPdfBase64, getContractBodyText, numberToWords, paymentLabel } from './contract-document';

const contrato: any = {
  id: 'c-1', code: 'CT-9', value: 1020000, mode: 'MONTHLY', payday: 5, startDate: '2026-11-10', endDate: '2027-11-10',
  package: { name: 'KIRI PLUS', description: 'Kiri PLUS', targetApplication: 'Kiri' },
  user: { strUserName: 'dueno@tienda.co', basicData: { documentNumber: '900123456', documentType: { description: 'NIT' }, legalEntityData: { businessName: 'Tienda Demo SAS', contactName: 'Ana' } } },
};

describe('contract-document (PDF del contrato compartido)', () => {
  it('arma el texto con el cliente, el valor mensual en letras y la exclusión de IVA', () => {
    const t = getContractBodyText(contrato);
    expect(t).toContain('Tienda Demo SAS');
    expect(t).toContain('$85.000');
    expect(t).toContain('numeral 21 del artículo 476');
    expect(numberToWords(85000).toLowerCase()).toContain('ochenta');
  });

  it('nombra la aplicación contratada y es acceso al servicio, no licencia ni arriendo', () => {
    const t = getContractBodyText(contrato);
    expect(t).toContain('Software Kiri');
    expect(t).not.toContain('InOut');
    expect(t).toContain('DERECHO DE ACCESO AL SERVICIO');
    expect(t).not.toContain('LICENCIA DE USO (ARRIENDO)');
    expect(getContractBodyText({ ...contrato, package: { ...contrato.package, targetApplication: null } })).toContain('Software CycloNet');
  });

  it('mes a mes: conserva la cláusula de pago de siempre', () => {
    const t = getContractBodyText(contrato);
    expect(t).toContain('($85.000.oo) mensuales, pagaderos los días 5 de cada mes, durante la vigencia del presente contrato. 11.2.');
    expect(t).toContain('Primera notificación: El día 5 (fecha de pago), se enviará');
    expect(t).toContain('no exime al CONTRATANTE del pago de las mensualidades causadas durante');
  });

  it('con plan de pagos: el contrato que se firma dice el total y cada cuota con su fecha', () => {
    const conPlan = { ...contrato, value: '2400000.00', mode: 'ANNUAL', payday: null, paymentPlan: { type: 'ADVANCE', installments: [
      { number: 1, dueDate: '2027-01-01', amount: 1200000 }, { number: 2, dueDate: '2027-02-01', amount: 1200000 }] } };
    const t = getContractBodyText(conPlan);
    expect(t).toContain('la suma total de dos millones cuatrocientos mil pesos ($2.400.000.oo), en 2 pagos: Anticipo: $1.200.000, el 1 de enero de 2027; Saldo 1: $1.200.000, el 1 de febrero de 2027. 11.2.');
    expect(t).not.toContain('mensuales');
    expect(paymentLabel(conPlan)).toBe('Anticipo y 1 pago');
    const unico = { ...conPlan, paymentPlan: { type: 'FULL', installments: [{ number: 1, dueDate: '2027-01-01', amount: 2400000 }] } } as any;
    expect(getContractBodyText(unico)).toContain('en un solo pago, el 1 de enero de 2027. 11.2.');
    expect(paymentLabel(unico)).toBe('Pago único');
  });

  it('anual y semestral ya no dicen "mensuales"', () => {
    expect(getContractBodyText({ ...contrato, mode: 'ANNUAL' })).toContain('($1.020.000.oo) anuales');
    expect(getContractBodyText({ ...contrato, mode: 'SEMIANNUAL' })).toContain('($510.000.oo) semestrales');
  });

  it('genera un PDF válido en base64', () => {
    const b64 = contractPdfBase64(contrato);
    expect(atob(b64).startsWith('%PDF')).toBeTrue();
  });
});
