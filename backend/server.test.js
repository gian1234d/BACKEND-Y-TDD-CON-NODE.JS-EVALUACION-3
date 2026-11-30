import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from './server.js';

test('la API lee publicaciones y sus propietarios desde SQLite', async () => {
  const { app, db } = createApp(':memory:');
  db.prepare('INSERT INTO usuarios(nombre, correo, password_hash) VALUES (?, ?, ?)')
    .run('Estudiante', 'estudiante@example.test', 'solo-dato-de-prueba');
  db.prepare(`INSERT INTO publicaciones(propietario_id, titulo, descripcion, categoria, modalidad)
    VALUES (1, 'Calculadora', 'En buen estado', 'Materiales', 'DONACION')`).run();

  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const health = await fetch(base + '/api/salud');
    assert.deepEqual(await health.json(), { estado: 'ok' });
    const catalog = await fetch(base + '/api/publicaciones');
    assert.equal(catalog.status, 200);
    const posts = await catalog.json();
    assert.equal(posts.length, 1);
    assert.equal(posts[0].propietario, 'Estudiante');
    assert.equal(posts[0].propietario_id, 1);
    assert.equal(posts[0].estado, 'DISPONIBLE');
    assert.equal('password_hash' in posts[0], false);
    const missing = await fetch(base + '/api/inexistente');
    assert.equal(missing.status, 404);
    await missing.json();
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    db.close();
  }
});

test('registra usuarios, valida credenciales y cierra sesiones', async () => {
  const { app, db } = createApp(':memory:');
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/api';
    const account = { nombre: 'Ana', correo: 'ana@example.test', password: 'clave-de-prueba' };
    const post = (path, body) => fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal((await post('/registro', { ...account, password: 'corta' })).status, 400);
    const registered = await post('/registro', { ...account, rol: 'ADMIN' });
    assert.equal(registered.status, 201);
    const usuario = await registered.json();
    assert.equal(usuario.rol, 'USUARIO');
    assert.equal('password_hash' in usuario, false);
    const stored = db.prepare('SELECT password_hash FROM usuarios WHERE id = ?').get(usuario.id);
    assert.match(stored.password_hash, /^[0-9a-f]{32}:[0-9a-f]{128}$/);
    assert.equal((await post('/registro', { ...account, correo: 'ANA@example.test' })).status, 409);
    assert.equal((await post('/sesion', { ...account, password: 'clave-incorrecta' })).status, 401);
    const login = await post('/sesion', account);
    assert.equal(login.status, 200);
    const { token } = await login.json();
    const headers = { Authorization: 'Bearer ' + token };
    assert.equal((await fetch(base + '/sesion')).status, 401);
    const session = await fetch(base + '/sesion', { headers });
    assert.deepEqual(await session.json(), usuario);
    assert.equal((await fetch(base + '/sesion', { method: 'DELETE', headers })).status, 204);
    assert.equal((await fetch(base + '/sesion', { headers })).status, 401);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    db.close();
  }
});

