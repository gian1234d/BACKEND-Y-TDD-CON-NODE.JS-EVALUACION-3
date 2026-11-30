import { transaccion } from './transaccion.js';

export function installPublicaciones(app, db, authenticate) {
  const buscar = db.prepare('SELECT * FROM publicaciones WHERE id = ?');
  const insertar = db.prepare(`
    INSERT INTO publicaciones(propietario_id, titulo, descripcion, categoria, modalidad)
    VALUES (?, ?, ?, ?, ?) RETURNING *
  `);
  const editar = db.prepare(`
    UPDATE publicaciones SET titulo = ?, descripcion = ?, categoria = ?, modalidad = ?
    WHERE id = ? AND estado = 'DISPONIBLE' RETURNING *
  `);

  function campos(body) {
    const datos = ['titulo', 'descripcion', 'categoria', 'modalidad'].map(
      key => typeof body?.[key] === 'string' ? body[key].trim() : '',
    );
    const [titulo, descripcion, categoria, modalidad] = datos;
    if (!titulo || titulo.length > 120 || !descripcion || descripcion.length > 2000
        || !categoria || categoria.length > 120 || !['DONACION', 'INTERCAMBIO'].includes(modalidad)) {
      return null;
    }
    return datos;
  }

  app.post('/api/publicaciones', authenticate, (req, res) => {
    const datos = campos(req.body);
    if (!datos) return res.status(400).json({ error: 'Revisa los datos de la publicación' });
    res.status(201).json(insertar.get(req.usuario.id, ...datos));
  });

  app.put('/api/publicaciones/:id', authenticate, (req, res) => {
    const publicacion = buscar.get(req.params.id);
    if (!publicacion) return res.status(404).json({ error: 'Publicación inexistente' });
    if (publicacion.propietario_id !== req.usuario.id) {
      return res.status(403).json({ error: 'Solo el propietario puede editar la publicación' });
    }
    const datos = campos(req.body);
    if (!datos) return res.status(400).json({ error: 'Revisa los datos de la publicación' });
    const actualizada = editar.get(...datos, publicacion.id);
    if (!actualizada) return res.status(409).json({ error: 'La publicación ya no está disponible' });
    res.json(actualizada);
  });
  const cancelar = db.prepare(`
    UPDATE publicaciones SET estado = 'CANCELADA' WHERE id = ? RETURNING *
  `);
  const cancelarPendientes = db.prepare(`
    UPDATE solicitudes SET estado = 'CANCELADA'
    WHERE publicacion_id = ? AND estado = 'PENDIENTE'
  `);

  app.delete('/api/publicaciones/:id', authenticate, (req, res) => {
    const [status, resultado] = transaccion(db, () => {
      const publicacion = buscar.get(req.params.id);
      if (!publicacion) return [404, { error: 'Publicación inexistente' }];
      if (publicacion.propietario_id !== req.usuario.id) {
        return [403, { error: 'Solo el propietario puede cancelar la publicación' }];
      }
      if (publicacion.estado !== 'DISPONIBLE') {
        return [409, { error: 'Solo se pueden cancelar publicaciones disponibles' }];
      }
      const actualizada = cancelar.get(publicacion.id);
      cancelarPendientes.run(publicacion.id);
      return [200, actualizada];
    });
    res.status(status).json(resultado);
  });
}
