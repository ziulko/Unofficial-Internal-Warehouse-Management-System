import { api } from '@/lib/api';

export interface SessionUser {
 canReadBackups:boolean; canAccessMaintenance:boolean;
 organizationLevel:string;
  id: number; username: string; displayName: string; role: 'ADMIN' | 'OWNER' | 'USER';
  canCreateEmployees:boolean; canViewEmployees: boolean; canManageEmployees: boolean; canReadCompensation: boolean; canManageCompensation: boolean;
  employeeId: number | null; mustChangePassword: boolean; canResetPasswords: boolean; canCreateAccounts: boolean; canReadAccountHistory: boolean; canManageAccess: boolean;
}
export async function login(username: string, password: string) {
  const csrf = await api<{ headerName: string; token: string }>('/auth/csrf');
  await api<void>('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', [csrf.headerName]: csrf.token }, body: new URLSearchParams({ username: username.trim(), password }) });
  return api<SessionUser>('/auth/me');
}