test('completa un intercambio con dos solicitudes y controla los permisos', async () => {
  const { app, db } = createApp(':memory:');
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/api';
    const send = (method, path, body, token) => fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    });
    async function login(nombre) {
      const datos = { nombre, correo: nombre + '@example.test', password: 'clave-de-prueba' };
      assert.equal((await send('POST', '/registro', datos)).status, 201);
      const session = await send('POST', '/sesion', datos);
      assert.equal(session.status, 200);
      return (await session.json()).token;
    }
    const propietario = await login('propietario');
    const solicitante = await login('solicitante');
    const competidor = await login('competidor');
    const datos = { titulo: 'Libro', descripcion: 'Completo', categoria: 'Estudio', modalidad: 'DONACION' };
    assert.equal((await send('POST', '/publicaciones', datos)).status, 401);
    const creada = await send('POST', '/publicaciones', datos, propietario);
    assert.equal(creada.status, 201);
    const path = '/publicaciones/' + (await creada.json()).id;
    assert.equal((await send('PUT', path, datos, solicitante)).status, 403);
    assert.equal((await send('PUT', path, { ...datos, titulo: 'Libro de Angular' }, propietario)).status, 200);
    const mensaje = { mensaje: 'Me interesa' };
    assert.equal((await send('POST', path + '/solicitudes', mensaje, propietario)).status, 403);
    const solicitud = await send('POST', path + '/solicitudes', mensaje, solicitante);
    assert.equal(solicitud.status, 201);
    const solicitudPath = '/solicitudes/' + (await solicitud.json()).id;
    const editar = { accion: 'editar', mensaje: '  Puedo retirarlo mañana  ' };
    assert.equal((await send('PATCH', solicitudPath, editar, propietario)).status, 403);
    assert.equal((await send('PATCH', solicitudPath, { ...editar, mensaje: ' ' }, solicitante)).status, 400);
    const editada = await send('PATCH', solicitudPath, editar, solicitante);
    assert.equal(editada.status, 200);
    assert.equal((await editada.json()).mensaje, 'Puedo retirarlo mañana');
    assert.equal((await send('POST', path + '/solicitudes', mensaje, competidor)).status, 201);
    assert.equal((await send('POST', path + '/solicitudes', mensaje, solicitante)).status, 409);
    const lista = await send('GET', '/solicitudes', undefined, propietario);
    assert.equal((await lista.json())[0].titulo, 'Libro de Angular');
    const aceptar = { accion: 'aceptar' };
    assert.equal((await send('PATCH', solicitudPath, aceptar, solicitante)).status, 403);
    assert.equal((await send('PATCH', solicitudPath, aceptar, propietario)).status, 200);
    assert.equal((await send('PATCH', solicitudPath, editar, solicitante)).status, 409);
    const actualizadas = await send('GET', '/solicitudes', undefined, propietario);
    assert.deepEqual((await actualizadas.json()).map(item => item.estado), ['RECHAZADA', 'ACEPTADA']);
    const catalogo = async () => (await (await send('GET', '/publicaciones')).json())[0];
    assert.equal((await catalogo()).estado, 'RESERVADA');
    assert.equal((await send('POST', path + '/solicitudes', mensaje, competidor)).status, 409);
    const entregas = await send('GET', '/entregas', undefined, solicitante);
    const [entrega] = await entregas.json();
    assert.equal(entrega.estado, 'PENDIENTE');
    const confirmar = '/entregas/' + entrega.id + '/confirmacion';
    assert.equal((await send('PATCH', confirmar, undefined, solicitante)).status, 403);
    const completada = await send('PATCH', confirmar, undefined, propietario);
    assert.equal(completada.status, 200);
    assert.equal((await completada.json()).estado, 'COMPLETADA');
    assert.equal((await catalogo()).estado, 'ENTREGADA');
    assert.equal((await send('PATCH', confirmar, undefined, propietario)).status, 409);

    const segunda = await send('POST', '/publicaciones', datos, propietario);
    assert.equal(segunda.status, 201);
    const segundaPath = '/publicaciones/' + (await segunda.json()).id;
    assert.equal((await send('POST', segundaPath + '/solicitudes', mensaje, solicitante)).status, 201);
    assert.equal((await send('DELETE', segundaPath, undefined, solicitante)).status, 403);
    assert.equal((await send('DELETE', path, undefined, propietario)).status, 409);
    const cancelada = await send('DELETE', segundaPath, undefined, propietario);
    assert.equal(cancelada.status, 200);
    assert.equal((await cancelada.json()).estado, 'CANCELADA');
    const historial = await send('GET', '/solicitudes', undefined, solicitante);
    assert.deepEqual((await historial.json()).map(item => item.estado), ['CANCELADA', 'ACEPTADA']);
    assert.equal((await send('POST', segundaPath + '/solicitudes', mensaje, competidor)).status, 409);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    db.close();
  }
});
