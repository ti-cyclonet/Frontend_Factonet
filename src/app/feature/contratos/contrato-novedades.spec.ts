import { TestBed } from '@angular/core/testing';
import { Contract, ContractNovelty } from '../../shared/model/contract.model';
import { accionesDe, clienteDe } from './contrato-novedades';
import { ContratosNovedadesComponent } from './contratos-novedades.component';

const contrato = (id: string, novelties: ContractNovelty[] = []): Contract =>
  ({ id, code: id, novelties, user: { strUserName: `${id}@x.co` }, package: { name: 'PLUS' } } as unknown as Contract);
const mora: ContractNovelty = { type: 'OVERDUE', severity: 'high', count: 1, days: 3, amount: 85000 };
const tipos = (n: ContractNovelty[], firma = true) => accionesDe(contrato('A', n), firma).map((a) => a.texto);

describe('Contratos con novedades', () => {
  it('cada novedad ofrece la acción que la resuelve', () => {
    expect(tipos([mora])).toEqual(['Ver facturas', 'Ver contrato']);
    expect(tipos([mora, { type: 'PAYMENT_REVIEW', severity: 'medium' }])).toEqual(['Revisar pago', 'Ver contrato']);
    expect(tipos([{ type: 'ISSUE_PENDING', severity: 'medium' }])).toEqual(['Emitir contrato', 'Ver contrato']);
    expect(tipos([{ type: 'EXPIRING', severity: 'medium', days: 5 }])).toEqual(['Ver contrato']);
  });

  it('solo el firmante autorizado ve «Firmar»', () => {
    const firma: ContractNovelty[] = [{ type: 'CYCLONET_SIGNATURE', severity: 'medium' }];
    expect(tipos(firma)).toEqual(['Firmar', 'Ver contrato']);
    expect(tipos(firma, false)).toEqual(['Ver contrato']);
  });

  it('el nombre es la empresa o la persona; si faltan, el usuario', () => {
    const c = contrato('A');
    expect(clienteDe(c)).toBe('A@x.co');
    c.user.basicData = { naturalPersonData: { firstName: 'Ana', firstSurname: 'Ruiz' } } as any;
    expect(clienteDe(c)).toBe('Ana Ruiz');
  });

  describe('bandeja', () => {
    const crear = (contratos: Contract[], filtro: any = '') => {
      const f = TestBed.createComponent(ContratosNovedadesComponent);
      f.componentRef.setInput('contratos', contratos);
      f.componentRef.setInput('filtro', filtro);
      f.detectChanges();
      return f;
    };
    const codigos = (f: any) => [...f.nativeElement.querySelectorAll('.fp-numero')].map((e: any) => e.textContent);

    it('muestra solo los que tienen novedades, lo grave primero', () => {
      const f = crear([contrato('AL-DIA'), contrato('VENCE', [{ type: 'EXPIRING', severity: 'medium', days: 5 }]), contrato('MORA', [mora])]);
      expect(codigos(f)).toEqual(['MORA', 'VENCE']);
    });

    it('respeta el filtro elegido', () => {
      const f = crear([contrato('VENCE', [{ type: 'EXPIRING', severity: 'medium', days: 5 }]), contrato('MORA', [mora])], 'EXPIRING');
      expect(codigos(f)).toEqual(['VENCE']);
    });

    it('sin novedades lo dice', () => {
      expect(crear([contrato('AL-DIA')]).nativeElement.textContent).toContain('No hay contratos con novedades');
    });

    it('el botón avisa qué hacer y con qué contrato', () => {
      const f = crear([contrato('MORA', [mora])]);
      const emitido: any[] = [];
      f.componentInstance.accion.subscribe((e) => emitido.push(e));
      f.nativeElement.querySelector('.fp-btn').click();
      expect(emitido.map((e) => [e.tipo, e.contrato.id])).toEqual([['facturas', 'MORA']]);
    });
  });
});
