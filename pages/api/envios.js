import { rota } from '../../lib/auth.js'
import { camposValidos, dia, registrar, uuid } from '../../lib/fotos.js'

export default rota(async (req, res, db, user) => {
  if (req.method === 'GET') {
    const data = req.query?.dia
    if (data === undefined)
      return res.json((await db.query('SELECT * FROM envios ORDER BY data_hora DESC,id DESC LIMIT 20')).rows)
    if (
      !/^\d{4}-\d\d-\d\d$/.test(data) ||
      !Number.isFinite(Date.parse(data)) ||
      new Date(data).toISOString().slice(0, 10) !== data
    )
      return res.status(400).json({ erro: 'Data inválida.' })
    return res.json(await dia(db, data))
  }
  const dados = req.body ?? {}
  const campos = camposValidos(dados)
  if (
    !campos.codigo_rastreio ||
    !campos.transportadora ||
    (dados.pedido && !campos.pedido) ||
    (dados.nf && !campos.nf) ||
    (dados.id != null && !uuid(dados.id))
  )
    return res
      .status(400)
      .json({
        erro: 'Confira a transportadora e os códigos. Use letras, números, ponto, hífen, barra ou sublinhado, sem espaços.'
      })
  const registro = await registrar(db, user, dados.id, campos)
  if (!registro)
    return res.status(409).json({ erro: 'Rastreio ou foto já registrado. Atualize os registros.' })
  return res.status(201).json(registro)
})
