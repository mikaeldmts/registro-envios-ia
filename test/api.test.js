import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { executar } from '../pages/api/envios.js'
import ler from '../pages/api/ler.js'

function resposta() {
  return {
    code: 200,
    setHeader() {},
    status(code) { this.code = code; return this },
    json(body) { return { code: this.code, body } }
  }
}

test('Postgres: primeira gravação, unicidade, ordem e privacidade', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const listar = () => executar({ method: 'GET' }, resposta(), db)
  const inserir = codigo_rastreio => executar({ method: 'POST', body: {
    colaborador: 'Equipe', transportadora: 'J&T Express', codigo_rastreio,
    pedido: '001', foto: 'ignorar', cliente: 'ignorar'
  } }, resposta(), db)
  assert.deepEqual((await listar()).body, [])
  assert.equal((await inserir(' ')).code, 400)
  assert.equal((await inserir('ab01')).code, 201)
  assert.equal((await inserir(' AB01 ')).code, 409)
  assert.equal((await inserir('ab02')).code, 201)
  const { body } = await listar()
  assert.deepEqual(body.map(r => r.codigo_rastreio), ['AB02', 'AB01'])
  assert.equal(body[0].pedido, '001')
  assert.equal(body[0].nf, null)
  const registro = (await db.query('SELECT * FROM envios')).rows[0]
  assert.ok(registro.data_hora && registro.criado_em)
  assert.ok(!JSON.stringify(registro).includes('ignorar'))
})

test('Groq: contingência e seleção dos campos operacionais', async t => {
  const chamar = () => ler({ method:'POST', body:{ foto:'data:image/jpeg;base64,/9j/AA==' } }, resposta())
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
    return Response.json({ choices:[{message:{content}}] }, { status })
  })
  assert.match((await chamar()).body.erro, /inválida/)
  status = 429
  assert.equal((await chamar()).code, 429)
  status = 0
  assert.equal((await chamar()).code, 504)
  status = 200
  assert.equal((await chamar()).code, 422)
  content = JSON.stringify({ pedido:'001', nf:null, transportadora:'Correios', nome:'ignorar' })
  assert.deepEqual((await chamar()).body, {
    pedido:'001', nf:null, transportadora:'Correios', codigo_rastreio:null
  })
})
