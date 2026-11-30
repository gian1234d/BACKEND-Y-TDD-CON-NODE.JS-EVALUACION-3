export function installSolicitudes(app, db, authenticate) {
  const buscar = db.prepare('SELECT propietario_id, estado FROM publicaciones WHERE id = ?');
  const insertar = db.prepare(`
    INSERT INTO solicitudes(publicacion_id, solicitante_id, mensaje)
    VALUES (?, ?, ?)
    ON CONFLICT(publicacion_id, solicitante_id) WHERE estado = 'PENDIENTE' DO NOTHING
    RETURNING *
  `);
  const listar = db.prepare(`
    SELECT s.*, p.titulo
    FROM solicitudes s JOIN publicaciones p ON p.id = s.publicacion_id
    WHERE s.solicitante_id = ? OR p.propietario_id = ?
    ORDER BY s.id DESC
  `);

  app.get('/api/solicitudes', authenticate, (req, res) => {
    res.json(listar.all(req.usuario.id, req.usuario.id));
  });

  app.post('/api/publicaciones/:id/solicitudes', authenticate, (req, res) => {
    const mensaje = typeof req.body?.mensaje === 'string' ? req.body.mensaje.trim() : '';
    if (!mensaje || mensaje.length > 1000) {
      return res.status(400).json({ error: 'Ingresa un mensaje de hasta 1000 caracteres' });
    }
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(404).json({ error: 'Publicación inexistente' });
    }
    db.exec('BEGIN IMMEDIATE');
    let result;
    try {
      const publicacion = buscar.get(id);
      if (!publicacion) result = [404, { error: 'Publicación inexistente' }];
      else if (publicacion.propietario_id === req.usuario.id) {
        result = [403, { error: 'No puedes solicitar tu propia publicación' }];
      } else if (publicacion.estado !== 'DISPONIBLE') {
        result = [409, { error: 'La publicación ya no está disponible' }];
      } else {
        const solicitud = insertar.get(id, req.usuario.id, mensaje);
        result = solicitud ? [201, solicitud] : [409, { error: 'Ya tienes una solicitud pendiente' }];
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    res.status(result[0]).json(result[1]);
  });
}
