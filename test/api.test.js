import muza from '../pages/api/muza/[acao].js'
import analise from '../pages/api/muza/analise.js'
import excluir from '../pages/api/excluir.js'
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
const dados = {
  cliente: 'Pessoa Exemplo',
  volume: '1/2',
  codigo_rastreio: 'ab01',
  pedido: '001',
  nf: '02',
  transportadora: 'J&T Express'
}
const chefe = { login: 'dono', senha: 'senha admin' }
const usuario = { perfil: 'nb', login: 'bia', senha: 'senha fictícia' }
function configurarChaves(...chaves) {
  for (let i = 0; i < 6; i++) {
    const nome = i ? 'GROQ_API_KEY_' + (i + 1) : 'GROQ_API_KEY'
    if (chaves[i] === undefined) delete process.env[nome]
    else process.env[nome] = chaves[i]
  }
}

async function iniciar(t) {
  const db = new PGlite()
  const anterior = { ...process.env }
  t.after(async () => {
    process.env = anterior
    await db.close()
  })
  configurarChaves()
  delete process.env.MUZA_API_TOKEN
  delete process.env.MUZA_API_KEY
  Object.assign(process.env, {
    LOGIN_ADMIN: chefe.login,
    SENHA_ADMIN: chefe.senha,
    SESSION_SECRET: 'x'.repeat(40),
    GROQ_API_KEY: 'teste'
  })
  async function api(rota, sessao, body, query, headers) {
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
        headers: { 'content-type': 'application/json', ...headers },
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
  assert.equal((await processar()).body.status, 'registrado')
  assert.equal((await consultar()).campos.nf, null)
  const parcial = (await api(envios, admin)).body[0]
  assert.equal(parcial.nf, null)
  assert.equal(parcial.pedido, dados.pedido)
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
  assert.equal((await api(ler, admin, { id })).body.status, 'revisao')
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
  const anterior = { ...process.env }
  t.after(() => {
    process.env = anterior
  })
  configurarChaves()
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
    cliente: null,
    volume: null,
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
  const { dia } = (await api(fotos, admin, { id, foto })).body
  const emLeitura = (await api(envios, admin, null, { dia })).body[0]
  assert.equal(emLeitura.status, 'processando')
  assert.equal(emLeitura.foto_id, id)
  assert.ok((await api(ler, admin, { id, automatico: true })).body.ignorada)
  assert.equal((await api(envios, admin, { id, ...dados })).code, 201)
  fim.resolve()
  assert.ok((await primeira).body.ignorada)
  leitura = { codigo_rastreio: dados.codigo_rastreio, transportadora: dados.transportadora }
  const copia = crypto.randomUUID()
  await api(fotos, admin, { id: copia, foto })
  assert.equal((await api(ler, admin, { id: copia, automatico: true })).body.status, 'registrado')
  assert.deepEqual(
    (await api(envios, admin)).body.map((r) => r.codigo_rastreio),
    ['AB01']
  )
})

test('perfis isolam consultas, fotos, correções e recheck inclusive por rastreio', async (t) => {
  const { api, admin, db } = await iniciar(t)
  const divine = { ...usuario, login: 'operacao2', perfil: 'divine' }
  assert.equal((await api(usuarios, admin, { ...usuario, perfil: 'outro' })).code, 400)
  for (const conta of [usuario, divine]) assert.equal((await api(usuarios, admin, conta)).code, 200)
  const a = (await api(login, null, usuario)).token
  const b = (await api(login, null, divine)).token
  const id = crypto.randomUUID()
  const outro = crypto.randomUUID()
  const { dia } = (await api(fotos, a, { id, foto, perfil: 'divine' })).body
  await api(fotos, b, { id: outro, foto })
  const lista = async (token, perfil) => (await api(envios, token, null, { dia, perfil })).body
  assert.deepEqual(
    (await lista(a, 'divine')).map((r) => r.foto_id),
    [id]
  )
  assert.deepEqual(
    (await lista(b)).map((r) => r.foto_id),
    [outro]
  )
  assert.equal((await lista(admin)).length, 2)
  assert.equal((await lista(admin, 'divine'))[0].foto_id, outro)
  assert.equal((await api(fotos, a, null, { id: outro })).code, 404)
  assert.equal((await api(fotos, admin, null, { id: outro })).code, 200)
  assert.ok((await api(ler, a, { id: outro, automatico: true })).body.ignorada)
  assert.equal((await api(envios, a, { id: outro, ...dados, transportadora: 'Total Express' })).code, 409)
  assert.equal((await api(envios, admin, { id, ...dados })).code, 201)
  assert.equal((await lista(a))[0].colaborador, usuario.login)
  assert.equal((await api(envios, b)).body.length, 0)
  assert.equal((await api(envios, b, { id: outro, ...dados, transportadora: 'Total Express' })).code, 409)
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ choices: [{ message: { content: '{"codigo_rastreio":"ab01"}' } }] })
  )
  assert.equal((await api(ler, b, { id: outro, automatico: true })).body.status, 'revisao')
  assert.equal((await lista(b))[0].cliente, null)
  assert.equal(
    (await api(envios, b, { id: outro, ...dados, transportadora: 'Total Express', codigo_rastreio: 'outro' }))
      .code,
    201
  )
  assert.equal((await api(envios, admin)).body.length, 2)
  await db.query('UPDATE fotos SET perfil=NULL WHERE id=$1', [id])
  await db.query("UPDATE envios SET perfil=NULL WHERE codigo_rastreio='AB01'")
  assert.equal((await lista(a)).length, 0)
  assert.equal((await lista(admin)).length, 2)
  assert.equal((await api(fotos, a, null, { id })).code, 404)
})

