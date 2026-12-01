import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { SetupComponent } from './setup.component';
import { InvoiceNumbering, InvoiceNumberingService } from '../../shared/services/factonet/invoice-numbering.service';

const interna: InvoiceNumbering = {
  id: 'n1', kind: 'INTERNA', prefix: 'CC', rangeFrom: 1, rangeTo: 99999, nextNumber: 3, digitLength: 5,
  resolutionNumber: null, resolutionDate: null, validFrom: null, validTo: null, notes: null, active: true,
  createdAt: '2026-11-29', used: true, remaining: 99997, nextCode: 'CC00003', blocked: null,
};

describe('SetupComponent', () => {
  let component: SetupComponent;
  let fixture: ComponentFixture<SetupComponent>;
  let api: jasmine.SpyObj<InvoiceNumberingService>;

  beforeEach(async () => {
    api = jasmine.createSpyObj('InvoiceNumberingService', ['list', 'create', 'activate', 'deactivate', 'remove']);
    api.list.and.returnValue(of([interna]));
    await TestBed.configureTestingModule({
      imports: [SetupComponent],
      providers: [
        { provide: InvoiceNumberingService, useValue: api },
        provideRouter([]),
        // Periodos y Parámetros (pestañas embebidas) usan sus propios servicios HTTP
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SetupComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('abre en Periodos y tiene las tres pestañas', () => {
    expect(component.tab).toBe('periodos');
    const tabs = Array.from(fixture.nativeElement.querySelectorAll('.cfg-tabs button')).map((b: any) => b.textContent.trim());
    expect(tabs).toEqual(['Periodos', 'Parámetros de facturas', 'Numeración de facturas']);
    expect(fixture.nativeElement.querySelector('app-parametros-globales')).toBeTruthy();
  });

  it('muestra la numeración en uso y su próximo número', () => {
    component.tab = 'numeracion';
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(component.active?.id).toBe('n1');
    expect(text).toContain('Interna · cuenta de cobro');
    expect(text).toContain('CC00003');
  });

  it('la vista previa usa prefijo, ceros y número inicial', () => {
    component.form = { kind: 'INTERNA', prefix: 'cc', rangeFrom: 1, rangeTo: 10, digitLength: 5 };
    expect(component.preview).toBe('CC00001');
    component.form = { kind: 'DIAN', prefix: 'FE', rangeFrom: 1, rangeTo: 10, nextNumber: 7, digitLength: 0 };
    expect(component.preview).toBe('FE7');
  });

  it('una interna no manda datos de resolución', () => {
    api.create.and.returnValue(of(interna));
    component.form = { kind: 'INTERNA', prefix: 'cc', rangeFrom: 1, rangeTo: 10, digitLength: 5, resolutionNumber: 'x', notes: ' ' };
    component.save();
    const body = api.create.calls.mostRecent().args[0];
    expect(body.prefix).toBe('CC');
    expect(body.resolutionNumber).toBeUndefined();
    expect(body.notes).toBeUndefined();
  });

  it('muestra el mensaje de error de Authoriza', () => {
    api.create.and.returnValue(throwError(() => ({ error: { message: 'Ya existe una factura CC00001.' } })));
    component.save();
    expect(component.error).toBe('Ya existe una factura CC00001.');
    expect(component.busy).toBeFalse();
  });
});
