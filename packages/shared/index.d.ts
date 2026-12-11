export interface ProductInput {
  sku: string;
  codigoBarras: string;
  nombre: string;
  categoria: string;
  costoCompra: number;
  precioVenta: number;
  stockMinimo: number;
  esPerecedero: boolean;
  fechaVencimiento: string | null;
}
export interface Product extends ProductInput {
  id: string;
  activo: boolean;
  stockActual: number;
}
export interface LotAllocation { entradaId: string; lote: string; cantidad: number }
export interface Movement {
  id: string;
  productId: string;
  tipo: 'entrada' | 'salida';
  cantidad: number;
  lote: string;
  motivo: string;
  operationId: string;
  createdAt: string;
  reversaDe: string | null;
  asignaciones: LotAllocation[];
}
export interface CountRow { codigo: string; cantidad: number }
export function validarProducto(data?: Partial<ProductInput>): Record<string, string>;
export function validarMovimiento(data?: Partial<Movement>): Record<string, string>;
export function incrementarConteo(rows: CountRow[], codigo: string): CountRow[];
