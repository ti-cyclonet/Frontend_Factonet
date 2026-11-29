import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';

export type NumberingKind = 'INTERNA' | 'DIAN';

/** Foto de la numeración guardada en cada factura (ver Factura.numeracion). */
export interface NumberingSnapshot {
  id: string;
  kind: NumberingKind;
  prefix: string;
  rangeFrom: number;
  rangeTo: number;
  resolutionNumber: string | null;
  resolutionDate: string | null;
  validFrom: string | null;
  validTo: string | null;
}

export interface InvoiceNumbering extends NumberingSnapshot {
  nextNumber: number;
  digitLength: number;
  notes: string | null;
  active: boolean;
  createdAt: string;
  // Calculados por Authoriza
  used: boolean;
  remaining: number;
  nextCode: string | null;
  /** Por qué no puede emitir hoy (rango agotado, resolución vencida), o null. */
  blocked: string | null;
}

export interface NewInvoiceNumbering {
  kind: NumberingKind;
  prefix: string;
  rangeFrom: number;
  rangeTo: number;
  nextNumber?: number;
  digitLength: number;
  resolutionNumber?: string;
  resolutionDate?: string;
  validFrom?: string;
  validTo?: string;
  notes?: string;
  activate?: boolean;
}

@Injectable({ providedIn: 'root' })
export class InvoiceNumberingService {
  private http = inject(HttpClient);
  private url = `${environment.BASE_URL_FACTONET}/invoice-numberings`;

  private headers(): HttpHeaders {
    return new HttpHeaders({ Authorization: `Bearer ${localStorage.getItem('authToken')}` });
  }

  list(): Observable<InvoiceNumbering[]> {
    return this.http.get<InvoiceNumbering[]>(this.url, { headers: this.headers() });
  }

  create(body: NewInvoiceNumbering): Observable<InvoiceNumbering> {
    return this.http.post<InvoiceNumbering>(this.url, body, { headers: this.headers() });
  }

  activate(id: string): Observable<InvoiceNumbering> {
    return this.http.post<InvoiceNumbering>(`${this.url}/${id}/activate`, {}, { headers: this.headers() });
  }

  deactivate(id: string): Observable<InvoiceNumbering> {
    return this.http.post<InvoiceNumbering>(`${this.url}/${id}/deactivate`, {}, { headers: this.headers() });
  }

  remove(id: string): Observable<unknown> {
    return this.http.delete(`${this.url}/${id}`, { headers: this.headers() });
  }
}
