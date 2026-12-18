# Pruebas de integracion con k6 y Postman

Flujo probado: Autenticacion -> Catalogo -> Carrito (API de comercio electronico DummyJSON, https://dummyjson.com).

## Estructura
- `k6/integracion_v1.js`: primera version (valida solo codigos de estado).
- `k6/integracion_v2.js`: version mejorada (valida contenido, consistencia entre modulos, pruebas negativas y umbrales por modulo).
- `postman/Integracion_Auth_Catalogo_Carrito.postman_collection.json`: coleccion de Postman con pruebas (importar en Postman y ejecutar con Collection Runner).

## Requisitos
- k6 instalado (`k6 version`)
- Postman (opcional, para la coleccion)

## Ejecucion
```
k6 run k6/integracion_v1.js
k6 run k6/integracion_v2.js
k6 run -e BASE_URL=https://dummyjson.com k6/integracion_v2.js
```
La v2 genera `resultado_v2_resumen.txt` y `resultado_v2_resumen.json`.