test('foto pendente antes da IA, instruções por operação, nome sem endereço e revisão', async (t) => {
  const { api, admin } = await iniciar(t)
  const prompts = []
  let leitura
  t.mock.method(globalThis, 'fetch', async (_, op) => {
    prompts.push(JSON.parse(op.body).messages[0].content[0].text)
    return Response.json({ choices: [{ message: { content: JSON.stringify(leitura) } }] })
  })
  for (const perfil of ['nb', 'divine']) {
    const id = crypto.randomUUID()
    const { dia } = (await api(fotos, admin, { id, foto, perfil })).body
    const consultar = async () => (await api(envios, admin, null, { dia, perfil })).body[0]
    assert.equal((await consultar()).status, 'pendente')
    leitura = {
      ...dados,
      codigo_rastreio: perfil,
      cliente: 'Nome Fictício, Rua Exemplo 123',
      telefone: '000000',
      volume: null,
      transportadora: perfil === 'nb' ? 'J&T Express' : 'Total Express'
    }
    const processar = () => api(ler, admin, { id, automatico: true, perfil: 'ignorado' })
    await processar()
    const parcial = await consultar()
    assert.equal(parcial.status, 'registrado')
    assert.equal(parcial.pedido, '001')
    assert.equal(parcial.volume, null)
    assert.equal(parcial.cliente, 'Nome Fictício')
    assert.doesNotMatch(JSON.stringify(parcial), /Rua Exemplo|telefone/)
    leitura.volume = '1/2'
    await processar()
    const completa = await consultar()
    assert.equal(completa.status, 'registrado')
    assert.equal(completa.volume, '1/2')
    assert.equal(completa.cliente, 'Nome Fictício')
  }
  assert.match(prompts[0], /pedido manuscrito.*lateral.*J&T.*NF impressa em letra pequena.*rodapé/)
  assert.match(prompts[2], /Total Express.*impressos.*QR code.*código de barras/)
  assert.doesNotMatch(prompts[2], /manuscrito/)
})

test('conta antiga aguarda atribuição de perfil pelo admin', async (t) => {
  const { api, db, admin } = await iniciar(t)
  await api(usuarios, admin, usuario)
  const { id } = (await db.query("UPDATE usuarios SET perfil=NULL WHERE papel='usuario' RETURNING id"))
    .rows[0]
  const token = (await api(login, null, usuario)).token
  assert.equal((await api(envios, token)).code, 403)
  assert.equal((await api(usuarios, admin, { id, perfil: 'divine' })).code, 200)
  assert.equal((await api(envios, token)).code, 200)
  assert.equal((await api(usuarios, admin, { id, perfil: 'nb' })).code, 409)
})

