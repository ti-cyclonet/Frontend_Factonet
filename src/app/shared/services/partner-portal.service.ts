import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface PartnerInstallment { number: number; period: string; amount: number; status: string; requiresFirstPayment: boolean }
export interface PartnerClient {
  client: string; plan: string | null; since: string; status: string; statusReason: string | null;
  commissionTotal: number | null; payoutMode: 'UPFRONT' | 'MONTHLY' | null; endsOn: string | null;
  installments: PartnerInstallment[];
}
export interface PartnerLiquidation {
  period: string; grossAmount: number; retentionPercent: number; retentionAmount: number; netAmount: number;
  status: 'PENDING' | 'PAID'; paidAt: string | null; paymentReference: string | null;
}
export interface PartnerStatement {
  partner: { code: string; name: string };
  totals: { commission: number; scheduled: number; accrued: number; paid: number; paidNet: number };
  clients: PartnerClient[];
  liquidations: PartnerLiquidation[];
}

/** Portal del socio comercial: su estado de cuenta (FactoNet → Authoriza). */
@Injectable({ providedIn: 'root' })
export class PartnerPortalService {
  constructor(private http: HttpClient) {}

  statement(): Observable<PartnerStatement> {
    const token = sessionStorage.getItem('authToken') || sessionStorage.getItem('token') || localStorage.getItem('authToken');
    return this.http.get<PartnerStatement>(`${environment.BASE_URL_FACTONET}/partners/me`, {
      headers: new HttpHeaders({ Authorization: `Bearer ${token}` }),
    });
  }
}
