import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import Swal from 'sweetalert2';

import { FacturasComponent, descripcionFactura } from './facturas.component';

describe('FacturasComponent', () => {
  let component: FacturasComponent;
  let fixture: ComponentFixture<FacturasComponent>;
  let http: HttpTestingController;

  const crear = (rol: string | null) => {
    if (rol) sessionStorage.setItem('user_rol', rol); else sessionStorage.removeItem('user_rol');
    fixture = TestBed.createComponent(FacturasComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FacturasComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    })
    .compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => sessionStorage.removeItem('user_rol'));

  it('should create', () => {
    crear(null);
    expect(component).toBeTruthy();
  });

  it('el cliente consulta si la pasarela está activa; si responde false, queda apagada', () => {
    crear('adminInvoices');
    http.expectOne(r => r.url.endsWith('/pagos/configuracion')).flush({ pasarelaActiva: false, proveedor: null });
    expect(component.pasarelaActiva).toBeFalse();
  });

  it('si la consulta falla, la pasarela queda apagada (solo "Reportar pago")', () => {
    crear('adminInvoices');
    http.expectOne(r => r.url.endsWith('/pagos/configuracion')).flush('x', { status: 500, statusText: 'Error' });
    expect(component.pasarelaActiva).toBeFalse();
  });

  it('desde la bandeja de Contratos llega filtrada por ese contrato', () => {
    TestBed.inject(ActivatedRoute).snapshot = { queryParamMap: convertToParamMap({ contrato: 'DC00002' }) } as any;
    crear('adminFactonet');
    http.expectOne(r => r.url.endsWith('/invoices')).flush([
      { id: 1, numero: 'DF1', cliente: 'A', total: 1, contratoCode: 'DC00001' }, { id: 2, numero: 'DF2', cliente: 'B', total: 1, contratoCode: 'DC00002' },
    ]);
    expect(component.showFilters).toBeTrue();
    expect(component.filteredFacturas.map(f => f.numero)).toEqual(['DF2']);
  });

  it('el administrador no consulta la pasarela', () => {
    crear('adminFactonet');
    http.expectNone(r => r.url.endsWith('/pagos/configuracion'));
  });

  it('con la pasarela apagada, "Pagar en línea" se ve como Próximamente y solo queda reportar', async () => {
    crear('adminInvoices');
    const reporte = spyOn(component, 'payInvoice');
    const enLinea = spyOn(component as any, 'irAPagarEnLinea');
    const dialogo = spyOn(Swal, 'fire').and.returnValue(Promise.resolve({ isConfirmed: true } as any));
    component.pasarelaActiva = false;
    component.pagarFactura({ id: 1, numero: 'DF1', total: 100 } as any);
    expect((dialogo.calls.mostRecent().args[0] as any).confirmButtonText).toContain('Próximamente');
    await Promise.resolve();
    expect(enLinea).not.toHaveBeenCalled();
    expect(reporte).not.toHaveBeenCalled();
  });

  it('solo los parámetros numéricos salen como columnas (no la numeración ni el IVA del plan)', () => {
    component.facturas = [{
      id: 1, numero: 'CC00001', cliente: 'X', total: 100, estado: 'Issued', iva: 19, global_discount: null,
      numeracion: { kind: 'INTERNA' }, tratamientoIva: 'GRAVADO', notaIva: null, otroTexto: 'algo',
    } as any];
    (component as any).detectDynamicColumns();
    expect(component.dynamicColumns).toEqual(['iva', 'global_discount']);
  });

  describe('tabla', () => {
    const facturas: any[] = [
      { id: 1, numero: 'DF00101', cliente: 'Panadería La Espiga', estado: 'In arrears', fechaEmision: '2026-09-03', total: 89000, iva: 16910, global_discount: 1000, operationTypes: { iva: 'add', global_discount: 'subtract' } },
      { id: 2, numero: 'DF00102', cliente: 'Ferretería El Tornillo', estado: 'Paid', fechaEmision: '2026-10-03', total: 50000 },
    ];
    beforeEach(() => {
      crear('adminFactonet');
      component.facturas = facturas;
      component.dynamicColumns = ['iva', 'global_discount'];
    });

    it('el TOTAL suma y resta los conceptos según su operación', () => {
      expect(component.calculateFinalTotal(facturas[0])).toBe(89000 + 16910 - 1000);
      expect(component.calculateFinalTotal(facturas[1])).toBe(50000);
    });

    it('filtra por estado, número, cliente y rango de fechas', () => {
      component.filters = { status: 'Paid', number: '', contract: '', client: '', dateFrom: '', dateTo: '' };
      component.applyFilters();
      expect(component.filteredFacturas.map(f => f.id)).toEqual([2]);

      component.filters = { status: '', number: '0101', contract: '', client: '', dateFrom: '', dateTo: '' };
      component.applyFilters();
      expect(component.filteredFacturas.map(f => f.id)).toEqual([1]);

      component.filters = { status: '', number: '', contract: '', client: 'tornillo', dateFrom: '', dateTo: '' };
      component.applyFilters();
      expect(component.filteredFacturas.map(f => f.id)).toEqual([2]);

      component.filters = { status: '', number: '', contract: '', client: '', dateFrom: '2026-10-01', dateTo: '2026-10-31' };
      component.applyFilters();
      expect(component.filteredFacturas.map(f => f.id)).toEqual([2]);

      component.clearFilters();
      expect(component.filteredFacturas.length).toBe(2);
    });
  });

  it('el aviso de pagos rechazados escapa el motivo (no ejecuta HTML)', () => {
    crear('adminInvoices');
    const dialogo = spyOn(Swal, 'fire').and.returnValue(Promise.resolve({} as any));
    component.facturas = [{ id: 1, numero: 'DF1', estado: 'Issued', rejectionReason: '<img src=x onerror=alert(1)>' } as any];
    (component as any).checkRejectedPayments();
    const html = (dialogo.calls.mostRecent().args[0] as any).html as string;
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x');
  });

  it('con la pasarela activa, pagar deja elegir entre pagar en línea y reportar', async () => {
    crear('adminInvoices');
    const dialogo = spyOn(Swal, 'fire').and.returnValue(Promise.resolve({ isConfirmed: false, isDenied: true } as any));
    const reporte = spyOn(component, 'payInvoice');
    component.pasarelaActiva = true;
    component.pagarFactura({ id: 1, numero: 'DF1', total: 100 } as any);
    expect((dialogo.calls.mostRecent().args[0] as any).confirmButtonText).toBe('Pagar en línea');
    await Promise.resolve();
    expect(reporte).toHaveBeenCalled();
  });
});

describe('descripcionFactura (detalle del PDF)', () => {
  it('nombra el plan de cada factura y la cuota que cobra', () => {
    expect(descripcionFactura({ paquete: 'CN-01 PRO', concepto: null })).toBe('Servicios de software - Paquete CN-01 PRO');
    expect(descripcionFactura({ paquete: 'INOUT ON-PREMISE', concepto: 'Anticipo del contrato (50 %)' })).toBe('Anticipo del contrato (50 %) - INOUT ON-PREMISE');
    expect(descripcionFactura({})).toBe('Servicios de software');
  });
});
