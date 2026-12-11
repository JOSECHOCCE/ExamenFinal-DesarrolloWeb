import { inject, Injectable } from '@angular/core';
import { HttpInterceptorFn } from '@angular/common/http';

@Injectable({ providedIn: 'root' })
export class AuthService {
  token = sessionStorage.getItem('farmastock-token') || 'lab-admin-local';
  get isAdmin(): boolean { return this.token !== 'lab-operator-local'; }
  setToken(value: string): void { this.token = value.trim(); sessionStorage.setItem('farmastock-token', this.token); }
}
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  return next(request.url.startsWith('/api/') ? request.clone({ setHeaders: { Authorization: `Bearer ${auth.token}` } }) : request);
};
