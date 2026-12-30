import { escopo, perfilValido } from '../../lib/campos.js'
import { rota } from '../../lib/auth.js'
import { uuid } from '../../lib/fotos.js'
import { ativa } from '../../lib/prioridade.js'
import { analiseAtiva } from '../../lib/muza-analise.js'
export const config = { maxDuration: 300, api: { bodyParser: { sizeLimit: '4mb' } } }

export default rota(async (req, res, db, user) => {
  if (req.method === 'GET') {
    const id = req.query?.id
    const foto =
      uuid(id) &&
      (
        await db.query('SELECT imagem,mime FROM fotos WHERE id=$1 AND ($2::text IS NULL OR perfil=$2)', [
          id,
          escopo(user)
        ])
      ).rows[0]
    if (!foto) return res.status(404).json({ erro: 'Foto não encontrada.' })
    res.setHeader('Content-Type', foto.mime)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    return res.send(Buffer.from(foto.imagem))
  }
  const perfil = escopo(user, req.body?.perfil) ?? 'nb'
  if (!perfilValido(perfil)) return res.status(400).json({ erro: 'Operação inválida.' })
  const { id, foto } = req.body ?? {}
  if (!uuid(id) || typeof foto !== 'string' || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(foto))
    return res.status(400).json({ erro: 'Foto inválida. Envie um JPEG.' })
  const { rows } = await db.query(
    `INSERT INTO fotos(id,usuario_id,imagem,perfil,individual)
    VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(id) DO UPDATE SET id=excluded.id WHERE fotos.usuario_id=excluded.usuario_id AND fotos.perfil=excluded.perfil
    RETURNING id,status,dia::text`,
    [id, user.id, Buffer.from(foto.split(',')[1], 'base64'), perfil, req.body.individual === true]
  )
  if (!rows.length) return res.status(409).json({ erro: 'Identificador de foto em uso.' })
  return res.status(201).json({ ...rows[0], muza: ativa() || analiseAtiva() })
})
