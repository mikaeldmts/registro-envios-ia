import { rota } from '../../lib/auth.js'
import { uuid } from '../../lib/fotos.js'
export const config = { api: { bodyParser: { sizeLimit: '4mb' } } }

export default rota(async (req, res, db, user) => {
  if (req.method === 'GET') {
    const id = req.query?.id
    const foto = uuid(id) && (await db.query('SELECT imagem,mime FROM fotos WHERE id=$1', [id])).rows[0]
    if (!foto) return res.status(404).json({ erro: 'Foto não encontrada.' })
    res.setHeader('Content-Type', foto.mime)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    return res.send(Buffer.from(foto.imagem))
  }
  const { id, foto } = req.body ?? {}
  if (!uuid(id) || typeof foto !== 'string' || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(foto))
    return res.status(400).json({ erro: 'Foto inválida. Envie um JPEG.' })
  const { rows } = await db.query(
    `INSERT INTO fotos(id,usuario_id,imagem) VALUES($1,$2,$3)
    ON CONFLICT(id) DO UPDATE SET id=excluded.id WHERE fotos.usuario_id=excluded.usuario_id
    RETURNING id,status,dia::text`,
    [id, user.id, Buffer.from(foto.split(',')[1], 'base64')]
  )
  if (!rows.length) return res.status(409).json({ erro: 'Identificador de foto em uso.' })
  return res.status(201).json(rows[0])
})
