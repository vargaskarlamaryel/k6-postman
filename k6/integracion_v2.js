// Version mejorada: valida el contenido de las respuestas, la consistencia entre
// modulos (auth -> catalogo -> carrito), incluye pruebas negativas y umbrales por modulo.
// Uso: k6 run k6/integracion_v2.js
//      k6 run -e BASE_URL=https://dummyjson.com k6/integracion_v2.js
import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Trend, Counter } from 'k6/metrics';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.2/index.js';

const BASE_URL = __ENV.BASE_URL || 'https://dummyjson.com';
const USER = __ENV.API_USER || 'emilys';
const PASS = __ENV.API_PASS || 'emilyspass';
const HEADERS = { 'Content-Type': 'application/json' };

// Metricas personalizadas
const tAuth = new Trend('tiempo_auth_ms', true);
const tCatalogo = new Trend('tiempo_catalogo_ms', true);
const tCarrito = new Trend('tiempo_carrito_ms', true);
const fallas = new Counter('fallas_integracion');

export const options = {
  scenarios: {
    flujo_integracion: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '10s', target: 5 },
        { duration: '30s', target: 10 },
        { duration: '10s', target: 0 },
      ],
      exec: 'flujoIntegracion',
    },
    pruebas_negativas: {
      executor: 'constant-vus',
      vus: 2,
      duration: '50s',
      exec: 'pruebasNegativas',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    fallas_integracion: ['count==0'],
    'http_req_duration{modulo:auth}': ['p(95)<800'],
    'http_req_duration{modulo:catalogo}': ['p(95)<800'],
    'http_req_duration{modulo:carrito}': ['p(95)<800'],
  },
};

// Lee un campo del JSON sin romper el script si la respuesta no es JSON
function campo(res, ruta) {
  try {
    return res.json(ruta);
  } catch (e) {
    return undefined;
  }
}

function verificar(res, reglas) {
  const ok = check(res, reglas);
  if (!ok) fallas.add(1);
  return ok;
}

export function flujoIntegracion() {
  let token;
  let userId;
  let producto;

  group('01 Autenticacion', () => {
    const login = http.post(
      `${BASE_URL}/auth/login`,
      JSON.stringify({ username: USER, password: PASS, expiresInMins: 30 }),
      { headers: HEADERS, tags: { modulo: 'auth' } }
    );
    tAuth.add(login.timings.duration);
    const okLogin = verificar(login, {
      'login: status 200': (r) => r.status === 200,
      'login: devuelve accessToken': (r) => typeof campo(r, 'accessToken') === 'string',
    });
    if (!okLogin) return;
    token = campo(login, 'accessToken');

    const me = http.get(`${BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
      tags: { modulo: 'auth' },
    });
    tAuth.add(me.timings.duration);
    const okMe = verificar(me, {
      'me: status 200': (r) => r.status === 200,
      'me: el usuario coincide con el del login': (r) => campo(r, 'username') === USER,
    });
    if (okMe) userId = campo(me, 'id');
  });

  if (!token || !userId) return;

  group('02 Catalogo', () => {
    const lista = http.get(`${BASE_URL}/products?limit=5`, { tags: { modulo: 'catalogo' } });
    tCatalogo.add(lista.timings.duration);
    const okLista = verificar(lista, {
      'lista: status 200': (r) => r.status === 200,
      'lista: trae 5 productos': (r) => (campo(r, 'products') || []).length === 5,
    });
    if (!okLista) return;

    const id = campo(lista, 'products.0.id');
    const detalle = http.get(`${BASE_URL}/products/${id}`, { tags: { modulo: 'catalogo' } });
    tCatalogo.add(detalle.timings.duration);
    const okDetalle = verificar(detalle, {
      'detalle: status 200': (r) => r.status === 200,
      'detalle: el id coincide con el de la lista': (r) => campo(r, 'id') === id,
      'detalle: el precio es numerico': (r) => typeof campo(r, 'price') === 'number',
    });
    if (okDetalle) producto = { id: id, precio: campo(detalle, 'price') };
  });

  if (!producto) return;

  group('03 Carrito', () => {
    const cantidad = (__ITER % 3) + 1; // 1, 2 o 3 unidades
    const res = http.post(
      `${BASE_URL}/carts/add`,
      JSON.stringify({ userId: userId, products: [{ id: producto.id, quantity: cantidad }] }),
      {
        headers: { ...HEADERS, Authorization: `Bearer ${token}` },
        tags: { modulo: 'carrito' },
      }
    );
    tCarrito.add(res.timings.duration);
    verificar(res, {
      'carrito: status 200 o 201': (r) => r.status === 200 || r.status === 201,
      'carrito: pertenece al usuario autenticado': (r) => campo(r, 'userId') === userId,
      'carrito: contiene el producto elegido': (r) => campo(r, 'products.0.id') === producto.id,
      'carrito: la cantidad es la solicitada': (r) => campo(r, 'products.0.quantity') === cantidad,
      'carrito: el precio coincide con el catalogo': (r) => campo(r, 'products.0.price') === producto.precio,
    });
  });

  sleep(1);
}

// Casos en los que el sistema debe rechazar la solicitud
export function pruebasNegativas() {
  group('04 Pruebas negativas', () => {
    const loginMalo = http.post(
      `${BASE_URL}/auth/login`,
      JSON.stringify({ username: USER, password: 'clave-incorrecta' }),
      { headers: HEADERS, tags: { modulo: 'auth' }, responseCallback: http.expectedStatuses(400) }
    );
    verificar(loginMalo, { 'login con clave incorrecta: status 400': (r) => r.status === 400 });

    const sinToken = http.get(`${BASE_URL}/auth/me`, {
      tags: { modulo: 'auth' },
      responseCallback: http.expectedStatuses(401),
    });
    verificar(sinToken, { 'me sin token: status 401': (r) => r.status === 401 });

    const noExiste = http.get(`${BASE_URL}/products/999999`, {
      tags: { modulo: 'catalogo' },
      responseCallback: http.expectedStatuses(404),
    });
    verificar(noExiste, { 'producto inexistente: status 404': (r) => r.status === 404 });
  });

  sleep(1);
}

export function handleSummary(data) {
  const texto = textSummary(data, { indent: ' ', enableColors: false });
  return {
    stdout: texto,
    'resultado_v2_resumen.txt': texto,
    'resultado_v2_resumen.json': JSON.stringify(data, null, 2),
  };
}
