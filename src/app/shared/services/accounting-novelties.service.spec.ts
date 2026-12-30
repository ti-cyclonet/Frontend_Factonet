import { NoveltySources, accountingNovelties } from './accounting-novelties.service';

const base: NoveltySources = { today: '2026-12-30', inbox: [], drafts: [], past: [], periods: [] };
const doc = (x: any) => ({ id: '1', status: 'PENDIENTE', kind: 'Invoice', number: 'FE-1', supplierName: 'AWS', payable: '119000', dueDate: null, ...x });
const de = (s: Partial<NoveltySources>) => accountingNovelties({ ...base, ...s });

describe('Novedades de Contabilidad', () => {
  it('sin nada pendiente no hay novedades', () => expect(de({})).toEqual([]));

  it('factura por aprobar: urgente solo si ya venció', () => {
    const [n] = de({ inbox: [doc({ dueDate: '2026-12-27' })] });
    expect([n.urgent, n.detail, n.amount]).toEqual([true, 'Por aprobar y venció hace 3 días', 119000]);
    expect(de({ inbox: [doc({ dueDate: '2026-12-31' })] })[0]).toEqual(jasmine.objectContaining({ urgent: false, detail: 'Por aprobar, vence en 1 día' }));
  });

  it('avisa los documentos con problemas y no los ya resueltos', () => {
    const r = de({ inbox: ['SIN_XML', 'ERROR', 'AVISO', 'DUPLICADA', 'DESCARTADA', 'CONTABILIZADA'].map((status, i) => doc({ id: String(i), status })) });
    expect(r.map((n) => n.type)).toEqual(['CON_PROBLEMA', 'CON_PROBLEMA', 'CON_PROBLEMA']);
  });

  it('meses terminados con movimientos y sin cerrar; el mes en curso no', () => {
    const past = [{ date: '2026-10-05' }, { date: '2026-11-02' }, { date: '2026-11-20' }, { date: '2026-09-01' }, { date: '2026-12-02' }];
    const r = de({ past, periods: [{ month: '2026-09', status: 'CERRADO' }, { month: '2026-10', status: 'ABIERTO' }] });
    expect(r.map((n) => [n.month, n.urgent])).toEqual([['2026-10', true], ['2026-11', false]]);
  });

  it('cupo del plan desde el 80 %; urgente al llegar al tope', () => {
    const plan = (vouchers: number) => ({ active: true, packageName: 'BASE', limits: { vouchers: 100, received: null }, usage: { vouchers, received: 900 }, features: {} });
    expect(de({ plan: plan(79) })).toEqual([]);
    expect(de({ plan: plan(80) }).map((n) => n.urgent)).toEqual([false]);
    expect(de({ plan: plan(100) }).map((n) => n.urgent)).toEqual([true]);
  });

  it('lo urgente sale primero', () => {
    const r = de({ drafts: [{ id: 'v', type: 'CE', number: 7, date: '2026-12-11', description: 'AWS', total: 1 } as any], inbox: [doc({ dueDate: '2026-12-01' })] });
    expect(de({ drafts: r.filter((n) => n.voucher).map((n) => n.voucher!) }).length).toBe(1);
    expect(r[0].type).toBe('POR_APROBAR');
    expect(r[1].title).toBe('Egreso 7');
  });
});