test('migração aditiva mantém foto e envio anteriores mesmo após nova inicialização', async (t) => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    CREATE TABLE usuarios (id BIGSERIAL PRIMARY KEY, login TEXT, senha_hash TEXT);
    CREATE TABLE envios (id BIGSERIAL PRIMARY KEY, codigo_rastreio TEXT UNIQUE, colaborador TEXT);
    CREATE TABLE fotos (id UUID PRIMARY KEY, dia DATE, imagem BYTEA, envio_id BIGINT, status TEXT);
    INSERT INTO usuarios(login) VALUES ('teste');
    INSERT INTO envios(codigo_rastreio,colaborador) VALUES ('EXEMPLO','teste');
    INSERT INTO fotos VALUES (gen_random_uuid(), current_date, 'abc', 1, 'registrado');
  `)
  await prepararTabela(db)
  await prepararTabela({ query: (sql) => db.query(sql) })
  const { rows } = await db.query(`SELECT f.perfil, f.status, octet_length(imagem) AS tamanho,
    e.codigo_rastreio, e.cliente, e.volume, u.perfil AS conta
    FROM fotos f JOIN envios e ON e.id=f.envio_id JOIN usuarios u ON e.colaborador=u.login`)
  assert.deepEqual(rows, [
    {
      perfil: null,
      status: 'registrado',
      tamanho: 3,
      codigo_rastreio: 'EXEMPLO',
      cliente: null,
      volume: null,
      conta: null
    }
  ])
})

test('admin confirma exclusão de linhas dos dois perfis e preserva fotos de rastreio compartilhado', async (t) => {
  const { api, admin } = await iniciar(t)
  assert.equal((await api(excluir, admin)).body.pode_excluir, true)
  const [a, b, c] = Array.from({ length: 3 }, () => crypto.randomUUID())
  const { dia } = (await api(fotos, admin, { id: a, foto })).body
  await api(fotos, admin, { id: b, foto })
  await api(fotos, admin, { id: c, foto, perfil: 'divine' })
  for (const id of [a, b]) assert.equal((await api(envios, admin, { ...dados, id })).code, 201)
  const manual = await api(envios, admin, { ...dados, codigo_rastreio: 'MANUAL', perfil: 'divine' })
  const lista = async () => (await api(envios, admin, null, { dia })).body
  const envio = (await lista()).find((i) => i.foto_id === a).envio_id
  assert.equal((await api(excluir, admin, { envios: [String(envio)], confirmar: 1 })).code, 409)
  assert.equal((await api(excluir, admin, { fotos: [a] })).code, 400)
  assert.equal((await api(excluir, admin, { fotos: [a, c], confirmar: 1 })).code, 400)
  assert.equal((await lista()).length, 4)
  assert.equal((await api(excluir, admin, { fotos: [a], confirmar: 1 })).body.excluidos, 1)
  assert.equal((await api(fotos, admin, null, { id: a })).code, 404)
  assert.equal((await api(fotos, admin, null, { id: b })).code, 200)
  assert.equal((await lista()).find((i) => i.foto_id === b).envio_id, envio)
  const resultado = await api(excluir, admin, {
    fotos: [b, c],
    envios: [String(manual.body.id)],
    confirmar: 3
  })
  assert.equal(resultado.body.excluidos, 3)
  assert.deepEqual(await lista(), [])
  assert.deepEqual((await api(envios, admin)).body, [])
  for (const id of [b, c]) assert.equal((await api(fotos, admin, null, { id })).code, 404)
})

test('exclusão desativada por padrão, concedida e revogada pelo admin com sessão ativa', async (t) => {
  const { api, admin } = await iniciar(t)
  await api(usuarios, admin, usuario)
  const conta = (await api(usuarios, admin)).body.find((u) => u.login === usuario.login)
  assert.equal(conta.pode_excluir, false)
  const token = (await api(login, null, usuario)).token
  const id = crypto.randomUUID()
  await api(fotos, token, { id, foto })
  const apagar = () => api(excluir, token, { fotos: [id], confirmar: 1, pode_excluir: true })
  assert.equal((await apagar()).code, 403)
  assert.equal((await api(usuarios, token, { id: conta.id, pode_excluir: true })).code, 403)
  for (const permitir of [true, false]) {
    assert.equal((await api(usuarios, admin, { id: conta.id, pode_excluir: permitir })).code, 200)
    assert.equal((await api(excluir, token)).body.pode_excluir, permitir)
  }
  assert.equal((await apagar()).code, 403)
  assert.equal((await api(fotos, token, null, { id })).code, 200)
})

test('permissão na criação só permite excluir o próprio perfil e impede exclusão parcial', async (t) => {
  const { api, admin } = await iniciar(t)
  await api(usuarios, admin, { ...usuario, pode_excluir: true })
  const token = (await api(login, null, usuario)).token
  const a = crypto.randomUUID(),
    b = crypto.randomUUID()
  await api(fotos, admin, { id: a, foto, perfil: 'nb' })
  await api(fotos, admin, { id: b, foto, perfil: 'divine' })
  await api(envios, admin, { id: a, ...dados })
  const manual = (await api(envios, admin, { ...dados, perfil: 'divine', codigo_rastreio: 'OUTRO' })).body
  assert.equal((await api(excluir, token, { envios: [String(manual.id)], confirmar: 1 })).code, 409)
  assert.equal((await api(excluir, token, { fotos: [a, b], confirmar: 2, perfil: 'divine' })).code, 409)
  assert.equal((await api(fotos, admin, null, { id: a })).code, 200)
  assert.equal((await api(excluir, token, { fotos: [a], confirmar: 1 })).code, 200)
  assert.equal((await api(fotos, admin, null, { id: a })).code, 404)
  assert.equal((await api(fotos, admin, null, { id: b })).code, 200)
  assert.equal((await api(envios, admin)).body.length, 1)
})

test('resposta da IA em andamento não recria a foto ou o envio excluído', async (t) => {
  const { api, admin } = await iniciar(t)
  const id = crypto.randomUUID()
  const { dia } = (await api(fotos, admin, { id, foto })).body
  const inicio = Promise.withResolvers()
  const fim = Promise.withResolvers()
  t.mock.method(globalThis, 'fetch', async () => {
    inicio.resolve()
    await fim.promise
    return Response.json({ choices: [{ message: { content: JSON.stringify(dados) } }] })
  })
  const leitura = api(ler, admin, { id, automatico: true })
  await inicio.promise
  const resposta = await api(excluir, admin, { fotos: [id], confirmar: 1 })
  fim.resolve()
  assert.equal(resposta.code, 200)
  assert.equal((await leitura).body.ignorada, true)
  assert.deepEqual((await api(envios, admin, null, { dia })).body, [])
  assert.deepEqual((await api(envios, admin)).body, [])
})

const ficticias = Array.from({ length: 6 }, (_, i) => 'credencial-ficticia-' + (i + 1))
const sucesso = () => Response.json({ choices: [{ message: { content: JSON.stringify(dados) } }] })

function simularGroq(t, responder) {
  const indices = []
  t.mock.method(globalThis, 'fetch', async (_, op) => {
    const indice = ficticias.findIndex((c) => op.headers.Authorization === 'Bearer ' + c) + 1
    indices.push(indice)
    return responder(indice, op)
  })
  return indices
}

test('429 na primeira chave usa a segunda sem repetir a foto ou a tentativa no banco', async (t) => {
  const { api, admin, db } = await iniciar(t)
  configurarChaves(...ficticias)
  const id = crypto.randomUUID()
  await api(fotos, admin, { id, foto })
  const corpos = new Set()
  const indices = simularGroq(t, (indice, op) => {
    corpos.add(op.body)
    return indice === 1 ? new Response(null, { status: 429 }) : sucesso()
  })
  const resposta = await api(ler, admin, { id, automatico: true })
  assert.deepEqual(indices, [1, 2])
  assert.equal(corpos.size, 1)
  assert.equal(resposta.body.status, 'registrado')
  assert.deepEqual((await db.query('SELECT id,tentativas FROM fotos')).rows, [{ id, tentativas: 1 }])
  assert.equal((await api(envios, admin)).body.length, 1)
})

test('seis limites mantêm a foto pendente, sem credenciais nos logs, resposta ou motivo, e permitem recheck', async (t) => {
  const { api, admin, db } = await iniciar(t)
  configurarChaves(...ficticias)
  const id = crypto.randomUUID()
  const { dia } = (await api(fotos, admin, { id, foto })).body
  const logs = []
  for (const metodo of ['log', 'warn', 'error', 'info', 'debug'])
    t.mock.method(console, metodo, (...args) => logs.push(args))
  let limite = true
  const indices = simularGroq(t, (_, op) =>
    limite ? Response.json({ error: { message: op.headers.Authorization } }, { status: 429 }) : sucesso()
  )
  const processar = () => api(ler, admin, { id, automatico: true })
  const resposta = await processar()
  assert.deepEqual(indices, [1, 2, 3, 4, 5, 6])
  assert.equal(resposta.code, 429)
  assert.equal(resposta.body.status, 'pendente')
  const linha = (await api(envios, admin, null, { dia })).body[0]
  assert.equal(linha.status, 'pendente')
  assert.equal(linha.foto_id, id)
  assert.equal((await api(fotos, admin, null, { id })).code, 200)
  const gravado = (await db.query('SELECT ultimo_erro,campos FROM fotos')).rows
  assert.equal(logs.length, 0)
  assert.ok(!JSON.stringify([resposta.body, linha, gravado]).includes('credencial-ficticia'))
  limite = false
  assert.equal((await processar()).body.status, 'registrado')
})

test('rotação ignora lacunas, marcadores, espaços e repetições', async (t) => {
  const anterior = { ...process.env }
  t.after(() => {
    process.env = anterior
  })
  configurarChaves('  ', 'placeholder', undefined, 'gsk_xxxxxx', 'sua_chave_aqui', ' ' + ficticias[5] + ' ')
  const indices = simularGroq(t, (i) => (i === 6 ? sucesso() : new Response(null, { status: 401 })))
  assert.equal((await groq(foto)).campos.pedido, dados.pedido)
  configurarChaves(ficticias[0], ficticias[0], 'gsk_exemplo', '<chave>', '', ficticias[5])
  assert.equal((await groq(foto)).campos.pedido, dados.pedido)
  assert.deepEqual(indices, [6, 1, 6])
})

test('cota e autenticação alternam chaves, acesso esgotado fica pendente e imagem inválida não gira', async (t) => {
  const { api, admin } = await iniciar(t)
  configurarChaves(...ficticias.slice(0, 3))
  const id = crypto.randomUUID()
  await api(fotos, admin, { id, foto })
  const respostas = [
    Response.json({ error: { code: 'insufficient_quota' } }, { status: 400 }),
    new Response(null, { status: 403 }),
    sucesso(),
    ...[401, 403, 401].map((status) => new Response(null, { status })),
    Response.json({ error: { code: 'invalid_image' } }, { status: 400 })
  ]
  const indices = simularGroq(t, () => respostas.shift())
  assert.equal((await groq(foto)).campos.pedido, dados.pedido)
  const resposta = await api(ler, admin, { id, automatico: true })
  assert.equal(resposta.code, 503)
  assert.equal(resposta.body.status, 'pendente')
  assert.equal((await groq(foto)).status, 502)
  assert.deepEqual(indices, [1, 2, 3, 1, 2, 3, 1])
})

async function filaMuza(t) {
  const contexto = await iniciar(t)
  const { api, admin } = contexto
  const token = crypto.randomUUID()
  process.env.MUZA_API_TOKEN = token
  delete process.env.MUZA_JANELA_SEGUNDOS
  delete process.env.MUZA_CLAIM_SEGUNDOS
  delete process.env.MUZA_REIVINDICACAO_SEGUNDOS
  const chamar = (acao, body, claim, id) =>
    api(muza, null, body, { acao, id }, { authorization: 'Bearer ' + token, 'x-muza-claim': claim })
  async function salvar(perfil = 'nb', individual = false) {
    const id = crypto.randomUUID()
    const r = await api(fotos, admin, { id, foto, perfil, individual })
    assert.equal(r.code, 201)
    assert.equal(r.body.muza, true)
    return id
  }
  const pegar = async () => {
    const r = await chamar('claim', {})
    assert.equal(r.code, 200)
    return r.body
  }
  const enviar = (id, claim, campos = dados) => chamar('leitura', { id, campos }, claim)
  return { ...contexto, chamar, salvar, pegar, enviar }
}

test('Muza exige token próprio, mesmo com login admin, e fica desativada sem configuração', async (t) => {
  const { api, admin, chamar } = await filaMuza(t)
  for (const acao of ['pendentes', 'claim', 'imagem', 'leitura', 'devolver']) {
    assert.equal((await api(muza, admin, null, { acao })).code, 401)
    assert.equal((await api(muza, null, null, { acao }, { authorization: 'Bearer errado' })).code, 401)
  }
  delete process.env.MUZA_API_TOKEN
  assert.equal((await chamar('pendentes')).code, 404)
  const id = crypto.randomUUID()
  assert.equal((await api(fotos, admin, { id, foto })).body.muza, false)
  t.mock.method(globalThis, 'fetch', async () => sucesso())
  assert.equal((await api(ler, admin, { id, automatico: true })).body.status, 'registrado')
})

test('Muza lista metadados mínimos, claim exclusivo, download restrito e nova reserva após expiração', async (t) => {
  const { db, salvar, chamar, pegar, enviar } = await filaMuza(t)
  const id = await salvar('divine')
  await db.query('UPDATE fotos SET campos=$1 WHERE id=$2', [JSON.stringify(dados), id])
  const lista = await chamar('pendentes')
  assert.equal(lista.code, 200)
  assert.deepEqual(Object.keys(lista.body[0]).sort(), [
    'criado_em',
    'id',
    'origem',
    'perfil',
    'status',
    'tentativas'
  ])
  assert.equal(lista.body[0].perfil, 'divine')
  const dupla = await Promise.all([pegar(), pegar()])
  assert.equal(dupla.filter((r) => r.foto).length, 1)
  const { claim } = dupla.find((r) => r.foto)
  assert.deepEqual((await chamar('pendentes')).body, [])
  const imagem = (alvo, valor) => chamar('imagem', null, valor, alvo)
  assert.equal((await imagem(id, '0'.repeat(64))).code, 409)
  const outra = await salvar()
  assert.equal((await imagem(outra, claim)).code, 409)
  const download = await imagem(id, claim)
  assert.equal(download.headers['Cache-Control'], 'private, no-store')
  assert.equal(download.body.toString('base64'), '/9j/AA==')
  const registro = (await db.query('SELECT claim_hash FROM fotos WHERE id=$1', [id])).rows[0]
  assert.ok(registro.claim_hash !== claim)
  await db.query("UPDATE fotos SET claim_ate=now()-interval '1 second' WHERE id=$1", [id])
  assert.equal((await imagem(id, claim)).code, 409)
  assert.equal((await enviar(id, claim)).code, 409)
  const nova = await pegar()
  assert.equal(nova.foto.id, id)
  assert.equal(nova.foto.tentativas, 2)
  assert.ok(nova.claim !== claim)
  assert.equal((await enviar(id, claim)).code, 409)
  assert.equal((await imagem(id, nova.claim)).code, 200)
})

test('Muza conclui com auditoria, preserva duplicidade, rejeita replay e separa as operações', async (t) => {
  const { db, salvar, pegar, enviar, api, admin, chamar } = await filaMuza(t)
  for (const perfil of ['nb', 'nb', 'divine']) {
    const id = await salvar(perfil)
    const { claim } = await pegar()
    assert.equal((await api(ler, admin, { id, automatico: true })).code, 202)
    const r = await enviar(id, claim, perfil === 'nb' ? dados : { ...dados, transportadora: 'Total Express' })
    assert.equal(r.code, 200)
    assert.equal(r.body.status, perfil === 'nb' ? 'registrado' : 'revisao')
    assert.equal((await enviar(id, claim)).code, 409)
    assert.equal((await chamar('devolver', { id }, claim)).code, 409)
    const linha = (await db.query('SELECT * FROM fotos WHERE id=$1', [id])).rows[0]
    assert.equal(linha.origem, 'muza')
    assert.ok(linha.muza_reivindicada_em && linha.concluida_em && !linha.claim_hash)
    assert.equal(!!linha.envio_id, perfil === 'nb')
    assert.equal(linha.tentativas, 1)
  }
  const registros = (await api(envios, admin)).body
  assert.equal(registros.length, 1)
  assert.equal(registros[0].origem, 'muza')
  assert.equal(registros[0].colaborador, chefe.login)
})

test('Muza envia leitura incerta ou individual para revisão e preserva correção manual', async (t) => {
  const { salvar, pegar, enviar, api, admin, chamar, db } = await filaMuza(t)
  const id = await salvar()
  const { claim } = await pegar()
  const r = await chamar(
    'leitura',
    { id, campos: { ...dados, pedido: '12?', cliente: 'Nome Exemplo, Rua Fictícia 5' }, incertos: ['nf'] },
    claim
  )
  assert.equal(r.body.status, 'registrado')
  const consulta = await api(ler, admin, { id, acompanhar: true })
  assert.equal(consulta.body.campos.pedido, null)
  assert.equal(consulta.body.campos.nf, null)
  assert.equal(consulta.body.campos.cliente, 'Nome Exemplo')
  assert.deepEqual((await chamar('pendentes')).body, [])
  assert.equal((await api(envios, admin, { id, ...dados })).code, 201)
  assert.equal((await api(envios, admin)).body[0].origem, 'manual')
  const individual = await salvar('nb', true)
  assert.equal((await enviar(individual, (await pegar()).claim)).body.status, 'revisao')
  assert.equal(
    (await db.query('SELECT envio_id FROM fotos WHERE id=$1', [individual])).rows[0].envio_id,
    null
  )
})

test('Muza devolve a foto e a Groq assume uma única vez, com rotação de chaves', async (t) => {
  const { salvar, pegar, enviar, api, admin, chamar, db } = await filaMuza(t)
  configurarChaves(...ficticias)
  const indices = simularGroq(t, (i) => (i === 1 ? new Response(null, { status: 429 }) : sucesso()))
  const id = await salvar()
  const { claim } = await pegar()
  assert.equal((await chamar('devolver', { id }, claim)).code, 200)
  assert.equal((await enviar(id, claim)).code, 409)
  await Promise.all([1, 2].map(() => api(ler, admin, { id, acompanhar: true })))
  const linha = (await db.query('SELECT * FROM fotos WHERE id=$1', [id])).rows[0]
  assert.equal(linha.origem, 'groq')
  assert.equal(linha.tentativas, 2)
  assert.ok(linha.muza_falhou_em)
  assert.deepEqual(indices, [1, 2])
  assert.equal((await api(envios, admin)).body[0].origem, 'groq')
})

test('Muza sem claim dispara Groq no servidor depois da janela, sem navegador', async (t) => {
  const { salvar, api, admin, pegar } = await filaMuza(t)
  process.env.MUZA_JANELA_SEGUNDOS = '1'
  const indices = simularGroq(t, sucesso)
  const id = await salvar()
  assert.equal((await api(ler, admin, { id, automatico: true })).code, 202)
  assert.deepEqual(indices, [])
  for (let i = 0; i < 40; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    if ((await api(envios, admin)).body.length) break
  }
  assert.deepEqual(indices, [0])
  assert.equal((await api(envios, admin)).body[0].origem, 'groq')
  assert.equal((await pegar()).foto, null)
})

test('classificação Muza corrige os dois sentidos, separa a tabela e audita uma vez por claim', async (t) => {
  const { api, admin, db, salvar, pegar, enviar } = await filaMuza(t)
  const tokens = {}
  for (const perfil of ['nb', 'divine']) {
    const conta = { ...usuario, login: 'teste-' + perfil, perfil }
    await api(usuarios, admin, conta)
    tokens[perfil] = (await api(login, null, conta)).token
  }
  for (const [origem, destino, nome, esperado] of [
    ['divine', 'nb', 'J&T', 'J&T Express'],
    ['nb', 'divine', 'Total Express', 'Total Express']
  ]) {
    const id = await salvar(origem)
    const { claim } = await pegar()
    const campos = { ...dados, codigo_rastreio: destino, transportadora: nome }
    assert.equal((await enviar(id, claim, campos)).body.status, 'registrado')
    assert.equal((await enviar(id, claim, campos)).code, 409)
    const { dia, perfil, envio_id } = (
      await db.query('SELECT dia::text,perfil,envio_id FROM fotos WHERE id=$1', [id])
    ).rows[0]
    assert.equal(perfil, destino)
    const lista = async (token) =>
      (await api(envios, token, null, { dia })).body.filter((r) => r.foto_id === id)
    assert.deepEqual(await lista(tokens[origem]), [])
    const [linha] = await lista(tokens[destino])
    assert.equal(linha.id, envio_id)
    assert.equal(linha.perfil, destino)
    assert.equal(linha.transportadora, esperado)
    assert.equal(linha.status, 'registrado')
    assert.equal((await api(fotos, tokens[origem], null, { id })).code, 404)
    assert.equal((await api(fotos, tokens[destino], null, { id })).code, 200)
    const historico = await db.query(
      'SELECT perfil_origem,perfil_corrigido,transportadora,origem FROM correcoes_perfil WHERE foto_id=$1',
      [id]
    )
    assert.deepEqual(historico.rows, [
      { perfil_origem: origem, perfil_corrigido: destino, transportadora: esperado, origem: 'muza' }
    ])
  }
})

test('classificação incerta, ausente ou desconhecida mantém o perfil e exige revisão mesmo com rastreio conhecido', async (t) => {
  const { api, admin, db, salvar, pegar, chamar } = await filaMuza(t)
  await api(envios, admin, dados)
  for (const valor of [null, 'Outra', 'Correios', 'Não identificada', 'Total Express']) {
    const id = await salvar('nb')
    const { claim } = await pegar()
    const r = await chamar(
      'leitura',
      {
        id,
        campos: { ...dados, transportadora: valor },
        incertos: valor === 'Total Express' ? ['transportadora'] : []
      },
      claim
    )
    assert.equal(r.body.status, 'revisao')
    const linha = (await db.query('SELECT perfil,envio_id,campos FROM fotos WHERE id=$1', [id])).rows[0]
    assert.equal(linha.perfil, 'nb')
    assert.equal(linha.envio_id, null)
    assert.equal(linha.campos.pedido, dados.pedido)
  }
  assert.equal((await db.query('SELECT * FROM correcoes_perfil')).rows.length, 0)
  assert.equal((await api(envios, admin)).body.length, 1)
})

test('classificação antes da deduplicação vincula na operação correta e não move rastreio de outra operação', async (t) => {
  const { api, admin, db, salvar, pegar, enviar } = await filaMuza(t)
  const primeiro = (await api(envios, admin, dados)).body
  const copia = await salvar('divine')
  assert.equal((await enviar(copia, (await pegar()).claim)).body.status, 'registrado')
  const outra = await salvar('nb')
  const conflito = await enviar(outra, (await pegar()).claim, { ...dados, transportadora: 'Total Express' })
  assert.equal(conflito.body.status, 'revisao')
  const linhas = (await db.query('SELECT id,perfil,envio_id FROM fotos')).rows
  assert.deepEqual(
    linhas.find((f) => f.id === copia),
    { id: copia, perfil: 'nb', envio_id: primeiro.id }
  )
  assert.deepEqual(
    linhas.find((f) => f.id === outra),
    { id: outra, perfil: 'divine', envio_id: null }
  )
  const lista = (await api(envios, admin)).body
  assert.equal(lista.length, 1)
  assert.equal(lista[0].perfil, 'nb')
  assert.equal(lista[0].transportadora, 'J&T Express')
})

test('classificação manual e recheck Groq corrigem o mesmo envio vinculado sem trocar seu id', async (t) => {
  const { api, admin, db } = await iniciar(t)
  const id = crypto.randomUUID()
  await api(fotos, admin, { id, foto, perfil: 'divine' })
  const parcial = await api(envios, admin, { ...dados, id, nf: '' })
  assert.equal(parcial.body.status, 'registrado')
  assert.equal((await api(envios, admin)).body[0].perfil, 'nb')
  const leitura = { ...dados, transportadora: 'Total Express' }
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify(leitura) } }] })
  )
  const r = await api(ler, admin, { id, automatico: true })
  assert.equal(r.body.status, 'registrado')
  const lista = (await api(envios, admin)).body
  assert.equal(lista.length, 1)
  assert.equal(lista[0].id, parcial.body.id)
  assert.equal(lista[0].perfil, 'divine')
  assert.equal(lista[0].transportadora, 'Total Express')
  const historico = await db.query(
    'SELECT origem,perfil_corrigido FROM correcoes_perfil WHERE foto_id=$1 ORDER BY id',
    [id]
  )
  assert.deepEqual(historico.rows, [
    { origem: 'manual', perfil_corrigido: 'nb' },
    { origem: 'groq', perfil_corrigido: 'divine' }
  ])
})

test('classificação Groq não expõe dados da operação corrigida nem conclui com transportadora ausente', async (t) => {
  const { api, admin, db } = await iniciar(t)
  await api(usuarios, admin, usuario)
  const token = (await api(login, null, usuario)).token
  const id = crypto.randomUUID()
  await api(fotos, token, { id, foto })
  let leitura = { ...dados, transportadora: 'Total Express' }
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify(leitura) } }] })
  )
  const resposta = await api(ler, token, { id, automatico: true })
  assert.equal(resposta.body.indisponivel, true)
  assert.equal(resposta.body.campos, undefined)
  assert.equal((await api(fotos, token, null, { id })).code, 404)
  assert.equal((await api(envios, token)).body.length, 0)
  const copia = crypto.randomUUID()
  await api(fotos, admin, { id: copia, foto, perfil: 'divine' })
  leitura = { ...dados, transportadora: null }
  assert.equal((await api(ler, admin, { id: copia, automatico: true })).body.status, 'revisao')
  const parcial = (await db.query('SELECT perfil,envio_id FROM fotos WHERE id=$1', [copia])).rows[0]
  assert.deepEqual(parcial, { perfil: 'divine', envio_id: null })
})

test('classificação manual conserva os anexos de um envio incompleto compartilhado e permite revisar sem transportadora', async (t) => {
  const { api, admin, db } = await iniciar(t)
  const ids = [crypto.randomUUID(), crypto.randomUUID()]
  for (const id of ids) {
    await api(fotos, admin, { id, foto })
    assert.equal((await api(envios, admin, { id, ...dados, nf: '' })).body.status, 'registrado')
  }
  const [envio] = (await api(envios, admin)).body
  const r = await api(envios, admin, { id: ids[0], ...dados, transportadora: 'Total Express' })
  assert.equal(r.body.id, envio.id)
  assert.equal(r.body.status, 'registrado')
  const anexos = await db.query('SELECT perfil,envio_id FROM fotos')
  assert.deepEqual(
    anexos.rows,
    ids.map(() => ({ perfil: 'divine', envio_id: envio.id }))
  )
  assert.equal((await db.query('SELECT * FROM correcoes_perfil')).rows.length, 2)
  const id = crypto.randomUUID()
  await api(fotos, admin, { id, foto })
  assert.equal((await api(envios, admin, { id, ...dados, transportadora: '' })).body.status, 'revisao')
  assert.equal((await db.query('SELECT perfil FROM fotos WHERE id=$1', [id])).rows[0].perfil, 'nb')
})

test('Muza grava os prazos padrão, personalizados e inválidos e só permite uma nova reserva', async (t) => {
  const { db, salvar, pegar, chamar, api, admin } = await filaMuza(t)
  for (const [config, prazos] of [
    [null, [120, 180, 3]],
    [
      ['150', '200', '12'],
      [150, 200, 12]
    ],
    [
      ['0', '1.5', '31'],
      [120, 180, 3]
    ],
    [
      ['241', '211', ''],
      [120, 180, 3]
    ]
  ]) {
    if (config) {
      process.env.MUZA_JANELA_SEGUNDOS = config[0]
      process.env.MUZA_CLAIM_SEGUNDOS = config[1]
      process.env.MUZA_REIVINDICACAO_SEGUNDOS = config[2]
    }
    const [janela, lease, tolerancia] = prazos
    const id = await salvar()
    const tempos = async () =>
      (
        await db.query(
          `SELECT extract(epoch FROM muza_ate-criado_em)::int AS janela,
       extract(epoch FROM claim_ate-muza_reivindicada_em)::int AS lease,
       extract(epoch FROM muza_ate-claim_ate)::int AS tolerancia
       FROM fotos WHERE id=$1`,
          [id]
        )
      ).rows[0]
    assert.equal((await tempos()).janela, janela)
    const primeira = await pegar()
    assert.equal(primeira.foto.id, id)
    assert.equal((await tempos()).lease, lease)
    assert.equal((await tempos()).tolerancia, tolerancia)
    await db.query(
      `UPDATE fotos SET claim_ate=now()-interval '1 second',
      muza_ate=now()+interval '1 second' WHERE id=$1`,
      [id]
    )
    assert.equal((await api(ler, admin, { id, acompanhar: true })).code, 202)
    assert.equal((await chamar('imagem', null, primeira.claim, id)).code, 409)
    const segunda = await pegar()
    assert.equal(segunda.foto.id, id)
    assert.equal((await tempos()).lease, lease)
    assert.equal((await tempos()).tolerancia, 0)
    await db.query('UPDATE fotos SET claim_ate=now(),muza_ate=now() WHERE id=$1', [id])
    assert.equal((await pegar()).foto, null)
  }
})

async function portaAnalise(t) {
  const contexto = await iniciar(t)
  const chave = 'chave-ficticia-analise'
  process.env.MUZA_API_KEY = chave
  const chamar = (body, query = {}, headers = {}) =>
    contexto.api(analise, null, body, query, { authorization: 'Bearer ' + chave, ...headers })
  return { ...contexto, chamar, chave }
}

test('Muza análise exige MUZA_API_KEY própria e fica desativada sem configuração', async (t) => {
  const { api, admin, chamar } = await portaAnalise(t)
  assert.equal((await api(analise, admin)).code, 401)
  assert.equal((await chamar(null, {}, { authorization: 'Bearer errado' })).code, 401)
  assert.equal((await chamar(null, {}, { authorization: '' })).code, 401)
  const lista = await chamar(null)
  assert.equal(lista.code, 200)
  assert.equal(lista.headers['Cache-Control'], 'private, no-store')
  assert.equal((await chamar({ id: crypto.randomUUID(), campos: dados })).code, 404)
  delete process.env.MUZA_API_KEY
  assert.equal((await chamar(null)).code, 404)
})

test('Muza análise lista pendentes e revisão com imagem, sem concluídas ou reservadas', async (t) => {
  const { api, admin, db, chamar } = await portaAnalise(t)
  const pendente = crypto.randomUUID()
  const completo = crypto.randomUUID()
  const revisao = crypto.randomUUID()
  const processando = crypto.randomUUID()
  const reservada = crypto.randomUUID()
  for (const id of [pendente, completo, revisao, processando, reservada])
    assert.equal((await api(fotos, admin, { id, foto, perfil: 'nb' })).code, 201)
  assert.equal((await api(envios, admin, { ...dados, id: completo, codigo_rastreio: 'COMPLETO01' })).code, 201)
  assert.equal(
    (await api(envios, admin, { ...dados, id: revisao, codigo_rastreio: 'REVISAO01', nf: '' })).body.status,
    'registrado'
  )
  await db.query("UPDATE fotos SET status='processando',inicio=now() WHERE id=$1", [processando])
  await db.query("UPDATE fotos SET claim_hash='x',claim_ate=now()+interval '1 minute' WHERE id=$1", [reservada])

  const lista = await chamar(null)
  assert.equal(lista.code, 200)
  const ids = lista.body.map((item) => item.id)
  assert.ok(ids.includes(pendente) && ids.includes(revisao))
  for (const fora of [completo, processando, reservada]) assert.ok(!ids.includes(fora))
  const itemPendente = lista.body.find((item) => item.id === pendente)
  assert.equal(itemPendente.status, 'pendente')
  assert.equal(itemPendente.revisao, false)
  assert.equal(itemPendente.imagem, 'data:image/jpeg;base64,/9j/AA==')
  assert.deepEqual(itemPendente.campos, {
    pedido: null,
    nf: null,
    cliente: null,
    volume: null,
    transportadora: null
  })
  const itemRevisao = lista.body.find((item) => item.id === revisao)
  assert.equal(itemRevisao.status, 'registrado')
  assert.equal(itemRevisao.revisao, false)
  assert.equal(itemRevisao.envio_id !== null, true)
  assert.equal(itemRevisao.campos.pedido, dados.pedido)
  assert.equal(itemRevisao.campos.nf, null)
  assert.equal(itemRevisao.campos.transportadora, dados.transportadora)

  assert.equal((await chamar(null, { id: pendente })).body.imagem, 'data:image/jpeg;base64,/9j/AA==')
  assert.equal((await chamar(null, { id: completo })).code, 404)
  assert.equal((await chamar(null, { id: processando })).code, 404)
  assert.equal((await chamar(null, { perfil: 'divine' })).body.length, 0)
  assert.equal((await chamar(null, { limite: '1' })).body.length, 1)
  assert.equal((await chamar(null, { limite: '0' })).code, 400)
  assert.equal((await chamar(null, { perfil: 'outro' })).code, 400)
})

test('Muza análise preenche só campos vazios e preserva correção manual', async (t) => {
  const { api, admin, db, chamar } = await portaAnalise(t)
  const pendente = crypto.randomUUID()
  await api(fotos, admin, { id: pendente, foto, perfil: 'nb' })
  const primeira = await chamar({ id: pendente, campos: dados })
  assert.equal(primeira.code, 200)
  assert.equal(primeira.body.status, 'revisao')
  assert.equal(primeira.body.envio_id, null)
  assert.deepEqual(primeira.body.preenchidos, [
    'pedido',
    'nf',
    'cliente',
    'volume',
    'transportadora'
  ])
  assert.deepEqual(primeira.body.campos, {
    pedido: dados.pedido,
    nf: dados.nf,
    cliente: dados.cliente,
    volume: dados.volume,
    transportadora: dados.transportadora
  })
  assert.equal(primeira.body.alterado, true)
  const salva = (await db.query('SELECT * FROM fotos WHERE id=$1', [pendente])).rows[0]
  assert.equal(salva.envio_id, null)
  assert.equal(salva.status, 'pendente')
  assert.equal(salva.revisao, true)
  assert.equal(salva.origem, 'muza')
  assert.equal(salva.muza_ate, null)

  const repetida = await chamar({
    id: pendente,
    campos: { ...dados, pedido: '999', nf: '888', cliente: 'Outro Nome', transportadora: 'Total Express' }
  })
  assert.equal(repetida.code, 200)
  assert.equal(repetida.body.alterado, true)
  assert.deepEqual(repetida.body.preenchidos, [])
  assert.deepEqual(repetida.body.corrigidos, ['pedido', 'nf', 'cliente', 'transportadora'])
  assert.equal(repetida.body.campos.pedido, '999')
  assert.equal(repetida.body.campos.nf, '888')
  assert.equal(repetida.body.campos.cliente, 'Outro Nome')
  assert.equal(repetida.body.campos.volume, dados.volume)
  assert.equal(repetida.body.campos.transportadora, 'Total Express')
  assert.equal((await chamar({ id: pendente, campos: dados, incertos: ['nada'] })).code, 400)

  const manualFoto = crypto.randomUUID()
  await api(fotos, admin, { id: manualFoto, foto, perfil: 'nb' })
  await db.query(
    `UPDATE fotos SET campos=$2::jsonb,origem='manual',revisao=true WHERE id=$1`,
    [manualFoto, JSON.stringify({ pedido: 'MANUAL' })]
  )
  const parcial = await chamar({
    id: manualFoto,
    campos: { pedido: '999', nf: '12', cliente: 'Nome Fictício', volume: '1', transportadora: 'J&T Express' }
  })
  assert.equal(parcial.code, 200)
  assert.equal(parcial.body.campos.pedido, 'MANUAL')
  assert.equal(parcial.body.campos.nf, '12')
  assert.deepEqual(parcial.body.preenchidos, ['nf', 'cliente', 'volume', 'transportadora'])
  const linhaManual = (await db.query('SELECT campos,origem FROM fotos WHERE id=$1', [manualFoto])).rows[0]
  assert.equal(linhaManual.campos.pedido, 'MANUAL')
  assert.equal(linhaManual.origem, 'manual')

  const revisao = crypto.randomUUID()
  await api(fotos, admin, { id: revisao, foto, perfil: 'nb' })
  const manual = await api(envios, admin, { ...dados, id: revisao, nf: '', volume: '' })
  assert.equal(manual.body.status, 'registrado')
  const envioId = (await db.query('SELECT envio_id FROM fotos WHERE id=$1', [revisao])).rows[0].envio_id
  const leitura = await chamar({
    id: revisao,
    campos: {
      pedido: '777',
      nf: '55',
      cliente: 'Nome Diferente',
      volume: '2/2',
      transportadora: 'Total Express'
    }
  })
  assert.equal(leitura.code, 200)
  assert.equal(leitura.body.status, 'registrado')
  assert.equal(leitura.body.revisao, false)
  assert.deepEqual(leitura.body.preenchidos, ['nf', 'volume'])
  assert.deepEqual(leitura.body.campos, {
    pedido: dados.pedido,
    nf: '55',
    cliente: dados.cliente,
    volume: '2/2',
    transportadora: dados.transportadora
  })
  const envio = (await db.query('SELECT * FROM envios WHERE id=$1', [envioId])).rows[0]
  assert.equal(envio.pedido, dados.pedido)
  assert.equal(envio.nf, '55')
  assert.equal(envio.cliente, dados.cliente)
  assert.equal(envio.volume, '2/2')
  assert.equal(envio.transportadora, dados.transportadora)
  assert.equal(envio.origem, 'manual')
  const linha = (await db.query('SELECT * FROM fotos WHERE id=$1', [revisao])).rows[0]
  assert.equal(linha.status, 'registrado')
  assert.equal(linha.revisao, false)
  assert.equal(linha.origem, 'manual')
  assert.equal(linha.envio_id, envioId)
  const repetidaRevisao = await chamar({ id: revisao, campos: dados })
  assert.equal(repetidaRevisao.code, 200)
  assert.equal(repetidaRevisao.body.alterado, false)
  assert.equal(repetidaRevisao.body.campos.pedido, dados.pedido)
  assert.equal(repetidaRevisao.body.campos.nf, '55')
})

test('Muza análise lista qualquer estado com offset e corrige registro concluído sem sobrescrever correção manual', async (t) => {
  const { api, admin, db, chamar } = await portaAnalise(t)
  const [a, b, c] = Array.from({ length: 3 }, () => crypto.randomUUID())
  for (const id of [a, b, c])
    assert.equal((await api(fotos, admin, { id, foto, perfil: 'nb' })).code, 201)
  const registro = await api(envios, admin, { ...dados, id: a, codigo_rastreio: 'TODOS01' })
  assert.equal(registro.code, 201)
  await db.query("UPDATE envios SET origem='groq' WHERE codigo_rastreio='TODOS01'")
  await db.query("UPDATE fotos SET origem='groq' WHERE id=$1", [a])

  const pendentes = await chamar(null)
  assert.ok(!pendentes.body.some((item) => item.id === a))
  const pagina1 = await chamar(null, { estado: 'todos', limite: '2', offset: '0' })
  assert.equal(pagina1.code, 200)
  assert.equal(pagina1.headers['X-Total-Count'], '3')
  assert.equal(pagina1.body.length, 2)
  const pagina2 = await chamar(null, { estado: 'todos', limite: '2', offset: '2' })
  assert.equal(pagina2.headers['X-Total-Count'], '3')
  assert.equal(pagina2.body.length, 1)
  const todas = [...pagina1.body, ...pagina2.body]
  assert.deepEqual(new Set(todas.map((item) => item.id)), new Set([a, b, c]))
  const item = todas.find((i) => i.id === a)
  assert.equal(item.status, 'registrado')
  assert.equal(item.revisao, false)
  assert.equal((await chamar(null, { id: a })).code, 404)
  assert.equal((await chamar(null, { id: a, estado: 'todos' })).body.status, 'registrado')

  const corrige = await chamar({
    id: a,
    campos: {
      pedido: '777',
      nf: '88',
      cliente: 'Nome Novo',
      volume: '3/3',
      transportadora: 'Total Express'
    }
  })
  assert.equal(corrige.code, 200)
  assert.equal(corrige.body.status, 'registrado')
  assert.equal(corrige.body.perfil, 'divine')
  assert.deepEqual(corrige.body.corrigidos, [
    'pedido',
    'nf',
    'cliente',
    'volume',
    'transportadora'
  ])
  assert.equal(corrige.body.campos.pedido, '777')
  assert.equal(corrige.body.campos.cliente, 'Nome Novo')

  await db.query("UPDATE envios SET origem='manual' WHERE codigo_rastreio='TODOS01'")
  await db.query("UPDATE fotos SET origem='manual' WHERE id=$1", [a])
  const manual = await chamar({
    id: a,
    campos: {
      pedido: '555',
      nf: '66',
      cliente: 'Outro',
      volume: '9/9',
      transportadora: 'J&T Express'
    }
  })
  assert.equal(manual.code, 200)
  assert.equal(manual.body.alterado, false)
  assert.equal(manual.body.perfil, 'divine')
  assert.equal(manual.body.campos.pedido, '777')
  assert.equal(manual.body.campos.nf, '88')
  assert.equal(manual.body.campos.transportadora, 'Total Express')

  assert.equal((await chamar(null, { estado: 'outro' })).code, 400)
  assert.equal((await chamar(null, { estado: 'todos', offset: '-1' })).code, 400)
  assert.equal((await chamar(null, { estado: 'todos', offset: 'x' })).code, 400)
})

test('Muza análise classifica a operação pela transportadora e audita a correção', async (t) => {
  const { api, admin, db, chamar } = await portaAnalise(t)
  const id = crypto.randomUUID()
  await api(fotos, admin, { id, foto, perfil: 'divine' })
  const r = await chamar({ id, campos: { transportadora: 'J&T' } })
  assert.equal(r.code, 200)
  assert.equal(r.body.perfil, 'nb')
  assert.equal(r.body.campos.transportadora, 'J&T Express')
  assert.equal((await db.query('SELECT perfil FROM fotos WHERE id=$1', [id])).rows[0].perfil, 'nb')
  assert.deepEqual(
    (await db.query('SELECT perfil_origem,perfil_corrigido,transportadora,origem FROM correcoes_perfil WHERE foto_id=$1', [id])).rows,
    [{ perfil_origem: 'divine', perfil_corrigido: 'nb', transportadora: 'J&T Express', origem: 'muza' }]
  )
})
