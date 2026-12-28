import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import login from '../pages/api/login.js'
import logout from '../pages/api/logout.js'
import usuarios from '../pages/api/usuarios.js'
import fotos from '../pages/api/fotos.js'
import envios from '../pages/api/envios.js'
import ler from '../pages/api/ler.js'
import { prepararTabela } from '../lib/banco.js'
import { ler as groq } from '../lib/groq.js'

const foto = 'data:image/jpeg;base64,/9j/AA=='
const dados = { codigo_rastreio: 'ab01', pedido: '001', nf: '02', transportadora: 'Correios' }
const chefe = { login: 'dono', senha: 'senha admin' }
const usuario = { login: 'bia', senha: 'senha fictícia' }
async function iniciar(t) {
  const db = new PGlite()
  const anterior = { ...process.env }
  t.after(async () => {
    process.env = anterior
    await db.close()
  })
  Object.assign(process.env, {
    LOGIN_ADMIN: chefe.login,
    SENHA_ADMIN: chefe.senha,
    SESSION_SECRET: 'x'.repeat(40),
    GROQ_API_KEY: 'teste'
  })
  async function api(rota, sessao, body, query) {
    const resp = { code: 200, headers: {} }
    const res = {
      setHeader(k, v) {
        resp.headers[k] = v
      },
      status(code) {
        resp.code = code
        return this
      },
      json(v) {
        resp.body = v
      },
      send(v) {
        resp.body = v
      }
    }
    await rota(
      {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json' },
        cookies: { sessao },
        body,
        query
      },
      res,
      db
    )
    resp.token = resp.headers['Set-Cookie']?.split(';')[0].split('=')[1]
    return resp
  }
  const admin = (await api(login, null, chefe)).token
  assert.ok(admin)
  return { db, api, admin }
}

test('sessão, contas, autorização, revogação e configuração', async (t) => {
  const { api, admin, db } = await iniciar(t)
  for (const r of [usuarios, envios, fotos, ler, logout]) assert.equal((await api(r)).code, 401)
  assert.equal((await api(login, null, { ...chefe, senha: 'x' })).code, 401)
  assert.equal((await api(usuarios, admin, { ...usuario, papel: 'admin' })).code, 200)
  const lista = (await api(usuarios, admin)).body
  assert.equal(lista.length, 2)
  assert.ok(!JSON.stringify(lista).includes('senha'))
  const id = lista.find((u) => u.papel === 'usuario').id
  assert.notEqual(
    (await db.query('SELECT senha_hash FROM usuarios WHERE id=$1', [id])).rows[0].senha_hash,
    usuario.senha
  )
  const resposta = await api(login, null, usuario)
  assert.match(resposta.headers['Set-Cookie'], /HttpOnly; SameSite=Lax; Max-Age=43200/)
  const token = resposta.token
  assert.equal((await api(usuarios, token)).code, 403)
  assert.equal((await api(usuarios, token, chefe)).code, 403)
  await api(usuarios, admin, { id, ativo: false })
  assert.equal((await api(login, null, usuario)).code, 401)
  await api(usuarios, admin, { id, ativo: true })
  assert.equal((await api(envios, token)).code, 401)
  assert.ok((await api(login, null, usuario)).token)
  await api(logout, admin, {})
  assert.equal((await api(envios, admin)).code, 401)
  delete process.env.SENHA_ADMIN
  assert.equal((await api(login, null, chefe)).code, 503)
  delete process.env.SESSION_SECRET
  assert.equal((await api(login, null, usuario)).code, 503)
})

test('captura persistida antes da IA, erros, recheck, duplicidade e dia local', async (t) => {
  const { db, api, admin } = await iniciar(t)
  let status = 429,
    leitura = dados,
    chamadas = 0
  const id = crypto.randomUUID()
  t.mock.method(globalThis, 'fetch', async (_, op) => {
    chamadas++
    const salva = (await db.query('SELECT imagem,status FROM fotos WHERE id=$1', [id])).rows[0]
    assert.equal(Buffer.from(salva.imagem).toString('base64'), '/9j/AA==')
    assert.match(op.body, /qwen3.8-27b/)
    if (!status) throw new DOMException('', 'TimeoutError')
    return Response.json({ choices: [{ message: { content: JSON.stringify(leitura) } }] }, { status })
  })
  const processar = () => api(ler, admin, { id, automatico: true })
  assert.ok((await processar()).body.ignorada)
  for (let i = 0; i < 2; i++) assert.equal((await api(fotos, admin, { id, foto })).code, 201)
  assert.equal(chamadas, 0)
  assert.equal((await processar()).code, 429)
  const consultar = async () => (await db.query('SELECT * FROM fotos WHERE id=$1', [id])).rows[0]
  assert.equal((await consultar()).status, 'pendente')
  assert.match((await consultar()).ultimo_erro, /Limite/)
  status = 0
  assert.equal((await processar()).code, 504)
  assert.equal((await consultar()).status, 'erro')
  assert.equal((await api(fotos, admin, null, { id })).body.length, 4)
  status = 200
  leitura = { ...dados, nf: null }
  assert.equal((await processar()).body.status, 'pendente')
  assert.equal((await consultar()).campos.nf, null)
  leitura = dados
  assert.equal((await processar()).body.status, 'registrado')
  assert.ok((await processar()).body.ignorada)
  assert.equal(chamadas, 4)
  const outro = crypto.randomUUID()
  await api(fotos, admin, { id: outro, foto })
  assert.equal((await api(ler, admin, { id: outro, automatico: true })).body.status, 'registrado')
  assert.equal((await api(envios, admin)).body.length, 1)
  await db.query(
    "UPDATE fotos SET criado_em='2026-12-29T02:59:59Z', dia=('2026-12-29T02:59:59Z'::timestamptz AT TIME ZONE 'America/Fortaleza')::date WHERE id=$1",
    [id]
  )
  await db.query("UPDATE fotos SET dia='2026-12-29' WHERE id=$1", [outro])
  const dia = async (dia) => (await api(envios, admin, null, { dia })).body
  assert.deepEqual(
    (await dia('2026-12-28')).map((f) => f.foto_id),
    [id]
  )
  assert.equal((await dia('2026-12-29'))[0].envio_id, (await consultar()).envio_id)
})

