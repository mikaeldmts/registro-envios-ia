import { randomBytes, createHmac, timingSafeEqual, scrypt } from 'node:crypto'
import { promisify } from 'node:util'
import { banco, prepararTabela } from './banco.js'

export const admin = () => process.env.LOGIN_ADMIN?.trim().toLowerCase()
export const configurado = () => !!(admin() && process.env.SENHA_ADMIN)
const aleatorio = () => randomBytes(32).toString('hex')
const assinatura = (valor) => createHmac('sha256', process.env.SESSION_SECRET).update(valor).digest()
export async function hash(senha, sal = aleatorio()) {
  const chave = await promisify(scrypt)(senha, sal, 64, { N: 32768, r: 8, p: 3, maxmem: 67108864 })
  return sal + ':' + chave.toString('hex')
}

export function cookie(res, token = '') {
  res.setHeader(
    'Set-Cookie',
    `sessao=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? 43200 : 0}` +
      (process.env.NODE_ENV === 'production' ? '; Secure' : '')
  )
}

export async function entrar(req, res, db) {
  const { login, senha } = req.body ?? {}
  const nome = typeof login === 'string' && login.trim().toLowerCase()
  const negar = () => res.status(401).json({ erro: 'Login ou senha incorretos.' })
  if (!nome || typeof senha !== 'string' || !senha || senha.length > 512) return negar()
  let conta
  if (nome === admin()) {
    if (!configurado())
      return res.status(503).json({ erro: 'Admin indisponível. Configure LOGIN_ADMIN e SENHA_ADMIN.' })
    if (!timingSafeEqual(assinatura(senha), assinatura(process.env.SENHA_ADMIN))) return negar()
    conta = (
      await db.query(
        `INSERT INTO usuarios(login,senha_hash,papel) VALUES ($1,$2,'admin')
      ON CONFLICT(login) DO UPDATE SET senha_hash=excluded.senha_hash WHERE usuarios.papel='admin'
      RETURNING id`,
        [nome, await hash(senha)]
      )
    ).rows[0]
    if (!conta) return res.status(409).json({ erro: 'LOGIN_ADMIN já pertence a outra conta.' })
  } else {
    conta = (
      await db.query("SELECT id,senha_hash FROM usuarios WHERE login=$1 AND ativo AND papel='usuario'", [
        nome
      ])
    ).rows[0]
    const calculado = await hash(senha, conta?.senha_hash.split(':')[0])
    if (!conta || !timingSafeEqual(Buffer.from(calculado), Buffer.from(conta.senha_hash))) return negar()
  }
  const token = aleatorio()
  await db.query('DELETE FROM sessoes WHERE expira<=now()')
  await db.query('INSERT INTO sessoes(token,usuario_id) VALUES($1,$2)', [
    assinatura(token).toString('hex'),
    conta.id
  ])
  cookie(res, token)
  return res.json({ ok: true })
}

export async function sessao(req, db = null) {
  const token = req.cookies?.sessao
  if (!/^[a-f0-9]{64}$/.test(token) || !process.env.SESSION_SECRET) return null
  db ??= banco()
  await prepararTabela(db)
  const { rows } = await db.query(
    `SELECT u.id::text,login,papel,perfil,(papel='admin' OR pode_excluir) AS pode_excluir FROM usuarios u JOIN sessoes s ON s.usuario_id=u.id
    WHERE token=$1 AND ativo AND expira>now()`,
    [assinatura(token).toString('hex')]
  )
  const user = rows[0]
  if (user?.papel === 'admin' && (!configurado() || user.login !== admin())) return null
  return user
}

export function rota(handler, acesso = 'usuario') {
  return async (req, res, db) => {
    res.setHeader('Cache-Control', 'private, no-store')
    try {
      const user = acesso === 'login' ? null : await sessao(req, db)
      if (!user && acesso !== 'login')
        return res.status(401).json({ erro: 'Sessão expirada. Abra o login em outra aba e tente novamente.' })
      if (user?.papel === 'usuario' && !user.perfil && handler !== sair)
        return res.status(403).json({ erro: 'Peça ao administrador para definir sua operação.' })
      if (acesso === 'admin' && user.papel !== 'admin')
        return res.status(403).json({ erro: 'Acesso restrito ao administrador.' })
      if (
        req.method !== 'GET' &&
        (req.method !== 'POST' || !req.headers?.['content-type']?.startsWith('application/json'))
      )
        return res.status(405).json({ erro: 'Método ou formato inválido.' })
      if (acesso === 'login') {
        if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' })
        if (!(process.env.SESSION_SECRET?.length >= 32))
          return res.status(503).json({ erro: 'Configure SESSION_SECRET com pelo menos 32 caracteres.' })
        await prepararTabela((db ??= banco()))
      }
      return await handler(req, res, db ?? banco(), user)
    } catch (e) {
      console.error('Falha na API', e.code || e.name)
      return res.status(503).json({ erro: 'Falha ao acessar o banco. Tente novamente.' })
    }
  }
}

export async function sair(req, res, db) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' })
  await db.query('DELETE FROM sessoes WHERE token=$1', [assinatura(req.cookies.sessao).toString('hex')])
  cookie(res)
  return res.json({ ok: true })
}
