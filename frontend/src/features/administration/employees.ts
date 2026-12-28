import type { ConfigurationWarning } from '@/components/ui/ConfigurationWarnings';
export interface Employee {
  id: number;
  employeeNumber: string;
  firstName: string;
  lastName: string;
  email: string | null;
  hiredOn: string;
  leftOn: string | null;
  departments: string | null;
  version: string;
  positionWarnings: string[];
  organizationLevel: string;
  leadingGroups: string | null;
}
export interface EmployeePage {
  items: Employee[];
  total: number;
  page: number;
  pageSize: number;
  attention: {
    total: number;
    missingPosition: number;
    inactivePosition: number;
    retiredPosition: number;
    inactiveDepartment: number;
    pendingAccess: number;
  };
  configurationWarnings: ConfigurationWarning[];
}
export interface Options {
  departments: { id: number; name: string }[];
  contractTypes: { id: number; name: string }[];
  positions: { id: number; departmentId: number; name: string }[];
}
export interface Profile {
  employmentPeriods: { id: number; validFrom: string; validTo: string | null }[];
  employee: Employee;
  assignments: {
    accessApproved: boolean;
    accessSource: string;
    id: number;
    departmentId: number;
    positionId: number | null;
    department: string;
    positionTitle: string | null;
    validFrom: string;
    validTo: string | null;
  }[];
  contracts: {
    id: number;
    contractTypeId: number;
    number: string;
    type: string;
    validFrom: string;
    validTo: string | null;
    weeklyHours: number | null;
    rates: {
      amount: number;
      currency: string;
      rateBasis: string;
      amountBasis: string;
      validFrom: string;
      validTo: string | null;
      monthlyAmount: number | null;
      monthlyEstimated: boolean;
    }[];
  }[];
  compensationVisible: boolean;
  createdAccount: { username: string; oneTimePassword: string | null } | null;
}
/**
 * Formatuję datę kalendarzową pracownika, przyjmując lokalne południe dla podanej daty.
 * @param value wartość wejściowa do sprawdzenia lub przekształcenia
 * @returns data w polskim formacie albo Brak danych dla null lub pustego tekstu
 */
export function date(value: string | null) {
  return value
    ? new Intl.DateTimeFormat('pl-PL').format(new Date(`${value}T12:00:00`))
    : 'Brak danych';
}

export const positionWarningLabels: Record<string, string> = {
  PENDING_ACCESS: 'Prawa stanowiska oczekują na zatwierdzenie przez szefa działu',
  NO_POSITION: 'Brak stanowiska',
  INACTIVE_POSITION: 'Stanowisko dezaktywowane - nie nadaje uprawnień',
  RETIRED_POSITION: 'Stanowisko wycofane z nowych przypisań - zachowuje uprawnienia',
  INACTIVE_DEPARTMENT: 'Dział jest nieaktywny',
};
