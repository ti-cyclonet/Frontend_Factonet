import { collectionNovelties } from './collections.service';

const cobro = (number: number, daysToDue: number | null, x: any = {}) => ({ id: String(number), number, daysToDue, customerName: 'Ana', totalDue: 1000, interest: 0, ...x }) as any;

describe('Novedades de Cobranza', () => {
  it('avisa lo vencido y lo que vence en 3 días o menos, el más atrasado primero', () => {
    const r = collectionNovelties([cobro(1, 3), cobro(2, -1), cobro(3, 4), cobro(4, -20, { interest: 50 }), cobro(5, 0), cobro(6, null)]);
    expect(r.map((n) => [n.receivable!.number, n.urgent, n.detail])).toEqual([
      [4, true, 'Venció hace 20 días, con mora'], [2, true, 'Venció hace 1 día'], [5, false, 'Vence hoy'], [1, false, 'Vence en 3 días'],
    ]);
  });

  it('cupo del plan desde el 80 %; sin límite no avisa', () => {
    const plan = (customers: number, max: number | null) => ({ active: true, packageName: 'INICIA', limits: { customers: max, charges: null }, usage: { customers, charges: 999 } });
    expect(collectionNovelties([], plan(15, 20))).toEqual([]);
    expect(collectionNovelties([], plan(16, 20)).map((n) => [n.type, n.urgent])).toEqual([['CUPO', false]]);
    expect(collectionNovelties([], plan(20, 20))[0].urgent).toBeTrue();
    expect(collectionNovelties([], plan(500, null))).toEqual([]);
  });
});
