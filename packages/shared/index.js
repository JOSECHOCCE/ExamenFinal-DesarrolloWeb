const text = (value) => typeof value === 'string' ? value.trim() : '';
const positive = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;

export function validarProducto(data = {}) {
  const errors = {};
  if (!/^[A-Z]{3}-\d{4}$/.test(text(data.sku))) errors.sku = 'Use three uppercase letters, a hyphen and four digits (MED-4821).';
  if (!/^\d{6,20}$/.test(text(data.codigoBarras))) errors.codigoBarras = 'Use a numeric barcode of 6–20 digits.';
  const name = text(data.nombre);
  if (name.length < 4 || name.length > 80) errors.nombre = 'Name must contain 4–80 characters.';
  if (!text(data.categoria) || text(data.categoria).length > 80) errors.categoria = 'Category is required (maximum 80 characters).';
  if (!positive(data.costoCompra)) errors.costoCompra = 'Purchase cost must be positive.';
  if (!positive(data.precioVenta) || data.precioVenta <= data.costoCompra) errors.precioVenta = 'Sale price must be greater than purchase cost.';
  if (!Number.isSafeInteger(data.stockMinimo) || data.stockMinimo <= 0) errors.stockMinimo = 'Minimum stock must be a positive integer.';
  if (typeof data.esPerecedero !== 'boolean') errors.esPerecedero = 'Perishable must be a boolean.';
  if (data.esPerecedero) {
    const date = text(data.fechaVencimiento);
    const parsed = new Date(`${date}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date || date < new Date().toISOString().slice(0, 10)) {
      errors.fechaVencimiento = 'A valid expiry date today or later is required.';
    }
  }
  return errors;
}

export function validarMovimiento(data = {}) {
  const errors = {};
  if (!text(data.productId)) errors.productId = 'Product is required.';
  if (!['entrada', 'salida'].includes(data.tipo)) errors.tipo = 'Type must be entrada or salida.';
  if (!Number.isSafeInteger(data.cantidad) || data.cantidad <= 0) errors.cantidad = 'Quantity must be a positive integer.';
  if (data.lote !== undefined && (typeof data.lote !== 'string' || data.lote.length > 80)) errors.lote = 'Lot must be text with at most 80 characters.';
  if (data.motivo !== undefined && (typeof data.motivo !== 'string' || data.motivo.length > 240)) errors.motivo = 'Reason must be text with at most 240 characters.';
  if (data.operationId !== undefined && (typeof data.operationId !== 'string' || !data.operationId.trim() || data.operationId.length > 128)) errors.operationId = 'Operation ID must contain 1–128 characters.';
  return errors;
}

export function incrementarConteo(rows, codigo) {
  const code = text(codigo);
  const next = rows.map((row) => ({ ...row }));
  if (!code) return next;
  const existing = next.find((row) => row.codigo === code);
  if (existing) existing.cantidad += 1;
  else next.push({ codigo: code, cantidad: 1 });
  return next;
}
