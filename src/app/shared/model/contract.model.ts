/** Plan de pagos pactado (Authoriza): cuotas que suman el valor del contrato. */
export interface PaymentPlan {
  type: 'FULL' | 'ADVANCE' | 'INSTALLMENTS' | 'CUSTOM';
  installments: { number?: number; dueDate: string; amount: number }[];
}

export type ContractNoveltyType =
  | 'SUSPENDED' | 'OVERDUE' | 'EXPIRED' | 'PAYMENT_REVIEW' | 'EXPIRING' | 'ISSUE_PENDING' | 'CYCLONET_SIGNATURE' | 'CLIENT_SIGNATURE';

/** Algo del contrato que pide atención (lo calcula Authoriza). */
export interface ContractNovelty {
  type: ContractNoveltyType;
  severity: 'high' | 'medium';
  days?: number;
  count?: number;
  amount?: number;
}

export interface Contract {
  id: string;
  code: string;
  value: string;
  mode: string;
  payday: number | null;
  paymentPlan?: PaymentPlan | null;
  startDate: string;
  endDate: string;
  status: string;
  pdfUrl?: string;
  issuedAt?: string;
  signedAt?: string;
  clientSignedAt?: string;
  clientSignedBy?: string;
  clientSignedIp?: string;
  adminSignedAt?: string;
  adminSignedBy?: string;
  adminSignedIp?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  /** Solo llega al administrador. */
  novelties?: ContractNovelty[];
  user: ContractUser;
  package: ContractPackage;
}

export interface ContractUser {
  id: string;
  strUserName: string;
  code: string;
  strPassword: string;
  mustChangePassword: boolean;
  lastPasswordChange: string;
  strStatus: string;
  dtmCreateDate: string;
  dtmLatestUpdateDate: string;
  deletedAt: string | null;
  dependentOnId: string | null;
  basicData: BasicData;
}

export interface BasicData {
  id: string;
  strPersonType: 'J' | 'N';
  strStatus: string;
  documentTypeId?: string;
  documentNumber?: string;
  documentType?: {
    id: string;
    description: string;
    documentType: string;
  };
  naturalPersonData?: NaturalPersonData;
  legalEntityData?: LegalEntityData;
}

export interface NaturalPersonData {
  id: string;
  firstName: string;
  secondName?: string;
  firstSurname: string;
  secondSurname?: string;
  birthDate: string;
  maritalStatus: string;
  sex: string;
}

export interface LegalEntityData {
  id: string;
  businessName: string;
  webSite?: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
}

export interface ContractPackage {
  id: string;
  code: string;
  name: string;
  description: string;
  isBillable?: boolean;
  /** Aplicación del paquete en Authoriza (Inout, Kiri, Shotra, FactoNet…). */
  targetApplication?: string | null;
  configurations?: PackageConfiguration[];
}

export interface PackageConfiguration {
  id: string;
  price: number;
  totalAccount: number;
  rolId: string;
  packageId: string;
  rol: {
    id: string;
    code: string;
    strName: string;
    strDescription1: string;
    strDescription2: string;
  };
}