test('conferência, autoria do servidor, ordem, unicidade e legado', async (t) => {
  const { api, admin } = await iniciar(t)
  const id = crypto.randomUUID()
  await api(fotos, admin, { id, foto })
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify(dados) } }] })
  )
  assert.equal((await api(ler, admin, { id })).body.status, 'pendente')
  assert.deepEqual((await api(envios, admin)).body, [])
  assert.equal((await api(envios, admin, { ...dados, id, colaborador: 'falso', nf: '' })).code, 201)
  assert.equal((await api(envios, admin, { ...dados, codigo_rastreio: ' AB01 ' })).code, 409)
  assert.equal((await api(envios, admin, { ...dados, codigo_rastreio: ' ' })).code, 400)
  assert.equal((await api(envios, admin, { ...dados, codigo_rastreio: 'ab02' })).code, 201)
  const lista = (await api(envios, admin)).body
  assert.deepEqual(
    lista.map((r) => r.codigo_rastreio),
    ['AB02', 'AB01']
  )
  assert.equal(lista[1].colaborador, 'dono')
  assert.equal(lista[1].nf, null)
  assert.equal((await api(ler, admin, { id, automatico: true })).body.status, 'registrado')
  assert.equal((await api(envios, admin)).body[1].nf, '02')
})

test('inicialização compartilhada e nova tentativa após falha', async () => {
  let chamadas = 0
  const db = {
    async query() {
      if (++chamadas === 1) throw Error('falha')
    }
  }
  await assert.rejects(prepararTabela(db))
  const a = prepararTabela(db)
  assert.equal(a, prepararTabela(db))
  await a
})
test('Groq: contingência e seleção dos campos operacionais', async (t) => {
  const chamar = async () => {
    const r = await groq(foto)
    return { code: r.status, body: r.campos || r }
  }
  const chave = process.env.GROQ_API_KEY
  t.after(() => {
    if (chave === undefined) delete process.env.GROQ_API_KEY
    else process.env.GROQ_API_KEY = chave
  })
  delete process.env.GROQ_API_KEY
  assert.equal((await chamar()).code, 503)
  process.env.GROQ_API_KEY = 'teste'
  let status = 401
  let content = 'ilegível'
  t.mock.method(globalThis, 'fetch', async () => {
    if (!status) throw new DOMException('', 'TimeoutError')
    return Response.json({ choices: [{ message: { content } }] }, { status })
  })
  assert.match((await chamar()).body.erro, /inválida/)
  status = 429
  assert.equal((await chamar()).code, 429)
  status = 0
  assert.equal((await chamar()).code, 504)
  status = 200
  assert.equal((await chamar()).code, 422)
  content = JSON.stringify({ pedido: '001', nf: null, transportadora: 'Correios', nome: 'ignorar' })
  assert.deepEqual((await chamar()).body, {
    pedido: '001',
    nf: null,
    transportadora: 'Correios',
    codigo_rastreio: null
  })
})

test('leitura concorrente não sobrescreve correção manual e leitura parcial vincula rastreio conhecido', async (t) => {
  const { api, admin } = await iniciar(t)
  const id = crypto.randomUUID()
  await api(fotos, admin, { id, foto })
  const inicio = Promise.withResolvers()
  const fim = Promise.withResolvers()
  let leitura = { ...dados, codigo_rastreio: 'errado' }
  t.mock.method(globalThis, 'fetch', async () => {
    inicio.resolve()
    await fim.promise
    return Response.json({ choices: [{ message: { content: JSON.stringify(leitura) } }] })
  })
  const primeira = api(ler, admin, { id, automatico: true })
  await inicio.promise
  assert.ok((await api(ler, admin, { id, automatico: true })).body.ignorada)
  assert.equal((await api(envios, admin, { id, ...dados })).code, 201)
  fim.resolve()
  assert.ok((await primeira).body.ignorada)
  leitura = { codigo_rastreio: dados.codigo_rastreio }
  const copia = crypto.randomUUID()
  await api(fotos, admin, { id: copia, foto })
  assert.equal((await api(ler, admin, { id: copia, automatico: true })).body.status, 'registrado')
  assert.deepEqual(
    (await api(envios, admin)).body.map((r) => r.codigo_rastreio),
    ['AB01']
  )
})
