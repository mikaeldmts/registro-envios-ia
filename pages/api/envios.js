import { escopo, perfilValido } from '../../lib/campos.js'
import { rota } from '../../lib/auth.js'
import { camposValidos, dia, registrar, uuid } from '../../lib/fotos.js'

export default rota(async (req, res, db, user) => {
  if (req.method === 'GET') {
    const perfil = escopo(user, req.query?.perfil)
    if (perfil !== null && !perfilValido(perfil)) return res.status(400).json({ erro: 'Operação inválida.' })
    const data = req.query?.dia
    if (data === undefined)
      return res.json(
        (
          await db.query(
            'SELECT * FROM envios WHERE ($1::text IS NULL OR perfil=$1) ORDER BY data_hora DESC,id DESC LIMIT 20',
            [perfil]
          )
        ).rows
      )
    if (
      !/^\d{4}-\d\d-\d\d$/.test(data) ||
      !Number.isFinite(Date.parse(data)) ||
      new Date(data).toISOString().slice(0, 10) !== data
    )
      return res.status(400).json({ erro: 'Data inválida.' })
    return res.json(await dia(db, data, perfil))
  }
  const dados = req.body ?? {}
  const perfil = escopo(user, dados.perfil) ?? 'nb'
  const campos = camposValidos(dados)
  if (
    !perfilValido(perfil) ||
    (dados.cliente && !campos.cliente) ||
    (dados.volume && !campos.volume) ||
    !campos.codigo_rastreio ||
    !campos.transportadora ||
    (dados.pedido && !campos.pedido) ||
    (dados.nf && !campos.nf) ||
    (dados.id != null && !uuid(dados.id))
  )
    return res.status(400).json({
      erro: 'Confira nome, volume, transportadora e códigos. Use letras, números, ponto, hífen, barra ou sublinhado, sem espaços.'
    })
  const registro = await registrar(db, user, dados.id, campos, null, perfil)
  if (!registro)
    return res.status(409).json({ erro: 'Rastreio ou foto já registrado. Atualize os registros.' })
  return res.status(201).json(registro)
})
