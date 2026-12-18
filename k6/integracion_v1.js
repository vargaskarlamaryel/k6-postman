// Primera version: flujo de integracion Autenticacion -> Catalogo -> Carrito.
// Solo valida el codigo de estado de cada respuesta.
// Uso: k6 run k6/integracion_v1.js
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'https://dummyjson.com';
const HEADERS = { 'Content-Type': 'application/json' };

export const options = {
  vus: 5,
  duration: '30s',
};

export default function () {
  // 1. Login
  const login = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ username: 'emilys', password: 'emilyspass' }),
    { headers: HEADERS }
  );
  check(login, { 'login: status 200': (r) => r.status === 200 });
  const token = login.json('accessToken');

  // 2. Perfil del usuario autenticado
  const me = http.get(`${BASE_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  check(me, { 'me: status 200': (r) => r.status === 200 });

  // 3. Catalogo
  const productos = http.get(`${BASE_URL}/products?limit=5`);
  check(productos, { 'productos: status 200': (r) => r.status === 200 });

  // 4. Agregar al carrito
  const carrito = http.post(
    `${BASE_URL}/carts/add`,
    JSON.stringify({ userId: me.json('id'), products: [{ id: 1, quantity: 2 }] }),
    { headers: HEADERS }
  );
  check(carrito, {
    'carrito: status 200 o 201': (r) => r.status === 200 || r.status === 201,
  });

  sleep(1);
}
