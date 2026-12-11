import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApiError, ProductInput, ProductosService } from './productos.service';

describe('ProductosService HTTP contract', () => {
  let service: ProductosService;
  let http: HttpTestingController;
  const product: ProductInput = { sku: 'MED-0001', codigoBarras: '7751234567890', nombre: 'Paracetamol', categoria: 'Medicamentos', costoCompra: 2, precioVenta: 3, stockMinimo: 5, esPerecedero: false, fechaVencimiento: null };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(ProductosService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('makes one GET carrying all combined filters', () => {
    service.buscarProductos('para', 'Medicamentos', true).subscribe(result => expect(result).toEqual([]));
    const request = http.expectOne(req => req.url === '/api/products');
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('termino')).toBe('para');
    expect(request.request.params.get('categoria')).toBe('Medicamentos');
    expect(request.request.params.get('soloCriticos')).toBe('true');
    request.flush([]);
  });

  it('transforms an existing SKU response to true', () => {
    service.verificarSku('MED-0001').subscribe(value => expect(value).toBeTrue());
    http.expectOne('/api/products/sku/MED-0001').flush({ exists: true });
  });

  it('transforms an available SKU response to false', () => {
    service.verificarSku('MED-0002').subscribe(value => expect(value).toBeFalse());
    http.expectOne('/api/products/sku/MED-0002').flush({ exists: false });
  });

  for (const status of [404, 500]) {
    it(`exposes a controlled creation failure for HTTP ${status}`, () => {
      service.crearProducto(product).subscribe({ next: () => fail('Expected controlled error'), error: (error: ApiError) => { expect(error.status).toBe(status); expect(error.message).toBe('No se pudo guardar'); } });
      const request = http.expectOne('/api/products');
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual(product);
      request.flush({ message: 'No se pudo guardar' }, { status, statusText: 'Failure' });
    });
  }

  it('preserves the product payload and identifier when updating', () => {
    service.actualizarProducto('p-1', product).subscribe(value => expect(value.id).toBe('p-1'));
    const request = http.expectOne('/api/products/p-1');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual(product);
    request.flush({ ...product, id: 'p-1', stockActual: 7 });
  });
});
