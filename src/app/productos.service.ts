import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { catchError, map, Observable, throwError } from 'rxjs';
import { Movement, Product, ProductInput } from '../../packages/shared/index.js';
export type { Movement, Product, ProductInput } from '../../packages/shared/index.js';

export interface Supplier { id: string; nombre: string; contacto: string; }
export interface InventoryReport { productos: number; criticos: number; unidades: number; valorCosto: number; valorVenta: number; }
export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly errors: Record<string, string> = {}) { super(message); }
}
export function handleApiError(error: HttpErrorResponse): Observable<never> {
  return throwError(() => new ApiError(error.error?.message || (error.status === 0 ? 'No se pudo conectar con el servidor. Verifique que la API esté iniciada.' : 'No se pudo completar la operación. Intente nuevamente.'), error.status, error.error?.errors || {}));
}

@Injectable({ providedIn: 'root' })
export class ProductosService {
  private readonly http = inject(HttpClient);

  buscarProductos(termino: string, categoria: string, soloCriticos: boolean): Observable<Product[]> {
    const params = new HttpParams().set('termino', termino).set('categoria', categoria).set('soloCriticos', String(soloCriticos));
    return this.http.get<Product[]>('/api/products', { params }).pipe(catchError(handleApiError));
  }
  verificarSku(sku: string): Observable<boolean> {
    return this.http.get<{ exists: boolean }>(`/api/products/sku/${encodeURIComponent(sku)}`).pipe(map(result => result.exists), catchError(handleApiError));
  }
  crearProducto(data: ProductInput): Observable<Product> {
    return this.http.post<Product>('/api/products', data).pipe(catchError(handleApiError));
  }
  actualizarProducto(id: string, data: ProductInput): Observable<Product> {
    return this.http.put<Product>(`/api/products/${encodeURIComponent(id)}`, data).pipe(catchError(handleApiError));
  }
  desactivarProducto(id: string): Observable<unknown> {
    return this.http.delete(`/api/products/${encodeURIComponent(id)}`).pipe(catchError(handleApiError));
  }
}

@Injectable({ providedIn: 'root' })
export class OperationsService {
  private readonly http = inject(HttpClient);
  movements(): Observable<Movement[]> { return this.http.get<Movement[]>('/api/movements').pipe(catchError(handleApiError)); }
  move(data: { productId: string; tipo: string; cantidad: number; lote: string; motivo: string; operationId: string }): Observable<Movement> { return this.http.post<Movement>('/api/movements', data).pipe(catchError(handleApiError)); }
  reverse(id: string): Observable<Movement> { return this.http.post<Movement>(`/api/movements/${encodeURIComponent(id)}/reverse`, { operationId: crypto.randomUUID() }).pipe(catchError(handleApiError)); }
  suppliers(): Observable<Supplier[]> { return this.http.get<Supplier[]>('/api/suppliers').pipe(catchError(handleApiError)); }
  createSupplier(data: { nombre: string; contacto: string }): Observable<Supplier> { return this.http.post<Supplier>('/api/suppliers', data).pipe(catchError(handleApiError)); }
  report(): Observable<InventoryReport> { return this.http.get<InventoryReport>('/api/reports').pipe(catchError(handleApiError)); }
}
